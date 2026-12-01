import { describe, expect, it } from "vitest";
import {
  applyPrinterChanges, BUILT_IN_PRINT_PROFILES, hasPrinterChanges, livePrintBase, NO_PRINTER_CHANGES, printerChangesAllowed, printerProfileOn,
  storedPrinterChanges, validatePrintProfile, type PrinterChanges, type PrintProfile
} from "../src";

const office = BUILT_IN_PRINT_PROFILES.find(item => item.id === "office")!;
const blForest = BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-11-02")!;
const changes: PrinterChanges = { course: { c: 30, m: 100, y: 0, k: 0 }, colors: [{ ocadId: 7, cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 10 }], symbols: [],
  paper: { c: 2, m: 0, y: 0, k: 0 }, courseLineScale: 1.2 };

describe("ADR-0231, tillägg 2026-11-30: levande bas", () => {
  it("härleder ändringarna ur en gammal länk (hel profil mot ögonblicksbilden)", () => {
    const profile = applyPrinterChanges(office, changes);
    expect(storedPrinterChanges({ baseProfile: office, profile })).toEqual(changes);
    expect(storedPrinterChanges({ baseProfile: office, profile: null })).toEqual(NO_PRINTER_CHANGES);
    // Kolumnen `changes` går före den gamla profilen.
    expect(storedPrinterChanges({ baseProfile: office, profile, changes: { course: null, colors: [] } })).toEqual(NO_PRINTER_CHANGES);
    expect(storedPrinterChanges({ baseProfile: office, changes })).toEqual(changes);
    // En profil som inte är tryckarens (något annat än färgerna ändrat) ger inga ändringar.
    expect(storedPrinterChanges({ baseProfile: office, profile: { ...office, name: "Annat" } })).toEqual(NO_PRINTER_CHANGES);
  });

  it("lägger ändringarna på en ny bas (arrangören bytte till BL skog)", () => {
    const old = storedPrinterChanges({ baseProfile: office, profile: applyPrinterChanges(office, changes) });
    const next = printerProfileOn(blForest, old)!;
    expect(next).toBeDefined();
    expect(printerChangesAllowed(blForest, next)).toBe(true);
    expect(() => validatePrintProfile(next)).not.toThrow();
    expect(next.id).toBe(blForest.id);
    expect(next.rules).toEqual(blForest.rules);
    expect(next.mapColors.slice(1)).toEqual(blForest.mapColors);
  });

  it("tryckarens rader vinner över den nya basen, övriga rader följer basen", () => {
    const base: PrintProfile = { ...blForest, course: { ...blForest.course, cmyk: { c: 0, m: 80, y: 0, k: 0 } }, paper: { c: 0, m: 0, y: 5, k: 0 } };
    const mine: PrinterChanges = { course: null, colors: [{ ocadId: 7, cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 0 }], symbols: [], courseLineScale: 1.1 };
    const next = printerProfileOn(base, mine)!;
    expect(next.mapColors[0]).toEqual({ match: { ocadIds: [7] }, cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 0 });
    expect(next.courseLineScale).toBe(1.1);
    // Inte ändrat av tryckaren: arrangörens nya värden.
    expect(next.course.cmyk).toEqual({ c: 0, m: 80, y: 0, k: 0 });
    expect(next.paper).toEqual({ c: 0, m: 0, y: 5, k: 0 });
    // Tryckarens papper går före basens.
    expect(printerProfileOn(base, { ...mine, paper: { c: 1, m: 0, y: 0, k: 0 } })!.paper).toEqual({ c: 1, m: 0, y: 0, k: 0 });
  });

  it("faller tillbaka på ögonblicksbilden när basen inte går att räkna fram", () => {
    expect(livePrintBase(() => blForest, office)).toEqual({ base: blForest, live: true });
    expect(livePrintBase(() => undefined, office)).toEqual({ base: office, live: false });
    expect(livePrintBase(() => { throw new Error("Utskriftsprofilen x finns inte"); }, office)).toEqual({ base: office, live: false });
    expect(livePrintBase(() => ({ ...office, schemaVersion: 99 }) as unknown as PrintProfile, office)).toEqual({ base: office, live: false });
  });

  it("ändringar som inte går att lägga på basen ger ingen profil", () => {
    expect(hasPrinterChanges(NO_PRINTER_CHANGES)).toBe(false);
    expect(hasPrinterChanges(changes)).toBe(true);
    expect(printerProfileOn(office, { course: null, colors: [{ ocadId: 7, cmyk: { c: 170, m: 0, y: 0, k: 0 }, lighten: 0 }] })).toBeUndefined();
  });
});
