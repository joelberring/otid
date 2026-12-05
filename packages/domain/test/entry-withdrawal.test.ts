import { describe, expect, it } from "vitest";
import { effectiveEntryDeadline, withdrawalOutcome } from "../src/entry-withdrawal";

const zone = "Europe/Stockholm";

describe("effectiveEntryDeadline (ADR-0170 tillägg 2026-12-05)", () => {
  it("är en vecka före tävlingsdagen kl 23.59 i tävlingens tidszon när inget är ifyllt", () => {
    // Onsdag 9 december → onsdag 2 december 23.59 (vintertid, UTC+1).
    expect(effectiveEntryDeadline({ raceDate: "2026-12-09", timeZone: zone })).toEqual({ at: "2026-12-02T22:59:00.000Z", source: "DEFAULT" });
    expect(effectiveEntryDeadline({ raceDate: "2026-07-01", timeZone: zone })?.at).toBe("2026-06-24T21:59:00.000Z");
    expect(effectiveEntryDeadline({ raceDate: "2026-12-09", timeZone: "America/New_York" })?.at).toBe("2026-12-03T04:59:00.000Z");
  });

  it("räknar på väggklockan över sommartidens övergångar, inte 168 timmar", () => {
    // Sommartid börjar 29 mars 2026: tävling 1 april → stoppet 25 mars 23.59 vintertid.
    expect(effectiveEntryDeadline({ raceDate: "2026-04-01", timeZone: zone })?.at).toBe("2026-03-25T22:59:00.000Z");
    // Vintertid börjar 25 oktober 2026: tävling 28 oktober → stoppet 21 oktober 23.59 sommartid.
    expect(effectiveEntryDeadline({ raceDate: "2026-10-28", timeZone: zone })?.at).toBe("2026-10-21T21:59:00.000Z");
    // Över månads- och årsskifte.
    expect(effectiveEntryDeadline({ raceDate: "2027-01-03", timeZone: zone })?.at).toBe("2026-12-27T22:59:00.000Z");
  });

  it("använder det ifyllda stoppet före förvalet", () => {
    expect(effectiveEntryDeadline({ raceDate: "2026-12-09", timeZone: zone, explicit: "2026-12-06T22:59:00.000Z" }))
      .toEqual({ at: "2026-12-06T22:59:00.000Z", source: "SETTING" });
    expect(effectiveEntryDeadline({ raceDate: "2026-12-09", timeZone: zone, explicit: null })?.source).toBe("DEFAULT");
  });

  it("ger null för ett ogiltigt datum eller en ogiltig tidszon", () => {
    expect(effectiveEntryDeadline({ raceDate: "9 dec", timeZone: zone })).toBeNull();
    expect(effectiveEntryDeadline({ raceDate: "2026-12-09", timeZone: "Inte/EnZon" })).toBeNull();
  });
});

describe("withdrawalOutcome", () => {
  const deadline = "2026-12-02T22:59:00.000Z";
  const at = (iso: string) => withdrawalOutcome({ seenAt: new Date(iso), raceDate: "2026-12-09", timeZone: zone, deadline });

  it("stryker före och under stoppets minut, återbud efter, ej start från tävlingsdagen", () => {
    expect(at("2026-11-30T10:00:00Z")).toBe("STRIKE");
    expect(at("2026-12-02T22:59:59Z")).toBe("STRIKE");
    expect(at("2026-12-02T23:00:00Z")).toBe("LATE");
    expect(at("2026-12-08T22:59:59Z")).toBe("LATE");
    // 00.00 tävlingsdagen i Stockholm = 23.00 UTC dagen före.
    expect(at("2026-12-08T23:00:00Z")).toBe("DNS");
    expect(at("2026-12-10T12:00:00Z")).toBe("DNS");
  });

  it("räknar tävlingsdagen i tävlingens tidszon", () => {
    const seenAt = new Date("2026-12-09T03:00:00Z");
    expect(withdrawalOutcome({ seenAt, raceDate: "2026-12-09", timeZone: "America/New_York", deadline })).toBe("LATE");
    expect(withdrawalOutcome({ seenAt, raceDate: "2026-12-09", timeZone: zone, deadline })).toBe("DNS");
  });

  it("blir återbud utan stopp och ej start utan giltigt datum", () => {
    expect(withdrawalOutcome({ seenAt: new Date("2026-11-01T00:00:00Z"), raceDate: "2026-12-09", timeZone: zone, deadline: null })).toBe("LATE");
    expect(withdrawalOutcome({ seenAt: new Date("2026-11-01T00:00:00Z"), raceDate: "x", timeZone: zone, deadline })).toBe("DNS");
  });
});
