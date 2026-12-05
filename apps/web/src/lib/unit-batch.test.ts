import { describe, expect, it } from "vitest";
import type { ByteTransport } from "@o-tid/device-transport";
import { FakeSiUnitStation, StationMode, type FakeUnit } from "@o-tid/sportident";
import type { TrafficEntry } from "./station-read-runner";
import { batchCount, batchList, batchReducer, checkUnit, configureUnit, emptyBatch, itemAttention, type BatchState } from "./unit-batch";

/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie. Den falska huvudstationen med en utbytbar enhet (`FakeSiUnitStation` i
 * `@o-tid/sportident`) ligger bakom en `ByteTransport` och svarar i bitar. Serien prövas med flera enheter, samma enhet två gånger,
 * klockan, AIR+ och aktiv tid som skrivs och läses tillbaka, kod/läge, en enhet som inte tar emot ändringen och en som inte svarar.
 */
type Unit = FakeUnit;

function station(clockNow: () => Date) {
  const fake = new FakeSiUnitStation({ now: clockNow });
  let push: ((chunk: Uint8Array) => void) | undefined;
  const transport: ByteTransport = {
    kind: "simulated",
    open: () => Promise.resolve(), close: () => Promise.resolve(),
    write: bytes => { const out = fake.receive(bytes); setTimeout(() => out.forEach(chunk => { push?.(chunk.subarray(0, 3)); push?.(chunk.subarray(3)); }), 1);
      return Promise.resolve(); },
    onBytes: handler => { push = handler; return () => { push = undefined; }; },
    onState: () => () => undefined
  };
  return { transport, get written() { return fake.writes.map(write => write.command); }, lay: (next: Unit | undefined) => fake.lay(next) };
}

const NOW = new Date(2026, 11, 5, 18, 30, 0);
const unit = (serialNumber: number, code: number, extra: Partial<Unit> & { batteryYear?: number } = {}): Unit =>
  ({ serialNumber, code, mode: StationMode.CONTROL, battery: [extra.batteryYear ?? 2024, 3, 1], clockSeconds: 0, punches: 3, activeMinutes: 240, ...extra });

