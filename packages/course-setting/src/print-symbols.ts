/**
 * Tryckläget steg 2 (ägaren 2026-11-30): kartsymbolernas mått vid utskrift, sparade i utskriftsprofilen (`symbols`). Kartfilen
 * ändras inte; måtten gäller bara ritningen (förhandsvisningens Worker och PDF:en), aldrig banans utläggning. Måtten är mm på
 * kartan i kartans skala, samma tal som OCAD:s symbolredigerare visar. Ritningen görs av `withSymbolDimensions` i
 * `@o-tid/map-file`; här finns profilens typ, kontrollen och listan över kartans symboler för gränssnittet.
 */
import {
  SYMBOL_DIMENSION_FIELDS, symbolColorIds, symbolDimensions, type ParsedMap, type SymbolDimensionChange, type SymbolDimensionField,
  type SymbolDimensions
} from "@o-tid/map-file";
import { CourseSettingEditError } from "./types";

/**
 * En symbols ändrade mått i profilen: symbolnumret som i kartfilen ("310.0"), namnet som kontroll och bara måtten som
 * ändrats (mm). Fälten: `lineWidth` (linje), `hatchWidth`/`hatchSpacing` (yta med raster), `structureWidth`/`structureHeight`
 * (yta med mönster), `structureLineWidth` (mönstrets linjer), `borderWidth` (ytans kantlinje); steg 2b: streckningen
 * (`dashLength`, `dashGap`, `dashEndLength`, `dashSecondaryGap`), dubbellinjen (`doubleWidth`, `doubleLeftWidth`,
 * `doubleRightWidth`), `symbolSpacing` (symboler längs linjen), `scale` (punktsymbolen i procent) och `elements` (per element:
 * `index` från 0, `lineWidth`, `diameter`).
 */
export type PrintSymbolOverride = SymbolDimensionChange & { readonly name: string };

/** Högst så många symboler i en profil. */
export const MAX_PRINT_SYMBOL_OVERRIDES = 300;
/** Gränserna i mm: bredder, avstånd och mellanrum (mellanrum får vara 0), och förstoringen i procent. */
export const PRINT_SYMBOL_WIDTH_MM = { min: 0.01, max: 5 } as const;
export const PRINT_SYMBOL_DISTANCE_MM = { min: 0.01, max: 20 } as const;
export const PRINT_SYMBOL_GAP_MM = { min: 0, max: 20 } as const;
export const PRINT_SYMBOL_SCALE_PERCENT = { min: 25, max: 400 } as const;
/** Högst så många element per symbol i profilen. */
export const MAX_PRINT_SYMBOL_ELEMENTS = 100;

const WIDTHS: ReadonlySet<SymbolDimensionField> = new Set(["lineWidth", "hatchWidth", "structureLineWidth", "borderWidth", "doubleLeftWidth", "doubleRightWidth", "framingWidth"]);
const GAPS: ReadonlySet<SymbolDimensionField> = new Set(["dashGap", "dashSecondaryGap"]);
const ALLOWED_KEYS = new Set<string>(["code", "name", "elements", ...SYMBOL_DIMENSION_FIELDS]);

/** Gränserna för ett fält: bredd, mellanrum, förstoring (procent, en decimal) eller avstånd. */
export function printSymbolRange(field: SymbolDimensionField | "diameter"): { readonly min: number; readonly max: number; readonly decimals: number } {
  if (field === "scale") return { ...PRINT_SYMBOL_SCALE_PERCENT, decimals: 1 };
  const range = field === "diameter" ? PRINT_SYMBOL_DISTANCE_MM : WIDTHS.has(field) ? PRINT_SYMBOL_WIDTH_MM : GAPS.has(field) ? PRINT_SYMBOL_GAP_MM : PRINT_SYMBOL_DISTANCE_MM;
  return { ...range, decimals: 3 };
}
const decimalsOk = (value: number, decimals: number) => Math.abs(Math.round(value * 10 ** decimals) - value * 10 ** decimals) < 1e-6;
const unit = (field: string) => field === "scale" ? " %" : " mm";

function checkElements(value: unknown, code: string): number {
  if (!Array.isArray(value) || value.length > MAX_PRINT_SYMBOL_ELEMENTS) throw invalid(`${code}: elementen är inte en lista`);
  const seen = new Set<number>();
  for (const item of value as unknown[]) {
    if (typeof item !== "object" || item === null) throw invalid(`${code}: ett element är inte ett objekt`);
    const row = item as Record<string, unknown>;
    for (const key of Object.keys(row)) if (key !== "index" && key !== "lineWidth" && key !== "diameter") throw invalid(`${code}: okänt fält ${key} i ett element`);
    const index = row.index;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= MAX_PRINT_SYMBOL_ELEMENTS) throw invalid(`${code}: elementets nummer`);
    if (seen.has(index)) throw invalid(`${code}: element ${index + 1} finns två gånger`);
    seen.add(index);
    let fields = 0;
    for (const field of ["lineWidth", "diameter"] as const) {
      const number = row[field];
      if (number === undefined) continue;
      const range = printSymbolRange(field === "lineWidth" ? "lineWidth" : "diameter");
      if (typeof number !== "number" || !Number.isFinite(number) || number < range.min || number > range.max) {
        throw invalid(`${code}: element ${index + 1} ${field} ska vara ${range.min}–${range.max} mm`);
      }
      if (!decimalsOk(number, 3)) throw invalid(`${code}: element ${index + 1} ${field} anges med högst tre decimaler`);
      fields += 1;
    }
    if (fields === 0) throw invalid(`${code}: element ${index + 1} har inget mått`);
  }
  return value.length;
}

