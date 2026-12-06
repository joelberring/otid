import { describe, expect, it } from "vitest";
import type { ByteTransport } from "@o-tid/device-transport";
import { FakeSiUnitStation, StationMode, type FakeUnit } from "@o-tid/sportident";
import { AutoSeries } from "./auto-series";
import { pollStation, setMasterMode, type TrafficEntry } from "./station-read-runner";
import { batchReducer, batchSummary, checkUnit, emptyBatch, unitOutcome, type BatchOptions, type BatchState } from "./unit-batch";

/**
 * Ägaren 2026-12-06: «Läs automatiskt när en enhet läggs på». Den falska huvudstationen svarar NAK när ingen enhet ligger mot den, som
 * den riktiga; enheter läggs på och tas bort mellan frågorna.
 */
const NOW = new Date(2026, 11, 6, 18, 30, 0);
const unit = (serialNumber: number, code: number, extra: Partial<FakeUnit> = {}): FakeUnit =>
  ({ serialNumber, code, mode: StationMode.CONTROL, flags70: 0x38, battery: [2024, 3, 1], clockSeconds: 5, punches: 3, activeMinutes: 240, ...extra });

function setup(series: BatchOptions) {
  const fake = new FakeSiUnitStation({ now: () => NOW, absent: "nak" });
  let push: ((chunk: Uint8Array) => void) | undefined;
  const sent: number[] = [];
  const transport: ByteTransport = {
    kind: "simulated", open: () => Promise.resolve(), close: () => Promise.resolve(),
    write: bytes => { sent.push(bytes[2]!); const out = fake.receive(bytes); setTimeout(() => out.forEach(chunk => push?.(chunk)), 1); return Promise.resolve(); },
    onBytes: handler => { push = handler; return () => { push = undefined; }; }, onState: () => () => undefined
  };
  const traffic: TrafficEntry[] = [];
  const now = () => NOW.getTime();
  let state: BatchState = emptyBatch;
  const processed: number[] = [];
  const auto = new AutoSeries({
    poll: () => pollStation(transport, { timeoutMs: 40, now }),
    setRemote: remote => setMasterMode(transport, remote, { traffic, timeoutMs: 40, now }),
    process: async serial => {
      try {
        const check = await checkUnit(transport, { ...series, traffic, timeoutMs: 40, now });
        processed.push(serial); state = batchReducer(state, { type: "checked", check });
        return "processed";
      } catch { return "read-error"; }
    }
  });
  return { fake, auto, sent, traffic, processed, get state() { return state; } };
}

describe("läs automatiskt när en enhet läggs på", () => {
  it("tre enheter lagda och borttagna i tur och ordning behandlas en gång var; en enhet som ligger kvar behandlas inte igen", async () => {
    const run = setup({ setClock: true, activeMinutes: 720 });
    const ticks: string[] = [];
    const tick = async (times = 1) => { for (let i = 0; i < times; i += 1) ticks.push(await run.auto.tick(false)); };
    await tick(2);
    for (const [serial, code] of [[900001, 41], [900002, 42], [900003, 43]] as const) {
      run.fake.lay(unit(serial, code));
      await tick(4);
      run.fake.lay(undefined);
      await tick();
    }
    expect(run.processed).toEqual([900001, 900002, 900003]);
    expect(ticks).toEqual(["waiting", "waiting", ...Array.from({ length: 3 }, () => ["seen", "processed", "remove", "remove", "removed"]).flat()]);
    expect(batchSummary(run.state)).toEqual({ done: 3, already: 0, failed: 0, failedCodes: [] });
    // Frågorna står inte i råloggen; huvudstationen sätts i fjärrläge en gång per enhet, inte varje sekund.
    expect(run.traffic.filter(entry => entry.direction === "out" && entry.hex === "ff 02 83 02 00 04 bf 9b 03")).toEqual([]);
    expect(run.auto.stats).toMatchObject({ polls: 17, absent: 5 });
    // Ett lägesbyte vid start och fem per enhet (fjärr igen, utläsningen och skrivningen fram och tillbaka), inte ett per fråga.
    expect(run.sent.filter(command => command === 0xf0)).toHaveLength(16);
    await run.auto.stop();
    expect(run.traffic.at(-2)?.hex).toBe("ff 02 f0 01 4d 6d 0a 03");
  });

  it("en enhet som redan är rätt skrivs inte («Redan rätt – ingen ändring»); ett nytt serienummer utan frånvaro behandlas", async () => {
    const run = setup({ setClock: true, airPlus: true, activeMinutes: 720 });
    run.fake.lay(unit(900010, 50, { mode: 0x32, flags70: 0x30, activeMinutes: 720, clockSeconds: 0 }));
    await run.auto.tick(false); await run.auto.tick(false);
    expect(run.sent).not.toContain(0x82);
    expect(run.sent).not.toContain(0xf6);
    const item = run.state.items[0]!;
    expect(item.kind === "unit" && unitOutcome(item.check)).toBe("already");
    run.fake.lay(unit(900011, 51));
    await run.auto.tick(false); await run.auto.tick(false);
    expect(run.processed).toEqual([900010, 900011]);
    expect(batchSummary(run.state)).toMatchObject({ done: 1, already: 1, failed: 0 });
  });

  it("en NAK under behandlingen ges ett nytt försök; pausat (fliken dold, en bekräftelse öppen) frågar inte och står i direktläge", async () => {
    const run = setup({ setClock: false, activeMinutes: 600 });
    const laid = unit(900020, 60, { nakWrites: 1 });
    run.fake.lay(laid);
    await run.auto.tick(false); await run.auto.tick(false);
    expect(laid.activeMinutes).toBe(600);
    expect(batchSummary(run.state)).toMatchObject({ done: 1, failed: 0 });
    expect(await run.auto.tick(false)).toBe("remove");
    const before = run.sent.length;
    expect(await run.auto.tick(true)).toBe("paused");
    // I direktläge efter pausen: ett lägesbyte (0x4D), ingen fråga.
    expect(run.sent.slice(before)).toEqual([0xf0]);
    const paused = run.sent.length;
    expect(await run.auto.tick(true)).toBe("paused");
    expect(run.sent.length).toBe(paused);
  });

  it("efter ett läsfel väntar serien tills enheten tagits bort", async () => {
    const answers: (number | null)[] = [7, 7, 7, 7, null, 7, 7];
    const calls: number[] = [];
    const auto = new AutoSeries({ poll: () => Promise.resolve(answers.shift() ?? null), setRemote: () => Promise.resolve(true),
      process: serial => { calls.push(serial); return Promise.resolve(calls.length === 1 ? "read-error" : "processed"); } });
    const ticks: string[] = [];
    for (let i = 0; i < 7; i += 1) ticks.push(await auto.tick(false));
    expect(ticks).toEqual(["seen", "read-error", "remove", "remove", "removed", "seen", "processed"]);
    expect(calls).toEqual([7, 7]);
  });
});
