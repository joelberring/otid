import type { PrintedMapCount } from "./map-bundles";

/**
 * Direktanmälan bara så länge det finns kartor kvar (ägaren 2026-12-06, ADR-0170 tillägg): kartor kvar per bana och variant.
 *
 * Tryckta kartor räknas ur den senaste registrerade utskriften (baksidorna, annars kartbuntslistan; tryckantalet sparas vid
 * "Skriv ut" i Kartor till starten) och annars ur nuvarande plan. Kvar = tryckta − löpare som nu har banan och varianten (ej
 * strukna). Löparna räknas per bana och variant, oavsett klass och layout: två klasser på samma bana delar alltså på banans
 * reserver och lediga tider. Allt här är rent.
 */
export type MapStockSource = "BACKS" | "BUNDLE" | "PLAN";

export interface MapStockRow {
  readonly courseName: string;
  /** Null för en ogafflad bana. */
  readonly variantCode: string | null;
  readonly printed: number;
  readonly runners: number;
  /** Tryckta − löpare, aldrig under noll. */
  readonly left: number;
}

const stockKey = (courseName: string, variantCode: string | null) => `${courseName}\u0000${variantCode ?? ""}`;

/**
 * Kartor kvar per bana och variant. `printed` är utskriftens (eller planens) tryckantal per grupp, `groups` nuvarande plans
 * grupper med antalet löpare. Grupper med samma bana och variant (olika layouter) räknas ihop. Ordningen är utskriftens och
 * därefter nya grupper i planens ordning.
 */
export function mapStock(printed: readonly PrintedMapCount[],
  groups: readonly { readonly courseName: string; readonly variantCode: string | null; readonly runnerCount: number }[]): MapStockRow[] {
  const rows = new Map<string, { courseName: string; variantCode: string | null; printed: number; runners: number }>();
  const row = (courseName: string, variantCode: string | null) => {
    const key = stockKey(courseName, variantCode);
    const found = rows.get(key) ?? { courseName, variantCode, printed: 0, runners: 0 };
    rows.set(key, found);
    return found;
  };
  for (const count of printed) row(count.courseName, count.variantCode).printed += count.printCount;
  for (const group of groups) row(group.courseName, group.variantCode).runners += group.runnerCount;
  return [...rows.values()].map(value => ({ ...value, left: Math.max(0, value.printed - value.runners) }));
}

/** Kartor kvar för en bana och variant (null = ogafflad); 0 när banan inte finns i räkningen. */
export function mapsLeft(stock: readonly MapStockRow[], courseName: string, variantCode: string | null): number {
  return stock.find(row => row.courseName === courseName && row.variantCode === variantCode)?.left ?? 0;
}

/**
 * Varianten som en ny direktanmäld i en gafflad klass får när kartorna räknas: den första i `sequence` (varianterna i den
 * ordning de nästa efteranmälda får dem, `nextCourseVariants`, samma ordning som reserverna trycktes i) som har en karta kvar,
 * annars den första av banans varianter som har en kvar. Undefined när ingen variant har en karta kvar.
 */
export function variantWithMapLeft(sequence: readonly string[], variantCodes: readonly string[], left: (code: string) => number): string | undefined {
  return sequence.find(code => variantCodes.includes(code) && left(code) > 0) ?? variantCodes.find(code => left(code) > 0);
}
