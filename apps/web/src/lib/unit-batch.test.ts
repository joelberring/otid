import { describe, expect, it } from "vitest";
import type { ByteTransport } from "@o-tid/device-transport";
import { Command, encodeStationClock, encodeStationFrame, FrameDecoder, MASTER_DIRECT, StationMode } from "@o-tid/sportident";
import type { TrafficEntry } from "./station-read-runner";
import { batchCount, batchList, batchReducer, checkUnit, configureUnit, emptyBatch, itemAttention, type BatchState } from "./unit-batch";

/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie. `FakeSiStation` är avläsningens station (brickor) och svarar inte som en
 * kontrollenhet i fjärrläge, så här ligger en falsk huvudstation med utbytbara enheter bakom en `ByteTransport`: systemdata,
 * klockan, backupminnet, SET_TIME och SET_SYSTEM_VALUE. Serien prövas med flera enheter, samma enhet två gånger, klockan som
 * ställs och läses tillbaka, kod/läge med återläsning, en enhet som inte tar emot ändringen och en som inte svarar.
 */
interface Unit { serial: number; code: number; mode: number; batteryYear: number; clockSeconds: number; cards: number; ignoreWrites?: boolean; silent?: boolean }

function station(clockNow: () => Date) {
  let unit: Unit | undefined;
  let push: ((chunk: Uint8Array) => void) | undefined;
  const decoder = new FrameDecoder({ stationFrames: false });
  const written: number[] = [];
  const system = (u: Unit) => {
    const v = new Array<number>(0x80).fill(0);
    [v[0x00], v[0x01], v[0x02], v[0x03]] = [(u.serial >>> 24) & 0xff, (u.serial >> 16) & 0xff, (u.serial >> 8) & 0xff, u.serial & 0xff];
    [v[0x05], v[0x06], v[0x07]] = [0x36, 0x35, 0x36];
    [v[0x0b], v[0x0c]] = [0x81, 0x98];
    v[0x0d] = 128;
    [v[0x15], v[0x16], v[0x17]] = [u.batteryYear - 2000, 3, 1];
    [v[0x19], v[0x1a]] = [0x00, 0x47];
    const pointer = 0x100 + u.cards * 8;
    [v[0x21], v[0x22]] = [(pointer >> 8) & 0xff, pointer & 0xff];
    v[0x71] = u.mode; v[0x72] = u.code & 0xff; v[0x73] = ((u.code >> 8) & 0x03) << 6; v[0x74] = 0x01;
    return v;
  };
  const clock = (u: Unit) => {
    const now = clockNow();
    const seconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + u.clockSeconds;
    return encodeStationClock({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), secondsOfDay: seconds, milliseconds: 0 }, now.getDay());
  };
  const reply = (bytes: Uint8Array): Uint8Array[] => {
    const out: Uint8Array[] = [];
    for (const event of decoder.push(bytes)) {
      if (event.kind !== "frame") continue;
      const { command, data } = event.frame;
      // Huvudstationen själv svarar alltid på lägesbytet; resten är enheten mot den.
      if (command === Command.SET_MASTER_SLAVE) { out.push(encodeStationFrame(command, 1, [data[0] ?? MASTER_DIRECT])); continue; }
      const u = unit;
      if (!u || u.silent) continue;
      if (command === Command.GET_SYSTEM_VALUE) out.push(encodeStationFrame(command, u.code, [0x00, ...system(u)]));
      else if (command === Command.GET_TIME) out.push(encodeStationFrame(command, u.code, clock(u)));
      else if (command === Command.GET_BACKUP) {
        const length = data[3]!;
        const records = Array.from({ length }, (_, index) => index % 8 === 2 ? 0x10 + (index >> 3) : 0);
        out.push(encodeStationFrame(command, u.code, [data[0]!, data[1]!, data[2]!, ...records]));
      } else if (command === Command.SET_TIME) {
        written.push(command);
        if (!u.ignoreWrites) u.clockSeconds = 0;
        out.push(encodeStationFrame(command, u.code, [...data]));
      } else if (command === Command.SET_SYSTEM_VALUE) {
        written.push(command);
        if (!u.ignoreWrites) { u.mode = data[1]!; u.code = data[2]! | ((data[3]! >> 6) & 0x03) << 8; }
        out.push(encodeStationFrame(command, u.code, [data[0]!]));
      }
    }
    return out;
  };
  const transport: ByteTransport = {
    kind: "simulated",
    open: () => Promise.resolve(), close: () => Promise.resolve(),
    write: bytes => { const out = reply(bytes); setTimeout(() => out.forEach(chunk => { push?.(chunk.subarray(0, 3)); push?.(chunk.subarray(3)); }), 1);
      return Promise.resolve(); },
    onBytes: handler => { push = handler; return () => { push = undefined; }; },
    onState: () => () => undefined
  };
  return { transport, written, lay: (next: Unit | undefined) => { unit = next; } };
}

const NOW = new Date(2026, 11, 5, 18, 30, 0);
const unit = (serial: number, code: number, extra: Partial<Unit> = {}): Unit =>
  ({ serial, code, mode: StationMode.CONTROL, batteryYear: 2024, clockSeconds: 0, cards: 3, ...extra });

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
    const write = await configureUnit(fake.transport, 200514, { code: 31, mode: StationMode.CONTROL }, { code: 300, mode: StationMode.START }, options);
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
    const write = await configureUnit(fake.transport, 300001, { code: 40, mode: StationMode.CONTROL }, { code: 41 }, options);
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
    const write = await configureUnit(fake.transport, 400001, { code: 49, mode: StationMode.CONTROL }, { code: 60 }, options);
    expect(write).toMatchObject({ ok: false, problem: "wrong-unit" });
    expect(fake.written).toEqual([]);
  });

  it("ett läsfel som lyckas vid nästa försök försvinner ur listan", () => {
    let state = batchReducer(emptyBatch, { type: "failed", problem: "timeout", at: 1 });
    expect(batchList(state)).toHaveLength(1);
    state = batchReducer(state, { type: "failed", problem: "timeout", at: 2 });
    expect(batchList(state)).toHaveLength(1);
  });
});
