import { describe, expect, it } from "vitest";
import { buildCommonSplitTable, type VariantSplitRunner } from "../src";

/** En löpare med sträckor [kontroll, sträcktid] (förekomsten räknas per kod) och tid sista kontroll–mål. */
function runner(key: string, ok: boolean, variant: string, legs: [number, number][], finishMs?: number): VariantSplitRunner {
  let elapsed = 0;
  const seen = new Map<number, number>();
  const splits = legs.map(([controlCode, legMs]) => {
    elapsed += legMs;
    const occurrence = (seen.get(controlCode) ?? 0) + 1;
    seen.set(controlCode, occurrence);
    return { controlCode, occurrence, legMs, elapsedMs: elapsed };
  });
  return { key, ok, variant, splits, ...(finishMs === undefined ? {} : { elapsedMs: elapsed + finishMs }) };
}
const heads = (table: ReturnType<typeof buildCommonSplitTable>) =>
  table.columns.map(column => `${column.forked ? `${column.fromCode}–` : ""}${column.kind === "FINISH" ? "M" : column.controlCode}`);

describe("samlad sträcktidstabell för gafflad klass (ägaren 2026-12-01)", () => {
  // 31, (32 | 42), 33, (34 | 44), mål.
  const runners = [
    runner("AA", true, "AA", [[31, 60], [32, 100], [33, 100], [34, 50]], 30),
    runner("AB", true, "AB", [[31, 70], [32, 100], [33, 90], [44, 70]], 30),
    runner("BA", true, "BA", [[31, 65], [42, 120], [33, 70], [34, 60]], 40),
    runner("BB", false, "BB", [[31, 50], [42, 90], [44, 60]], 30)
  ];

  it("har de gemensamma kontrollerna som kolumner och markerar de gafflade sträckorna med sin från-kontroll", () => {
    const table = buildCommonSplitTable(runners);
    expect(heads(table)).toEqual(["31", "31–33", "33–M"]);
    expect(table.columns[0]!.forked).toBeUndefined();
  });

  it("räknar tiden mellan de gemensamma kontrollerna oavsett gren, med placering, totaltid och idealtid", () => {
    const table = buildCommonSplitTable(runners);
    // 31–33: AA 200, AB 190, BA 190 (delad bästa).
    expect(table.rows.map(row => row.cells[1]?.legMs ?? null)).toEqual([200, 190, 190, null]);
    expect(table.rows.map(row => row.cells[1]?.place ?? null)).toEqual([3, 1, 1, null]);
    // Totaltid vid 33 placeras: AA 260, AB 260, BA 255.
    expect(table.rows.map(row => row.cells[1]?.elapsedPlace ?? null)).toEqual([2, 2, 1, null]);
    // Felstämplad utan 33: ingen tid där, och sträckan till mål saknar början.
    expect(table.rows[3]!.cells[1]).toBeNull();
    expect(table.rows[3]!.cells[2]?.legMs).toBeNull();
    // Idealtid: 60 + 190 + 80 (AA: 50 + 30).
    expect(table.idealMs).toBe(60 + 190 + 80);
  });

  it("fjäril: båda slingorna blir en gafflad sträcka från mittkontrollen före till mittkontrollen efter", () => {
    const table = buildCommonSplitTable([
      runner("1", true, "AB", [[50, 60], [51, 30], [52, 30], [50, 30], [61, 40], [62, 40], [50, 40]], 20),
      runner("2", true, "BA", [[50, 62], [61, 40], [62, 40], [50, 40], [51, 30], [52, 30], [50, 30]], 20)
    ]);
    expect(heads(table)).toEqual(["50", "50–50", "M"]);
    expect(table.rows.map(row => row.cells[1]?.legMs)).toEqual([210, 210]);
    expect(table.rows.map(row => row.cells[1]?.elapsedPlace)).toEqual([1, 2]);
  });

  it("en klass där bara start och mål är gemensamma blir en gafflad sträcka", () => {
    const table = buildCommonSplitTable([runner("1", true, "A", [[31, 60]], 30), runner("2", true, "B", [[41, 50]], 30)]);
    expect(heads(table)).toEqual(["START–M"]);
    expect(table.rows.map(row => row.cells[0]?.legMs)).toEqual([90, 80]);
  });
});
