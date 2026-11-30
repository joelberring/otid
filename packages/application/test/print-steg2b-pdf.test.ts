/**
 * Tryckläget steg 2b: papperet, banans linjebredd och bara fram- eller baksidor i PDF:en. En profil utan de nya fälten (eller
 * med neutrala värden) ger samma PDF byte för byte; utläggningen räknas alltid med banläggningens mått.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { applyEdit, BUILT_IN_PRINT_PROFILES, readPpen, type CourseSettingDocument, type PrintProfile } from "@o-tid/course-setting";
import { FONT_FILE_NAMES, FONT_VARIANTS, type FontFiles } from "@o-tid/print-pdf";
import { printJobSheets, renderPrintJob } from "../src/course-setting-print-render";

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
function request(document: CourseSettingDocument, profile: Partial<PrintProfile> | "none", extra: Record<string, unknown> = {}) {
  const courses = [...document.courses].sort((a, b) => a.order - b.order).map(course => ({ course: course.id }));
  return { formatVersion: 1 as const, requestId: "00000000-0000-4000-8000-000000000004", kind: "OFFICE" as const, profileId: "office",
    ...(profile === "none" ? {} : { profile: { ...office, ...profile } }), layout: { kind: "PAGES" as const, header: true }, perRunner: false, duplex: false,
    items: courses, warningsConfirmed: true, ...extra };
}
async function pdf(profile: Partial<PrintProfile> | "none", extra: Record<string, unknown> = {}) {
  const document = documentOf();
  return renderPrintJob({ document, map: { bytes: read("fixtures/maps/kartfil.ocd"), fileName: "kartfil.ocd", bounds: MAP_BOUNDS },
    fonts: fonts(), maxPages: 50, title: "Steg 2b", now: new Date("2026-11-30T12:00:00Z"), request: request(document, profile, extra) as never });
}
/** Alla strömmar i PDF:en avkodade (de som går att packa upp), i ordning. Räcker för att läsa sidornas operatorer. */
async function contents(bytes: Uint8Array): Promise<string> {
  const text = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  for (const match of text.matchAll(/stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    try { out.push(inflateSync(Buffer.from(bytes.subarray(start, end))).toString("latin1")); } catch { /* inte en packad ström (bild eller typsnitt) */ }
  }
  return out.join("\n");
}
const widths = (content: string) => new Set([...content.matchAll(/([\d.]+) w\b/g)].map(match => Number(match[1])));

describe("steg 2b i PDF:en", () => {
  it("utan de nya fälten, med papper 0 och linjebredd 1: samma PDF byte för byte", async () => {
    const before = sha((await pdf("none")).bytes);
    expect(sha((await pdf({})).bytes)).toBe(before);
    expect(sha((await pdf({ paper: { c: 0, m: 0, y: 0, k: 0 }, courseLineScale: 1 })).bytes)).toBe(before);
  });

  it("banans linjebredd: linjerna blir bredare, sidorna lika många och utläggningen densamma", async () => {
    const plain = await pdf({});
    const wide = await pdf({ courseLineScale: 1.5 });
    expect(wide.pages).toBe(plain.pages);
    const [a, b] = [widths(await contents(plain.bytes)), widths(await contents(wide.bytes))];
    const added = [...b].filter(value => !a.has(value));
    expect(added.length).toBeGreaterThan(0);
    // Varje ny bredd är en gammal gånger 1,5 (banans linjer och ringar).
    for (const value of added) expect([...a].some(old => Math.abs(old * 1.5 - value) < 0.01)).toBe(true);
    const document = documentOf();
    expect(JSON.stringify(printJobSheets(document, request(document, { courseLineScale: 1.5 }) as never, MAP_BOUNDS)))
      .toBe(JSON.stringify(printJobSheets(document, request(document, {}) as never, MAP_BOUNDS)));
  });

  it("papperet: alla färger i CMYK får procentenheterna, klippt till 0–100", async () => {
    const plain = await contents((await pdf({})).bytes);
    const paper = await contents((await pdf({ paper: { c: 0, m: 0, y: -100 / 10, k: 0 } })).bytes);
    const fills = (content: string) => [...content.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) k\b/g)].map(match => match.slice(1).map(Number));
    const before = fills(plain), after = fills(paper);
    expect(after.length).toBe(before.length);
    after.forEach((cmyk, index) => {
      const old = before[index]!;
      expect(cmyk[0]).toBeCloseTo(old[0]!, 3); expect(cmyk[1]).toBeCloseTo(old[1]!, 3); expect(cmyk[3]).toBeCloseTo(old[3]!, 3);
      expect(cmyk[2]).toBeCloseTo(Math.max(0, old[2]! - 0.1), 3);
    });
  });

  it("papperet: vita ytor förblir vita (0/0/0/0), kanaler på 0 % förblir 0, övriga får exakt grund + justering", async () => {
    const fills = (content: string) => [...content.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) k\b/g)].map(match => match.slice(1).map(Number));
    // Gul (id 5) som vit täckfärg (0/0/0/0), som kartornas «Vit för …»-färger.
    const white = [{ match: { ocadIds: [5] }, cmyk: { c: 0, m: 0, y: 0, k: 0 } }, ...office.mapColors];
    const before = fills(await contents((await pdf({ mapColors: white })).bytes));
    const after = fills(await contents((await pdf({ mapColors: white, paper: { c: 3, m: 0, y: -5, k: -2 } })).bytes));
    expect(after.length).toBe(before.length);
    const clip = (value: number) => Math.round(Math.max(0, Math.min(1, value)) * 1000) / 1000;
    let whites = 0, adjusted = 0;
    after.forEach((cmyk, index) => {
      const old = before[index]!;
      if (old.every(value => value === 0)) { whites += 1; expect(cmyk).toEqual([0, 0, 0, 0]); return; }
      // Sidans eget svart (texter, beskrivningar) är inte kartans färg och ändras inte.
      if (cmyk.every((value, channel) => value === old[channel])) return;
      adjusted += 1;
      // PDF:en skriver tre decimaler: grunden är redan avrundad, så en tusendel hit eller dit.
      // Papperet läggs bara på kanaler som redan trycks (> 0): K100-svart får ingen cyan.
      const on = (value: number, delta: number) => value > 0 ? clip(value + delta) : value;
      const expected = [on(old[0]!, 0.03), on(old[1]!, 0), on(old[2]!, -0.05), on(old[3]!, -0.02)];
      cmyk.forEach((value, channel) => expect(Math.abs(value - expected[channel]!)).toBeLessThanOrEqual(0.0011));
    });
    expect(whites).toBeGreaterThan(1);
    expect(adjusted).toBeGreaterThan(10);
    // Kartans svart (0/0/0/100 → 0/0/0/98) har ingen cyan.
    expect(after.some(cmyk => cmyk[0] === 0 && cmyk[1] === 0 && cmyk[2] === 0 && Math.abs(cmyk[3]! - 0.98) < 0.0011)).toBe(true);
  });

  it("bara framsidor eller bara baksidor", async () => {
    const all = await pdf({}, { duplex: true });
    const front = await pdf({}, { duplex: true, sides: "FRONT" });
    const back = await pdf({}, { duplex: true, sides: "BACK" });
    expect(front.pages + back.pages).toBe(all.pages);
    expect(front.pages).toBeGreaterThan(0);
    await expect(pdf({}, { sides: "BACK" })).rejects.toThrow("Utskriften har inga baksidor.");
  });
});
