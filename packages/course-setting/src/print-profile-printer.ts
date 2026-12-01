/**
 * ADR-0231: tryckarens länk (tryckläget, steg 1; papperet, linjebredden och numrens vita kant tillkom senare). Den som trycker får ändra exakt två saker i arrangörens utskriftsprofil:
 * kartfärgernas CMYK och ljushet (en rad per kartfärg, OCAD-id), banans CMYK och kartsymbolernas mått (`symbols`, kontrollerade
 * av `printSymbolOverridesAllowed`). Allt annat – dold, dekorfärg, banans lager,
 * normen, processfärgerna, tryckeriets tabell och besluten, reglerna och kraven – är arrangörens och måste vara oförändrat.
 * Servern bygger tryckarens profil med `applyPrinterChanges` och prövar den sedan med `printerChangesAllowed`, så att inget
 * annat än färgerna kan följa med från tryckaren.
 */
import { validatePrintProfile, type Cmyk100, type MapColorSetting, type PaperAdjust, type PrintProfile } from "./print-profile";
import { fitPrintSymbolOverride, printSymbolOverridesAllowed, validatePrintSymbolOverrides, type PrintableSymbol, type PrintSymbolOverride } from "./print-symbols";

/** Tryckarens ändring av en kartfärg: färgen som den ska tryckas (CMYK 0–100) och ljushet −100…100 (positivt ljusare). */
export interface PrinterColorChange { readonly ocadId: number; readonly cmyk: Cmyk100; readonly lighten: number }
/**
 * Tryckarens ändringar: banans färg (null = arrangörens), kartfärgerna och symbolernas mått (raderna som skiljer från arrangörens
 * profil; saknas = inga).
 */
export interface PrinterChanges {
  readonly course: Cmyk100 | null;
  readonly colors: readonly PrinterColorChange[];
  readonly symbols?: readonly PrintSymbolOverride[] | undefined;
  /** Steg 2b: papperets justering (procentenheter per kanal; null/saknas = arrangörens). */
  readonly paper?: PaperAdjust | null | undefined;
  /** Steg 2b: faktorn på banans linjebredd (null/saknas = arrangörens). */
  readonly courseLineScale?: number | null | undefined;
  /** Den vita kanten runt kontrollnumren i mm på papperet (0 = ingen; null/saknas = arrangörens). */
  readonly numberOutlineMm?: number | null | undefined;
}

export const NO_PRINTER_CHANGES: PrinterChanges = { course: null, colors: [], symbols: [] };


/** Symbolnumret som nyckel ("308" och "308.0" är samma). */
export const symbolCodeKey = (code: string) => { const [main = "", sub = "0"] = code.trim().split("."); return /^\d+$/.test(main) && /^\d+$/.test(sub) ? `${Number(main)}.${Number(sub)}` : code.trim(); };

/** Arrangörens symbolrader med tryckarens ovanpå (samma nummer ersätts). */
function mergedSymbols(base: readonly PrintSymbolOverride[] | undefined, own: readonly PrintSymbolOverride[] | undefined): PrintSymbolOverride[] {
  const mine = new Set((own ?? []).map(row => symbolCodeKey(row.code)));
  return [...(base ?? []).filter(row => !mine.has(symbolCodeKey(row.code))), ...(own ?? [])];
}

const percent = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
const isCmyk = (value: unknown): value is Cmyk100 => typeof value === "object" && value !== null
  && Object.keys(value).length === 4 && ["c", "m", "y", "k"].every(key => percent((value as Record<string, unknown>)[key]));
const isLighten = (value: unknown) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 100;

/** Samma värde (ordningen på nycklarna spelar ingen roll). */
function same(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left)) {
    const list = right as unknown[];
    return left.length === list.length && left.every((item, index) => same(item, list[index]));
  }
  const a = Object.entries(left).filter(([, value]) => value !== undefined);
  const b = Object.entries(right).filter(([, value]) => value !== undefined);
  return a.length === b.length && a.every(([key, value]) => same(value, (right as Record<string, unknown>)[key]));
}

