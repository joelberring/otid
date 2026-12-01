import { describe, expect, it } from "vitest";
import { commonSplitGroup, splitGroups, type ResultClass, type ResultRow } from "./result-list-model";

/** Löpare med [kontroll, tid från start] och måltid. */
const row = (name: string, variant: string | null, points: [number, number][], timeMs: number, place: number | null = null): ResultRow => ({
  publicResultId: null, name, club: null, className: "H21", place, timeMs, behindMs: null, status: "OK", reason: "", variant,
  splits: points.map(([controlCode, elapsedMs], index) => ({ controlCode, occurrence: 1, elapsedMs,
    legMs: elapsedMs - (index === 0 ? 0 : points[index - 1]![1]) })), missingControls: [], score: null
});
const forked: ResultClass = { name: "H21", scored: false, mixedCourses: false, rows: [
  row("Ada", "AA", [[31, 60_000], [32, 160_000], [33, 260_000]], 300_000, 1),
  row("Bo", "BA", [[31, 65_000], [42, 185_000], [33, 255_000]], 310_000, 2),
  row("Cia", "AB", [[31, 70_000], [32, 170_000], [33, 280_000]], 320_000, 3)
] };

describe("samlad sträcktidstabell i listorna (ägaren 2026-12-01)", () => {
  it("samlar en gafflad klass i en tabell med gafflade sträckor mellan gemensamma kontroller", () => {
    const group = commonSplitGroup(forked)!;
    expect(group.variant).toBeNull();
    expect(group.rows.map(result => result.name)).toEqual(["Ada", "Bo", "Cia"]);
    expect(group.table.columns.map(column => [column.kind === "FINISH" ? "M" : column.controlCode, column.forked ?? false, column.fromCode ?? null]))
      .toEqual([[31, false, null], [33, true, 31], ["M", false, null]]);
    // 31–33 oavsett gren: Ada 200, Bo 190, Cia 210.
    expect(group.table.rows.map(result => result.cells[1]?.legMs)).toEqual([200_000, 190_000, 210_000]);
    expect(group.table.rows.map(result => result.cells[1]?.place)).toEqual([2, 1, 3]);
    // Per variant ger fortfarande en tabell per variant.
    expect(splitGroups(forked).map(item => item.variant)).toEqual(["AA", "AB", "BA"]);
  });

  it("ger ingen samlad tabell för en klass utan gafflingar", () => {
    expect(commonSplitGroup({ ...forked, rows: forked.rows.map(result => ({ ...result, variant: null })) })).toBeUndefined();
  });
});
