import type { PrintLinkColor } from "@o-tid/contracts";
import {
  applyPrinterChanges, courseSidesOf, mapColorAdjust, PAPER_ADJUST_LIMIT, withPaper, type Cmyk100, type CourseSide, type MapColorAdjust, type PaperAdjust,
  type PrinterChanges, type PrintProfile
} from "@o-tid/course-setting";

/**
 * ADR-0231: tryckarens färgtabell (som OCAD:s Karta → Färger). En rad per kartfärg i OCAD:s ordning (överst först) med
 * färgen före (arrangörens profil på kartfilens färg, ljusheten inräknad) och efter (tryckarens CMYK och ljushet). Ren logik
 * utan React, så att den kan provas.
 */
export interface PrinterColorRow {
  readonly ocadId: number;
  readonly name: string;
  readonly before: Cmyk100;
  /** Värdena i fälten: tryckarens CMYK och ljushet, eller färgen före och 0. */
  readonly cmyk: Cmyk100;
  readonly lighten: number;
  /** Färgrutorna: före med arrangörens papper, efter med tryckarens (steg 2b; fälten har värdena utan papperet). */
  readonly beforeShown: Cmyk100;
  readonly after: Cmyk100;
  readonly changed: boolean;
  /** Arrangören har dolt färgen i utskriften (den trycks inte). */
  readonly hidden: boolean;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number) => Math.max(0, Math.min(100, value));
/** Färgen med ljusheten inräknad (som `effectiveSourceMapColors`). */
export function lightened(cmyk: Cmyk100, lighten: number): Cmyk100 {
  const factor = 1 - Math.max(-100, Math.min(100, lighten)) / 100;
  return { c: round1(clamp(cmyk.c * factor)), m: round1(clamp(cmyk.m * factor)), y: round1(clamp(cmyk.y * factor)), k: round1(clamp(cmyk.k * factor)) };
}
const percentOf = (adjust: MapColorAdjust | undefined, file: Cmyk100): Cmyk100 => adjust?.cmyk
  ? { c: adjust.cmyk.c * 100, m: adjust.cmyk.m * 100, y: adjust.cmyk.y * 100, k: adjust.cmyk.k * 100 } : file;

export function sameCmyk(left: Cmyk100, right: Cmyk100): boolean {
  return round1(left.c) === round1(right.c) && round1(left.m) === round1(right.m) && round1(left.y) === round1(right.y) && round1(left.k) === round1(right.k);
}

/** Färgerna före: arrangörens profil på kartans färger. */
export function beforeColors(base: PrintProfile, colors: readonly PrintLinkColor[]): Map<number, { cmyk: Cmyk100; hidden: boolean }> {
  const adjust = mapColorAdjust(base, colors.map(color => ({ id: color.ocadId, name: color.name })));
  return new Map(colors.map(color => {
    const setting = adjust[color.ocadId];
    return [color.ocadId, { cmyk: lightened(percentOf(setting, color.cmyk), (setting?.lighten ?? 0) * 100), hidden: setting?.hidden === true }];
  }));
}

/** Papperet som gäller: tryckarens om han ändrat det, annars arrangörens. */
export const paperOf = (base: PrintProfile, changes: PrinterChanges): PaperAdjust | undefined => changes.paper ?? base.paper;

export function printerRows(base: PrintProfile, colors: readonly PrintLinkColor[], changes: PrinterChanges): PrinterColorRow[] {
  const before = beforeColors(base, colors);
  const paper = paperOf(base, changes);
  return colors.map(color => {
    const start = before.get(color.ocadId)!;
    const change = changes.colors.find(row => row.ocadId === color.ocadId);
    const cmyk = change?.cmyk ?? start.cmyk, lighten = change?.lighten ?? 0;
    return { ocadId: color.ocadId, name: color.name, before: start.cmyk, beforeShown: withPaper(start.cmyk, base.paper), cmyk, lighten,
      after: withPaper(lightened(cmyk, lighten), paper), changed: change !== undefined, hidden: start.hidden };
  });
}

/** Ändringarna utan ett valfritt fält (allt annat följer med). */
const withoutChange = (changes: PrinterChanges, key: "paper" | "courseLineScale" | "numberOutlineMm" | "courseSides"): PrinterChanges =>
  Object.fromEntries(Object.entries(changes).filter(([name]) => name !== key)) as unknown as PrinterChanges;

const NO_PAPER: PaperAdjust = { c: 0, m: 0, y: 0, k: 0 };
/** Nytt papper (null = arrangörens). Lika med arrangörens tas bort, så att «ändrad» bara visas när något skiljer. */
export function withPaperChange(changes: PrinterChanges, base: PrintProfile, paper: PaperAdjust | null): PrinterChanges {
  const rest = withoutChange(changes, "paper");
  const before = base.paper ?? NO_PAPER;
  if (!paper || (paper.c === before.c && paper.m === before.m && paper.y === before.y && paper.k === before.k)) return rest;
  return { ...rest, paper };
}
/** Papperets procentenheter ur ett fält: −30…30 med högst en decimal (komma, punkt, minus eller −). */
export function parsePaper(value: string): number | undefined {
  const text = value.trim().replace(",", ".").replace("−", "-").replace(/^\+/, "");
  if (!/^-?\d{1,2}(\.\d)?$/.test(text)) return undefined;
  const number = Number(text);
  return Math.abs(number) <= PAPER_ADJUST_LIMIT ? number : undefined;
}