/** En tryckarens rad: bara `match: { ocadIds: [id] }`, `cmyk` och `lighten`. */
function printerRow(row: unknown): number | undefined {
  if (typeof row !== "object" || row === null) return undefined;
  const { match, cmyk, lighten, ...rest } = row as MapColorSetting & Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !isCmyk(cmyk) || !isLighten(lighten)) return undefined;
  if (typeof match !== "object" || match === null || Object.keys(match).length !== 1) return undefined;
  const ids = (match as { ocadIds?: unknown }).ocadIds;
  if (!Array.isArray(ids) || ids.length !== 1 || !Number.isInteger(ids[0])) return undefined;
  return ids[0] as number;
}

/**
 * Tryckarens profil: arrangörens med banans CMYK utbytt och en rad per ändrad kartfärg först i `mapColors` (en rad med
 * OCAD-id går före arrangörens rader med mönster, och en tidigare rad före en senare: `mapColorAdjust`). Raden har både CMYK
 * och ljushet, så att färgen blir exakt den tryckaren ser i tabellen; dold och dekorfärg följer arrangörens rader.
 */
export function applyPrinterChanges(base: PrintProfile, changes: PrinterChanges): PrintProfile {
  const rows: MapColorSetting[] = changes.colors.map(change => ({ match: { ocadIds: [change.ocadId] },
    cmyk: { c: change.cmyk.c, m: change.cmyk.m, y: change.cmyk.y, k: change.cmyk.k }, lighten: change.lighten }));
  const symbols = (changes.symbols?.length ?? 0) > 0 ? mergedSymbols(base.symbols, changes.symbols) : base.symbols;
  const paper = changes.paper ? { c: changes.paper.c, m: changes.paper.m, y: changes.paper.y, k: changes.paper.k } : base.paper;
  const courseLineScale = changes.courseLineScale ?? base.courseLineScale;
  const numberOutlineMm = changes.numberOutlineMm ?? base.numberOutlineMm;
  return { ...base, course: changes.course ? { ...base.course, cmyk: { c: changes.course.c, m: changes.course.m, y: changes.course.y, k: changes.course.k } }
    : base.course, mapColors: [...rows, ...base.mapColors], ...(symbols !== undefined ? { symbols } : {}), ...(paper !== undefined ? { paper } : {}),
    ...(courseLineScale !== undefined ? { courseLineScale } : {}), ...(numberOutlineMm !== undefined ? { numberOutlineMm } : {}) };
}

/** Ändringarna i en tryckarens profil (motsatsen till `applyPrinterChanges`); undefined om profilen inte är en sådan. */
export function printerChangesOf(base: PrintProfile, next: PrintProfile): PrinterChanges | undefined {
  if (!printerChangesAllowed(base, next)) return undefined;
  const extra = next.mapColors.length - base.mapColors.length;
  const colors = next.mapColors.slice(0, extra).map(row => ({ ocadId: row.match.ocadIds![0]!, cmyk: row.cmyk!, lighten: row.lighten! }));
  const symbols = (next.symbols ?? []).filter(row => !(base.symbols ?? []).some(other => same(other, row)));
  return { course: same(next.course.cmyk, base.course.cmyk) ? null : next.course.cmyk, colors, symbols,
    ...(next.paper !== undefined && !same(next.paper, base.paper) ? { paper: next.paper } : {}),
    ...(next.courseLineScale !== undefined && next.courseLineScale !== base.courseLineScale ? { courseLineScale: next.courseLineScale } : {}),
    ...(next.numberOutlineMm !== undefined && next.numberOutlineMm !== base.numberOutlineMm ? { numberOutlineMm: next.numberOutlineMm } : {}) };
}

