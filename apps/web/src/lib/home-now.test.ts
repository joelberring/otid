import { describe, expect, it } from "vitest";
import type { PublicRaceListItem } from "@o-tid/application";
import { homeNow, stockholmClock } from "./home-now";

const race = (name: string, firstStartTime: string | null = null, raceDate = "2026-11-29"): PublicRaceListItem => ({ raceId: name, shortCode: name,
  eventName: name, raceName: "", raceDate, raceType: "TRAINING", startListPublished: false, organiserName: null, firstStartTime });

describe("förstasidans andra block (steg F9)", () => {
  it("pågår nu: lopp som har börjat, och nästa senare i dag (i kväll från 17.00)", () => {
    const now = homeNow({ ongoing: [race("A", "10:00"), race("B"), race("Kväll", "18:00"), race("Sent", "19:30")], upcoming: [], recent: [] }, "12:15");
    expect(now).toMatchObject({ kind: "now", races: [{ eventName: "A" }, { eventName: "B" }], later: { eventName: "Kväll" }, evening: true, more: 1 });
    expect(homeNow({ ongoing: [race("A", "10:00"), race("Lunch", "13:00")], upcoming: [], recent: [] }, "12:15"))
      .toMatchObject({ kind: "now", later: { eventName: "Lunch" }, evening: false, more: 0 });
  });
  it("högst tre i blocket; resten räknas", () => {
    const now = homeNow({ ongoing: ["A", "B", "C", "D", "E"].map(name => race(name)), upcoming: [], recent: [] }, "12:00");
    expect(now.kind === "now" && [now.races.length, now.more, now.later]).toEqual([3, 2, undefined]);
  });
  it("i dag men inget har börjat: «I dag» med loppen i startordning", () => {
    expect(homeNow({ ongoing: [race("Sen", "19:00"), race("Tidig", "18:00")], upcoming: [race("X", null, "2026-12-01")], recent: [] }, "09:00"))
      .toMatchObject({ kind: "today", races: [{ eventName: "Tidig" }, { eventName: "Sen" }], more: 0 });
  });
  it("inget pågår eller går i dag: «Nästa» (två) och «Senaste resultat»", () => {
    const now = homeNow({ ongoing: [], upcoming: [race("U1", null, "2026-12-01"), race("U2", null, "2026-12-05"), race("U3", null, "2026-12-09")],
      recent: [race("R1", null, "2026-11-28"), race("R2", null, "2026-11-20")] }, "12:00");
    expect(now).toMatchObject({ kind: "next", upcoming: [{ eventName: "U1" }, { eventName: "U2" }], latest: { eventName: "R1" } });
    expect(homeNow({ ongoing: [], upcoming: [], recent: [race("R1", null, "2026-11-28")] }, "12:00"))
      .toMatchObject({ kind: "next", upcoming: [], latest: { eventName: "R1" } });
  });
  it("inga publika lopp alls: inget block", () => {
    expect(homeNow({ ongoing: [], upcoming: [], recent: [] }, "12:00")).toEqual({ kind: "none" });
  });
  it("klockan i Stockholm (vintertid och sommartid)", () => {
    expect(stockholmClock(new Date("2026-11-29T17:05:00Z"))).toBe("18:05");
    expect(stockholmClock(new Date("2026-06-29T17:05:00Z"))).toBe("19:05");
  });
});