const invalid = (message: string) => new CourseSettingEditError("INVALID", `Utskriftsprofilen: symbolmåtten: ${message}`);
const sameCode = (left: string, right: string) => left.trim() === right.trim()
  || (/^\d+(\.\d+)?$/.test(left.trim()) && /^\d+(\.\d+)?$/.test(right.trim()) && codeKey(left) === codeKey(right));
const codeKey = (code: string) => { const [main = "", sub = "0"] = code.trim().split("."); return `${Number(main)}.${Number(sub)}`; };

/** Kontrollerar profilens `symbols` och ger listan (kastar `CourseSettingEditError` med svensk text). */
export function validatePrintSymbolOverrides(value: unknown): PrintSymbolOverride[] {
  if (!Array.isArray(value)) throw invalid("inte en lista");
  if (value.length > MAX_PRINT_SYMBOL_OVERRIDES) throw invalid(`högst ${MAX_PRINT_SYMBOL_OVERRIDES} symboler`);
  const seen: string[] = [];
  return (value as unknown[]).map((item, index) => {
    const where = `rad ${index + 1}`;
    if (typeof item !== "object" || item === null) throw invalid(`${where} är inte ett objekt`);
    const row = item as Record<string, unknown>;
    for (const key of Object.keys(row)) if (!ALLOWED_KEYS.has(key)) throw invalid(`${where}: okänt fält ${key}`);
    if (typeof row.code !== "string" || row.code.trim() === "" || row.code.length > 32) throw invalid(`${where}: symbolnumret saknas`);
    if (typeof row.name !== "string" || row.name.length > 200) throw invalid(`${where}: symbolens namn saknas`);
    const code = row.code;
    if (seen.some(other => sameCode(other, code))) throw invalid(`symbolen ${code} finns två gånger`);
    seen.push(code);
    let fields = 0;
    for (const field of SYMBOL_DIMENSION_FIELDS) {
      const number = row[field];
      if (number === undefined) continue;
      const range = printSymbolRange(field);
      if (typeof number !== "number" || !Number.isFinite(number) || number < range.min || number > range.max) {
        throw invalid(`${code}: ${field} ska vara ${range.min}–${range.max}${unit(field)}`);
      }
      if (!decimalsOk(number, range.decimals)) throw invalid(`${code}: ${field} anges med högst ${range.decimals === 1 ? "en decimal" : "tre decimaler"}`);
      fields += 1;
    }
    if (row.elements !== undefined) fields += checkElements(row.elements, code);
    if (fields === 0) throw invalid(`${code}: inget mått ändrat`);
    if (typeof row.hatchWidth === "number" && typeof row.hatchSpacing === "number" && row.hatchSpacing <= row.hatchWidth) {
      throw invalid(`${code}: rastrets avstånd måste vara större än linjebredden`);
    }
    if (typeof row.dashLength === "number" && typeof row.dashSecondaryGap === "number" && row.dashSecondaryGap >= row.dashLength) {
      throw invalid(`${code}: mellanrummet i gruppen måste vara kortare än strecket`);
    }
    return row as unknown as PrintSymbolOverride;
  });
}

/**
 * Tryckarens ändring av symbolmåtten (`next`, okänd form från klienten) mot profilen han fick (`base`): giltig lista enligt
 * `validatePrintSymbolOverrides`, och en symbol som redan fanns i `base` behåller sitt namn. Måtten får han ändra fritt inom
 * gränserna; allt annat i profilen kontrolleras av den som anropar.
 */
export function printSymbolOverridesAllowed(base: readonly PrintSymbolOverride[] | undefined, next: unknown):
  { readonly ok: true; readonly symbols: PrintSymbolOverride[] } | { readonly ok: false; readonly reason: string } {
  let symbols: PrintSymbolOverride[];
  try { symbols = next === undefined ? [] : validatePrintSymbolOverrides(next); }
  catch (error) { return { ok: false, reason: error instanceof Error ? error.message : String(error) }; }
  for (const row of symbols) {
    const before = base?.find(item => sameCode(item.code, row.code));
    if (before && before.name !== row.name) return { ok: false, reason: `Symbolen ${row.code} har bytt namn.` };
  }
  return { ok: true, symbols };
}

