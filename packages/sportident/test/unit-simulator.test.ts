/**
 * Ägaren 2026-12-05: AIR+ av och på och enhetens aktiva tid (status `untested`). Den falska huvudstationen med en enhet
 * (`FakeSiUnitStation`) håller läget och den aktiva tiden; skrivningen prövas med chunkgränser, återläsning, en enhet som inte tar
 * emot ändringen och planens gränser.
 */
import { describe, expect, it } from "vitest";
import {
  airPlusOf, Command, FakeSiUnitStation, MAX_ACTIVE_MINUTES, parseStationSystem, StationMode, StationReadSession, StationWriteSession, validWritePlan,
  MasterModeSession, StationPollSession, type FakeUnit, type MasterModeEvent, type StationPollEvent, type StationReadEvent, type StationWriteEvent
} from "../src";

type Session = { start(): { send: readonly Uint8Array[]; events: readonly unknown[] }; receive(chunk: Uint8Array): { send: readonly Uint8Array[]; events: readonly unknown[] };
  timeout(): { send: readonly Uint8Array[]; events: readonly unknown[] }; readonly expectsResponse: boolean };

function run<E>(session: Session, station: FakeSiUnitStation, chunk = Infinity): E[] {
  const events: unknown[] = [];
  const started = session.start();
  events.push(...started.events);
  let queue = [...started.send];
  for (let guard = 0; guard < 200 && queue.length > 0; guard += 1) {
    const next: Uint8Array[] = [];
    for (const command of queue) for (const reply of station.receive(command)) {
      for (let at = 0; at < reply.length; at += Math.min(chunk, reply.length)) {
        const out = session.receive(reply.subarray(at, at + Math.min(chunk, reply.length)));
        events.push(...out.events); next.push(...out.send);
      }
    }
    if (next.length === 0 && session.expectsResponse) { const out = session.timeout(); events.push(...out.events); next.push(...out.send); }
    queue = next;
  }
  return events as E[];
}

const NOW = new Date(2026, 11, 5, 18, 30, 0);
const unit = (extra: Partial<FakeUnit> = {}): FakeUnit => ({ serialNumber: 200514, code: 31, mode: StationMode.CONTROL, activeMinutes: 240, punches: 2, ...extra });