/**
 * Ny ändring av en kartfärg. En rad som blir lika med färgen före (och ljushet 0) tas bort, så att «ändrad» bara visas
 * när något verkligen skiljer.
 */
export function withColorChange(changes: PrinterChanges, before: Cmyk100, ocadId: number, cmyk: Cmyk100 | null, lighten = 0): PrinterChanges {
  const others = changes.colors.filter(row => row.ocadId !== ocadId);
  if (!cmyk || (sameCmyk(cmyk, before) && lighten === 0)) return { ...changes, colors: others };
  return { ...changes, colors: [...others, { ocadId, cmyk, lighten }].sort((a, b) => a.ocadId - b.ocadId) };
}

export function withCourseChange(changes: PrinterChanges, before: Cmyk100, cmyk: Cmyk100 | null): PrinterChanges {
  return { ...changes, course: cmyk && !sameCmyk(cmyk, before) ? cmyk : null };
}

/** Kartans justering för förhandsvisningen före och efter (samma regler som PDF:en, `mapColorAdjust`). */
export function previewAdjust(base: PrintProfile, colors: readonly PrintLinkColor[], changes: PrinterChanges | null)
  : Record<number, MapColorAdjust> {
  return mapColorAdjust(changes ? applyPrinterChanges(base, changes) : base, colors.map(color => ({ id: color.ocadId, name: color.name })));
}

/** Ett tal i ett fält: 0–100 (eller −100…100 för ljushet) med högst en decimal, komma eller punkt. undefined = ogiltigt. */
export function parsePercent(value: string, signed = false): number | undefined {
  const text = value.trim().replace(",", ".").replace("−", "-");
  if (!/^-?\d{1,3}(\.\d)?$/.test(text)) return undefined;
  const number = Number(text);
  return number >= (signed ? -100 : 0) && number <= 100 ? number : undefined;
}

/** Talet som det skrivs i fältet (svenskt decimalkomma). */
export const percentText = (value: number, language: "sv" | "en" = "sv") => {
  const text = String(round1(value));
  return language === "sv" ? text.replace(".", ",") : text;
};

/**
 * Kartans färger till länken: de som används i kartan (alla om användningen inte är känd), i OCAD:s ordning (överst först,
 * lägst rang), med kartfilens CMYK i procent och normens förval för banans sida (`defaults`, 2026-12-02) när det finns.
 */
export function linkColors(colors: readonly { id: number; name: string; rank: number; cmyk: { c: number; m: number; y: number; k: number } }[],
  usage: ReadonlyMap<number, unknown>, defaults?: ReadonlyMap<number, CourseSide>): PrintLinkColor[] {
  const used = usage.size === 0 ? colors : colors.filter(color => usage.has(color.id));
  return [...used].sort((a, b) => a.rank - b.rank || a.id - b.id).map(color => {
    const side = defaults?.get(color.id);
    return { ocadId: color.id, name: color.name.slice(0, 200),
      cmyk: { c: round1(color.cmyk.c * 100), m: round1(color.cmyk.m * 100), y: round1(color.cmyk.y * 100), k: round1(color.cmyk.k * 100) }, ...(side ? { side } : {}) };
  });
}

/**
 * Tryckarens kolumn «Banan»: det som gäller (hans val, annars arrangörens) och normens förval ur länken (saknas i äldre länkar).
 */
export function printerSide(base: PrintProfile, changes: PrinterChanges, color: PrintLinkColor): { value: CourseSide | undefined; defaultSide: CourseSide | undefined } {
  const own = changes.courseSides?.find(row => row.ocadId === color.ocadId)?.side;
  return { value: own ?? courseSidesOf(base).get(color.ocadId), defaultSide: color.side };
}

/**
 * Tryckarens val av banans sida (null = «Förval»). Lika med det som gäller hos arrangören (hans val eller förvalet) tas bort, så
 * att bara verkliga ändringar sparas; arrangörens val ligger kvar under.
 */
export function withSideChange(changes: PrinterChanges, base: PrintProfile, color: PrintLinkColor, side: CourseSide | null): PrinterChanges {
  const others = (changes.courseSides ?? []).filter(row => row.ocadId !== color.ocadId);
  const organizer = courseSidesOf(base).get(color.ocadId) ?? color.side;
  const rest = withoutChange(changes, "courseSides");
  const next = side === null || side === organizer ? others : [...others, { ocadId: color.ocadId, side }].sort((a, b) => a.ocadId - b.ocadId);
  return next.length > 0 ? { ...rest, courseSides: next } : rest;
}

/** Ny faktor på banans linjebredd (null = arrangörens). Lika med arrangörens tas bort. */
export function withCourseLineChange(changes: PrinterChanges, base: number | undefined, scale: number | null): PrinterChanges {
  const rest = withoutChange(changes, "courseLineScale");
  return scale === null || Math.abs(scale - (base ?? 1)) < 1e-9 ? rest : { ...rest, courseLineScale: scale };
}

/** Ny vit kant runt kontrollnumren (mm; 0 = ingen, null = arrangörens). Lika med arrangörens tas bort. */
export function withNumberOutlineChange(changes: PrinterChanges, base: number | undefined, value: number | null): PrinterChanges {
  const rest = withoutChange(changes, "numberOutlineMm");
  return value === null || Math.abs(value - (base ?? 0)) < 1e-9 ? rest : { ...rest, numberOutlineMm: value };
}
