import { describe, expect, it } from "vitest";
import {
  applyPrinterChanges, BUILT_IN_PRINT_PROFILES, isSavedPrinterColors, mapColorAdjust, matchSavedPrinterColors, printerChangesAllowed, printerChangesOf,
  savedPrinterColors, validatePrintProfile, type PrintProfile
} from "../src";

const office = BUILT_IN_PRINT_PROFILES.find(item => item.id === "office")!;
const blForest = BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-11-02")!;
const changes = { course: { c: 30, m: 100, y: 0, k: 0 }, colors: [{ ocadId: 7, cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 10 }] };

describe("ADR-0231: tryckarens ändringar av profilen", () => {
  it("bygger en profil med bara färgerna ändrade, som går att läsa tillbaka", () => {
    for (const base of [office, blForest]) {
      const next = applyPrinterChanges(base, changes);
      expect(printerChangesAllowed(base, next)).toBe(true);
      expect(() => validatePrintProfile(next)).not.toThrow();
      expect(printerChangesOf(base, next)).toEqual(changes);
      expect(printerChangesOf(base, base)).toEqual({ course: null, colors: [] });
    }
  });

  it("tryckarens rad går före arrangörens mönster (färgen blir exakt den i tabellen)", () => {
    const next = applyPrinterChanges(office, changes);
    const adjust = mapColorAdjust(next, [{ id: 7, name: "Grön 100%" }, { id: 8, name: "Grön 60%" }]);
    expect(adjust[7]).toEqual({ cmyk: { c: 0.7, m: 0, y: 0.9, k: 0 }, lighten: 0.1 });
    expect(adjust[8]).toEqual({ lighten: 0.3 });
  });

  it("nekar allt annat än CMYK och ljushet", () => {
    const next = applyPrinterChanges(office, changes);
    const denied: PrintProfile[] = [
      { ...next, id: "annan" },
      { ...next, name: "Annat namn" },
      { ...next, processColors: true },
      { ...next, courseLayer: "TOP" },
      { ...next, requirements: { ...next.requirements, pdfX: true } },
      { ...next, course: { ...next.course, overprint: !next.course.overprint } },
      { ...next, course: { ...next.course, spotName: "Annan" } },
      { ...next, course: { ...next.course, cmyk: { c: 101, m: 0, y: 0, k: 0 } } },
      { ...next, mapColors: [{ match: { ocadIds: [7] }, cmyk: { c: 1, m: 1, y: 1, k: 1 }, lighten: 0, hidden: true }, ...office.mapColors] },
      { ...next, mapColors: [{ match: { ocadIds: [7] }, cmyk: { c: 1, m: 1, y: 1, k: 1 }, lighten: 0, spot: null }, ...office.mapColors] },
      { ...next, mapColors: [{ match: { namePattern: "grön" }, cmyk: { c: 1, m: 1, y: 1, k: 1 }, lighten: 0 }, ...office.mapColors] },
      { ...next, mapColors: [{ match: { ocadIds: [7, 8] }, cmyk: { c: 1, m: 1, y: 1, k: 1 }, lighten: 0 }, ...office.mapColors] },
      { ...next, mapColors: [{ match: { ocadIds: [7] }, cmyk: { c: 1, m: 1, y: 1, k: 1 }, lighten: 101 }, ...office.mapColors] },
      { ...next, mapColors: [...next.mapColors.slice(0, 1), ...next.mapColors] },
      { ...next, mapColors: next.mapColors.slice(0, 1) },
      { ...next, mapColors: [...next.mapColors, { match: { ocadIds: [9] }, cmyk: { c: 1, m: 1, y: 1, k: 1 }, lighten: 0 }] },
      { ...next, rules: BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-08-27")!.rules }
    ];
    denied.forEach((profile, index) => expect(printerChangesAllowed(office, profile), `fall ${index}`).toBe(false));
    expect(printerChangesAllowed(blForest, { ...applyPrinterChanges(blForest, changes), colorDecisions: [] })).toBe(false);
  });
});

describe("ADR-0231 tillägg: sparade tryckprofiler och kroken för symbolerna", () => {
  const colors = [{ ocadId: 1, name: "Svart" }, { ocadId: 4, name: "Grön 100%" }, { ocadId: 9, name: "Gul" }];
  const saved = { course: { c: 30, m: 100, y: 0, k: 0 }, colors: [
    { ocadId: 4, name: "Grön 100%", cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 0 },
    { ocadId: 5, name: "Gul", cmyk: { c: 0, m: 20, y: 80, k: 0 }, lighten: 5 },
    { ocadId: 7, name: "Blå", cmyk: { c: 100, m: 0, y: 0, k: 0 }, lighten: 0 },
    { ocadId: 1, name: "Brun", cmyk: { c: 0, m: 50, y: 100, k: 20 }, lighten: 0 }
  ] };

  it("matchar på nummer och namn, annars namn; resten redovisas", () => {
    expect(matchSavedPrinterColors(saved, colors)).toEqual({
      changes: { course: { c: 30, m: 100, y: 0, k: 0 }, colors: [{ ocadId: 4, cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 0 },
        { ocadId: 9, cmyk: { c: 0, m: 20, y: 80, k: 0 }, lighten: 5 }] },
      skipped: ["Blå", "Brun"] });
    expect(savedPrinterColors({ course: null, colors: [{ ocadId: 4, cmyk: { c: 1, m: 2, y: 3, k: 4 }, lighten: 0 }] }, colors))
      .toEqual({ course: null, colors: [{ ocadId: 4, name: "Grön 100%", cmyk: { c: 1, m: 2, y: 3, k: 4 }, lighten: 0 }] });
    expect(isSavedPrinterColors(saved)).toBe(true);
    expect(isSavedPrinterColors({ ...saved, extra: 1 })).toBe(false);
    expect(isSavedPrinterColors({ ...saved, colors: [{ ...saved.colors[0], cmyk: { c: 200, m: 0, y: 0, k: 0 } }] })).toBe(false);
  });

  it("symbolerna: tomt eller saknas är tillåtet, annat bara med symbolernas regel", () => {
    const next = { ...applyPrinterChanges(office, changes), symbols: [{ code: "101", lineWidth: 0.2 }] } as PrintProfile;
    expect(printerChangesAllowed(office, next)).toBe(false);
    expect(printerChangesAllowed(office, next, () => true)).toBe(true);
    expect(printerChangesAllowed(office, { ...applyPrinterChanges(office, changes), symbols: [] } as PrintProfile)).toBe(true);
    expect(isSavedPrinterColors({ ...saved, symbols: [{ code: "101" }] })).toBe(false);
    expect(isSavedPrinterColors({ ...saved, symbols: [{ code: "101" }] }, () => true)).toBe(true);
  });
});