/**
 * Är `next` arrangörens profil `base` med bara tryckarens ändringar? Tillåtet: banans CMYK och rader först i `mapColors`
 * med exakt en kartfärg (OCAD-id, en gång var), CMYK och ljushet. Allt annat måste vara lika – också id och namn.
 */
export function printerChangesAllowed(base: PrintProfile, next: PrintProfile): boolean {
  if (typeof next !== "object" || next === null || !Array.isArray(next.mapColors) || typeof next.course !== "object" || next.course === null) return false;
  const { course: baseCourse, mapColors: baseRows, symbols: baseSymbols, paper: basePaper, courseLineScale: baseLine, numberOutlineMm: baseOutline, ...baseRest } = base;
  const { course: nextCourse, mapColors: nextRows, symbols: nextSymbols, paper: nextPaper, courseLineScale: nextLine, numberOutlineMm: nextOutline, ...nextRest } = next;
  if (!same(baseRest, nextRest)) return false;
  // Papperet, banans linjebredd (steg 2b) och numrens vita kant (2026-12-01): fritt inom gränserna, som `validatePrintProfile` prövar.
  if (!same(basePaper, nextPaper) || baseLine !== nextLine || baseOutline !== nextOutline) {
    try { validatePrintProfile({ ...base, paper: nextPaper, courseLineScale: nextLine, numberOutlineMm: nextOutline }); } catch { return false; }
  }
  // Symbolernas mått: tryckaren får ändra dem inom gränserna; en symbol i arrangörens profil behåller sitt namn.
  if (!same(baseSymbols, nextSymbols) && !printSymbolOverridesAllowed(baseSymbols, nextSymbols).ok) return false;
  // `same` hoppar över nycklar som är undefined: bara CMYK får skilja i banans färg.
  if (!isCmyk(nextCourse.cmyk) || !same({ ...baseCourse, cmyk: undefined }, { ...nextCourse, cmyk: undefined })) return false;
  const extra = nextRows.length - baseRows.length;
  if (extra < 0 || !same(nextRows.slice(extra), baseRows)) return false;
  const ids = new Set<number>();
  for (const row of nextRows.slice(0, extra)) {
    const id = printerRow(row);
    if (id === undefined || ids.has(id)) return false;
    ids.add(id);
  }
  return true;
}

/**
 * ADR-0231, tillägg: tryckarens sparade profil (`print_link_profile.data`). Färgerna sparas med nummer och namn, så att de kan
 * läggas på en annan karta; symbolernas mått med nummer och namn.
 */
export interface SavedPrinterColors {
  readonly course: Cmyk100 | null;
  readonly colors: readonly { readonly ocadId: number; readonly name: string; readonly cmyk: Cmyk100; readonly lighten: number }[];
  readonly symbols?: readonly PrintSymbolOverride[] | undefined;
  readonly paper?: PaperAdjust | undefined;
  readonly courseLineScale?: number | undefined;
  readonly numberOutlineMm?: number | undefined;
}

/** Ändringarna med färgernas namn ur kartans tabell (för att spara). */
export function savedPrinterColors(changes: PrinterChanges, colors: readonly { ocadId: number; name: string }[]): SavedPrinterColors {
  const names = new Map(colors.map(color => [color.ocadId, color.name]));
  return { course: changes.course, colors: changes.colors.map(change => ({ ocadId: change.ocadId, name: names.get(change.ocadId) ?? "", cmyk: change.cmyk,
    lighten: change.lighten })), ...((changes.symbols?.length ?? 0) > 0 ? { symbols: changes.symbols } : {}),
    ...(changes.paper ? { paper: changes.paper } : {}), ...(changes.courseLineScale != null ? { courseLineScale: changes.courseLineScale } : {}),
    ...(changes.numberOutlineMm != null ? { numberOutlineMm: changes.numberOutlineMm } : {}) };
}

