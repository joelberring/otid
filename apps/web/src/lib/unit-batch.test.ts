import { describe, expect, it } from "vitest";
import type { ByteTransport } from "@o-tid/device-transport";
import { FakeSiUnitStation, StationMode, type FakeUnit } from "@o-tid/sportident";
import type { TrafficEntry } from "./station-read-runner";
import { clockLeadMs, clockOffsetFromTraffic } from "./station-unit";
import { batchCount, batchList, batchReducer, checkUnit, configureUnit, emptyBatch, itemAttention, unitChanges, unitOutcome, type BatchState } from "./unit-batch";

/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie. Den falska huvudstationen med en utbytbar enhet (`FakeSiUnitStation` i
 * `@o-tid/sportident`) ligger bakom en `ByteTransport` och svarar i bitar. Serien prövas med flera enheter, samma enhet två gånger,
 * klockan, AIR+ och aktiv tid som skrivs och läses tillbaka, kod/läge, en enhet som inte tar emot ändringen och en som inte svarar.
 */
type Unit = FakeUnit;

function station(clockNow: () => Date, onCommand?: (bytes: Uint8Array) => void) {
  const fake = new FakeSiUnitStation({ now: clockNow });
  let push: ((chunk: Uint8Array) => void) | undefined;
  const transport: ByteTransport = {
    kind: "simulated",
    open: () => Promise.resolve(), close: () => Promise.resolve(),
    write: bytes => { onCommand?.(bytes); const out = fake.receive(bytes); setTimeout(() => out.forEach(chunk => { push?.(chunk.subarray(0, 3)); push?.(chunk.subarray(3)); }), 1);
      return Promise.resolve(); },
    onBytes: handler => { push = handler; return () => { push = undefined; }; },
    onState: () => () => undefined
  };
  return { transport, get written() { return fake.writes.map(write => write.command); }, get writes() { return fake.writes; },
    lay: (next: Unit | undefined) => fake.lay(next) };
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
    // Backupminnet läses inte (ägaren 2026-12-06): antalet ur pekaren, inga bricknummer i trafiken.
    expect(one.report).toMatchObject({ punches: [], backupCount: 3 });
    expect(traffic.some(entry => entry.direction === "out" && entry.hex.startsWith("ff 02 81"))).toBe(false);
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

  it("seriens aktiva tid i samma skrivning som klockan; redan rätt skrivs inte; en enhet som inte tar emot den markeras", async () => {
    const fake = station(() => NOW);
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40, now: () => NOW.getTime() };
    fake.lay(unit(500001, 70));
    const check = await checkUnit(fake.transport, { ...options, setClock: false, activeMinutes: 720 });
    expect(check.settings).toMatchObject({ ok: true, before: { activeMinutes: 240 }, after: { activeMinutes: 720 } });
    expect(check.clockWrite).toBeUndefined();
    // Redan som valt: ingen skrivning alls.
    const writes = fake.written.length;
    await checkUnit(fake.transport, { ...options, setClock: false, activeMinutes: 720 });
    expect(fake.written).toHaveLength(writes);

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

  it("serie med klocka och aktiv tid 4 h över flera enheter: AIR+-läge 0x32 och nollställning orörda, en NAK, två NAK och fel enhet (ägaren 2026-12-06)", async () => {
    let swap: Unit | undefined;
    let remoteCount = 0;
    // Byter enhet mellan utläsningen och skrivningen (andra SET_MASTER_SLAVE 0x53 i samma kontroll), för serienummerskyddet.
    const fake = station(() => NOW, bytes => {
      if (bytes[2] === 0xf0 && bytes[4] === 0x53 && ++remoteCount === 2 && swap) fake.lay(swap);
    });
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40, now: () => NOW.getTime() };
    const series = { setClock: true, activeMinutes: 240 };
    const check = async (laid: Unit, next?: Unit) => {
      fake.lay(laid); remoteCount = 0; swap = next;
      const before = fake.writes.length;
      const result = await checkUnit(fake.transport, { ...options, ...series });
      return { result, sent: fake.writes.slice(before).map(write => write.command), changes: unitChanges(result) };
    };

    // 1: BSF9 i AIR+ kontroll (0x32, som Config+ skrev), klockan 30 s fel, aktiv tid 12 h: klocka och aktiv tid, läget orört.
    const one = await check(unit(600001, 81, { mode: 0x32, clockSeconds: 30, activeMinutes: 720, modelId: 0x819e }));
    expect(one.sent).toEqual([0xf6, 0x82]);
    expect(fake.writes.at(-1)).toEqual({ command: 0x82, data: [0x7e, 0x00, 0xf0] });
    expect(one.changes).toEqual([{ kind: "active", minutes: 240, state: "changed" }, { kind: "clock", state: "changed", afterSeconds: 0 }]);
    expect(one.result.system).toMatchObject({ mode: 0x32, modeName: "BEACON_CONTROL", model: "BSF9", activeMinutes: 240 });

    // 2: samma enhet igen: aktiv tid redan rätt; bara klockan skrivs.
    const again = await check(unit(600001, 81, { mode: 0x32, activeMinutes: 240, clockSeconds: 3 }));
    expect(again.sent).toEqual([0xf6]);
    expect(again.changes.map(change => change.state)).toEqual(["already", "changed"]);
    // Klockan som redan går rätt (inom 0,2 s) ställs inte: «Redan rätt – ingen ändring».
    const right = await check(unit(600001, 81, { mode: 0x32, activeMinutes: 240, clockSeconds: 0 }));
    expect(right.sent).toEqual([]);
    expect(right.changes.map(change => change.state)).toEqual(["already", "already"]);

    // 3: nollställning: klockan och aktiv tid görs som för andra lägen.
    const clear = await check(unit(600002, 82, { mode: StationMode.CLEAR, activeMinutes: 60, clockSeconds: 3 }));
    expect(clear.sent).toEqual([0xf6, 0x82]);
    expect(clear.changes.map(change => change.state)).toEqual(["changed", "changed"]);

    // 4: en ensam NAK på klockan: nytt försök, sedan klart.
    const nak = await check(unit(600003, 83, { nakWrites: 1, clockSeconds: -8 }));
    expect(nak.sent).toEqual([0xf6]);
    expect(nak.changes.map(change => change.state)).toEqual(["already", "changed"]);
    expect(options.traffic.filter(entry => entry.direction === "in" && entry.hex === "15")).toHaveLength(1);

    // 5: två NAK: inget skrivet, felet «nak» syns.
    const twice = await check(unit(600004, 84, { nakWrites: 2, activeMinutes: 60, clockSeconds: 3 }));
    expect(twice.sent).toEqual([]);
    expect(twice.result.clockWrite).toMatchObject({ ok: false, problem: "nak" });
    expect(twice.result.settings).toMatchObject({ ok: false, problem: "nak" });
    expect(twice.changes.map(change => change.state)).toEqual(["failed", "failed"]);

    // 6: en annan enhet läggs dit mellan utläsningen och skrivningen: ingenting skrivs.
    const other = unit(600099, 99);
    const wrong = await check(unit(600005, 85, { activeMinutes: 60 }), other);
    expect(wrong.sent).toEqual([]);
    expect(wrong.result.settings).toMatchObject({ ok: false, problem: "wrong-unit" });
    expect(other.activeMinutes).toBe(240);

    // Klockan (0xF6) skickades till varje enhet som tog emot skrivningar (1–4); serien gällde för alla.
    expect([one, again, clear, nak].every(run => run.sent[0] === 0xf6)).toBe(true);
    expect(unitOutcome(right.result)).toBe("already");
  });

  it("per enhet: «Ställ klockan efter datorn» skickar SET_TIME och läser tillbaka klockan; rätt inom 2 s", async () => {
    const fake = station(() => NOW);
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40, now: () => NOW.getTime() };
    fake.lay(unit(700001, 91, { clockSeconds: 6 }));
    const write = await configureUnit(fake.transport, 700001, { code: 91, mode: StationMode.CONTROL, activeMinutes: 240 }, {},
      { ...options, setClock: true, clockBefore: 6 });
    expect(fake.written).toEqual([0xf6]);
    expect(write).toMatchObject({ ok: true, clockWrite: { ok: true, beforeSeconds: 6, afterSeconds: 0 } });
    let state = batchReducer(emptyBatch, { type: "checked", check: await checkUnit(fake.transport, { ...options, setClock: false }) });
    state = batchReducer(state, { type: "configured", serial: 700001, write });
    expect(state.items[0]).toMatchObject({ check: { clockSeconds: 0, clockWrite: { ok: true } } });

    fake.lay(unit(700002, 92, { clockSeconds: 6, ignoreWrites: true }));
    const ignored = await configureUnit(fake.transport, 700002, { code: 92, mode: StationMode.CONTROL, activeMinutes: 240 }, {},
      { ...options, setClock: true, clockBefore: 6 });
    expect(ignored).toMatchObject({ ok: false, clockWrite: { ok: false, afterSeconds: 6 } });
  });

  it("AIR+ i serien, bara kontroller, med 0x70 som Config+: på, redan på, av, ofullständigt läge, start hoppas över (ägaren 2026-12-06)", async () => {
    const fake = station(() => NOW);
    const options = { traffic: [] as TrafficEntry[], timeoutMs: 40, now: () => NOW.getTime() };
    const run = async (laid: Unit, airPlus: boolean) => {
      fake.lay(laid);
      const before = fake.writes.length;
      const check = await checkUnit(fake.transport, { ...options, setClock: false, airPlus });
      return { check, sent: fake.writes.slice(before), changes: unitChanges(check) };
    };
    const control = unit(800001, 31, { flags70: 0x38 });
    const on = await run(control, true);
    expect(on.sent).toEqual([{ command: 0x82, data: [0x70, 0x30, 0x32, 31, 0x05] }]);
    expect(on.check.system).toMatchObject({ mode: 0x32, flags70: 0x30, modeName: "BEACON_CONTROL" });
    expect(on.changes).toEqual([{ kind: "air", on: true, state: "changed" }]);
    expect((await run(control, true)).changes).toEqual([{ kind: "air", on: true, state: "already" }]);
    const off = await run(control, false);
    expect(off.sent).toEqual([{ command: 0x82, data: [0x70, 0x38, 0x02, 31, 0x05] }]);
    expect(off.check.system).toMatchObject({ mode: 0x02, flags70: 0x38 });

    // Det ofullständiga läget från morgonens skrivning (0x70 = 0x38, 0x71 = 0x32): markeras, och AIR+ på skriver om det helt.
    const incomplete = unit(800002, 32, { mode: 0x32, flags70: 0x38 });
    fake.lay(incomplete);
    const read = await checkUnit(fake.transport, { ...options, setClock: false });
    expect(itemAttention({ kind: "unit", serial: 800002, check: read, times: 1, at: 1 })).toEqual(["air-incomplete"]);
    const fixed = await run(incomplete, true);
    expect(fixed.sent).toEqual([{ command: 0x82, data: [0x70, 0x30, 0x32, 32, 0x05] }]);
    expect(itemAttention({ kind: "unit", serial: 800002, check: fixed.check, times: 1, at: 1 })).toEqual([]);

    // Start och mål: hoppas över med en synlig rad; ingenting skrivs.
    const start = await run(unit(800003, 33, { mode: StationMode.START }), true);
    expect(start.sent).toEqual([]);
    expect(start.changes).toEqual([{ kind: "air", on: true, state: "skipped", skip: "start-finish" }]);
    expect((await run(unit(800004, 34, { mode: StationMode.CLEAR }), true)).changes[0]).toMatchObject({ state: "skipped", skip: "no-air" });
  });

  it("klockan: delar av sekunden och halva svarstiden; rätt inom 0,2 s", () => {
    // 13.49.20 och 233/256 s på enheten; frågan skickad 13.49.20,700 och svaret började 13.49.20,740 → mitt 13.49.20,720 → +0,19 s.
    const at = new Date(2026, 11, 6, 13, 49, 20, 700).getTime();
    const traffic: TrafficEntry[] = [{ at, direction: "out", hex: "ff 02 f7 00 f7 00 03" }, { at: at + 40, direction: "in", hex: "02 f7 09" }];
    const clock = { year: 2026, month: 12, day: 6, secondsOfDay: 13 * 3600 + 49 * 60 + 20, milliseconds: Math.round(0xe9 * 1000 / 256) };
    expect(clockOffsetFromTraffic(clock, traffic, at + 500)).toBeCloseTo(0.19, 2);
    expect(clockLeadMs(traffic)).toBe(20);
  });
});
