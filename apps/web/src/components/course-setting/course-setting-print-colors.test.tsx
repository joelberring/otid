import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BUILT_IN_PRINT_PROFILES, emptyDocument, MAP_OWN_PRINT_PROFILE_ID, printProfileColorKey, type PrintProfile } from "@o-tid/course-setting";
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import { ALL_CONTROLS } from "../../lib/course-setting-hit";
import { fillProfile, withColor } from "../../lib/course-setting-color-table";
import { PrintColors } from "./course-setting-print-colors";
import { PrintPanel } from "./course-setting-print-panel";

/** ADR-0215, tillägg 2026-11-30: "Färger för tryck" med statusraden, «Fyll i från» och tabellen som tryckarens. */
// Komponenterna använder JSX utan att importera React (Next); testet ger dem React (vitest kompilerar klassiskt).
(globalThis as { React?: typeof React }).React = React;

const color = (id: number, name: string, rank: number, cmyk: [number, number, number, number], spot?: MapColor["spot"]): MapColor =>
  ({ id, name, rank, cmyk: { c: cmyk[0] / 100, m: cmyk[1] / 100, y: cmyk[2] / 100, k: cmyk[3] / 100 }, rgb: { r: 0.5, g: 0.5, b: 0.5 }, opacity: 1, ...(spot ? { spot } : {}) });
const used = (codes: string[], kinds: ColorUsage["kinds"]): ColorUsage => ({ objects: 4, kinds, codes, mains: codes.map(code => Number.parseInt(code, 10)) });
const colors = [
  color(1, "Svart", 0, [0, 0, 0, 100], { name: "Svart", overprint: true }),
  color(2, "Brun 100%", 1, [0, 56, 100, 18]),
  color(3, "Gul 100%", 2, [0, 27, 79, 0])
];
const usage = new Map<number, ColorUsage>([[1, used(["201"], ["LINE"])], [2, used(["101"], ["LINE"])], [3, used(["401"], ["AREA"])]]);

function render(profile: PrintProfile, extra: Partial<Parameters<typeof PrintColors>[0]> = {}): string {
  return renderToStaticMarkup(<PrintColors saved={[]} profile={profile} colors={colors} usage={usage} norm="ISOM" detectedNorm="ISOM"
    readOnly={false} onSelect={() => undefined} onSave={() => Promise.resolve(true)} {...extra} />);
}
const mapOwn = BUILT_IN_PRINT_PROFILES.find(item => item.id === MAP_OWN_PRINT_PROFILE_ID)!;
const forest = BUILT_IN_PRINT_PROFILES.find(item => item.id === "bl-forest-2026-11-02")!;

describe("Färger för tryck (ADR-0215, tillägg 2026-11-30)", () => {
  it("förvalet: statusraden säger kartans egna färger, tabellen som tryckarens utan BL-kolumn, nummer överst ikryssat", () => {
    const html = render(mapOwn);
    expect(html).toContain("Färger: Kartans egna färger");
    expect(html).toContain("Tryckarens länk följer färgerna här");
    expect(html).toContain('data-testid="print-profile-colors"');
    expect(html).not.toContain("BL-rad");
    expect(html).toMatch(/<option value="FILE" selected="">Kartfilen<\/option>/);
    const numbersTop = (markup: string) => /<input[^>]*data-testid="print-colors-numbers-top"[^>]*>/.exec(markup)![0];
    expect(numbersTop(html)).toContain('checked=""');
    expect(numbersTop(render({ ...mapOwn, numbersOnTop: false }))).not.toContain('checked=""');
  });

  it("vit kant runt kontrollnumren: kryssruta, och bredden i mm när den är på (ägaren 2026-12-01)", () => {
    const box = (markup: string) => /<input[^>]*data-testid="print-colors-number-outline"[^>]*>/.exec(markup)![0];
    const off = render(mapOwn);
    expect(off).toContain("Vit kant runt kontrollnumren");
    expect(box(off)).not.toContain('checked=""');
    expect(off).not.toContain('data-testid="print-colors-number-outline-mm"');
    const on = render({ ...mapOwn, numberOutlineMm: 0.3 });
    expect(box(on)).toContain('checked=""');
    expect(/<input[^>]*data-testid="print-colors-number-outline-mm"[^>]*>/.exec(on)![0]).toContain('value="0.3"');
  });

  it("kolumnen «Banan» och «Passager överst» bara med normens färgordning; förvalet står som (förval) (2026-12-02)", () => {
    const top = render({ ...mapOwn, id: "x", courseLayer: "TOP" });
    expect(top).not.toContain('data-testid="print-colors-side-2"');
    expect(/<input[^>]*data-testid="print-colors-passages-top"[^>]*>/.exec(top)![0]).toContain("disabled");
    const ordered = render({ ...mapOwn, id: "x", courseLayer: "REFERENCE", courseSides: { 3: "OVER" } });
    expect(ordered).toContain('data-testid="print-colors-side-2"');
    expect(ordered).toContain("Över (förval)");
    expect(ordered).toMatch(/data-testid="print-colors-side-3" data-changed="true"/);
    expect(ordered).toContain('data-testid="print-colors-sides-help"');
    const passages = (markup: string) => /<input[^>]*data-testid="print-colors-passages-top"[^>]*>/.exec(markup)![0];
    expect(passages(ordered)).toContain('checked=""');
    expect(passages(render({ ...mapOwn, id: "x", courseLayer: "REFERENCE", passagesOnTop: false }))).not.toContain('checked=""');
  });

  it("BL: kolumnen BL-rad och antalet ändrade för hand; en egen profil står som Egen", () => {
    const filled = fillProfile(mapOwn, "BL_FOREST", colors, usage);
    const hand = withColor(filled, { ocadId: 2, name: "Brun 100%", cmyk: { c: 0, m: 56, y: 100, k: 18 } }, { c: 0, m: 60, y: 100, k: 20 });
    const html = render(hand);
    expect(html).toContain("Färger: BL skog · 1 ändrade för hand");
    expect(html).toContain("BL-rad");
    expect(html).toContain('data-testid="print-colors-bl-2"');
    expect(html).toMatch(/<option value="BL_FOREST" selected="">/);
    const office = render(BUILT_IN_PRINT_PROFILES.find(item => item.id === "office")!);
    expect(office).toContain("Färger: Egen: Kontorsskrivare (ljusare grönt)");
  });

  it("säger hur många PDF:er som gjordes med äldre färger och vilka färger som saknar BL-rad", () => {
    const html = render(forest, { jobs: [{ status: "DONE", profileKey: "gammal" }, { status: "DONE", profileKey: printProfileColorKey(forest) }] });
    expect(html).toContain("1 PDF gjordes med äldre färger – skapa den igen.");
    expect(html).toContain("3 färger saknar BL-rad och trycks med filens värde.");
  });
});

describe("fliken Utsnitt (skalan)", () => {
  it("Alla kontroller väljer bland samma skalor som banans egenskaper (COURSE_PRINT_SCALES), också 1:3 000", () => {
    const html = renderToStaticMarkup(<PrintPanel document={emptyDocument({ title: "Skala", mapScale: 10000 })} view={ALL_CONTROLS} readOnly={false}
      onEdits={() => undefined} onPreview={() => undefined} onLayout={() => undefined} />);
    const options = [...html.matchAll(/<option value="(\d+)"/g)].map(match => Number(match[1]));
    expect(options).toEqual([15000, 10000, 7500, 5000, 4000, 3000]);
  });
});