/** Är värdet en sparad profil (som servern skrev)? Kontrolleras innan den öppnas. */
export function isSavedPrinterColors(value: unknown): value is SavedPrinterColors {
  if (typeof value !== "object" || value === null) return false;
  const { course, colors, symbols, paper, courseLineScale, numberOutlineMm, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !(course === null || isCmyk(course)) || !Array.isArray(colors) || colors.length > 500) return false;
  if (symbols !== undefined) { try { validatePrintSymbolOverrides(symbols); } catch { return false; } }
  if (paper !== undefined || courseLineScale !== undefined || numberOutlineMm !== undefined) {
    try { validatePrintProfile({ schemaVersion: 1, id: "x", name: "x", course: { cmyk: { c: 0, m: 0, y: 0, k: 0 }, spotName: "", overprint: false }, mapColors: [], rules: [],
      requirements: { pdfX: false, icc: false, trueOverprint: false }, paper, courseLineScale, numberOutlineMm }); } catch { return false; }
  }
  return colors.every(color => typeof color === "object" && color !== null && Number.isInteger((color as { ocadId?: unknown }).ocadId)
    && typeof (color as { name?: unknown }).name === "string" && isCmyk((color as { cmyk?: unknown }).cmyk) && isLighten((color as { lighten?: unknown }).lighten));
}

const normalName = (name: string) => name.trim().toLowerCase();

/**
 * En sparad profil på den här kartans färger: en färg med samma nummer och namn går först, annars samma namn (bara om namnet
 * finns en gång i kartan). Symbolerna matchas på nummer och namn. Färger och symboler som inte finns i kartan hoppas över och
 * redovisas med namn (symbolerna med nummer).
 */
export function matchSavedPrinterColors(saved: SavedPrinterColors, colors: readonly { ocadId: number; name: string }[],
  symbols: readonly (Pick<PrintableSymbol, "code" | "name"> & Partial<Pick<PrintableSymbol, "dimensions">>)[] = []): { changes: PrinterChanges; skipped: string[]; skippedSymbols: string[] } {
  const used = new Set<number>();
  const out: PrinterColorChange[] = [];
  const skipped: string[] = [];
  const byName = new Map<string, number[]>();
  for (const color of colors) byName.set(normalName(color.name), [...(byName.get(normalName(color.name)) ?? []), color.ocadId]);
  for (const row of saved.colors) {
    const exact = colors.find(color => color.ocadId === row.ocadId && normalName(color.name) === normalName(row.name));
    const named = byName.get(normalName(row.name));
    const target = exact?.ocadId ?? (named?.length === 1 ? named[0] : undefined);
    if (target === undefined || used.has(target)) { skipped.push(row.name || String(row.ocadId)); continue; }
    used.add(target);
    out.push({ ocadId: target, cmyk: row.cmyk, lighten: row.lighten });
  }
  const keptSymbols: PrintSymbolOverride[] = [], skippedSymbols: string[] = [];
  for (const row of saved.symbols ?? []) {
    const found = symbols.find(symbol => symbolCodeKey(symbol.code) === symbolCodeKey(row.code) && normalName(symbol.name) === normalName(row.name));
    // Mått som symbolen i den här kartan inte har (eller element som saknas) hoppas över: elementen matchas på plats i symbolen.
    const fitted = found?.dimensions ? fitPrintSymbolOverride({ ...row, code: found.code, name: found.name }, { dimensions: found.dimensions }).row : found && { ...row, code: found.code, name: found.name };
    if (fitted) keptSymbols.push(fitted); else skippedSymbols.push(`${row.code} ${row.name}`);
  }
  return { changes: { course: saved.course, colors: out.sort((a, b) => a.ocadId - b.ocadId), symbols: keptSymbols,
    ...(saved.paper ? { paper: saved.paper } : {}), ...(saved.courseLineScale !== undefined ? { courseLineScale: saved.courseLineScale } : {}),
    ...(saved.numberOutlineMm !== undefined ? { numberOutlineMm: saved.numberOutlineMm } : {}) }, skipped, skippedSymbols };
}
