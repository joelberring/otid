import { describe, expect, it } from "vitest";
import { adminRaceMapStateSchema, RACE_MAP_MAX_BYTES } from "../src/race-map";

// Ägarens testtävling 2026-12-06: «Karta och rutter kunde inte hämtas» (ZodError too_big på map). Kartbildens storlek
// begränsades av antalsgränsen 1 000 000 i stället för RACE_MAP_MAX_BYTES, så varje karta över 1 MB gav serverfel.
const state = (byteLength: number) => ({
  formatVersion: 1, raceId: "00000000-0000-4000-8000-000000000001", source: null, runners: [], routes: [],
  map: { fileName: "karta.png", mediaType: "image/png", width: 4000, height: 3000, byteLength,
    uploadedAt: "2026-12-06T15:00:00.000Z", tiePoints: null, georeferencedAt: null }
});

describe("kartans tillstånd i arbetsytan", () => {
  it("tar kartbilder upp till 30 MB", () => {
    expect(adminRaceMapStateSchema.safeParse(state(12_345_678)).success).toBe(true);
    expect(adminRaceMapStateSchema.safeParse(state(RACE_MAP_MAX_BYTES)).success).toBe(true);
    expect(adminRaceMapStateSchema.safeParse(state(RACE_MAP_MAX_BYTES + 1)).success).toBe(false);
  });
});
