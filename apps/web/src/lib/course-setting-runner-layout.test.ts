/** ADR-0217 tillägg 2026-12-03: en löpare med egen layout (t.ex. A3 1:7 500) i kartor per löpare, jobbet och Layout-fliken. */
import { describe, expect, it } from "vitest";
import { applyEdit, type CourseSettingDocument, type CourseSettingEdit } from "@o-tid/course-setting";
import { planMapBundles } from "@o-tid/domain";
import type { MapBundleResponse } from "@o-tid/contracts";
import { runnerPrintItems } from "./course-setting-runner-print";
import { printJobRequest } from "./course-setting-print-jobs";
import { layoutMatrix, runnerLayoutRows } from "./course-setting-layouts";
import { testDocument } from "./course-setting-test-document";

const ANNA = "00000000-0000-4000-8000-0000000000a1";
const BERT = "00000000-0000-4000-8000-0000000000b2";
const CARL = "00000000-0000-4000-8000-0000000000c3";
const A3 = { id: "a3", name: "A3 1:7 500" };

const apply = (document: CourseSettingDocument, ...edits: CourseSettingEdit[]) => edits.reduce((doc, edit) => applyEdit(doc, edit).document, document);
const withLayout = () => apply(testDocument(), { type: "ADD_LAYOUT", layout: { id: "a3", name: A3.name, scale: 7500,
  page: { width: 1169, height: 1654, margins: 28, landscape: false } } });

/** Kartbuntarna som servern ger dem (Annas egen layout skickas med till planen, som `loadBasis` gör). */
function bundles(own: boolean): Pick<MapBundleResponse, "groups" | "missingVariant" | "classes" | "rows" | "reserve"> {
  const plan = planMapBundles({
    classes: [{ id: "00000000-0000-4000-8000-000000000011", name: "H21", courseVersionId: "v1", courseName: "Lång", variantCodes: [],
      startMode: "MINUTE", vacancies: [] }],
    entries: [ANNA, BERT, CARL].map((id, index) => ({ id, name: ["Anna A", "Bert B", "Carl C"][index]!, club: "OK", classId: "00000000-0000-4000-8000-000000000011",
      startTime: `2026-12-09T18:0${index}:00.000Z`, variantCode: null, ...(own && id === ANNA ? { layout: A3 } : {}) })),
    reserve: { kind: "COUNT", value: 1 }
  });
  return { missingVariant: [], reserve: { kind: "COUNT", value: 1 },
    classes: [{ classId: "00000000-0000-4000-8000-000000000011", name: "H21", courseName: "Lång", variantCodes: [], startMode: "MINUTE" }],
    groups: plan.groups.map(group => ({ courseName: group.courseName, variantCode: group.variantCode, items: group.items, runnerCount: group.runnerCount,
      vacancyCount: group.vacancyCount, reserveCount: group.reserveCount, printCount: group.printCount, ...(group.layout ? { layout: group.layout } : {}) })),
    rows: plan.rows } as unknown as Pick<MapBundleResponse, "groups" | "missingVariant" | "classes" | "rows" | "reserve">;
}

const clock = (instant: string | null) => instant ? instant.slice(11, 16) : "";

describe("löpare med egen layout (ADR-0217 tillägg 2026-12-03)", () => {
  it("löparens karta får layouten, en egen rad i tryckantalet och övriga är oförändrade", () => {
    const document = apply(withLayout(), { type: "SET_RUNNER_LAYOUTS", runners: { [ANNA]: "a3" } });
    const result = runnerPrintItems(document, bundles(true), clock);
    expect(result.problems).toEqual([]);
    const anna = result.items.filter(item => item.runner?.entryId === ANNA);
    expect(anna).toHaveLength(1);
    expect(anna[0]).toMatchObject({ course: "k", layout: "a3" });
    expect(anna[0]!.variant).toBeUndefined();
    expect(result.items.filter(item => item.runner?.entryId !== ANNA).every(item => item.layout === undefined)).toBe(true);
    expect(result.counts).toEqual([
      { courseName: "Lång", variantCode: null, count: 3 },
      { courseName: "Lång", variantCode: null, count: 1, layout: "A3 1:7 500", runners: ["Anna A"] }
    ]);
    const request = printJobRequest({ items: result.items, template: undefined, templateIsDraft: false, savedTemplateIds: [], header: false,
      fill: "FILL", perRunner: true, duplex: false }, "OFFICE", "map-own", { warnings: true, rules: [] }, "r1");
    expect(request.items.filter(item => item.layout === "a3").map(item => item.runner?.name)).toEqual(["Anna A"]);
    expect(request.items.filter(item => item.layout === undefined)).toHaveLength(3);
  });

  it("utan serverns grupp (gamla kartbuntar) går löparen ändå till sin layout", () => {
    const document = apply(withLayout(), { type: "SET_RUNNER_LAYOUTS", runners: { [ANNA]: "a3" } });
    const result = runnerPrintItems(document, bundles(false), clock);
    expect(result.items.find(item => item.runner?.entryId === ANNA)?.layout).toBe("a3");
  });

  it("Layout-fliken: arket finns i löparens layout och löparen räknas där", () => {
    const document = apply(withLayout(), { type: "SET_RUNNER_LAYOUTS", runners: { [ANNA]: "a3", "00000000-0000-4000-8000-0000000000ff": "a3" } });
    const data = bundles(true);
    const rows = runnerLayoutRows(document, data);
    expect(rows.map(row => [row.name, row.className, row.courseName, row.layout])).toEqual([["Anna A", "H21", "Lång", "a3"],
      [undefined, undefined, undefined, "a3"]]);
    const matrix = layoutMatrix(document, data, "Huvud", {}, () => []);
    const [main, a3] = matrix.rows[0]!.cells;
    expect(main).toMatchObject({ exists: true, classes: ["H21"], runners: [], entered: 2, reserves: 1 });
    expect(a3).toMatchObject({ exists: true, classes: [], runners: ["Anna A"], entered: 1 });
  });
});
