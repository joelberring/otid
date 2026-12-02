/** ADR-0215, tillägg 2026-12-02: kolumnen «Banan» i arrangörens och tryckarens tabell. */
import { describe, expect, it } from "vitest";
import { BUILT_IN_PRINT_PROFILES, MAP_OWN_PRINT_PROFILE_ID, type PrinterChanges, type PrintProfile } from "@o-tid/course-setting";
import type { PrintLinkColor } from "@o-tid/contracts";
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import { courseSideCells, fillProfile, withCourseSide } from "./course-setting-color-table";
import { linkColors, printerSide, withCourseLineChange, withPaperChange, withSideChange } from "./print-link-colors";

const color = (id: number, name: string, rank: number, cmyk: [number, number, number, number]): MapColor =>
  ({ id, name, rank, cmyk: { c: cmyk[0] / 100, m: cmyk[1] / 100, y: cmyk[2] / 100, k: cmyk[3] / 100 }, rgb: { r: 0.5, g: 0.5, b: 0.5 }, opacity: 1 });
const used = (codes: string[], kinds: ColorUsage["kinds"]): ColorUsage => ({ objects: 4, kinds, codes, mains: codes.map(code => Number.parseInt(code, 10)) });

// Rank 0 = överst. Vägfyllningen ligger över vägkanterna och kurvorna, alltså över snittpunkten.
const colors = [
  color(2, "Svart 100%", 0, [0, 0, 0, 100]), color(8, "Brun 50% – Vägfyllning", 1, [10, 35, 50, 0]), color(10, "Svart 100% – Vägar", 2, [0, 0, 0, 100]),
  color(15, "Brun 100%", 3, [20, 70, 100, 0]), color(32, "Gul 100%", 4, [0, 25, 95, 0])
];
const usage = new Map<number, ColorUsage>([[2, used(["201"], ["POINT"])], [8, used(["502"], ["LINE"])], [10, used(["502", "505"], ["LINE"])],
  [15, used(["101"], ["LINE"])], [32, used(["401"], ["AREA"])]]);
const mapOwn = BUILT_IN_PRINT_PROFILES.find(item => item.id === MAP_OWN_PRINT_PROFILE_ID)!;
const ordered: PrintProfile = { ...mapOwn, id: "x", courseLayer: "REFERENCE" };

describe("arrangörens kolumn «Banan»", () => {
  it("förvalet ur pressOrder; tomt när banan ligger överst", () => {
    const cells = courseSideCells(ordered, colors, usage, "ISOM");
    expect(cells.get(8)).toEqual({ value: undefined, defaultSide: "OVER" });
    expect(cells.get(32)).toEqual({ value: undefined, defaultSide: "UNDER" });
    expect(courseSideCells({ ...ordered, courseLayer: "TOP" }, colors, usage, "ISOM").size).toBe(0);
  });

  it("ett val sparas, förvalet tar bort det och utan val försvinner courseSides", () => {
    const chosen = withCourseSide(ordered, 8, "UNDER", "OVER");
    expect(chosen.courseSides).toEqual({ 8: "UNDER" });
    expect(courseSideCells(chosen, colors, usage, "ISOM").get(8)).toEqual({ value: "UNDER", defaultSide: "OVER" });
    expect("courseSides" in withCourseSide(chosen, 8, "OVER", "OVER")).toBe(false);
    expect(withCourseSide(withCourseSide(chosen, 32, "OVER", "UNDER"), 8, null, "OVER").courseSides).toEqual({ 32: "OVER" });
  });

  it("valen och «Passager överst» följer med i «Fyll i från»", () => {
    const own: PrintProfile = { ...ordered, courseSides: { 8: "UNDER" }, passagesOnTop: false };
    expect(fillProfile(own, "BL_FOREST", colors, usage)).toMatchObject({ courseSides: { 8: "UNDER" }, passagesOnTop: false });
  });
});

describe("tryckarens kolumn «Banan»", () => {
  const base: PrintProfile = { ...ordered, courseSides: { 10: "UNDER" } };
  const link = linkColors(colors, usage, new Map([[8, "OVER"], [10, "OVER"], [32, "UNDER"]]));
  const of = (id: number): PrintLinkColor => link.find(item => item.ocadId === id)!;
  const none: PrinterChanges = { course: null, colors: [] };

  it("länkens färger har förvalet; arrangörens val gäller tills tryckaren väljer", () => {
    expect(of(8).side).toBe("OVER");
    expect(linkColors(colors, usage).some(item => "side" in item)).toBe(false);
    expect(printerSide(base, none, of(10))).toEqual({ value: "UNDER", defaultSide: "OVER" });
    const mine = withSideChange(none, base, of(8), "UNDER");
    expect(mine.courseSides).toEqual([{ ocadId: 8, side: "UNDER" }]);
    expect(printerSide(base, mine, of(8))).toEqual({ value: "UNDER", defaultSide: "OVER" });
    // Tryckaren väljer förvalet för en färg arrangören flyttat: hans val sparas, eftersom det skiljer från arrangörens.
    expect(withSideChange(mine, base, of(10), "OVER").courseSides).toEqual([{ ocadId: 8, side: "UNDER" }, { ocadId: 10, side: "OVER" }]);
    // Samma som arrangören tar bort valet.
    expect("courseSides" in withSideChange(mine, base, of(8), "OVER")).toBe(false);
  });

  it("papperet och linjebredden behåller valen", () => {
    const mine = withSideChange(none, base, of(8), "UNDER");
    expect(withPaperChange(mine, base, { c: 0, m: 0, y: -5, k: 0 }).courseSides).toEqual(mine.courseSides);
    expect(withCourseLineChange(mine, undefined, 1.2).courseSides).toEqual(mine.courseSides);
  });
});
