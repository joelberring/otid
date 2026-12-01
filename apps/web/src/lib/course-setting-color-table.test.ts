import { describe, expect, it } from "vitest";
import { BUILT_IN_PRINT_PROFILES, mapColorAdjust, MAP_OWN_PRINT_PROFILE_ID, printProfileColorKey, type PrintProfile } from "@o-tid/course-setting";
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import {
  blChoices, colorRows, colorStatus, fillMissing, fillProfile, handColors, missingDecisions, sourceOf, stalePdfCount, withBlRow, withColor, withCourse,
  withoutHand, workingCopy
} from "./course-setting-color-table";

const forest = BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-11-02")!;
/** Kartfärg med rank (0 = överst) och CMYK i procent. */
const color = (id: number, name: string, rank: number, cmyk: [number, number, number, number]): MapColor =>
  ({ id, name, rank, cmyk: { c: cmyk[0] / 100, m: cmyk[1] / 100, y: cmyk[2] / 100, k: cmyk[3] / 100 }, rgb: { r: 0.5, g: 0.5, b: 0.5 }, opacity: 1 });
const used = (codes: string[], kinds: ColorUsage["kinds"]): ColorUsage =>
  ({ objects: 4, kinds, codes, mains: codes.map(code => Number.parseInt(code, 10)), sample: { x: 10, y: 20 } });

const colors = [
  color(15, "Brun 100%", 0, [20, 70, 100, 0]), color(2, "Svart", 1, [0, 0, 0, 100]), color(16, "Blå 100%", 2, [95, 30, 0, 0]),
  color(18, "Blå 50%", 3, [47.5, 19.5, 0, 0]), color(27, "Grön 50%", 4, [40, 0, 60, 0]), color(32, "Gul 100%", 5, [0, 25, 95, 0]),
  color(1, "Alla färgseparationer", 6, [100, 100, 100, 100])
];
const usage = new Map<number, ColorUsage>([[15, used(["101", "102"], ["LINE"])], [2, used(["201", "505"], ["POINT", "LINE"])], [16, used(["301.1", "304"], ["AREA", "LINE"])],
  [18, used(["302"], ["AREA"])], [27, used(["408"], ["AREA"])], [32, used(["401"], ["AREA"])]]);

const mapOwn = BUILT_IN_PRINT_PROFILES.find(item => item.id === MAP_OWN_PRINT_PROFILE_ID)!;
const file = (id: number) => { const found = colors.find(item => item.id === id)!; return { ocadId: id, name: found.name,
  cmyk: { c: found.cmyk.c * 100, m: found.cmyk.m * 100, y: found.cmyk.y * 100, k: found.cmyk.k * 100 } }; };

describe("Fyll i från (ADR-0215, tillägg 2026-11-30)", () => {
  it("BL skog: säkra färger får BL:s rad, övriga filens värde; oanvända inget val", () => {
    const filled = fillProfile(mapOwn, "BL_FOREST", colors, usage);
    expect(filled).toMatchObject({ id: "bl-forest-2026-11-02-godkand", basedOn: "bl-forest-2026-11-02", reference: forest.reference });
    const rows = Object.fromEntries((filled.colorDecisions ?? []).map(item => [item.name, item.row]));
    expect(rows).toEqual({ "Brun 100%": "brown-contours", Svart: "black", "Blå 100%": null, "Blå 50%": "blue-50", "Grön 50%": null, "Gul 100%": "yellow-100" });
    expect(missingDecisions(filled, colors, usage)).toBe(0);
    expect(sourceOf(filled)).toBe("BL_FOREST");
    // Tabellen: brunt får BL:s värde, grönt behåller filens.
    const table = colorRows(filled, colors, usage);
    expect(table.find(row => row.ocadId === 15)!.cmyk).toEqual({ c: 0, m: 75, y: 100, k: 33 });
    expect(table.find(row => row.ocadId === 27)!.cmyk).toEqual(file(27).cmyk);
    expect(table.find(row => row.ocadId === 15)!.before).toEqual(file(15).cmyk);
    expect(table.some(row => row.changed)).toBe(false);
  });

  it("färgordningen, normen och nummer överst följer med; kartfilen utan något att spara är den färdiga profilen", () => {
    const own: PrintProfile = { ...forest, id: "x", courseLayer: "TOP", pressNorm: "ISSPROM", numbersOnTop: false };
    expect(fillProfile(own, "BL_SPRINT", colors, usage)).toMatchObject({ courseLayer: "TOP", pressNorm: "ISSPROM", numbersOnTop: false, basedOn: "bl-sprint-2026-11-02" });
    expect(fillProfile(forest, "FILE", colors, usage)).toBe(mapOwn);
    expect(fillProfile(own, "FILE", colors, usage)).toMatchObject({ id: "map-own-tavling", basedOn: MAP_OWN_PRINT_PROFILE_ID, courseLayer: "TOP" });
    expect(sourceOf(fillProfile(own, "FILE", colors, usage))).toBe("FILE");
  });

  it("äldre tävlingar: godkända beslut visas som de är och färger utan val fylls i utan att ändra dem", () => {
    const old: PrintProfile = { ...workingCopy(forest), colorDecisions: [{ ocadId: 16, name: "Blå 100%", cmyk: file(16).cmyk, row: "blue-area" }] };
    expect(blChoices(old, colors, usage).get(16)).toMatchObject({ current: "blue-area", proposed: "blue-line-point" });
    expect(blChoices(old, colors, usage).get(15)!.current).toBeUndefined();
    expect(missingDecisions(old, colors, usage)).toBe(5);
    const filled = fillMissing(old, colors, usage);
    expect(missingDecisions(filled, colors, usage)).toBe(0);
    expect(filled.colorDecisions!.find(item => item.ocadId === 16)!.row).toBe("blue-area");
    expect(colorRows(old, colors, usage).find(row => row.ocadId === 16)!.cmyk).toEqual({ c: 100, m: 0, y: 0, k: 0 });
  });
});

