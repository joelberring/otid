/**
 * Ägaren 2026-12-06: första provet med en riktig enhet (serie 577769, modell 0x819E, programversion 656) mot en huvudstation i
 * fjärrläge. Ramarna nedan är kopierade ur ägarens två råloggar: bara GET_SYSTEM_VALUE (0x83), SET_SYSTEM_VALUE (0x82), GET_TIME
 * (0xF7), SET_MASTER_SLAVE (0xF0) och en ensam NAK. Backupminnets svar (0x81) har bricknummer på riktiga löpare och finns inte här.
 *
 * Det loggarna visar: skrivet läge 0x12 (AIR+ kontroll) lästes tillbaka som 0x32 (med 0x70 = 0x38 kvar); en skrivning av 0x02 fick en
 * ensam NAK och gick fram nästa gång; backuppekaren 0x8A0 motsvarar de 244 poster som lästes. Config+ samma dag: 1 000 mAh och 66,2 %
 * kvar, aktiv tid 04:00:00. Den tredje loggen: Config+ ställde «BC CN – Beacon Control» som 0x71 = 0x32 och 0x70 = 0x30, och en
 * beröringsfri stämpling med SIAC fungerade; backupminnet var då tömt (pekaren 0x100) och «senast ändrad» 13.41.18.
 */
import { describe, expect, it } from "vitest";
import {
  airPlusOf, backupRecordCount, Command, FrameDecoder, NAK_RETRY_MS, parseStationSystem, StationReadSession, stationModeName,
  airPlusIncomplete, encodeCommand, encodeStationFrame, StationWriteSession, validWritePlan, type StationReadEvent, type StationWriteEvent
} from "../src";

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map(pair => parseInt(pair, 16)));

const REMOTE = ["ff02f00153730a03", "02f003001a53134b03"] as const;
const DIRECT = ["ff02f0014d6d0a03", "02f003001a4d0d4b03"] as const;
const GET_SYSTEM = "ff0283020080bf1703";
const GET_TIME = "ff02f700f70003";
/** Systemdata med läget 0x02 (kontroll) före skrivningen. */
const SYSTEM_CONTROL = "028383001f000008d0e9ff363536170c0b819e80302e4b084efa28170c0b0036ee8000001804ff08a00000000000000000004d70ffffff0e90c100127b09"
  + "00000000ff00ffd90024fcd6ffff1999051e7ff899840501acec6d50ffffffff000000aeffffff00303030357d20380000000000ffffffff38021f37011a0817013bdd00384200f011eb03";
/** Samma enhet efter SET_SYSTEM_VALUE 0x71 = 0x12 (gamla O-Tid): läget läses som 0x32. */
const SYSTEM_AFTER_12 = "028383001f000008d0e9ff363536170c0b819e80302e4b084efa28170c0b0036ee8000001804ff08a00000000000000000004d70ffffff0e90c100127b0a"
  + "00000000ff00ffd90024fcd6ffff1999051e7ff899840501acec6d50ffffffff000000aeffffff00303030357d20380000000000ffffffff38321f37011a0817013bdd00384200f0eb5303";
/** Config+ «BC CN – Beacon Control» (tredje loggen): 0x70 = 0x30, 0x71 = 0x32, backupminnet tomt, senast ändrad 2026-12-06 13.41.18. */
const SYSTEM_CONFIG_BEACON = "028383001f000008d0e9ff363536170c0b819e80302e4b084efa28170c0b0036ee8000001804ff01000000000000000000004d70ffffff0000c100129b9f"
  + "00000000ff00ffd90024fffeffff1999051e7ff899840501af146d50ffffffff000005ccffffff00303030357d20380000000000ffffffff30321f37011a0c060117be00384200f01ca303";
/** Läget 0x32 före skrivningen av 0x02 (den som fick NAK). */
const SYSTEM_BEACON = "028383001f000008d0e9ff363536170c0b819e80302e4b084efa28170c0b0036ee8000001804ff08a00000000000000000004d70ffffff0f90c1001286b6"
  + "00000000ff00ffd90024fcd6ffff1999051e7ff89984050199846d50ffffffff00000023ffffff00303030357d20380000000000ffffffff38321f37011a0817013bdd00384200f06a0603";
