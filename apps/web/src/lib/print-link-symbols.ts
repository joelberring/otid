import type { PrintLinkSymbol } from "@o-tid/contracts";
import {
  PRINT_SYMBOL_DISTANCE_MM, PRINT_SYMBOL_WIDTH_MM, symbolCodeKey, type PrinterChanges, type PrintSymbolOverride
} from "@o-tid/course-setting";

/**
 * ADR-0231 (tryckläget, symbolerna): tryckarens symbolmått. Ren logik utan React: fälten per symbol, kontrollen av ett mått
 * (gränserna, tre decimaler, rastrets avstånd större än linjebredden) och ändringen av profilens rader (bara ändrade fält; en
 * rad utan mått tas bort).
 */
export type SymbolField = PrintLinkSymbol["dimensions"]["editable"][number];
const WIDTHS: ReadonlySet<SymbolField> = new Set(["lineWidth", "hatchWidth", "structureLineWidth", "borderWidth"]);

/** Grupperna i redigeringsrutan, som i OCAD:s symbolredigerare. */
export const SYMBOL_GROUPS: readonly { readonly group: "line" | "hatch" | "structure" | "border"; readonly fields: readonly SymbolField[] }[] = [
  { group: "line", fields: ["lineWidth"] },
  { group: "hatch", fields: ["hatchWidth", "hatchSpacing"] },
  { group: "structure", fields: ["structureWidth", "structureHeight", "structureLineWidth"] },
  { group: "border", fields: ["borderWidth"] }
];

export const rowOf = (changes: PrinterChanges, symbol: Pick<PrintLinkSymbol, "code">): PrintSymbolOverride | undefined =>
  changes.symbols?.find(row => symbolCodeKey(row.code) === symbolCodeKey(symbol.code));

/** Måttet som gäller: tryckarens om det finns, annars kartans. */
export function currentValue(symbol: PrintLinkSymbol, row: PrintSymbolOverride | undefined, field: SymbolField): number | undefined {
  return (row as Record<string, number | undefined> | undefined)?.[field] ?? symbol.dimensions[field];
}

/** Ett mått i mm ur ett fält: komma eller punkt, högst tre decimaler. undefined = inte ett tal. */
export function parseMm(value: string): number | undefined {
  const text = value.trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(text) && !/^\.\d{1,3}$/.test(text)) return undefined;
  return Number(text);
}
export const mmText = (value: number, language: "sv" | "en" = "sv") => {
  const text = String(Math.round(value * 1000) / 1000);
  return language === "sv" ? text.replace(".", ",") : text;
};

export type MmProblem = { kind: "NUMBER" } | { kind: "RANGE"; min: number; max: number } | { kind: "SPACING"; width: number };

/** Är måttet tillåtet för symbolen (med de andra måtten som de står)? */
export function mmProblem(symbol: PrintLinkSymbol, row: PrintSymbolOverride | undefined, field: SymbolField, value: number | undefined): MmProblem | undefined {
  if (value === undefined) return { kind: "NUMBER" };
  const range = WIDTHS.has(field) ? PRINT_SYMBOL_WIDTH_MM : PRINT_SYMBOL_DISTANCE_MM;
  if (value < range.min || value > range.max) return { kind: "RANGE", min: range.min, max: range.max };
  if (field === "hatchSpacing" || field === "hatchWidth") {
    const width = field === "hatchWidth" ? value : currentValue(symbol, row, "hatchWidth");
    const spacing = field === "hatchSpacing" ? value : currentValue(symbol, row, "hatchSpacing");
    if (width !== undefined && spacing !== undefined && spacing <= width) return { kind: "SPACING", width };
  }
  return undefined;
}

/** Nytt mått för en symbol (null = återställ). Ett mått lika med kartans tas bort; en rad utan mått tas bort. */
export function withSymbolChange(changes: PrinterChanges, symbol: PrintLinkSymbol, field: SymbolField, value: number | null): PrinterChanges {
  const others = (changes.symbols ?? []).filter(row => symbolCodeKey(row.code) !== symbolCodeKey(symbol.code));
  const current = { ...(rowOf(changes, symbol) ?? { code: symbol.code, name: symbol.name }) } as Record<string, unknown>;
  if (value === null || Math.abs(value - (symbol.dimensions[field] ?? Number.NaN)) < 1e-9) delete current[field]; else current[field] = value;
  const kept = Object.keys(current).some(key => key !== "code" && key !== "name");
  return { ...changes, symbols: kept ? [...others, current as unknown as PrintSymbolOverride] : others };
}

/** Symbolen utan alla tryckarens mått. */
export function withoutSymbol(changes: PrinterChanges, symbol: Pick<PrintLinkSymbol, "code">): PrinterChanges {
  return { ...changes, symbols: (changes.symbols ?? []).filter(row => symbolCodeKey(row.code) !== symbolCodeKey(symbol.code)) };
}

export type SymbolFilter = "USED" | "EDITABLE" | "CHANGED";
/** Listan som i OCAD:s symbolfönster: sorterad på nummer (som den kom), filtrerad och sökt på nummer eller namn. */
export function shownSymbols(symbols: readonly PrintLinkSymbol[], changes: PrinterChanges, filter: SymbolFilter, search: string): PrintLinkSymbol[] {
  const query = search.trim().toLowerCase();
  return symbols.filter(symbol => (filter === "USED" || (filter === "EDITABLE" ? symbol.dimensions.editable.length > 0 : rowOf(changes, symbol) !== undefined))
    && (!query || symbol.code.toLowerCase().startsWith(query) || symbol.name.toLowerCase().includes(query)));
}

/**
 * Skalan för «på papperet»: kartans skala och utskriftens, om utskrifterna har en gemensam skala som skiljer sig från kartans.
 * Måtten anges i kartans skala (som i OCAD) och förstoras eller förminskas med kvoten i utskriften.
 */
export function paperScale(mapScale: number | null, printScales: readonly (number | null | undefined)[]): { map: number; print: number; factor: number } | undefined {
  const known = new Set(printScales);
  if (!mapScale || known.size !== 1) return undefined;
  const print = [...known][0];
  if (!print || print === mapScale) return undefined;
  return { map: mapScale, print, factor: mapScale / print };
}