/** En symbol i kartan för gränssnittet: nummer, namn, typ, färger, nuvarande mått (mm) och antal objekt. */
export interface PrintableSymbol {
  /** Symbolnumret som i kartfilen ("310.0" i OCAD, "310" i Mapper); använd det som `code` i `PrintSymbolOverride`. */
  readonly code: string;
  readonly name: string;
  readonly kind: SymbolDimensions["kind"];
  /** Färgerna symbolen ritas med (kartans färg-id och namn), i den ordning de förekommer i symbolen. */
  readonly colors: readonly { readonly id: number; readonly name: string }[];
  /** Måtten i kartfilen (mm) och vilka som går att ändra (`editable`). */
  readonly dimensions: SymbolDimensions;
  /** Antal objekt i kartan med symbolen. */
  readonly count: number;
}

/** Kartans symboler som används (minst ett objekt), sorterade på symbolnummer som i OCAD. */
export function printableSymbols(map: Pick<ParsedMap, "symbols" | "objects" | "colors">): PrintableSymbol[] {
  const counts = new Map<string, number>();
  for (const object of map.objects) counts.set(object.symbol, (counts.get(object.symbol) ?? 0) + 1);
  const colorName = new Map(map.colors.map(color => [color.id, color.name]));
  const out: PrintableSymbol[] = [];
  for (const [id, count] of counts) {
    const symbol = map.symbols.get(id);
    if (!symbol) continue;
    const dimensions = symbolDimensions(map.symbols, symbol);
    out.push({
      code: symbol.code.text.trim(), name: symbol.name, kind: dimensions.kind,
      colors: symbolColorIds(map.symbols, symbol).map(color => ({ id: color, name: colorName.get(color) ?? String(color) })),
      dimensions, count
    });
  }
  return out.sort((a, b) => {
    const [am = 0, as = 0] = a.code.split(".").map(Number), [bm = 0, bs = 0] = b.code.split(".").map(Number);
    return (am - bm) || (as - bs) || a.code.localeCompare(b.code, "sv-SE", { numeric: true }) || a.name.localeCompare(b.name, "sv-SE");
  });
}

/**
 * Tryckarens rad mot symbolen i kartan (`printableSymbols`): bara symbolens ändringsbara mått och element som finns och har
 * måttet; rastrets avstånd större än linjebredden och gruppens mellanrum kortare än strecket, också mot kartans värde för det
 * mått som inte ändrats. `row` = raden utan det som inte passar (undefined om inget är kvar), `dropped` = det som togs bort.
 */
export function fitPrintSymbolOverride(row: PrintSymbolOverride, symbol: Pick<PrintableSymbol, "dimensions">): { row?: PrintSymbolOverride; dropped: string[] } {
  const dimensions = symbol.dimensions;
  const dropped: string[] = [];
  const out: Record<string, unknown> = { code: row.code, name: row.name };
  for (const field of SYMBOL_DIMENSION_FIELDS) {
    const value = row[field];
    if (value === undefined) continue;
    if (dimensions.editable.includes(field)) out[field] = value; else dropped.push(field);
  }
  const elements = (row.elements ?? []).flatMap(item => {
    const info = dimensions.elements?.[item.index];
    const kept = { index: item.index, ...(item.lineWidth !== undefined && info?.editable.includes("lineWidth") ? { lineWidth: item.lineWidth } : {}),
      ...(item.diameter !== undefined && info?.editable.includes("diameter") ? { diameter: item.diameter } : {}) };
    if ((item.lineWidth !== undefined && kept.lineWidth === undefined) || (item.diameter !== undefined && kept.diameter === undefined)) dropped.push(`element ${item.index + 1}`);
    return kept.lineWidth !== undefined || kept.diameter !== undefined ? [kept] : [];
  });
  if (elements.length > 0) out.elements = elements;
  const value = (field: SymbolDimensionField) => (out[field] as number | undefined) ?? (dimensions as unknown as Record<string, number | undefined>)[field];
  const hatchWidth = value("hatchWidth"), hatchSpacing = value("hatchSpacing");
  if ((out.hatchWidth !== undefined || out.hatchSpacing !== undefined) && hatchWidth !== undefined && hatchSpacing !== undefined && hatchSpacing <= hatchWidth) {
    delete out.hatchWidth; delete out.hatchSpacing; dropped.push("hatchSpacing");
  }
  const dashLength = value("dashLength"), secondary = value("dashSecondaryGap");
  if ((out.dashLength !== undefined || out.dashSecondaryGap !== undefined) && dashLength !== undefined && secondary !== undefined && secondary > 0 && secondary >= dashLength) {
    delete out.dashLength; delete out.dashSecondaryGap; dropped.push("dashSecondaryGap");
  }
  const kept = Object.keys(out).length > 2;
  return { ...(kept ? { row: out as unknown as PrintSymbolOverride } : {}), dropped };
}