describe("ändringar i tabellen", () => {
  const filled = fillProfile(mapOwn, "BL_FOREST", colors, usage);

  it("en ändring blir en rad först i mapColors (som tryckarens) och tas bort när värdet blir lika med det ifyllda", () => {
    const changed = withColor(filled, file(15), { c: 0, m: 70, y: 100, k: 33 }, 0);
    expect(changed.mapColors[0]).toEqual({ match: { ocadIds: [15] }, cmyk: { c: 0, m: 70, y: 100, k: 33 }, lighten: 0 });
    expect(handColors(changed)).toEqual(new Set([15]));
    expect(colorRows(changed, colors, usage).find(row => row.ocadId === 15)).toMatchObject({ changed: true, cmyk: { c: 0, m: 70, y: 100, k: 33 } });
    expect(colorStatus(changed)).toMatchObject({ source: "BL_FOREST", hand: 1 });
    // Tillbaka till BL:s värde: raden försvinner.
    expect(withColor(changed, file(15), { c: 0, m: 75, y: 100, k: 33 }, 0).mapColors).toEqual([]);
    expect(withColor(changed, file(15), null).mapColors).toEqual([]);
    // Ljusare räknas in i Efter och i PDF:ens justering.
    const lighter = withColor(filled, file(15), { c: 0, m: 75, y: 100, k: 33 }, 20);
    expect(colorRows(lighter, colors, usage).find(row => row.ocadId === 15)!.after).toEqual({ c: 0, m: 60, y: 80, k: 26.4 });
    expect(mapColorAdjust(lighter, colors)[15]!.lighten).toBeCloseTo(0.2);
  });

  it("dold och dekorfärg från en äldre egen rad följer med; Återställ alla tar bara värdena för hand", () => {
    const old: PrintProfile = { ...filled, mapColors: [{ match: { ocadIds: [2] }, hidden: true, cmyk: { c: 0, m: 0, y: 0, k: 80 } }] };
    expect(handColors(old)).toEqual(new Set([2]));
    expect(withColor(old, file(2), null).mapColors).toEqual([{ match: { ocadIds: [2] }, hidden: true }]);
    const course = withCourse(old, { c: 40, m: 100, y: 0, k: 0 });
    expect(colorStatus(course).hand).toBe(2);
    const reset = withoutHand(course);
    expect(reset.mapColors).toEqual([{ match: { ocadIds: [2] }, hidden: true }]);
    expect(reset.course.cmyk).toEqual(forest.course.cmyk);
  });

  it("byte av BL-rad sparas som beslut och tar bort färgens värden för hand", () => {
    const changed = withColor(filled, file(16), { c: 90, m: 0, y: 0, k: 0 }, 0);
    const chosen = withBlRow(changed, colors.find(item => item.id === 16)!, usage, "blue-area");
    expect(chosen.mapColors).toEqual([]);
    expect(chosen.colorDecisions!.find(item => item.ocadId === 16)!.row).toBe("blue-area");
    expect(withBlRow(chosen, colors.find(item => item.id === 16)!, usage, null).colorDecisions!.find(item => item.ocadId === 16)!.row).toBeNull();
    expect(() => withBlRow(chosen, colors.find(item => item.id === 27)!, usage, "brown-30")).toThrow(/inga värden/);
  });
});

describe("statusraden: PDF:er med äldre färger", () => {
  it("räknar klara PDF:er vars profil skiljer sig från den som gäller; kontorsskrivarens ljusning räknas som samma", () => {
    const filled = fillProfile(mapOwn, "BL_FOREST", colors, usage);
    const key = printProfileColorKey(filled);
    const older = printProfileColorKey(withColor(filled, file(15), { c: 0, m: 70, y: 100, k: 33 }));
    const jobs = [{ status: "DONE" as const, profileKey: key }, { status: "DONE" as const, profileKey: older }, { status: "RUNNING" as const, profileKey: older },
      { status: "DONE" as const, profileKey: undefined }];
    expect(stalePdfCount(jobs, filled)).toBe(1);
    expect(stalePdfCount(jobs, withColor(filled, file(15), { c: 0, m: 70, y: 100, k: 33 }))).toBe(1);
    expect(stalePdfCount([{ status: "DONE", profileKey: printProfileColorKey({ ...filled, id: "annat", name: "Annat" }) }], filled)).toBe(0);
  });
});
