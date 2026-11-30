/**
 * ADR-0231: tryckarens länk (tryckläget, steg 1). Den som trycker får ändra exakt två saker i arrangörens utskriftsprofil:
 * kartfärgernas CMYK och ljushet (en rad per kartfärg, OCAD-id) och banans CMYK. Allt annat – dold, dekorfärg, banans lager,
 * normen, processfärgerna, tryckeriets tabell och besluten, reglerna och kraven – är arrangörens och måste vara oförändrat.
 * Servern bygger tryckarens profil med `applyPrinterChanges` och prövar den sedan med `printerChangesAllowed`, så att inget
 * annat än färgerna kan följa med från tryckaren.
 */
import type { Cmyk100, MapColorSetting, PrintProfile } from "./print-profile";

/** Tryckarens ändring av en kartfärg: färgen som den ska tryckas (CMYK 0–100) och ljushet −100…100 (positivt ljusare). */
export interface PrinterColorChange { readonly ocadId: number; readonly cmyk: Cmyk100; readonly lighten: number }
/** Tryckarens ändringar: banans färg (null = arrangörens) och kartfärgerna. */
export interface PrinterChanges { readonly course: Cmyk100 | null; readonly colors: readonly PrinterColorChange[] }

export const NO_PRINTER_CHANGES: PrinterChanges = { course: null, colors: [] };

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
  return { ...base, course: changes.course ? { ...base.course, cmyk: { c: changes.course.c, m: changes.course.m, y: changes.course.y, k: changes.course.k } }
    : base.course, mapColors: [...rows, ...base.mapColors] };
}

/** Ändringarna i en tryckarens profil (motsatsen till `applyPrinterChanges`); undefined om profilen inte är en sådan. */
export function printerChangesOf(base: PrintProfile, next: PrintProfile): PrinterChanges | undefined {
  if (!printerChangesAllowed(base, next)) return undefined;
  const extra = next.mapColors.length - base.mapColors.length;
  const colors = next.mapColors.slice(0, extra).map(row => ({ ocadId: row.match.ocadIds![0]!, cmyk: row.cmyk!, lighten: row.lighten! }));
  return { course: same(next.course.cmyk, base.course.cmyk) ? null : next.course.cmyk, colors };
}

/**
 * Är `next` arrangörens profil `base` med bara tryckarens ändringar? Tillåtet: banans CMYK och rader först i `mapColors`
 * med exakt en kartfärg (OCAD-id, en gång var), CMYK och ljushet. Allt annat måste vara lika – också id och namn.
 */
export function printerChangesAllowed(base: PrintProfile, next: PrintProfile): boolean {
  if (typeof next !== "object" || next === null || !Array.isArray(next.mapColors) || typeof next.course !== "object" || next.course === null) return false;
  const { course: baseCourse, mapColors: baseRows, ...baseRest } = base;
  const { course: nextCourse, mapColors: nextRows, ...nextRest } = next;
  if (!same(baseRest, nextRest)) return false;
  const { cmyk: _baseCmyk, ...baseCourseRest } = baseCourse;
  const { cmyk: nextCmyk, ...nextCourseRest } = nextCourse;
  if (!isCmyk(nextCmyk) || !same(baseCourseRest, nextCourseRest)) return false;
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
