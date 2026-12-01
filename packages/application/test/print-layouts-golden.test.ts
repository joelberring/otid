/**
 * ADR-0217 (Layout som egen flik): ett dokument utan layouter ger samma ark och samma PDF som före layouterna. Hasharna
 * räknades på koden före ändringen (grenen `b3-layoutflik`, första commit) och får inte ändras av layoutarbetet.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyEdit, BUILT_IN_SHEET_LAYOUTS, printDetailGaps, printNumberObstacles, printSheetGroups, readPpen, type CourseSettingDocument } from "@o-tid/course-setting";
import { readMapFile } from "@o-tid/map-file";
import { FONT_FILE_NAMES, FONT_VARIANTS, type FontFiles } from "@o-tid/print-pdf";
import { renderPrintJob } from "../src/course-setting-print-render";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, root)));
const fonts = () => Object.fromEntries(FONT_VARIANTS.map(variant =>
  [variant, read(`packages/print-pdf/fonts/${FONT_FILE_NAMES[variant]}`)])) as unknown as FontFiles;
const sha = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const MAP_BOUNDS = { minX: 0, minY: 0, maxX: 120, maxY: 100 };

function documentOf(file: string): CourseSettingDocument {
  const document = readPpen(new TextDecoder().decode(read(`fixtures/course-setting/${file}`))).document;
  return applyEdit(document, { type: "SET_EVENT", changes: { circleCutting: { overlap: true, details: true } } }).document;
}

const ordered = (document: CourseSettingDocument) => [...document.courses].sort((a, b) => a.order - b.order).map(course => course.id);

function sheetsHash(file: string): string {
  const document = documentOf(file);
  const map = readMapFile(read("fixtures/maps/kartfil.omap"), "kartfil.omap");
  const options = { mapBounds: MAP_BOUNDS, detailGaps: printDetailGaps(document, map), numberObstacles: printNumberObstacles(document, map), date: "2026-12-09" };
  const items = ordered(document).map(course => ({ course }));
  const all = [
    printSheetGroups(document, { kind: "COURSE", header: true }, [...items, { course: "ALL_CONTROLS" }], options),
    printSheetGroups(document, { kind: "COURSE", duplex: true }, items.map(item => ({ ...item, part: 0 })), options),
    printSheetGroups(document, { kind: "TEMPLATE", template: BUILT_IN_SHEET_LAYOUTS[1]! }, items, options),
    printSheetGroups(document, { kind: "TEMPLATE", template: BUILT_IN_SHEET_LAYOUTS[4]!, perRunner: true, duplex: true },
      items.map(item => ({ ...item, runner: { kind: "RUNNER" as const, name: "Löpare", className: "H21", startTime: "18:32", startNumber: 7 } })), options)
  ];
  return sha(JSON.stringify(all));
}

async function pdfHash(file: string): Promise<string> {
  const document = documentOf(file);
  const result = await renderPrintJob({ document, map: { bytes: read("fixtures/maps/kartfil.omap"), fileName: "kartfil.omap", bounds: MAP_BOUNDS },
    fonts: fonts(), maxPages: 50, title: "Golden", now: new Date("2026-11-07T12:00:00Z"),
    request: { formatVersion: 1, requestId: "00000000-0000-4000-8000-000000000001", kind: "OFFICE", profileId: "office",
      layout: { kind: "PAGES", header: true }, perRunner: false, duplex: false, items: ordered(document).map(course => ({ course })), warningsConfirmed: true } });
  return sha(result.bytes);
}

describe("gamla dokument utan layouter (ADR-0217 beslut 9)", () => {
  // 2026-12-01: ny hash efter «Beskrivningens rubrik: samma som utskriften» (99b7009), som ger arken beskrivningens rubrik.
  it("arken är desamma som före layouterna", () => {
    expect(sheetsHash("kartfil.ppen")).toBe("a82409d2cbbfce3ce131aba74caa5ba65507ece600fec5de70b5ae9d3efa5fa8");
    expect(sheetsHash("kartbyte.ppen")).toBe("057093f82090fd7086437686bcf43f5696b60f213e30967f6914098b86b229ba");
  });

  // 2026-11-15: ny hash när randningen förankrades i kartans nät (1c4a682); layouterna ändrar fortfarande ingenting.
  // 2026-11-17: ny hash när hela kartan ritas under banan och färgerna över banan en gång till (ADR-0211 beslut 14).
  // 2026-11-25: ny hash efter OCAD/OMAP-ritfixar (cirkelradie, anpassade styrpunkter och tryckordning i Etapp 3).
  // 2026-11-26: ny hash efter Etapp 1 tryckfilsfixar (office med courseLayer: REFERENCE, isolerade CMYK-grupper, slutna cirklar, 3-decimalstext).
  // 2026-11-30: ny hash när "Kontrollnummer och texter överst" blev förval i skog (ADR-0215, tillägg 2026-11-30; prövat: med
  // det gamla förvalet blir hashen den förra).
  it("PDF:en är byte för byte densamma som före layouterna", async () => {
    expect(await pdfHash("kartfil.ppen")).toBe("85eae5eaaaecba306596dd6150166b413fb722dbb3be049dbe4b11b6d04c57f2");
    expect(await pdfHash("kartbyte.ppen")).toBe("5bb41b8523a71abd08cbab92d4cb8e237fd71ff740e3460a9d9057338f55cd6c");
  });
});

describe("PDF-jobbet med layouter (ADR-0217)", () => {
  it("en bana i två layouter ger två sidor med layoutens papper och skala", async () => {
    let document = documentOf("kartfil.ppen");
    document = applyEdit(document, { type: "ADD_LAYOUT", layout: { id: "elit", name: "Elit A3", scale: 15000, page: { width: 1169, height: 1654, margins: 28, landscape: true } } }).document;
    const course = ordered(document)[0]!;
    const result = await renderPrintJob({ document, map: { bytes: read("fixtures/maps/kartfil.omap"), fileName: "kartfil.omap", bounds: MAP_BOUNDS },
      fonts: fonts(), maxPages: 10, title: "Layouter", now: new Date("2026-11-07T12:00:00Z"),
      request: { formatVersion: 1, requestId: "00000000-0000-4000-8000-000000000002", kind: "OFFICE", profileId: "office",
        layout: { kind: "PAGES", header: false }, perRunner: false, duplex: false, items: [{ course }, { course, layout: "elit" }], warningsConfirmed: true } });
    expect(result.pages).toBe(2);
    // Sidorna: A4 stående (banans papper) och A3 liggande (Elit, 420 × 297 mm = 1191 × 842 pt).
    const boxes = [...Buffer.from(result.bytes).toString("latin1").matchAll(/\/MediaBox \[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)]
      .map(match => [Math.round(Number(match[1])), Math.round(Number(match[2]))]);
    expect(boxes).toContainEqual([1191, 842]);
    const sheets = printSheetGroups(document, { kind: "COURSE" }, [{ course }, { course, layout: "elit" }], { mapBounds: MAP_BOUNDS }).flatMap(group => group.sheets);
    // A3 liggande (420 × 297 mm) för Elit; skalan per ark.
    expect(Math.round(sheets[1]!.paper.widthMm)).toBe(420);
    expect(sheets.map(sheet => sheet.frames[0]!.printScale)).toEqual([document.courses.find(row => row.id === course)!.printScale ?? document.event.mapScale, 15000]);
  });
});

