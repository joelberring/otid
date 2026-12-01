import { describe, expect, it } from "vitest";
import { GEO_RACE_BLOCK_DEFAULTS, geoRaceBlockAt, geoRaceWindow, type GeoRaceBlockRace } from "../src/geo-race-block";

/** Nattävlingen 9 december: första start 18:00 i Stockholm (17:00 UTC), lottade starter till 19:10. */
const night: GeoRaceBlockRace = { raceDate: "2026-12-09", timeZone: "Europe/Stockholm", firstStartTime: "18:00",
  starts: ["2026-12-09T17:00:00Z", "2026-12-09T17:35:00Z", "2026-12-09T18:10:00Z"], entries: 140, demo: false };
const at = (iso: string) => new Date(iso);

describe("tävlingsspärren för laserkörningarna (ADR-0219 tillägg 2026-12-01)", () => {
  it("60 min före första start till 2,5 h efter sista planerade start", () => {
    expect(geoRaceWindow(night)).toEqual({ fromMs: Date.parse("2026-12-09T16:00:00Z"), untilMs: Date.parse("2026-12-09T20:40:00Z"),
      timeZone: "Europe/Stockholm" });
  });

  it("före, i och efter fönstret", () => {
    expect(geoRaceBlockAt([night], at("2026-12-09T15:59:59Z"))).toBeUndefined();
    expect(geoRaceBlockAt([night], at("2026-12-09T16:00:00Z"))?.untilMs).toBe(Date.parse("2026-12-09T20:40:00Z"));
    expect(geoRaceBlockAt([night], at("2026-12-09T20:39:59Z"))).toBeDefined();
    expect(geoRaceBlockAt([night], at("2026-12-09T20:40:00Z"))).toBeUndefined();
  });

  it("masstart: bara första start ger första start + 2,5 h", () => {
    const mass = { ...night, starts: [], firstStartTime: null, entries: 60 } satisfies GeoRaceBlockRace;
    expect(geoRaceWindow({ ...mass, starts: ["2026-12-09T17:00:00Z"] })?.untilMs).toBe(Date.parse("2026-12-09T19:30:00Z"));
    expect(geoRaceWindow({ ...mass, firstStartTime: "18:00" })?.untilMs).toBe(Date.parse("2026-12-09T19:30:00Z"));
  });

  it("utan starttider inget fönster", () => {
    expect(geoRaceWindow({ ...night, starts: [], firstStartTime: null })).toBeUndefined();
    expect(geoRaceWindow({ ...night, starts: ["inte ett datum"], firstStartTime: "25:99" })).toBeUndefined();
  });

  it("en liten träning och gästdemon räknas inte", () => {
    expect(geoRaceWindow({ ...night, entries: 19 })).toBeUndefined();
    expect(geoRaceWindow({ ...night, entries: 20 })).toBeDefined();
    expect(geoRaceWindow({ ...night, demo: true })).toBeUndefined();
    expect(geoRaceWindow({ ...night, entries: 5 }, { ...GEO_RACE_BLOCK_DEFAULTS, minEntries: 5 })).toBeDefined();
  });

  it("överlappande tävlingar: den som slutar sist gäller, också i en kedja", () => {
    const later: GeoRaceBlockRace = { ...night, firstStartTime: null, starts: ["2026-12-09T20:00:00Z"] }; // 19:00–22:30 UTC
    const separate: GeoRaceBlockRace = { ...night, firstStartTime: null, starts: ["2026-12-10T08:00:00Z"] };
    expect(geoRaceBlockAt([later, night, separate], at("2026-12-09T16:30:00Z"))?.untilMs).toBe(Date.parse("2026-12-09T22:30:00Z"));
    expect(geoRaceBlockAt([night, later], at("2026-12-09T21:00:00Z"))?.untilMs).toBe(Date.parse("2026-12-09T22:30:00Z"));
    expect(geoRaceBlockAt([night, later, separate], at("2026-12-09T23:00:00Z"))).toBeUndefined();
  });

  it("räknar i ögonblick: tävlingens tidszon avgör första start, inte serverns", () => {
    const newYork: GeoRaceBlockRace = { ...night, timeZone: "America/New_York", starts: [] };
    // 18:00 i New York 9 december = 23:00 UTC.
    expect(geoRaceWindow(newYork)).toMatchObject({ fromMs: Date.parse("2026-12-09T22:00:00Z"), untilMs: Date.parse("2026-12-10T01:30:00Z"),
      timeZone: "America/New_York" });
    expect(geoRaceWindow({ ...night, starts: night.starts.map(start => new Date(start as string)) })).toEqual(geoRaceWindow(night));
    expect(geoRaceBlockAt([newYork], at("2026-12-10T01:00:00Z"))).toBeDefined();
    expect(geoRaceBlockAt([newYork], at("2026-12-09T17:30:00Z"))).toBeUndefined();
  });
});
