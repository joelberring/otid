import { describe, expect, it } from "vitest";
import { otidgeoBlocked } from "../src/map-project-geo-jobs";

// Ägaren 2026-11-30: O-Tids egen lasermotor spärras på servern med OTID_GEO_OTIDGEO=off och är annars öppen.
describe("otidgeoBlocked", () => {
  it("spärrar bara på off", () => {
    expect(otidgeoBlocked({ OTID_GEO_OTIDGEO: "off" })).toBe(true);
    expect(otidgeoBlocked({ OTID_GEO_OTIDGEO: " OFF " })).toBe(true);
    expect(otidgeoBlocked({ OTID_GEO_OTIDGEO: "on" })).toBe(false);
    expect(otidgeoBlocked({ OTID_GEO_OTIDGEO: "" })).toBe(false);
    expect(otidgeoBlocked({})).toBe(false);
  });
});
