/**
 * Tryckläget steg 2: symbolmåtten i profilen ändrar PDF:ens karta men aldrig utläggningen, och en profil utan mått (eller
 * med en tom lista) ger samma PDF byte för byte.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEdit, BUILT_IN_PRINT_PROFILES, readPpen, type CourseSettingDocument, type PrintSymbolOverride } from "@o-tid/course-setting";
import { FONT_FILE_NAMES, FONT_VARIANTS, type FontFiles } from "@o-tid/print-pdf";
import { renderPrintJob } from "../src/course-setting-print-render";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, root)));
const fonts = () => Object.fromEntries(FONT_VARIANTS.map(variant =>
  [variant, read(`packages/print-pdf/fonts/${FONT_FILE_NAMES[variant]}`)])) as unknown as FontFiles;
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const MAP_BOUNDS = { minX: 0, minY: 0, maxX: 120, maxY: 100 };
const office = BUILT_IN_PRINT_PROFILES.find(profile => profile.id === "office")!;

function documentOf(): CourseSettingDocument {
  const document = readPpen(new TextDecoder().decode(read("fixtures/course-setting/kartfil.ppen"))).document;
  return applyEdit(document, { type: "SET_EVENT", changes: { circleCutting: { overlap: true, details: true } } }).document;
}

async function pdf(file: "kartfil.omap" | "kartfil.ocd", symbols?: readonly PrintSymbolOverride[] | "none") {
  const document = documentOf();
  const courses = [...document.courses].sort((a, b) => a.order - b.order).map(course => ({ course: course.id }));
  return renderPrintJob({ document, map: { bytes: read(`fixtures/maps/${file}`), fileName: file, bounds: MAP_BOUNDS },
    fonts: fonts(), maxPages: 50, title: "Symbolmått", now: new Date("2026-11-30T12:00:00Z"),
    request: { formatVersion: 1, requestId: "00000000-0000-4000-8000-000000000003", kind: "OFFICE", profileId: "office",
      ...(symbols === "none" ? {} : { profile: { ...office, ...(symbols ? { symbols } : {}) } }),
      layout: { kind: "PAGES", header: true }, perRunner: false, duplex: false, items: courses, warningsConfirmed: true } });
}

const MARSH: PrintSymbolOverride[] = [{ code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 }];

describe("renderPrintJob med symbolmått", () => {
  for (const file of ["kartfil.omap", "kartfil.ocd"] as const) {
    it(`${file}: profil utan symbolmått eller med tom lista ger samma PDF som förut`, async () => {
      const before = sha((await pdf(file, "none")).bytes);
      expect(sha((await pdf(file)).bytes)).toBe(before);
      expect(sha((await pdf(file, [])).bytes)).toBe(before);
    });

    it(`${file}: sankmarkens raster ändrar PDF:en, sidorna är lika många och inga anmärkningar`, async () => {
      const plain = await pdf(file);
      const changed = await pdf(file, MARSH);
      expect(sha(changed.bytes)).not.toBe(sha(plain.bytes));
      expect(changed.pages).toBe(plain.pages);
      expect(changed.preflight).toEqual(plain.preflight);
    });
  }

  it("okända symboler står i förhandskontrollens lista", async () => {
    const result = await pdf("kartfil.omap", [{ code: "999.9", name: "Finns inte", lineWidth: 0.2 }]);
    expect(result.preflight).toContain("Symbolmått: symbolerna 999.9 finns inte i kartan.");
  });
});