describe("Kontrollera enheter i serie", () => {
  it("flera enheter, samma enhet två gånger, klockan ställd, kod och läge med återläsning, och en enhet som inte svarar", async () => {
    const traffic: TrafficEntry[] = [];
    const fake = station(() => NOW);
    const options = { traffic, timeoutMs: 40, now: () => NOW.getTime() };
    let state: BatchState = emptyBatch;

    // Enhet 1: klockan går 90 s efter och ställs (valet «Ställ klockan efter datorn»).
    const first = unit(200514, 31, { clockSeconds: -90 });
    fake.lay(first);
    const one = await checkUnit(fake.transport, { ...options, setClock: true });
    expect(one.clockWrite).toEqual({ ok: true, beforeSeconds: -90, afterSeconds: 0 });
    expect(one.report.punches).toHaveLength(3);
    state = batchReducer(state, { type: "checked", check: one });
    state = batchReducer(state, { type: "saved", serial: 200514, ok: true });

    // Enhet 2: gammalt batteri (2019) utan klockinställning.
    fake.lay(unit(200600, 32, { batteryYear: 2019 }));
    const two = await checkUnit(fake.transport, { ...options, setClock: false });
    expect(two.clockWrite).toBeUndefined();
    state = batchReducer(state, { type: "checked", check: two });
    state = batchReducer(state, { type: "saved", serial: 200600, ok: true });

    // Enhet 3 svarar inte: ett läsfel som inte låser serien; operatören hoppar över.
    fake.lay(unit(200700, 33, { silent: true }));
    await expect(checkUnit(fake.transport, { ...options, setClock: true })).rejects.toMatchObject({ problem: "no-station" });
    state = batchReducer(state, { type: "failed", problem: "no-station", at: NOW.getTime() + 1 });
    expect(state.current).toMatchObject({ kind: "failed" });
    state = batchReducer(state, { type: "skip" });
    expect(state.current).toBeUndefined();

    // Enhet 1 igen: raden uppdateras och räknas en gång.
    fake.lay(first);
    const again = await checkUnit(fake.transport, { ...options, setClock: true });
    state = batchReducer(state, { type: "checked", check: again });
    expect(batchCount(state)).toBe(2);
    expect(state.items.find(item => item.kind === "unit" && item.serial === 200514)).toMatchObject({ times: 2 });

    // Kod och läge på enhet 1, bekräftat: skrivs, läses tillbaka och redovisas.
    const write = await configureUnit(fake.transport, 200514, { code: 31, mode: StationMode.CONTROL, activeMinutes: 240 }, { code: 300, mode: StationMode.START }, options);
    expect(write).toMatchObject({ ok: true, before: { code: 31, mode: StationMode.CONTROL }, after: { code: 300, mode: StationMode.START } });
    state = batchReducer(state, { type: "configured", serial: 200514, write });
    const configured = state.items.find(item => item.kind === "unit" && item.serial === 200514);
    expect(configured?.kind === "unit" && configured.check.system.code).toBe(300);

    // Listan: det som behöver åtgärd (läsfelet, det gamla batteriet) överst.
    const list = batchList(state);
    expect(list.slice(0, 2).map(item => itemAttention(item))).toEqual(expect.arrayContaining([["read-error"], ["battery"]]));
    expect(itemAttention(list[2]!)).toEqual([]);
    expect(traffic.some(entry => entry.direction === "out")).toBe(true);
  });

  it("en enhet som inte tar emot ändringen eller klockan: aldrig tyst", async () => {
    const fake = station(() => NOW);
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40, now: () => NOW.getTime() };
    fake.lay(unit(300001, 40, { clockSeconds: 75, ignoreWrites: true }));
    const check = await checkUnit(fake.transport, { ...options, setClock: true });
    expect(check.clockWrite).toMatchObject({ ok: false, afterSeconds: 75 });
    const write = await configureUnit(fake.transport, 300001, { code: 40, mode: StationMode.CONTROL, activeMinutes: 240 }, { code: 41 }, options);
    expect(write).toMatchObject({ ok: false, after: { code: 40 } });
    let state = batchReducer(emptyBatch, { type: "checked", check });
    state = batchReducer(state, { type: "configured", serial: 300001, write });
    state = batchReducer(state, { type: "saved", serial: 300001, ok: false });
    expect(itemAttention(state.items[0]!)).toEqual(["clock", "clock-not-set", "config-failed", "not-saved"]);
  });

  it("en annan enhet mot huvudstationen får ingenting skrivet", async () => {
    const fake = station(() => NOW);
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40 };
    fake.lay(unit(400002, 50));
    const write = await configureUnit(fake.transport, 400001, { code: 49, mode: StationMode.CONTROL, activeMinutes: 240 }, { code: 60 }, options);
    expect(write).toMatchObject({ ok: false, problem: "wrong-unit" });
    expect(fake.written).toEqual([]);
  });

  it("valen före start: AIR+ på och aktiv tid i samma skrivning; en nollställningsenhet hoppas över för AIR+ och markeras", async () => {
    const fake = station(() => NOW);
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40, now: () => NOW.getTime() };
    const control = unit(500001, 70);
    fake.lay(control);
    const check = await checkUnit(fake.transport, { ...options, setClock: false, airPlus: true, activeMinutes: 720 });
    expect(check.settings).toMatchObject({ ok: true, before: { mode: StationMode.CONTROL, activeMinutes: 240 }, after: { mode: 0x12, activeMinutes: 720 } });
    expect(check.system).toMatchObject({ mode: 0x12, activeMinutes: 720, modeName: "BEACON_CONTROL" });
    expect(check.clockWrite).toBeUndefined();
    // Redan som valt: ingen skrivning alls.
    const writes = fake.written.length;
    await checkUnit(fake.transport, { ...options, setClock: false, airPlus: true, activeMinutes: 720 });
    expect(fake.written).toHaveLength(writes);
    // AIR+ av igen.
    const off = await checkUnit(fake.transport, { ...options, setClock: false, airPlus: false });
    expect(off.settings).toMatchObject({ ok: true, after: { mode: StationMode.CONTROL, activeMinutes: 720 } });

    fake.lay(unit(500002, 71, { mode: StationMode.CLEAR }));
    const clear = await checkUnit(fake.transport, { ...options, setClock: false, airPlus: true });
    expect(clear.settings).toBeUndefined();
    expect(itemAttention({ kind: "unit", serial: 500002, check: clear, times: 1, at: 1 })).toEqual(["air-plus-skipped"]);

    fake.lay(unit(500003, 72, { ignoreWrites: true }));
    const ignored = await checkUnit(fake.transport, { ...options, setClock: true, activeMinutes: 600 });
    expect(ignored.settings).toMatchObject({ ok: false, after: { activeMinutes: 240 } });
    expect(itemAttention({ kind: "unit", serial: 500003, check: ignored, times: 1, at: 1 })).toEqual(["settings-failed"]);
  });

  it("ett läsfel som lyckas vid nästa försök försvinner ur listan", () => {
    let state = batchReducer(emptyBatch, { type: "failed", problem: "timeout", at: 1 });
    expect(batchList(state)).toHaveLength(1);
    state = batchReducer(state, { type: "failed", problem: "timeout", at: 2 });
    expect(batchList(state)).toHaveLength(1);
  });
});
