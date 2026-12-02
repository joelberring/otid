/** ADR-0215, tillägg 2026-12-02: banans sida per kartfärg (`courseSides`) och «Passager överst» (`passagesOnTop`). */
import type { ColorUsage } from "@o-tid/map-file";
import { describe, expect, it } from "vitest";
import {
  applyPrinterChanges, BUILT_IN_PRINT_PROFILES, courseLayerOf, courseSidesOf, isSavedPrinterColors, lowerPurple, matchSavedPrinterColors, overColorBands,
  passagesOnTopOf, pressOrder, printerChangesAllowed, printerChangesOf, printProfileColorKey, savedPrinterColors, validatePrintProfile, type CourseSide,
  type OverprintPrimitive, type PrintProfile, type SourceMapColor
} from "../src";

const usage = (kinds: ColorUsage["kinds"], mains: number[]): ColorUsage => ({ objects: 3, kinds, codes: mains.map(main => `${main}`), mains });
let order = 0;
const color = (name: string, cmyk: [number, number, number, number], used: ColorUsage): SourceMapColor =>
  ({ ocadId: order, name, cmyk: { c: cmyk[0], m: cmyk[1], y: cmyk[2], k: cmyk[3] }, overprint: false, drawOrder: order++, usage: used });

/** Början av Stockholm by Nights Högdalen (ISOM 2017-mall), underst först: vägen är en dubbellinje med fyllning (502). */
function sbn(): SourceMapColor[] {
  order = 0;
  return [
    color("Gul 50% – Ytobjekt", [0, 10, 35, 0], usage(["AREA"], [403])),
    color("Brun 100% – Linjeobjekt", [20, 70, 100, 0], usage(["LINE"], [101, 102])),
    color("Svart 20% – Ytobjekt", [0, 0, 0, 20], usage(["AREA"], [522])),
    color("Svart 100% – Vägar", [0, 0, 0, 100], usage(["LINE"], [502, 505])),
    color("Vit för järnväg", [0, 0, 0, 0], usage(["LINE"], [509])),
    color("Brun 50% – Vägfyllning", [10, 35, 50, 0], usage(["LINE"], [502])),
    color("Grön 100% – Punktobjekt", [80, 0, 100, 0], usage(["POINT"], [417])),
    color("Svart 100%", [0, 0, 0, 100], usage(["LINE", "POINT"], [201, 202])),
    color("Röd", [0, 100, 100, 0], usage(["LINE"], [709]))
  ];
}
const names = (colors: readonly SourceMapColor[], ids: ReadonlySet<number>) => colors.filter(item => ids.has(item.ocadId)).map(item => item.name);
const sides = (entries: [number, CourseSide][]) => new Map(entries);

describe("banans sida per färg (pressOrder med courseSides)", () => {
  it("förvalet är snittpunkten som förut: vägfyllningen ligger över banan, och utan val är side = defaultSide", () => {
    const colors = sbn();
    const order = pressOrder(colors, "ISOM");
    expect(names(colors, order.over)).toEqual(["Brun 100% – Linjeobjekt", "Svart 20% – Ytobjekt", "Svart 100% – Vägar", "Vit för järnväg",
      "Brun 50% – Vägfyllning", "Grön 100% – Punktobjekt", "Svart 100%", "Röd"]);
    expect(order.classes.every(item => item.side === item.defaultSide)).toBe(true);
    expect(pressOrder(colors, "ISOM", new Map()).over).toEqual(order.over);
  });

  it("en färg mitt i blocket flyttad under: förvalet står kvar i classes och resten behåller kartfilens ordning", () => {
    const colors = sbn();
    const order = pressOrder(colors, "ISOM", sides([[5, "UNDER"], [0, "OVER"]]));
    expect(names(colors, order.over)).toEqual(["Gul 50% – Ytobjekt", "Brun 100% – Linjeobjekt", "Svart 20% – Ytobjekt", "Svart 100% – Vägar", "Vit för järnväg",
      "Grön 100% – Punktobjekt", "Svart 100%", "Röd"]);
    const fill = order.classes.find(item => item.ocadId === 5)!;
    expect(fill).toMatchObject({ side: "UNDER", defaultSide: "OVER", kind: "SCREEN" });
    expect(order.classes.find(item => item.ocadId === 0)).toMatchObject({ side: "OVER", defaultSide: "UNDER" });
  });

  it("overColorBands: över-färgerna i rank-ordning trots att en färg mitt i ligger under (inget band över den)", () => {
    // rank 0 = överst; id 5 (vägfyllning) ligger under banan och hoppas över, vitt för järnväg blir eget band.
    const map = sbn().map(item => ({ id: item.ocadId, rank: 8 - item.drawOrder, cmyk: { c: item.cmyk.c / 100, m: item.cmyk.m / 100, y: item.cmyk.y / 100, k: item.cmyk.k / 100 } }));
    const over = pressOrder(sbn(), "ISOM", sides([[5, "UNDER"]])).over;
    expect(overColorBands(map, over)).toEqual([
      { kind: "INK", ids: [1, 2, 3] }, { kind: "WHITE", ids: [4] }, { kind: "INK", ids: [6, 7, 8] }
    ]);
  });

  it("courseSidesOf läser profilens val; tomt utan val", () => {
    expect(courseSidesOf({}).size).toBe(0);
    expect([...courseSidesOf({ courseSides: { 5: "UNDER", 12: "OVER" } })]).toEqual([[5, "UNDER"], [12, "OVER"]]);
  });
});

