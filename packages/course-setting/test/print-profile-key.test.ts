import { describe, expect, it } from "vitest";
import { BUILT_IN_PRINT_PROFILES, officePrintProfile, printProfileColorKey, type PrintProfile } from "../src";

const forest = BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-11-02")!;

describe("printProfileColorKey (ADR-0215, 2026-11-30)", () => {
  it("samma färger ger samma nyckel oavsett id, namn och nycklarnas ordning", () => {
    const copy: PrintProfile = { ...forest, id: "kopia", name: "Annat namn", colorDecisions: [] };
    expect(printProfileColorKey(copy)).toBe(printProfileColorKey({ ...forest, colorDecisions: [] }));
    expect(printProfileColorKey(officePrintProfile(copy))).toBe(printProfileColorKey(copy));
  });
  it("ett beslut, en egen rad, papperet eller nummer överst ändrar nyckeln", () => {
    const key = printProfileColorKey(forest);
    expect(printProfileColorKey({ ...forest, colorDecisions: [{ ocadId: 1, name: "Svart", cmyk: { c: 0, m: 0, y: 0, k: 100 }, row: null }] })).not.toBe(key);
    expect(printProfileColorKey({ ...forest, mapColors: [{ match: { ocadIds: [1] }, cmyk: { c: 0, m: 0, y: 0, k: 90 }, lighten: 0 }] })).not.toBe(key);
    expect(printProfileColorKey({ ...forest, paper: { c: 0, m: 0, y: -5, k: 0 } })).not.toBe(key);
    expect(printProfileColorKey({ ...forest, numbersOnTop: false })).not.toBe(key);
    // Saknas = på: samma som uttryckligt true.
    expect(printProfileColorKey({ ...forest, numbersOnTop: true })).toBe(key);
  });
});
