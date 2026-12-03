/** ADR-0213 tillägg 2026-12-03: löparens bricka ({bricka}) från kartbuntarna till kartan per löpare och PDF-jobbet. */
import { describe, expect, it } from "vitest";
import { printJobItemSchema, printJobRequestSchema, type MapBundleResponse } from "@o-tid/contracts";
import { planMapBundles } from "@o-tid/domain";
import { runnerPrintItems } from "./course-setting-runner-print";
import { printJobRequest } from "./course-setting-print-jobs";
import { backValues } from "./map-back-lines";
import { testDocument } from "./course-setting-test-document";

const H21 = "00000000-0000-4000-8000-000000000011";
const ANNA = "00000000-0000-4000-8000-0000000000a1";
const BERT = "00000000-0000-4000-8000-0000000000b2";

function bundles(): Pick<MapBundleResponse, "groups" | "missingVariant"> {
  const plan = planMapBundles({
    classes: [{ id: H21, name: "H21", courseVersionId: "v1", courseName: "Lång", variantCodes: [], startMode: "MINUTE", vacancies: [] }],
    entries: [{ id: ANNA, name: "Anna A", club: "OK", classId: H21, startTime: "2026-12-09T18:00:00.000Z", variantCode: null, card: "8101001" },
      { id: BERT, name: "Bert B", club: "OK", classId: H21, startTime: "2026-12-09T18:01:00.000Z", variantCode: null, card: null }],
    reserve: { kind: "COUNT", value: 0 }
  });
  return { missingVariant: [], groups: plan.groups.map(group => ({ courseName: group.courseName, variantCode: group.variantCode, items: [...group.items],
    runnerCount: group.runnerCount, vacancyCount: group.vacancyCount, reserveCount: group.reserveCount, printCount: group.printCount })) };
}
// Som sidan gör (`withoutEntry`): deltagarens id följer inte med till jobbet.
const withoutEntry = <T extends { runner?: { entryId?: string | undefined } | undefined }>(item: T): T => {
  if (!item.runner) return item;
  const runner = { ...item.runner };
  delete runner.entryId;
  return { ...item, runner };
};
const clock = (instant: string | null) => instant ? instant.slice(11, 16) : "";

describe("brickan på kartan per löpare (ADR-0213 tillägg 2026-12-03)", () => {
  it("runnerOf: löparen med egen bricka får den, utan bricka inget fält", () => {
    const result = runnerPrintItems(testDocument(), bundles(), clock);
    expect(result.items.find(item => item.runner?.entryId === ANNA)?.runner?.card).toBe("8101001");
    expect(result.items.find(item => item.runner?.entryId === BERT)?.runner).not.toHaveProperty("card");
    const request = printJobRequest({ items: result.items.map(withoutEntry), template: undefined, templateIsDraft: false, savedTemplateIds: [], header: false,
      fill: "FILL", perRunner: true, duplex: false }, "OFFICE", "office", { warnings: true, rules: [] }, "11111111-1111-4111-8111-111111111111");
    expect(printJobRequestSchema.parse(request).items.map(item => item.runner?.card ?? null)).toEqual(["8101001", null]);
  });

  it("jobbets löpare: med och utan bricka giltigt, för lång bricka avvisas", () => {
    const runner = { kind: "RUNNER" as const, name: "Anna", className: "D21", startTime: "18:02", startNumber: 4 };
    expect(printJobItemSchema.safeParse({ course: "1", runner }).success).toBe(true);
    expect(printJobItemSchema.safeParse({ course: "1", runner: { ...runner, card: "8101001" } }).data?.runner?.card).toBe("8101001");
    expect(printJobItemSchema.safeParse({ course: "1", runner: { ...runner, card: null } }).success).toBe(true);
    expect(printJobItemSchema.safeParse({ course: "1", runner: { ...runner, card: "1".repeat(21) } }).success).toBe(false);
  });

  it("Kartor till startens baksida fyller också i {bricka}", () => {
    const [anna, bert] = bundles().groups[0]!.items;
    const base = { courseName: "Lång", variantCode: null };
    expect(backValues({ kind: "RUNNER", ...base, item: anna } as never, clock).bricka).toBe("8101001");
    expect(backValues({ kind: "RUNNER", ...base, item: bert } as never, clock).bricka).toBe("");
  });
});