const forest = BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-11-02")!;

describe("profilen (validatePrintProfile och nyckeln)", () => {
  it("godtar OCAD-id med OVER eller UNDER och passagesOnTop som ja eller nej; nekar annat", () => {
    expect(() => validatePrintProfile({ ...forest, courseSides: { 5: "UNDER", "-2": "OVER" }, passagesOnTop: false })).not.toThrow();
    for (const bad of [{ 5: "BELOW" }, { abc: "UNDER" }, ["UNDER"], "UNDER", { "1.5": "OVER" }] as unknown[]) {
      expect(() => validatePrintProfile({ ...forest, courseSides: bad })).toThrow();
    }
    expect(() => validatePrintProfile({ ...forest, courseSides: Object.fromEntries(Array.from({ length: 501 }, (_, id) => [id, "OVER"])) })).toThrow();
    expect(() => validatePrintProfile({ ...forest, passagesOnTop: "ja" as unknown as boolean })).toThrow();
  });

  it("nyckeln är som förut utan val, och ändras med ett val eller med passager i undre lila", () => {
    const key = printProfileColorKey(forest);
    expect(printProfileColorKey({ ...forest, courseSides: {} })).toBe(key);
    expect(printProfileColorKey({ ...forest, passagesOnTop: true })).toBe(key);
    expect(printProfileColorKey({ ...forest, passagesOnTop: false })).not.toBe(key);
    expect(printProfileColorKey({ ...forest, courseSides: { 5: "UNDER" } })).not.toBe(key);
    expect(printProfileColorKey({ ...forest, courseSides: { 5: "UNDER", 7: "OVER" } })).toBe(printProfileColorKey({ ...forest, courseSides: { 7: "OVER", 5: "UNDER" } }));
  });
});

describe("tryckarens val av banans sida", () => {
  const base: PrintProfile = { ...forest, courseLayer: "REFERENCE", courseSides: { 5: "UNDER", 7: "UNDER" } };

  it("gäller före arrangörens; arrangörens övriga val står kvar", () => {
    const next = applyPrinterChanges(base, { course: null, colors: [], courseSides: [{ ocadId: 7, side: "OVER" }, { ocadId: 3, side: "UNDER" }] });
    expect(next.courseSides).toEqual({ 3: "UNDER", 5: "UNDER", 7: "OVER" });
    expect(printerChangesAllowed(base, next)).toBe(true);
    expect(printerChangesOf(base, next)?.courseSides).toEqual([{ ocadId: 3, side: "UNDER" }, { ocadId: 7, side: "OVER" }]);
    expect(applyPrinterChanges(base, { course: null, colors: [] }).courseSides).toEqual(base.courseSides);
  });

  it("nekar ogiltiga val och att arrangörens val tas bort", () => {
    expect(printerChangesAllowed(base, { ...base, courseSides: { 7: "UNDER" } })).toBe(false);
    expect(printerChangesAllowed(base, { ...base, courseSides: { 5: "UNDER", 7: "SIDE" as CourseSide } })).toBe(false);
  });

  it("sparas med färgens namn och läggs på en annan karta på nummer och namn", () => {
    const saved = savedPrinterColors({ course: null, colors: [], courseSides: [{ ocadId: 5, side: "UNDER" }] }, [{ ocadId: 5, name: "Brun 50% – Vägfyllning" }]);
    expect(saved.courseSides).toEqual([{ ocadId: 5, name: "Brun 50% – Vägfyllning", side: "UNDER" }]);
    expect(isSavedPrinterColors(saved)).toBe(true);
    expect(isSavedPrinterColors({ ...saved, courseSides: [{ ocadId: 5, name: "x", side: "SIDAN" }] })).toBe(false);
    const matched = matchSavedPrinterColors(saved, [{ ocadId: 9, name: "Brun 50% – Vägfyllning" }, { ocadId: 5, name: "Annan" }]);
    expect(matched.changes.courseSides).toEqual([{ ocadId: 9, side: "UNDER" }]);
    expect(matchSavedPrinterColors(saved, [{ ocadId: 5, name: "Annan" }]).skipped).toEqual(["Brun 50% – Vägfyllning"]);
  });
});

describe("Passager överst (passagesOnTop)", () => {
  const crossing: OverprintPrimitive = { kind: "polyline", role: "CROSSING_POINT", color: "COURSE", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], width: 0.35 };
  const special: OverprintPrimitive = { kind: "polyline", role: "SPECIAL", color: "COURSE_LOWER", points: [], width: 0.35, passage: true };

  it("saknas = på: passagerna (kontroll och valfri passage) i övre lila i skog; av = undre lila som i bilagan", () => {
    expect(passagesOnTopOf({})).toBe(true);
    expect(passagesOnTopOf({ passagesOnTop: false })).toBe(false);
    for (const figure of [crossing, special]) {
      expect(courseLayerOf(figure, "ISOM")).toBe("UPPER");
      expect(courseLayerOf(figure, "ISOM", true, true)).toBe("UPPER");
      expect(courseLayerOf(figure, "ISOM", true, false)).toBe("LOWER");
      // Sprint: alltid undre lila.
      expect(lowerPurple(figure, "ISSPROM", true, true)).toBe(true);
    }
  });
});
