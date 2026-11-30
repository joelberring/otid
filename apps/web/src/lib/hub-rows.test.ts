import { describe, expect, it } from "vitest";
import type { MapProjectSummary } from "@o-tid/contracts";
import { byMonth, continueTarget, matchesRow, pastRows, recentProjects, todayRows, upcomingRows, type MyEvent, type MyRace } from "./hub-rows";

const race = (raceId: string, raceDate: string, extra: Partial<MyRace> = {}): MyRace => ({ raceId, raceName: "", raceDate, raceType: "TRAINING", ...extra });
const event = (eventId: string, races: MyRace[], extra: Partial<MyEvent> = {}): MyEvent =>
  ({ eventId, eventName: eventId, role: "OWNER", startsOn: races[0]!.raceDate, timeZone: "Europe/Stockholm", races, ...extra });
const project = (projectId: string, lastActiveAt: string, status: "OPEN" | "CLOSED" = "OPEN") =>
  ({ projectId, name: projectId, status, lastActiveAt }) as MapProjectSummary;
// 2026-11-28 kl. 12 i Stockholm.
const now = new Date("2026-11-28T11:00:00Z");

describe("Mitt O-Tid i rader (steg F4)", () => {
  const events = [
    event("kvall", [race("r-kvall", "2026-11-28", { firstStartTime: "18:00", organiser: "OK Älvsjö-Örby" })]),
    event("morgon", [race("r-morgon", "2026-11-28", { firstStartTime: "09:30" })]),
    event("dec", [race("r-dec", "2026-12-09", { mapName: "Högdalen.omap" })]),
    event("maj", [race("r-maj", "2027-05-24")]),
    event("nov", [race("r-nov", "2026-11-21")]),
    event("okt", [race("r-okt", "2026-10-24", { organiser: "Centrum OK" })])
  ];

  it("i dag: bara dagens lopp, tidigast start först, högst tre", () => {
    expect(todayRows(events, now).map(row => row.race.raceId)).toEqual(["r-morgon", "r-kvall"]);
    expect(todayRows([], now)).toEqual([]);
    expect(todayRows(events, new Date("2026-11-29T11:00:00Z"))).toEqual([]);
  });

  it("kommande från i dag och framåt utan dem som står i i dag-raden; genomförda senaste först, per månad", () => {
    const today = todayRows(events, now);
    expect(upcomingRows(events, now, today).map(row => row.race.raceId)).toEqual(["r-dec", "r-maj"]);
    expect(upcomingRows(events, now).map(row => row.race.raceId)).toEqual(["r-morgon", "r-kvall", "r-dec", "r-maj"]);
    expect(upcomingRows(events, now, [], 1)).toHaveLength(1);
    const past = pastRows(events, now);
    expect(past.map(row => row.race.raceId)).toEqual(["r-nov", "r-okt"]);
    expect(byMonth(past).map(group => group.month)).toEqual(["2026-11", "2026-10"]);
  });

  it("sökningen gäller namnet, klubben och kartan", () => {
    const rows = upcomingRows(events, now);
    expect(rows.filter(row => matchesRow(row, "högdalen")).map(row => row.race.raceId)).toEqual(["r-dec"]);
    expect(pastRows(events, now).filter(row => matchesRow(row, "centrum")).map(row => row.race.raceId)).toEqual(["r-okt"]);
    expect(rows.filter(row => matchesRow(row, "  ")).length).toBe(rows.length);
  });

  it("Fortsätt där du var: senast öppnat, annars närmast kommande, annars senast skapat; ett nyare kartprojekt går före", () => {
    const opened = [...events.slice(2), event("oppnad", [race("r-oppnad", "2026-11-01", { lastOpenedAt: "2026-11-27T20:00:00Z" })])];
    const target = continueTarget(opened, [project("p", "2026-11-20T10:00:00Z")], now);
    expect(target?.kind === "race" && target.row.race.raceId).toBe("r-oppnad");
    expect(continueTarget(opened, [project("p", "2026-11-28T08:00:00Z")], now)).toMatchObject({ kind: "map" });
    expect(continueTarget(opened, [project("p", "2026-11-28T08:00:00Z", "CLOSED")], now)).toMatchObject({ kind: "race" });
    const nearest = continueTarget(events, [], now);
    expect(nearest?.kind === "race" && nearest.row.race.raceId).toBe("r-morgon");
    const past = [event("a", [race("r-a", "2026-01-01")], { createdAt: "2026-01-01T10:00:00Z" }),
      event("b", [race("r-b", "2025-06-01")], { createdAt: "2026-02-01T10:00:00Z" })];
    const created = continueTarget(past, [], now);
    expect(created?.kind === "race" && created.row.race.raceId).toBe("r-b");
    expect(continueTarget([], [], now)).toBeUndefined();
    expect(continueTarget([], [project("p", "2026-11-01T08:00:00Z")], now)).toMatchObject({ kind: "map" });
  });

  it("senaste kartorna: öppna före avslutade, senast använda först, högst fyra", () => {
    const list = [project("a", "2026-11-01T00:00:00Z"), project("b", "2026-11-20T00:00:00Z", "CLOSED"), project("c", "2026-11-10T00:00:00Z"),
      project("d", "2026-10-01T00:00:00Z"), project("e", "2026-09-01T00:00:00Z")];
    expect(recentProjects(list).map(item => item.projectId)).toEqual(["c", "a", "d", "e"]);
    // Kartor (hela listan) har samma ordning, med de avslutade sist.
    expect(recentProjects(list, Infinity).map(item => item.projectId)).toEqual(["c", "a", "d", "e", "b"]);
  });

  it("Banor: kommande närmast först (också nästa år), tidigare senaste först (också förra året)", () => {
    const years = [event("maj-27", [race("r-maj-27", "2027-05-24")]), event("dec", [race("r-dec", "2026-12-09")]),
      event("dec-24", [race("r-dec-24", "2026-12-24")]), event("maj-26", [race("r-maj-26", "2026-05-24")]),
      event("nov", [race("r-nov-24", "2026-11-24")]), event("nov-25", [race("r-nov-25", "2025-11-21")]),
      event("nov-21", [race("r-nov-21", "2026-11-21")])];
    expect(upcomingRows(years, now).map(row => row.race.raceId)).toEqual(["r-dec", "r-dec-24", "r-maj-27"]);
    expect(pastRows(years, now).map(row => row.race.raceId)).toEqual(["r-nov-24", "r-nov-21", "r-maj-26", "r-nov-25"]);
  });
});
