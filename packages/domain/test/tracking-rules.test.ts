import { describe, expect, it } from "vitest";
import { TRACKING_RULES, trackingAllowed, trackingStopAt, trimToTrackingWindow, withinTrackingWindow } from "../src/tracking-rules";

const start = Date.UTC(2026, 11, 1, 17, 0);
const minute = 60_000;

describe("spårningens gränser (ägaren 2026-12-01)", () => {
  it("maxtiden är 2,5 timmar och spåret sparas 7 dagar", () => {
    expect(TRACKING_RULES.maxMs).toBe(150 * minute);
    expect(TRACKING_RULES.trackRetentionDays).toBe(7);
    expect(trackingStopAt(start)).toBe(start + 150 * minute);
  });

  it("punkter räknas från starten till strax före maxtiden", () => {
    expect(withinTrackingWindow(start, start)).toBe(true);
    expect(withinTrackingWindow(start, start + 149 * minute)).toBe(true);
    expect(withinTrackingWindow(start, start + 150 * minute)).toBe(false);
    expect(withinTrackingWindow(start, start - 1)).toBe(false);
    expect(withinTrackingWindow(start, Number.NaN)).toBe(false);
  });

  it("spårningen stoppas vid maxtiden och när arrangemanget är avslutat", () => {
    expect(trackingAllowed({ startedAt: start, now: start + 10 * minute, closed: false })).toBe(true);
    expect(trackingAllowed({ startedAt: start, now: start + 150 * minute, closed: false })).toBe(false);
    expect(trackingAllowed({ startedAt: start, now: start + 10 * minute, closed: true })).toBe(false);
  });

  it("punkter efter maxtiden tas bort", () => {
    const track: [number, number, number][] = [[1, 1, start + minute], [2, 2, start + 151 * minute], [3, 3, start + 100 * minute]];
    expect(trimToTrackingWindow(start, track, ([, , t]) => t)).toEqual([[1, 1, start + minute], [3, 3, start + 100 * minute]]);
  });
});
