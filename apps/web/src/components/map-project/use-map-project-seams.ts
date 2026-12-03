"use client";

import { useCallback, useState } from "react";
import { codeParts, seamPlan, type SeamPlan } from "@o-tid/map-revision";
import type { Point } from "@o-tid/map-file";
import type { CatalogSymbol, MapProjectSession, SymbolObject } from "../../lib/map-project-protocol";
import type { ObjectChange } from "./use-map-project-editor";
import { deleteChange, symbolObjects } from "./use-map-project-sprint-repair";

/** Förvalet för hur långt ifrån varandra delarna får ligga vid gränsen och ändå fogas: 3 m i terrängen. */
export const SEAM_DEFAULT_METRES = 3;

/** Riktningskänsliga linjer (branter, jordbranter, stödjande jordvall och stödmur): fogas bara huvud mot svans. */
export function isDirectionalCode(code: string): boolean {
  const { main, sub } = codeParts(code);
  return main === 201 || main === 202 || main === 104 || main === 105 && sub === 2 || main === 513 && sub === 2;
}

export interface SeamFound {
  readonly changes: readonly ObjectChange[];
  readonly lines: number; readonly areas: number; readonly points: number;
  /** Ändar och ytor vid en gräns utan partner (för att granska). */
  readonly open: readonly Point[];
}

/** Planens ändringar: den hopfogade formen på det första objektet (RESHAPE) och de andra borttagna (DELETE). */
export function seamChanges(plan: SeamPlan, rows: readonly SymbolObject[]): ObjectChange[] {
  const byKey = new Map(rows.map(row => [row.key, row]));
  const out: ObjectChange[] = [];
  for (const change of [...plan.lines, ...plan.areas]) {
    const keep = byKey.get(change.keep);
    if (!keep) continue;
    out.push({ key: keep.key, ref: keep.ref, kind: "RESHAPE", after: { kind: "OBJECT", object: change.object } });
    for (const key of change.remove) { const row = byKey.get(key); if (row) out.push(deleteChange(row)); }
  }
  for (const key of plan.points) { const row = byKey.get(key); if (row) out.push(deleteChange(row)); }
  return out;
}

/**
 * «Foga skarvarna» (ägaren 2026-12-03, guiden «Slå ihop kartor»): linjer, ytor och punkter som möts över gränsen mellan två
 * etapper fogas (`seamPlan` i map-revision). Först söks, sedan läggs allt in i ett steg (Ctrl+Z ångrar).
 */
export function useMapProjectSeams(input: { session: MapProjectSession | undefined; catalog: readonly CatalogSymbol[]; scale: number | undefined;
  areas: readonly { readonly areaId: string; readonly polygon: readonly (readonly Point[])[] }[]; commitMany: (changes: readonly ObjectChange[]) => number }) {
  const { session, catalog, scale, areas, commitMany } = input;
  const [found, setFound] = useState<SeamFound>();
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<number>();
  const find = useCallback(async (metres: number) => {
    if (!session || !scale || areas.length < 2) return;
    setBusy(true); setApplied(undefined);
    try {
      const ids = catalog.filter(row => row.kind === "line" || row.kind === "area" || row.kind === "point").map(row => row.id);
      const rows = await symbolObjects(session, ids);
      const codes = new Map(catalog.map(row => [row.id, row.code]));
      const plan = seamPlan(rows.map(row => ({ key: row.key, object: row.object })), areas.map(area => area.polygon),
        { toleranceMm: metres * 1000 / scale, directional: symbol => isDirectionalCode(codes.get(symbol) ?? "") });
      setFound({ changes: seamChanges(plan, rows), lines: plan.lines.length, areas: plan.areas.length, points: plan.points.length, open: plan.open });
    } finally { setBusy(false); }
  }, [session, scale, areas, catalog]);
  const apply = useCallback(() => {
    if (!found?.changes.length) return 0;
    const count = commitMany(found.changes);
    setApplied(count); setFound(undefined);
    return count;
  }, [found, commitMany]);
  return { find, found, busy, apply, applied, canSeam: !!session && !!scale && areas.length >= 2, clear: () => setFound(undefined) };
}
