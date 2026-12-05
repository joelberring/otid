/**
 * Ägaren 2026-12-05: AIR+ av och på och enhetens aktiva tid (status `untested`). Den falska huvudstationen med en enhet
 * (`FakeSiUnitStation`) håller läget och den aktiva tiden; skrivningen prövas med chunkgränser, återläsning, en enhet som inte tar
 * emot ändringen och planens gränser.
 */
import { describe, expect, it } from "vitest";
import {
  airPlusOf, Command, FakeSiUnitStation, MAX_ACTIVE_MINUTES, parseStationSystem, StationMode, StationReadSession, StationWriteSession, validWritePlan,
  withAirPlus, type FakeUnit, type StationReadEvent, type StationWriteEvent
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

  it("AIR+ på och av: kontroll ↔ beacon-kontroll, start, mål; andra lägen har ingen AIR+", () => {
    expect(withAirPlus(StationMode.CONTROL, true)).toBe(0x12);
    expect(withAirPlus(StationMode.START, true)).toBe(0x13);
    expect(withAirPlus(0x14, false)).toBe(StationMode.FINISH);
    expect(withAirPlus(0x12, true)).toBe(0x12);
    for (const mode of [StationMode.CLEAR, StationMode.CHECK, StationMode.READOUT, 0x01, 0x15]) expect(withAirPlus(mode, true)).toBeUndefined();
  });

  it("skriver AIR+ och aktiv tid, bara de byte som hör dit, och läser tillbaka", () => {
    for (const chunk of [Infinity, 1, 5]) {
      const station = new FakeSiUnitStation({ now: () => NOW });
      const laid = unit({ code: 300 });
      station.lay(laid);
      const events = run<StationWriteEvent>(new StationWriteSession({ mode: 0x12, activeMinutes: 12 * 60, expectSerial: 200514 }), station, chunk);
      const done = events.at(-1);
      if (done?.type !== "station-written") throw new Error(JSON.stringify(events));
      expect(done.report).toMatchObject({ modeOk: true, activeOk: true, codeOk: true, before: { mode: 0x02, activeMinutes: 240 },
        after: { mode: 0x12, activeMinutes: 720, code: 300, modeName: "BEACON_CONTROL" } });
      // Läget med koden och 0x73 som de var (kodens höga bitar och övriga bitar kvar); den aktiva tiden som två byte från 0x7E.
      expect(station.writes).toEqual([{ command: Command.SET_SYSTEM_VALUE, data: [0x71, 0x12, 300 & 0xff, 0x40 | 0x05] },
        { command: Command.SET_SYSTEM_VALUE, data: [0x7e, 0x02, 0xd0] }]);
    }
  });

  it("en enhet som inte tar emot ändringen ger activeOk falskt; planens gränser", () => {
    const station = new FakeSiUnitStation({ now: () => NOW });
    station.lay(unit({ ignoreWrites: true }));
    const events = run<StationWriteEvent>(new StationWriteSession({ activeMinutes: 600, mode: 0x12 }), station);
    expect(events.at(-1)).toMatchObject({ type: "station-written", report: { activeOk: false, modeOk: false, after: { activeMinutes: 240 } } });
    expect(validWritePlan({ activeMinutes: 1 })).toBe(false);
    expect(validWritePlan({ activeMinutes: MAX_ACTIVE_MINUTES + 1 })).toBe(false);
    expect(validWritePlan({ activeMinutes: 2.5 })).toBe(false);
    expect(validWritePlan({ activeMinutes: 2 })).toBe(true);
    expect(validWritePlan({ mode: 0x15 as never })).toBe(false);
    expect(validWritePlan({ mode: 0x01 as never })).toBe(false);
    expect(validWritePlan({ mode: 0x14 })).toBe(true);
  });
});