/** Efter att 0x02 gick fram. */
const SYSTEM_AFTER_02 = "028383001f000008d0e9ff363536170c0b819e80302e4b084efa28170c0b0036ee8000001804ff08a00000000000000000004d70ffffff0f90c10012875a"
  + "00000000ff00ffd90024fcd6ffff1999051e7ff89984050199846d50ffffffff00000023ffffff00303030357d20380000000000ffffffff38021f37011a0817013bdd00384200f0e41703";
const WRITE_02 = "ff02820471021f3767e603";
/** Fjärde loggen: Config+ «CN – Control» igen: 0x70 = 0x38, 0x71 = 0x02 (efter en ensam NAK på första läsningen). */
const SYSTEM_CONFIG_CONTROL = "028383001f000008d0e9ff363536170c0b819e80302e4b084efa28170c0b0036ee8000001804ff01000000000000000000004d70ffffff0110c10012a460"
  + "00000000ff00ffd90024fffeffff1999051e7ff89984050199846d50ffffffff00000040ffffff00303030357d20380000000000ffffffff38021f37011a0c060119a400384200f0b34403";
const TIME_4 = "02f709001f1a0c060119c0e9f05903";
const WRITE_ACK = "028203001f71d94103";
const TIME_2 = "02f709001f1a0c060113b1caee7f03";

type Output = { send: readonly Uint8Array[]; events: readonly unknown[]; delayMs?: number | undefined };
type Session = { start(): Output; receive(chunk: Uint8Array): Output; timeout(): Output; readonly expectsResponse: boolean };

/** Kör sessionen mot inspelningen: varje kommando ska vara byte för byte det inspelade; svaret matas i bitar om `chunk` byte. */
function replay(session: Session, script: readonly (readonly [string, string])[], chunk: number) {
  const events: unknown[] = [];
  const delays: number[] = [];
  let out = session.start();
  for (const [command, response] of script) {
    events.push(...out.events);
    if (out.delayMs) delays.push(out.delayMs);
    expect(out.send.map(sent => Buffer.from(sent).toString("hex"))).toEqual([command]);
    const reply = bytes(response);
    const sends: Uint8Array[] = [];
    const nextEvents: unknown[] = [];
    let delay: number | undefined;
    for (let at = 0; at < reply.length; at += chunk) {
      const part = session.receive(reply.subarray(at, at + chunk));
      sends.push(...part.send); nextEvents.push(...part.events);
      if (part.delayMs) delay = part.delayMs;
    }
    out = { send: sends, events: nextEvents, delayMs: delay };
  }
  events.push(...out.events);
  expect(out.send).toEqual([]);
  expect(session.expectsResponse).toBe(false);
  return { events, delays };
}