describe("AIR+ och aktiv tid", () => {
  it("läser aktiv tid (0x7E–0x7F, minuter, högsta byten först) och AIR+ ur läget, också SIAC-specialläget", () => {
    const station = new FakeSiUnitStation({ now: () => NOW });
    for (const [mode, name, air] of [[0x12, "BEACON_CONTROL", true], [0x02, "CONTROL", false], [0x01, "SIAC_SPECIAL", null], [0x07, "CLEAR", null],
      [0x15, "BEACON_READOUT", true]] as const) {
      const system = parseStationSystem(Uint8Array.from([0x00, ...station.systemValues(unit({ mode, activeMinutes: 5700 }))]))!;
      expect(system).toMatchObject({ modeName: name, activeMinutes: 5700 });
      expect(airPlusOf(system.mode)).toBe(air);
    }
    station.lay(unit({ activeMinutes: 12 * 60 + 5 }));
    const events = run<StationReadEvent>(new StationReadSession({ remote: true }), station, 7);
    expect(events.at(-1)).toMatchObject({ type: "station-read", report: { system: { activeMinutes: 725, mode: StationMode.CONTROL } } });
  });

  it("skriver aktiv tid, bara de två byte som hör dit, och läser tillbaka; AIR+ skrivs inte (ägaren 2026-12-06)", () => {
    for (const chunk of [Infinity, 1, 5]) {
      const station = new FakeSiUnitStation({ now: () => NOW });
      station.lay(unit({ code: 300 }));
      const events = run<StationWriteEvent>(new StationWriteSession({ activeMinutes: 12 * 60, expectSerial: 200514 }), station, chunk);
      const done = events.at(-1);
      if (done?.type !== "station-written") throw new Error(JSON.stringify(events));
      expect(done.report).toMatchObject({ activeOk: true, codeOk: true, modeOk: true, before: { activeMinutes: 240 }, after: { activeMinutes: 720, code: 300 } });
      expect(station.writes).toEqual([{ command: Command.SET_SYSTEM_VALUE, data: [0x7e, 0x02, 0xd0] }]);
    }
    const station = new FakeSiUnitStation({ now: () => NOW });
    station.lay(unit());
    expect(run<StationWriteEvent>(new StationWriteSession({ mode: 0x12 as never }), station)).toEqual([{ type: "write-failed", reason: "invalid-plan" }]);
    expect(station.writes).toEqual([]);
  });

  it("en enhet som inte tar emot ändringen ger activeOk falskt; planens gränser", () => {
    const station = new FakeSiUnitStation({ now: () => NOW });
    station.lay(unit({ ignoreWrites: true }));
    const events = run<StationWriteEvent>(new StationWriteSession({ activeMinutes: 600, mode: StationMode.START }), station);
    expect(events.at(-1)).toMatchObject({ type: "station-written", report: { activeOk: false, modeOk: false, after: { activeMinutes: 240 } } });
    expect(validWritePlan({ activeMinutes: 1 })).toBe(false);
    expect(validWritePlan({ activeMinutes: MAX_ACTIVE_MINUTES + 1 })).toBe(false);
    expect(validWritePlan({ activeMinutes: 2.5 })).toBe(false);
    expect(validWritePlan({ activeMinutes: 2 })).toBe(true);
    expect(validWritePlan({ mode: 0x15 as never })).toBe(false);
    expect(validWritePlan({ mode: 0x01 as never })).toBe(false);
    expect(validWritePlan({ mode: 0x14 as never })).toBe(false);
    expect(validWritePlan({ mode: StationMode.FINISH })).toBe(true);
  });

  it("en NAK på klockan och på koden ger ett nytt försök; två NAK ger felet «nak» (ägaren 2026-12-06)", () => {
    for (const chunk of [Infinity, 3]) {
      const station = new FakeSiUnitStation({ now: () => NOW });
      const laid = unit({ nakWrites: 1, modelId: 0x819e });
      station.lay(laid);
      const time = { clock: { year: 2026, month: 12, day: 5, secondsOfDay: 18 * 3600 + 30 * 60, milliseconds: 0 }, dayOfWeek: 6 };
      const events = run<StationWriteEvent>(new StationWriteSession({ time, code: 45, expectSerial: 200514 }), station, chunk);
      expect(events.at(-1)).toMatchObject({ type: "station-written", report: { codeOk: true, after: { code: 45, model: "BSF9", batteryCapacityMah: 14062 * 256 / 3600 } } });
      // NAK på SET_TIME (inte sparad), sedan SET_TIME och koden.
      expect(station.writes.map(write => write.command)).toEqual([Command.SET_TIME, Command.SET_SYSTEM_VALUE]);
      laid.nakWrites = 2;
      const failed = run<StationWriteEvent>(new StationWriteSession({ code: 46 }), station, chunk);
      expect(failed).toEqual([expect.objectContaining({ type: "write-failed", reason: "nak" })]);
      expect(laid.code).toBe(45);
    }
  });

  it("frågan efter serienumret (fyra byte från 0x00): svar när en enhet ligger där, NAK när ingen ligger där (ägaren 2026-12-06)", () => {
    const station = new FakeSiUnitStation({ now: () => NOW, absent: "nak" });
    expect(run<StationPollEvent>(new StationPollSession(), station, 2)).toEqual([{ type: "absent", reason: "nak" }]);
    station.lay(unit({ serialNumber: 577769 }));
    expect(run<StationPollEvent>(new StationPollSession(), station, 2)).toEqual([{ type: "present", serialNumber: 577769 }]);
    station.lay(undefined);
    expect(run<MasterModeEvent>(new MasterModeSession(true), station)).toEqual([{ type: "master-mode", ok: true }]);
    const silent = new FakeSiUnitStation({ now: () => NOW });
    expect(run<StationPollEvent>(new StationPollSession(), silent)).toEqual([{ type: "absent", reason: "timeout" }]);
  });
});
