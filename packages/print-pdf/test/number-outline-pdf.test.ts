/**
 * Ägaren 2026-12-01: «Kontrollnumren skulle behöva se ut som sprint med en vit kant runt texten». Profilens `numberOutlineMm`
 * ger varje nummer en vit kontur (PDF-textläge `1 Tr`, linjen 2 × kanten, rund fog) direkt före den lila siffran i samma lager,
 * utsparad (knockout) även när banan trycks med övertryck. Kartan är påhittad (`halo-map.ts`).
 */
import { describe, expect, it } from "vitest";
import {
  applyEdit, BUILT_IN_PRINT_PROFILES, emptyDocument, layoutCoursePage, sheetOfPage,
  type CourseSettingDocument, type CourseSettingEdit, type PrintProfile
} from "@o-tid/course-setting";
import { readMapFile } from "@o-tid/map-file";
import { writeSheetsPdf, type WritePdfInput } from "../src";
import { HALO_OMAP } from "./halo-map";
import { fontFiles, parsePdf } from "./helpers";

const press: PrintProfile = { ...BUILT_IN_PRINT_PROFILES.find(item => item.id === "map-own")!, pressNorm: "ISOM" };
const fonts = fontFiles();
const map = readMapFile(new TextEncoder().encode(HALO_OMAP), "halo.omap");

function sheets() {
  let document: CourseSettingDocument = emptyDocument({ title: "Kant", mapScale: 10000 });
  const edit = (change: CourseSettingEdit) => { const result = applyEdit(document, change); document = result.document; return result.created ?? ""; };
  const start = edit({ type: "ADD_CONTROL", kind: "START", at: { x: 20, y: 20 } });
  const control = edit({ type: "ADD_CONTROL", kind: "NORMAL", at: { x: 50, y: 50 }, code: "38" });
  const finish = edit({ type: "ADD_CONTROL", kind: "FINISH", at: { x: 80, y: 20 } });
  const course = edit({ type: "ADD_COURSE", name: "A" });
  for (const id of [start, control, finish]) edit({ type: "INSERT_COURSE_CONTROL", course, control: id });
  return layoutCoursePage(document, { course, mapBounds: map.bounds ?? undefined }).map(sheetOfPage);
}

async function write(options: Partial<WritePdfInput> = {}) {
  const result = await writeSheetsPdf({ sheets: sheets(), map, profile: press, mode: "PRESS", fonts, title: "Kant", ...options });
  return { result, content: (await parsePdf(result.bytes)).pages[0]!.content };
}

/** Textobjekten som bara ritar konturen. */
const outlines = (content: string) => [...content.matchAll(/BT 1 Tr [^\n]*? Tj 0 Tr ET/g)].map(match => match.index);

/** Övertrycket som gäller vid `at` (q/Q sparar och återställer; utan /GOP gs gäller knockout). */
function gsAt(content: string, at: number): string {
  const stack: string[] = [];
  let gs = "GKO";
  for (const line of content.slice(0, at).split("\n")) {
    if (line === "q") stack.push(gs);
    else if (line === "Q") gs = stack.pop() ?? "GKO";
    else { const match = /^\/(GOP|GKO) gs$/.exec(line); if (match) gs = match[1]!; }
  }
  return gs;
}

describe("vit kant runt kontrollnumren", () => {
  it("utan inställningen: ingen textkontur och ingen anteckning", async () => {
    const { content, result } = await write();
    expect(outlines(content)).toEqual([]);
    expect(result.notes.some(note => /vit kant/.test(note))).toBe(false);
  });

  it("med kanten: vit kontur med 2 × kanten, rund fog, knockout och direkt före numret", async () => {
    const { content, result } = await write({ profile: { ...press, numberOutlineMm: 0.25 } });
    const found = outlines(content);
    expect(found).toHaveLength(1);
    const at = found[0]!;
    const before = content.slice(Math.max(content.lastIndexOf("ET", at), content.lastIndexOf(" Do", at), 0), at);
    // Vitt som linje (0 0 0 0 K) med knockout, 0,5 mm (1,417 pt) och rund fog.
    expect(before).toContain("0 0 0 0 K");
    expect(before).toContain("1.417 w");
    expect(before).toContain("1 j");
    expect(gsAt(content, at)).toBe("GKO");
    // Samma nummer fyllt i banans lila (med övertryck) direkt efter konturen.
    const next = content.indexOf(" Tj ET", at + 1);
    const purple = content.slice(at, next);
    expect(purple).toContain("/GOP gs");
    expect(purple.match(/BT \/F\w+ 1 Tf/g)?.length).toBe(1);
    expect(result.notes.some(note => /vit kant på 0,25 mm/.test(note))).toBe(true);
  });

  it("följer numret till undre lila när «Kontrollnummer och texter överst» är av", async () => {
    const top = await write({ profile: { ...press, numberOutlineMm: 0.2 } });
    const lower = await write({ profile: { ...press, numberOutlineMm: 0.2, numbersOnTop: false } });
    const overForm = (content: string) => content.lastIndexOf(" Do");
    expect(outlines(top.content)[0]).toBeGreaterThan(overForm(top.content));
    expect(outlines(lower.content)[0]).toBeLessThan(overForm(lower.content));
  });
});
