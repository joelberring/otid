/**
 * ADR-0231: tryckarens länk (tryckläget, steg 1; papperet, linjebredden, numrens vita kant och banans sida per färg tillkom senare). Den som trycker får ändra exakt två saker i arrangörens utskriftsprofil:
 * kartfärgernas CMYK och ljushet (en rad per kartfärg, OCAD-id), banans CMYK och kartsymbolernas mått (`symbols`, kontrollerade
 * av `printSymbolOverridesAllowed`). Allt annat – dold, dekorfärg, banans lager,
 * normen, processfärgerna, tryckeriets tabell och besluten, reglerna och kraven – är arrangörens och måste vara oförändrat.
 * Servern bygger tryckarens profil med `applyPrinterChanges` och prövar den sedan med `printerChangesAllowed`, så att inget
 * annat än färgerna kan följa med från tryckaren.
 */
import { validatePrintProfile, type Cmyk100, type CourseSide, type MapColorSetting, type PaperAdjust, type PrintProfile } from "./print-profile";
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
  /**
   * Banans sida per kartfärg (ADR-0215, tillägg 2026-12-02): tryckarens val, som gäller före arrangörens (`courseSides`). Bara
   * färger där han valt något annat än det som gällde hos arrangören; saknas = inga.
   */
  readonly courseSides?: readonly PrinterCourseSide[] | undefined;
}

/** Tryckarens val av banans sida för en kartfärg. */
export interface PrinterCourseSide { readonly ocadId: number; readonly side: CourseSide }

/** Arrangörens val med tryckarens ovanpå; undefined om ingen av dem valt något. */
function mergedCourseSides(base: PrintProfile["courseSides"], own: readonly PrinterCourseSide[] | undefined): PrintProfile["courseSides"] {
  if ((own?.length ?? 0) === 0) return base;
  return { ...(base ?? {}), ...Object.fromEntries(own!.map(row => [row.ocadId, row.side])) };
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
  const courseSides = mergedCourseSides(base.courseSides, changes.courseSides);
  return { ...base, course: changes.course ? { ...base.course, cmyk: { c: changes.course.c, m: changes.course.m, y: changes.course.y, k: changes.course.k } }
    : base.course, mapColors: [...rows, ...base.mapColors], ...(symbols !== undefined ? { symbols } : {}), ...(paper !== undefined ? { paper } : {}),
    ...(courseLineScale !== undefined ? { courseLineScale } : {}), ...(numberOutlineMm !== undefined ? { numberOutlineMm } : {}),
    ...(courseSides !== undefined ? { courseSides } : {}) };
}

/** Ändringarna i en tryckarens profil (motsatsen till `applyPrinterChanges`); undefined om profilen inte är en sådan. */
export function printerChangesOf(base: PrintProfile, next: PrintProfile): PrinterChanges | undefined {
  if (!printerChangesAllowed(base, next)) return undefined;
  const extra = next.mapColors.length - base.mapColors.length;
  const colors = next.mapColors.slice(0, extra).map(row => ({ ocadId: row.match.ocadIds![0]!, cmyk: row.cmyk!, lighten: row.lighten! }));
  const symbols = (next.symbols ?? []).filter(row => !(base.symbols ?? []).some(other => same(other, row)));
  const baseSides: Readonly<Record<string, string>> = base.courseSides ?? {};
  const courseSides: PrinterCourseSide[] = Object.entries(next.courseSides ?? {}).filter(([id, side]) => baseSides[id] !== side)
    .map(([id, side]) => ({ ocadId: Number(id), side })).sort((a, b) => a.ocadId - b.ocadId);
  return { course: same(next.course.cmyk, base.course.cmyk) ? null : next.course.cmyk, colors, symbols,
    ...(next.paper !== undefined && !same(next.paper, base.paper) ? { paper: next.paper } : {}),
    ...(next.courseLineScale !== undefined && next.courseLineScale !== base.courseLineScale ? { courseLineScale: next.courseLineScale } : {}),
    ...(next.numberOutlineMm !== undefined && next.numberOutlineMm !== base.numberOutlineMm ? { numberOutlineMm: next.numberOutlineMm } : {}),
    ...(courseSides.length > 0 ? { courseSides } : {}) };
}

/**
 * Är `next` arrangörens profil `base` med bara tryckarens ändringar? Tillåtet: banans CMYK och rader först i `mapColors`
 * med exakt en kartfärg (OCAD-id, en gång var), CMYK och ljushet. Allt annat måste vara lika – också id och namn.
 */
export function printerChangesAllowed(base: PrintProfile, next: PrintProfile): boolean {
  if (typeof next !== "object" || next === null || !Array.isArray(next.mapColors) || typeof next.course !== "object" || next.course === null) return false;
  const { course: baseCourse, mapColors: baseRows, symbols: baseSymbols, paper: basePaper, courseLineScale: baseLine, numberOutlineMm: baseOutline,
    courseSides: baseSides, ...baseRest } = base;
  const { course: nextCourse, mapColors: nextRows, symbols: nextSymbols, paper: nextPaper, courseLineScale: nextLine, numberOutlineMm: nextOutline,
    courseSides: nextSides, ...nextRest } = next;
  if (!same(baseRest, nextRest)) return false;
  // Banans sida per färg (2026-12-02): tryckaren får välja om varje färg, men arrangörens val finns kvar som nycklar (hans gäller före).
  if (!same(baseSides, nextSides)) {
    try { validatePrintProfile({ ...base, courseSides: nextSides }); } catch { return false; }
    if (Object.keys(baseSides ?? {}).some(id => !(id in (nextSides ?? {})))) return false;
  }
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
  /** Banans sida per kartfärg (2026-12-02), med färgens namn som färgerna. */
  readonly courseSides?: readonly { readonly ocadId: number; readonly name: string; readonly side: CourseSide }[] | undefined;
}

