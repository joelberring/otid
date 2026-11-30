import type { PrintLinkSymbol } from "@o-tid/contracts";
import { printSymbolRange, symbolCodeKey, type PrinterChanges, type PrintSymbolOverride } from "@o-tid/course-setting";

/**
 * ADR-0231 (tryckläget, symbolerna): tryckarens symbolmått. Ren logik utan React: fälten per symbol, kontrollen av ett mått
 * (gränserna, tre decimaler, rastrets avstånd större än linjebredden) och ändringen av profilens rader (bara ändrade fält; en
 * rad utan mått tas bort).
 */
export type SymbolField = PrintLinkSymbol["dimensions"]["editable"][number];
export type ElementField = "lineWidth" | "diameter";

/**
 * Grupperna i redigeringsrutan, som flikarna i OCAD:s symbolredigerare: linjesymbolens «Huvudlinje», «Dubbellinje» och
 * «Symboler längs linjen» (elementen visas där), ytans raster, mönster och kantlinje, och punktsymbolens förstoring (elementen
 * under den).
 */
export type SymbolGroup = "line" | "double" | "framing" | "along" | "hatch" | "structure" | "border" | "point";
export const SYMBOL_GROUPS: readonly { readonly group: SymbolGroup; readonly fields: readonly SymbolField[] }[] = [
  { group: "line", fields: ["lineWidth", "dashLength", "dashGap", "dashEndLength", "dashSecondaryGap"] },
  { group: "double", fields: ["doubleWidth", "doubleLeftWidth", "doubleRightWidth"] },
  { group: "framing", fields: ["framingWidth"] },
  { group: "along", fields: ["symbolSpacing"] },
  { group: "hatch", fields: ["hatchWidth", "hatchSpacing"] },
  { group: "structure", fields: ["structureWidth", "structureHeight", "structureLineWidth"] },
  { group: "border", fields: ["borderWidth"] },
  { group: "point", fields: ["scale"] }
];

/** Ett mått i redigeringsrutan: ett av symbolens fält eller ett mått i ett element (index från 0). */
export type Measure = { readonly field: SymbolField; readonly element?: undefined } | { readonly element: number; readonly field: ElementField };

/** Går symbolen att ändra alls (något fält eller något element med mått)? */
export const symbolEditable = (symbol: PrintLinkSymbol) =>
  symbol.dimensions.editable.length > 0 || (symbol.dimensions.elements ?? []).some(element => element.editable.length > 0);

const scaleOf = (row: PrintSymbolOverride | undefined) => (row?.scale ?? 100) / 100;
const elementRow = (row: PrintSymbolOverride | undefined, index: number) => row?.elements?.find(item => item.index === index);

/** Måttet i kartfilen; ett element med förstoringen inräknad (som det ritas om det inte ändrats). */
export function measureOriginal(symbol: PrintLinkSymbol, measure: Measure, row?: PrintSymbolOverride): number | undefined {
  if (measure.element === undefined) return symbol.dimensions[measure.field];
  const value = symbol.dimensions.elements?.[measure.element]?.[measure.field];
  return value === undefined ? undefined : value * scaleOf(row);
}
/** Måttet som gäller: tryckarens om det finns, annars kartans (elementen med förstoringen). */
export function measureValue(symbol: PrintLinkSymbol, row: PrintSymbolOverride | undefined, measure: Measure): number | undefined {
  if (measure.element === undefined) return (row as Record<string, number | undefined> | undefined)?.[measure.field] ?? symbol.dimensions[measure.field];
  return elementRow(row, measure.element)?.[measure.field] ?? measureOriginal(symbol, measure, row);
}
export const measureChanged = (row: PrintSymbolOverride | undefined, measure: Measure) => measure.element === undefined
  ? (row as Record<string, unknown> | undefined)?.[measure.field] !== undefined : elementRow(row, measure.element)?.[measure.field] !== undefined;

export const rowOf = (changes: PrinterChanges, symbol: Pick<PrintLinkSymbol, "code">): PrintSymbolOverride | undefined =>
  changes.symbols?.find(row => symbolCodeKey(row.code) === symbolCodeKey(symbol.code));

/** Måttet som gäller: tryckarens om det finns, annars kartans. */
export function currentValue(symbol: PrintLinkSymbol, row: PrintSymbolOverride | undefined, field: SymbolField): number | undefined {
  return measureValue(symbol, row, { field });
}

/** Ett mått i mm ur ett fält: komma eller punkt, högst tre decimaler. undefined = inte ett tal. */
export function parseMm(value: string): number | undefined {
  const text = value.trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(text) && !/^\.\d{1,3}$/.test(text)) return undefined;
  return Number(text);
}
/** Procent (förstora/förminska): heltal eller en decimal. */
export function parsePercent(value: string): number | undefined {
  const text = value.trim().replace(",", ".").replace(/\s*%$/, "");
  return /^\d{1,3}(\.\d)?$/.test(text) ? Number(text) : undefined;
}
export const mmText = (value: number, language: "sv" | "en" = "sv") => {
  const text = String(Math.round(value * 1000) / 1000);
  return language === "sv" ? text.replace(".", ",") : text;
};

