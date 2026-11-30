/**
 * Tryckläget steg 2: symbolmåtten i profilen ändrar PDF:ens karta men aldrig utläggningen, och en profil utan mått (eller
 * med en tom lista) ger samma PDF byte för byte.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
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

async function pdf(file: "kartfil.omap" | "kartfil.ocd", symbols?: readonly PrintSymbolOverride[] | "none", printScale?: number) {
  const document = documentOf();
  const courses = [...document.courses].sort((a, b) => a.order - b.order).map(course => ({ course: course.id, ...(printScale ? { printScale } : {}) }));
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

  it("mätt i PDF:en: rastret 0,08/0,33 i kartans mm blir bredd och avstånd mitt till mitt × utskriftens förstoring", async () => {
    // kartfil är 1:10 000; utskriften i 1:5 000 förstorar 2 gånger. Sankmarkens raster är vågrätt (vinkel 0).
    const PT = 72 / 25.4;
    const hatch = async (symbols?: readonly PrintSymbolOverride[]) => {
      const text = streams((await pdf("kartfil.ocd", symbols, 5000)).bytes);
      const out: { width: number; spacing: number[] }[] = [];
      // Rastret: en linjebredd och sedan vågräta linjer «x y m x y l» som stryks med S.
      for (const match of text.matchAll(/([\d.]+) w\s+(?:\d [Jj]\s+)*((?:-?[\d.]+ -?[\d.]+ m\s+-?[\d.]+ -?[\d.]+ l\s+)+)S\b/g)) {
        const rows = [...match[2]!.matchAll(/(-?[\d.]+) (-?[\d.]+) m\s+(-?[\d.]+) (-?[\d.]+) l/g)].map(row => row.slice(1).map(Number));
        if (rows.length < 3 || !rows.every(row => row[1] === row[3])) continue;
        const ys = [...new Set(rows.map(row => row[1]!))].sort((a, b) => a - b);
        out.push({ width: Number(match[1]), spacing: ys.slice(1).map((y, index) => y - ys[index]!) });
      }
      return out;
    };
    const check = (found: { width: number; spacing: number[] }[], width: number, spacing: number) => {
      const marsh = found.filter(item => Math.abs(item.width - width * 2 * PT) < 0.001);
      expect(marsh.length, `bredd ${width}`).toBeGreaterThan(0);
      for (const item of marsh) for (const step of item.spacing) expect(Math.abs(step - spacing * 2 * PT), `avstånd ${spacing}`).toBeLessThan(0.002);
    };
    check(await hatch(), 0.1, 0.3);
    check(await hatch(MARSH), 0.08, 0.33);
  });

  it("okända symboler står i förhandskontrollens lista", async () => {
    const result = await pdf("kartfil.omap", [{ code: "999.9", name: "Finns inte", lineWidth: 0.2 }]);
    expect(result.preflight).toContain("Symbolmått: symbolerna 999.9 finns inte i kartan.");
  });
});

/** Sidornas och formulärens strömmar uppackade (bilder och typsnitt hoppas över). */
function streams(bytes: Uint8Array): string {
  const text = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  for (const match of text.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    try { out.push(inflateSync(Buffer.from(bytes.subarray(start, text.indexOf("endstream", start)))).toString("latin1")); } catch { /* inte packad */ }
  }
  return out.join("\n");
}