describe("riktig enhet 577769 (programversion 656), 2026-12-06", () => {
  it("systemdata: serienummer, modellen BSF9 (0x819E), programversion, kod, läge, aktiv tid, batteri och backupens antal ur pekaren", () => {
    const frame = [...new FrameDecoder().push(bytes(SYSTEM_CONTROL))].find(event => event.kind === "frame");
    if (frame?.kind !== "frame") throw new Error("ingen ram");
    expect(frame.frame.command).toBe(Command.GET_SYSTEM_VALUE);
    const system = parseStationSystem(frame.frame.data)!;
    expect(system).toMatchObject({ serialNumber: 577769, modelId: 0x819e, model: "BSF9", firmware: "656", code: 31, mode: 0x02, modeName: "CONTROL",
      activeMinutes: 240, batteryDate: "2023-12-11", batteryCapacityRaw: 0x36ee, batteryStateHex: "00127b09", batteryUsedRaw: 0x00127b09,
      memoryKb: 128, memoryOverflow: false, backupPointer: 0x8a0, flags73: 0x37 });
    expect(backupRecordCount(system)).toBe(244);
    expect(system.batteryCapacityMah).toBeCloseTo(999.96, 2);
  });

  it("batteriet: räknaren 0x34–0x37 i mAs mot kapaciteten ger 66,3 % kvar (Config+ visade 66,2 %)", () => {
    const frame = [...new FrameDecoder().push(bytes(SYSTEM_AFTER_02))].find(event => event.kind === "frame");
    if (frame?.kind !== "frame") throw new Error("ingen ram");
    const system = parseStationSystem(frame.frame.data)!;
    expect(system.batteryUsedRaw).toBe(1_214_298);
    expect(system.batteryRemaining).toBeCloseTo(0.6627, 4);
  });

  it("0x32 är AIR+ kontroll (Config+ «BC CN», SIAC-stämpling provad); beacon-lägena läses men skrivs inte", () => {
    const parse = (hex: string) => {
      const frame = [...new FrameDecoder().push(bytes(hex))].find(event => event.kind === "frame");
      if (frame?.kind !== "frame") throw new Error("ingen ram");
      return parseStationSystem(frame.frame.data)!;
    };
    const config = parse(SYSTEM_CONFIG_BEACON);
    expect(config).toMatchObject({ mode: 0x32, modeName: "BEACON_CONTROL", flags70: 0x30, lastModified: "2026-12-06 13:41:18", backupPointer: 0x100 });
    expect(backupRecordCount(config)).toBe(0);
    // O-Tids gamla skrivning av 0x12: samma läge, men 0x70 kvar som 0x38 (inte provat för beröringsfri stämpling).
    expect(parse(SYSTEM_AFTER_12)).toMatchObject({ mode: 0x32, flags70: 0x38 });
    expect([0x32, 0x33, 0x34, 0x12, 0x15].map(airPlusOf)).toEqual([true, true, true, true, true]);
    expect([0x32, 0x33, 0x34].map(stationModeName)).toEqual(["BEACON_CONTROL", "BEACON_START", "BEACON_FINISH"]);
    expect(stationModeName(0x35)).toBeNull();
    // Bara AIR+ kontroll (0x32) skrivs; start och mål (0x33, 0x34) och de äldre beacon-lägena inte.
    for (const mode of [0x12, 0x13, 0x14, 0x33, 0x34]) expect(validWritePlan({ mode: mode as never })).toBe(false);
    expect(validWritePlan({ mode: 0x32 })).toBe(true);
    expect(airPlusIncomplete(config)).toBe(false);
    expect(airPlusIncomplete(parse(SYSTEM_AFTER_12))).toBe(true);
    expect(parse(SYSTEM_CONFIG_CONTROL)).toMatchObject({ mode: 0x02, flags70: 0x38 });
  });

  it("utläsning utan backupminnet: samma kommandon som inspelningen utom 0x81, antalet ur pekaren", () => {
    for (const chunk of [1, 5, 1000]) {
      const { events } = replay(new StationReadSession({ remote: true, backup: false }),
        [REMOTE, [GET_SYSTEM, SYSTEM_BEACON], [GET_TIME, TIME_2], DIRECT], chunk);
      const read = (events as StationReadEvent[]).find(event => event.type === "station-read");
      if (read?.type !== "station-read") throw new Error(JSON.stringify(events));
      expect(read.report).toMatchObject({ punches: [], backupCount: 244, system: { mode: 0x32 } });
      // 0x13B1 sekunder efter middag: 13.24.01.
      expect(read.report.clock).toMatchObject({ year: 2026, month: 12, day: 6, secondsOfDay: 12 * 3600 + 0x13b1 });
    }
  });

  it("tillbaka till kontroll från 0x32: en ensam NAK ger ett nytt försök med samma kommando efter en stund, som går fram", () => {
    // Loggen: «82 04 71 02 1f 37» fick 0x15 och gick fram nästa gång. Nu skrivs samma läge från 0x70 (bit 0x08 satt).
    const plan = { mode: 0x02 as const, expectSerial: 577769 };
    const write = Buffer.from(encodeCommand(Command.SET_SYSTEM_VALUE, [0x70, 0x38, 0x02, 0x1f, 0x37])).toString("hex");
    const ack = Buffer.from(encodeStationFrame(Command.SET_SYSTEM_VALUE, 31, [0x70])).toString("hex");
    const { events, delays } = replay(new StationWriteSession(plan),
      [REMOTE, [GET_SYSTEM, SYSTEM_BEACON], [write, "15"], [write, ack], [GET_SYSTEM, SYSTEM_AFTER_02], [GET_TIME, TIME_2], DIRECT], 3);
    expect(delays).toEqual([NAK_RETRY_MS]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "station-written", report: { modeOk: true, before: { mode: 0x32 }, after: { mode: 0x02 } } });
  });

  it("två NAK i rad: felet «nak» och huvudstationen tillbaka i direktläge", () => {
    const { events } = replay(new StationWriteSession({ code: 31, expectSerial: 577769 }),
      [REMOTE, [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [WRITE_02, "15"], [WRITE_02, "15"], DIRECT], 1000);
    expect(events as StationWriteEvent[]).toEqual([expect.objectContaining({ type: "write-failed", reason: "nak" })]);
  });

  describe("AIR+ kontroll som Config+ (0x70 och 0x71 i en skrivning)", () => {
    const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
    const ack70 = hex(encodeStationFrame(Command.SET_SYSTEM_VALUE, 31, [0x70]));
    const write70 = (flags70: number, mode: number) => hex(encodeCommand(Command.SET_SYSTEM_VALUE, [0x70, flags70, mode, 0x1f, 0x37]));
    const written = (events: unknown[]) => (events as StationWriteEvent[]).find(event => event.type === "station-written");

    it("på: kontroll (0x38/0x02) → 0x70 = 0x30, 0x71 = 0x32; tillbakaläst som Config+ skrev det", () => {
      const { events } = replay(new StationWriteSession({ mode: 0x32, expectSerial: 577769 }),
        [REMOTE, [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [write70(0x30, 0x32), ack70], [GET_SYSTEM, SYSTEM_CONFIG_BEACON], [GET_TIME, TIME_4], DIRECT], 5);
      expect(written(events)).toMatchObject({ report: { modeOk: true, after: { mode: 0x32, flags70: 0x30 } } });
    });

    it("av: AIR+ kontroll (0x30/0x32) → 0x70 = 0x38, 0x71 = 0x02", () => {
      const { events } = replay(new StationWriteSession({ mode: 0x02, expectSerial: 577769 }),
        [REMOTE, [GET_SYSTEM, SYSTEM_CONFIG_BEACON], [write70(0x38, 0x02), ack70], [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [GET_TIME, TIME_4], DIRECT], 5);
      expect(written(events)).toMatchObject({ report: { modeOk: true, after: { mode: 0x02, flags70: 0x38 } } });
    });

    it("från det ofullständiga läget (0x38/0x32): på ger 0x30/0x32, av ger 0x38/0x02; en återläsning med bit 0x08 kvar räknas som fel", () => {
      const on = replay(new StationWriteSession({ mode: 0x32 }),
        [REMOTE, [GET_SYSTEM, SYSTEM_AFTER_12], [write70(0x30, 0x32), ack70], [GET_SYSTEM, SYSTEM_AFTER_12], [GET_TIME, TIME_2], DIRECT], 1000);
      expect(written(on.events)).toMatchObject({ report: { modeOk: false } });
      const off = replay(new StationWriteSession({ mode: 0x02 }),
        [REMOTE, [GET_SYSTEM, SYSTEM_AFTER_12], [write70(0x38, 0x02), ack70], [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [GET_TIME, TIME_4], DIRECT], 1000);
      expect(written(off.events)).toMatchObject({ report: { modeOk: true } });
    });

    it("kod i ett vanligt läge skrivs som förut från 0x71 (Läs ut enheter oförändrad)", () => {
      const session = new StationWriteSession({ code: 31 });
      const { events } = replay(session, [REMOTE, [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [WRITE_02, WRITE_ACK], [GET_SYSTEM, SYSTEM_CONFIG_CONTROL],
        [GET_TIME, TIME_4], DIRECT], 1000);
      expect(written(events)).toMatchObject({ report: { codeOk: true, modeOk: true } });
    });
  });

  it("läsningen: en ensam NAK på GET_SYSTEM_VALUE ger ett nytt försök (fjärde loggen)", () => {
    const { events, delays } = replay(new StationReadSession({ remote: true, backup: false }),
      [REMOTE, [GET_SYSTEM, "15"], [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [GET_TIME, TIME_4], DIRECT], 3);
    expect(delays).toEqual([NAK_RETRY_MS]);
    expect((events as StationReadEvent[]).at(-1)).toMatchObject({ type: "station-read", report: { system: { mode: 0x02 } } });
  });

  it("klockan med delar av sekunden: «1a 0c 06 01 19 c0 e9» = 2026-12-06 kl. 13.49.20 och 233/256 s", () => {
    const { events } = replay(new StationReadSession({ remote: true, backup: false }), [REMOTE, [GET_SYSTEM, SYSTEM_CONFIG_CONTROL], [GET_TIME, TIME_4], DIRECT], 1000);
    const read = (events as StationReadEvent[]).at(-1);
    expect(read).toMatchObject({ type: "station-read", report: { clock: { year: 2026, month: 12, day: 6, secondsOfDay: 12 * 3600 + 0x19c0,
      milliseconds: Math.round(0xe9 * 1000 / 256) } } });
  });
});