export type MmProblem = { kind: "NUMBER" } | { kind: "RANGE"; min: number; max: number } | { kind: "SPACING"; width: number } | { kind: "GROUP"; length: number };

/** Är måttet tillåtet för symbolen (med de andra måtten som de står)? */
export function measureProblem(symbol: PrintLinkSymbol, row: PrintSymbolOverride | undefined, measure: Measure, value: number | undefined): MmProblem | undefined {
  if (value === undefined) return { kind: "NUMBER" };
  const range = printSymbolRange(measure.element === undefined ? measure.field : measure.field === "diameter" ? "diameter" : "lineWidth");
  if (value < range.min || value > range.max) return { kind: "RANGE", min: range.min, max: range.max };
  if (measure.element !== undefined) return undefined;
  const field = measure.field;
  if (field === "hatchSpacing" || field === "hatchWidth") {
    const width = field === "hatchWidth" ? value : currentValue(symbol, row, "hatchWidth");
    const spacing = field === "hatchSpacing" ? value : currentValue(symbol, row, "hatchSpacing");
    if (width !== undefined && spacing !== undefined && spacing <= width) return { kind: "SPACING", width };
  }
  if (field === "dashLength" || field === "dashSecondaryGap") {
    const length = field === "dashLength" ? value : currentValue(symbol, row, "dashLength");
    const gap = field === "dashSecondaryGap" ? value : currentValue(symbol, row, "dashSecondaryGap");
    if (length !== undefined && gap !== undefined && gap > 0 && gap >= length) return { kind: "GROUP", length };
  }
  return undefined;
}
export const mmProblem = (symbol: PrintLinkSymbol, row: PrintSymbolOverride | undefined, field: SymbolField, value: number | undefined) =>
  measureProblem(symbol, row, { field }, value);

/**
 * Nytt mått för en symbol (null = återställ). Ett mått lika med kartans tas bort (ett element: lika med kartans med
 * förstoringen); en rad utan mått tas bort.
 */
export function withMeasure(changes: PrinterChanges, symbol: PrintLinkSymbol, measure: Measure, value: number | null): PrinterChanges {
  const others = (changes.symbols ?? []).filter(row => symbolCodeKey(row.code) !== symbolCodeKey(symbol.code));
  const before = rowOf(changes, symbol);
  const current = { ...(before ?? { code: symbol.code, name: symbol.name }) } as Record<string, unknown>;
  const same = (original: number | undefined) => value === null || (original !== undefined && Math.abs(value - original) < 1e-9);
  if (measure.element === undefined) {
    if (same(measure.field === "scale" ? 100 : symbol.dimensions[measure.field])) delete current[measure.field]; else current[measure.field] = value;
  } else {
    const index = measure.element;
    const list = (before?.elements ?? []).filter(item => item.index !== index);
    const own: Record<string, number | undefined> = { ...(elementRow(before, index) ?? {}) };
    delete own.index;
    for (const key of Object.keys(own)) if (own[key] === undefined) delete own[key];
    if (same(measureOriginal(symbol, measure, before))) delete own[measure.field]; else own[measure.field] = value!;
    const elements = Object.keys(own).length > 0 ? [...list, { index, ...own }].sort((a, b) => a.index - b.index) : list;
    if (elements.length > 0) current.elements = elements; else delete current.elements;
  }
  const kept = Object.keys(current).some(key => key !== "code" && key !== "name");
  return { ...changes, symbols: kept ? [...others, current as unknown as PrintSymbolOverride] : others };
}
export const withSymbolChange = (changes: PrinterChanges, symbol: PrintLinkSymbol, field: SymbolField, value: number | null) =>
  withMeasure(changes, symbol, { field }, value);

/** Symbolen utan alla tryckarens mått. */
export function withoutSymbol(changes: PrinterChanges, symbol: Pick<PrintLinkSymbol, "code">): PrinterChanges {
  return { ...changes, symbols: (changes.symbols ?? []).filter(row => symbolCodeKey(row.code) !== symbolCodeKey(symbol.code)) };
}

export type SymbolFilter = "USED" | "EDITABLE" | "CHANGED";
/** Listan som i OCAD:s symbolfönster: sorterad på nummer (som den kom), filtrerad och sökt på nummer eller namn. */
export function shownSymbols(symbols: readonly PrintLinkSymbol[], changes: PrinterChanges, filter: SymbolFilter, search: string): PrintLinkSymbol[] {
  const query = search.trim().toLowerCase();
  return symbols.filter(symbol => (filter === "USED" || (filter === "EDITABLE" ? symbolEditable(symbol) : rowOf(changes, symbol) !== undefined))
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
