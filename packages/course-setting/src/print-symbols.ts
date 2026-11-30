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
 * (yta med mönster), `structureLineWidth` (mönstrets linjer), `borderWidth` (ytans kantlinje).
 */
export type PrintSymbolOverride = SymbolDimensionChange & { readonly name: string };

/** Högst så många symboler i en profil. */
export const MAX_PRINT_SYMBOL_OVERRIDES = 300;
/** Gränserna i mm: bredder och avstånd. */
export const PRINT_SYMBOL_WIDTH_MM = { min: 0.01, max: 5 } as const;
export const PRINT_SYMBOL_DISTANCE_MM = { min: 0.01, max: 20 } as const;

const WIDTHS: ReadonlySet<SymbolDimensionField> = new Set(["lineWidth", "hatchWidth", "structureLineWidth", "borderWidth"]);
const ALLOWED_KEYS = new Set<string>(["code", "name", ...SYMBOL_DIMENSION_FIELDS]);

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
      const range = WIDTHS.has(field) ? PRINT_SYMBOL_WIDTH_MM : PRINT_SYMBOL_DISTANCE_MM;
      if (typeof number !== "number" || !Number.isFinite(number) || number < range.min || number > range.max) {
        throw invalid(`${code}: ${field} ska vara ${range.min}–${range.max} mm`);
      }
      if (Math.abs(Math.round(number * 1000) - number * 1000) > 1e-6) throw invalid(`${code}: ${field} anges med högst tre decimaler`);
      fields += 1;
    }
    if (fields === 0) throw invalid(`${code}: inget mått ändrat`);
    if (typeof row.hatchWidth === "number" && typeof row.hatchSpacing === "number" && row.hatchSpacing <= row.hatchWidth) {
      throw invalid(`${code}: rastrets avstånd måste vara större än linjebredden`);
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
