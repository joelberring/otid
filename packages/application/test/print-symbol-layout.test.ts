/**
 * Tryckläget steg 2: utläggningen (arken med ringklipp och nummerplacering) räknas på originalkartan; bara kartan som
 * skickas till PDF-skrivaren har de nya symbolmåtten.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { applyEdit, BUILT_IN_PRINT_PROFILES, readPpen, type CourseSettingDocument, type PrintSymbolOverride } from "@o-tid/course-setting";
import type { AreaSymbol, ParsedMap } from "@o-tid/map-file";
import type { Sheet } from "@o-tid/course-setting";

const calls: { sheets: readonly Sheet[]; map: ParsedMap | null }[] = [];
vi.mock("@o-tid/print-pdf", async original => ({
  ...await original<typeof import("@o-tid/print-pdf")>(),
  writeSheetsPdf: vi.fn((input: { sheets: readonly Sheet[]; map: ParsedMap | null }) => {
    calls.push({ sheets: input.sheets, map: input.map });
    return Promise.resolve({ bytes: new Uint8Array(), pages: input.sheets.length });
  })
}));
const { renderPrintJob } = await import("../src/course-setting-print-render");

const root = new URL("../../../", import.meta.url);
const read = (path: string) => new Uint8Array(readFileSync(new URL(path, root)));
const office = BUILT_IN_PRINT_PROFILES.find(profile => profile.id === "office")!;

function documentOf(): CourseSettingDocument {
  const document = readPpen(new TextDecoder().decode(read("fixtures/course-setting/kartfil.ppen"))).document;
  return applyEdit(document, { type: "SET_EVENT", changes: { circleCutting: { overlap: true, details: true } } }).document;
}

async function run(file: string, symbols: readonly PrintSymbolOverride[]) {
  const document = documentOf();
  const items = [...document.courses].sort((a, b) => a.order - b.order).map(course => ({ course: course.id }));
  await renderPrintJob({ document, map: { bytes: read(`fixtures/maps/${file}`), fileName: file, bounds: { minX: 0, minY: 0, maxX: 120, maxY: 100 } },
    fonts: {} as never, maxPages: 50, title: "Utläggning",
    request: { formatVersion: 1, requestId: "00000000-0000-4000-8000-000000000004", kind: "OFFICE", profileId: "office", profile: { ...office, symbols },
      layout: { kind: "PAGES", header: true }, perRunner: false, duplex: false, items, warningsConfirmed: true } });
  return calls.at(-1)!;
}

describe("utläggningen med symbolmått", () => {
  for (const file of ["kartfil.omap", "kartfil.ocd"]) {
    it(`${file}: samma ark med och utan måtten, kartan till PDF:en har de nya`, async () => {
      const plain = await run(file, []);
      // Kraftigt ändrade mått som skulle synas om utläggningen räknades på dem.
      const changed = await run(file, [{ code: "308.0", name: "Sankmark", hatchWidth: 2, hatchSpacing: 4 },
        { code: "101.0", name: "Höjdkurva", lineWidth: 3 }, { code: "505.0", name: "Stig", lineWidth: 4 }]);
      expect(JSON.stringify(changed.sheets)).toBe(JSON.stringify(plain.sheets));
      expect(plain.sheets.length).toBeGreaterThan(0);
      const marsh = (map: ParsedMap | null) => [...map!.symbols.values()].find(symbol => symbol.name === "Sankmark") as AreaSymbol;
      expect(marsh(plain.map).hatches[0]).toMatchObject({ width: 0.1, spacing: 0.3 });
      expect(marsh(changed.map).hatches[0]).toMatchObject({ width: 2, spacing: 4 });
      expect(changed.map!.objects).toEqual(plain.map!.objects);
    });
  }
});