/** Ändringarna med färgernas namn ur kartans tabell (för att spara). */
export function savedPrinterColors(changes: PrinterChanges, colors: readonly { ocadId: number; name: string }[]): SavedPrinterColors {
  const names = new Map(colors.map(color => [color.ocadId, color.name]));
  return { course: changes.course, colors: changes.colors.map(change => ({ ocadId: change.ocadId, name: names.get(change.ocadId) ?? "", cmyk: change.cmyk,
    lighten: change.lighten })), ...((changes.symbols?.length ?? 0) > 0 ? { symbols: changes.symbols } : {}),
    ...(changes.paper ? { paper: changes.paper } : {}), ...(changes.courseLineScale != null ? { courseLineScale: changes.courseLineScale } : {}),
    ...(changes.numberOutlineMm != null ? { numberOutlineMm: changes.numberOutlineMm } : {}),
    ...((changes.courseSides?.length ?? 0) > 0 ? { courseSides: changes.courseSides!.map(row => ({ ocadId: row.ocadId, name: names.get(row.ocadId) ?? "", side: row.side })) } : {}) };
}

/** Är värdet en sparad profil (som servern skrev)? Kontrolleras innan den öppnas. */
export function isSavedPrinterColors(value: unknown): value is SavedPrinterColors {
  if (typeof value !== "object" || value === null) return false;
  const { course, colors, symbols, paper, courseLineScale, numberOutlineMm, courseSides, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !(course === null || isCmyk(course)) || !Array.isArray(colors) || colors.length > 500) return false;
  if (courseSides !== undefined && !(Array.isArray(courseSides) && courseSides.length <= 500 && courseSides.every(row => typeof row === "object" && row !== null
    && Number.isInteger((row as { ocadId?: unknown }).ocadId) && typeof (row as { name?: unknown }).name === "string"
    && ((row as { side?: unknown }).side === "OVER" || (row as { side?: unknown }).side === "UNDER")))) return false;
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
  const out: PrinterColorChange[] = [];
  const skipped: string[] = [];
  const byName = new Map<string, number[]>();
  for (const color of colors) byName.set(normalName(color.name), [...(byName.get(normalName(color.name)) ?? []), color.ocadId]);
  /** Färgen i kartan för en sparad rad: samma nummer och namn, annars samma namn om det finns en gång; varje färg en gång. */
  const targetOf = (used: Set<number>) => (row: { ocadId: number; name: string }): number | undefined => {
    const exact = colors.find(color => color.ocadId === row.ocadId && normalName(color.name) === normalName(row.name));
    const named = byName.get(normalName(row.name));
    const target = exact?.ocadId ?? (named?.length === 1 ? named[0] : undefined);
    if (target === undefined || used.has(target)) { skipped.push(row.name || String(row.ocadId)); return undefined; }
    used.add(target);
    return target;
  };
  const colorTarget = targetOf(new Set<number>());
  for (const row of saved.colors) {
    const target = colorTarget(row);
    if (target !== undefined) out.push({ ocadId: target, cmyk: row.cmyk, lighten: row.lighten });
  }
  const sideTarget = targetOf(new Set<number>());
  const sides = (saved.courseSides ?? []).flatMap(row => { const target = sideTarget(row); return target === undefined ? [] : [{ ocadId: target, side: row.side }]; });
  const keptSymbols: PrintSymbolOverride[] = [], skippedSymbols: string[] = [];
  for (const row of saved.symbols ?? []) {
    const found = symbols.find(symbol => symbolCodeKey(symbol.code) === symbolCodeKey(row.code) && normalName(symbol.name) === normalName(row.name));
    // Mått som symbolen i den här kartan inte har (eller element som saknas) hoppas över: elementen matchas på plats i symbolen.
    const fitted = found?.dimensions ? fitPrintSymbolOverride({ ...row, code: found.code, name: found.name }, { dimensions: found.dimensions }).row : found && { ...row, code: found.code, name: found.name };
    if (fitted) keptSymbols.push(fitted); else skippedSymbols.push(`${row.code} ${row.name}`);
  }
  return { changes: { course: saved.course, colors: out.sort((a, b) => a.ocadId - b.ocadId), symbols: keptSymbols,
    ...(saved.paper ? { paper: saved.paper } : {}), ...(saved.courseLineScale !== undefined ? { courseLineScale: saved.courseLineScale } : {}),
    ...(saved.numberOutlineMm !== undefined ? { numberOutlineMm: saved.numberOutlineMm } : {}),
    ...(sides.length > 0 ? { courseSides: sides.sort((a, b) => a.ocadId - b.ocadId) } : {}) }, skipped: [...new Set(skipped)], skippedSymbols };
}
