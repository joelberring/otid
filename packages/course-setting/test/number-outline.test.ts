/** Ägaren 2026-12-01: vit kant runt kontrollnumren (utskriftsprofilens `numberOutlineMm`). */
import { describe, expect, it } from "vitest";
import {
  applyPrinterChanges, BUILT_IN_PRINT_PROFILES, courseLayerOf, isSavedPrinterColors, numberOutlineOf, printerChangesAllowed, printerChangesOf,
  printProfileColorKey, savedPrinterColors, validatePrintProfile, withNumberOutlines, type OverprintPrimitive, type PrintProfile
} from "../src";

const mapOwn = BUILT_IN_PRINT_PROFILES.find(item => item.id === "map-own")!;
const number: OverprintPrimitive = { kind: "text", role: "NUMBER", color: "COURSE", at: { x: 1, y: 2 }, text: "38", heightMm: 4, align: "center", ref: "c1" };
const ring: OverprintPrimitive = { kind: "circle", role: "CONTROL", color: "COURSE", center: { x: 0, y: 0 }, diameter: 6, lineWidth: 0.35, ref: "c1" };
const title: OverprintPrimitive = { kind: "text", role: "SPECIAL", color: "COURSE", at: { x: 0, y: 0 }, text: "Bana A", heightMm: 5, align: "left", ref: "t" };

describe("profilens vita kant runt numren", () => {
  it("valideras: 0,05–1 mm med högst två decimaler, 0 = av", () => {
    for (const value of [0, 0.05, 0.2, 1]) expect(() => validatePrintProfile({ ...mapOwn, numberOutlineMm: value })).not.toThrow();
    for (const value of [0.01, 1.5, -0.2, 0.123, Number.NaN]) expect(() => validatePrintProfile({ ...mapOwn, numberOutlineMm: value })).toThrow(/vita kanten/);
    expect(() => validatePrintProfile({ ...mapOwn, numberOutlineMm: "0.2" as unknown as number })).toThrow();
    expect(numberOutlineOf(mapOwn)).toBe(0);
    expect(numberOutlineOf({ numberOutlineMm: 0.3 })).toBe(0.3);
  });

  it("nyckeln är som förut utan kant och ändras med den", () => {
    const key = printProfileColorKey(mapOwn);
    expect(printProfileColorKey({ ...mapOwn, numberOutlineMm: 0 })).toBe(key);
    expect(printProfileColorKey({ ...mapOwn, numberOutlineMm: 0.2 })).not.toBe(key);
  });
});

describe("withNumberOutlines", () => {
  it("utan kant är listan orörd", () => {
    const figures = [ring, number];
    expect(withNumberOutlines(figures, undefined)).toBe(figures);
    expect(withNumberOutlines(figures, 0)).toBe(figures);
  });

  it("lägger en vit kontur direkt före varje nummer och inget annat", () => {
    const out = withNumberOutlines([ring, number, title], 0.2);
    expect(out).toHaveLength(4);
    expect(out[0]).toBe(ring);
    expect(out[1]).toEqual({ ...number, color: "WHITE", outlineMm: 0.2 });
    expect(out[2]).toBe(number);
    expect(out[3]).toBe(title);
    // Tonade nummer (överlappet) och en redan lagd kant får ingen ny.
    expect(withNumberOutlines([{ ...number, fade: 0.35 } as OverprintPrimitive], 0.2)).toHaveLength(1);
    expect(withNumberOutlines(out, 0.2)).toHaveLength(5);
  });

  it("konturen ligger i numrets lager (övre lila som förval, undre när numren inte är överst i ISOM)", () => {
    const [outline, figure] = withNumberOutlines([number], 0.2);
    for (const [norm, top] of [["ISOM", true], ["ISOM", false], ["ISSPROM", false]] as const) {
      expect(courseLayerOf(outline!, norm, top)).toBe(courseLayerOf(figure!, norm, top));
    }
    expect(courseLayerOf(outline!, "ISOM", false)).toBe("LOWER");
    expect(courseLayerOf(outline!, "ISOM", true)).toBe("UPPER");
  });
});

describe("tryckaren får ändra kanten", () => {
  it("inom gränserna, och den följer med i den sparade profilen", () => {
    const base: PrintProfile = { ...mapOwn, id: "tavling" };
    const next = applyPrinterChanges(base, { course: null, colors: [], numberOutlineMm: 0.3 });
    expect(next.numberOutlineMm).toBe(0.3);
    expect(printerChangesAllowed(base, next)).toBe(true);
    expect(printerChangesOf(base, next)).toMatchObject({ numberOutlineMm: 0.3 });
    expect(printerChangesAllowed(base, { ...next, numberOutlineMm: 3 })).toBe(false);
    // Arrangörens kant av: 0.
    const off = applyPrinterChanges({ ...base, numberOutlineMm: 0.2 }, { course: null, colors: [], numberOutlineMm: 0 });
    expect(numberOutlineOf(off)).toBe(0);
    const saved = savedPrinterColors({ course: null, colors: [], numberOutlineMm: 0.3 }, []);
    expect(saved.numberOutlineMm).toBe(0.3);
    expect(isSavedPrinterColors(saved)).toBe(true);
    expect(isSavedPrinterColors({ ...saved, numberOutlineMm: 2 })).toBe(false);
  });
});
