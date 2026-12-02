import type { PrintJob } from "@o-tid/contracts";
import {
  BUILT_IN_PRINT_PROFILES, courseSidesOf, decisionFor, effectiveSourceMapColors, MAP_OWN_PRINT_PROFILE_ID, mapColorAdjust, officePrintProfile, pressOrder,
  printProfileColorKey, proposeColorMatches, referenceRow, sourceMapColors, SUPERSEDED_PRINT_PROFILES, withDecision, withPaper, type Cmyk100, type ColorDecision,
  type ColorProposal, type CourseSide, type MapColorSetting, type PressNorm, type PrintProfile, type ReferenceTable
} from "@o-tid/course-setting";
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import { lightened, linkColors, sameCmyk, type PrinterColorRow } from "./print-link-colors";

/**
 * ADR-0215, tillägg 2026-11-30: arrangörens färgtabell (samma som tryckarens, ADR-0231). «Fyll i från» lägger in kartfilens
 * eller BL:s värden i tävlingens profil; en ändring i tabellen blir en rad `{ match: { ocadIds: [id] }, cmyk, lighten }` först i
 * `mapColors` (som tryckarens), och en rad som blir lika med det «Fyll i från» gav tas bort. BL:s val per färg lagras som förut
 * i `colorDecisions`, så att äldre tävlingars godkända beslut visas som de är. Ren logik utan React.
 */
export type FillSource = "FILE" | "BL_FOREST" | "BL_SPRINT";

/** Den senaste inbyggda BL-profilen för skog eller sprint. */
export function blProfileFor(kind: "FOREST" | "SPRINT", builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES): PrintProfile {
  const found = builtIn.find(item => item.reference?.kind === kind && !SUPERSEDED_PRINT_PROFILES[item.id]);
  if (!found) throw new Error(`Ingen BL-profil för ${kind}`);
  return found;
}

/** Den inbyggda profil som tävlingens profil bygger på (sig själv för en inbyggd); undefined för en helt egen. */
export const baseProfileOf = (profile: PrintProfile, builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES) =>
  builtIn.find(item => item.id === (profile.basedOn ?? profile.id));

/** Varifrån profilens värden kommer: kartfilen, BL skog eller BL sprint; undefined = en annan (egen, kontorsskrivare …). */
export function sourceOf(profile: PrintProfile): FillSource | undefined {
  if (profile.reference) return profile.reference.kind === "SPRINT" ? "BL_SPRINT" : "BL_FOREST";
  if (profile.id === MAP_OWN_PRINT_PROFILE_ID || profile.basedOn === MAP_OWN_PRINT_PROFILE_ID) return "FILE";
  return undefined;
}

/** Kartfärgen som en rad gäller ensam (`match: { ocadIds: [id] }` och inget annat), annars undefined. */
function ownColor(row: MapColorSetting): number | undefined {
  const keys = Object.entries(row.match).filter(([, value]) => value !== undefined).map(([key]) => key);
  return keys.length === 1 && keys[0] === "ocadIds" && row.match.ocadIds?.length === 1 ? row.match.ocadIds[0] : undefined;
}
const handValues = (row: MapColorSetting) => row.cmyk !== undefined || row.lighten !== undefined;

/** Kartfärgerna som är ändrade för hand (en egen rad med CMYK eller ljushet). */
export function handColors(profile: PrintProfile): Set<number> {
  return new Set(profile.mapColors.flatMap(row => { const id = ownColor(row); return id !== undefined && handValues(row) ? [id] : []; }));
}

/** Banans färg som «Fyll i från» gav (den inbyggda profilens); undefined för en helt egen profil. */
const courseBase = (profile: PrintProfile, builtIn: readonly PrintProfile[]) => baseProfileOf(profile, builtIn)?.course.cmyk;
export const courseChanged = (profile: PrintProfile, builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES) => {
  const base = courseBase(profile, builtIn);
  return base !== undefined && !sameCmyk(base, profile.course.cmyk);
};

/** Statusraden: varifrån färgerna kommer och hur många som är ändrade för hand (banan räknas som en). */
export function colorStatus(profile: PrintProfile, builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES): { source: FillSource | undefined; name: string; hand: number } {
  return { source: sourceOf(profile), name: profile.name, hand: handColors(profile).size + (courseChanged(profile, builtIn) ? 1 : 0) };
}

/** Inställningar som inte är färger och följer med när man fyller i på nytt. */
const KEPT = ["courseLayer", "pressNorm", "numbersOnTop", "passagesOnTop", "courseSides", "numberOutlineMm", "paper", "courseLineScale", "symbols"] as const;

/** BL:s val för kartans använda färger: säker matchning ger BL:s rad, övriga filens värde (`row: null`). Bara färger utan beslut med `only`. */
export function fillDecisions(table: ReferenceTable, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>,
  existing: readonly ColorDecision[] = [], onlyMissing = false): ColorDecision[] {
  let out = onlyMissing ? [...existing] : [];
  for (const proposal of proposeColorMatches(table, sourceMapColors(colors, usage))) {
    if (proposal.unused || (onlyMissing && decisionFor(out, proposal.color))) continue;
    out = withDecision(out, proposal.color, proposal.confidence === "SAFE" ? proposal.row : null);
  }
  return out.sort((a, b) => a.ocadId - b.ocadId);
}

/**
 * «Fyll i från»: kartfilens färger (den färdiga «Kartans egna färger») eller BL:s tabell för skog eller sprint, med färgordningen,
 * normen, papperet och måtten kvar. Kartfilen utan något kvar att spara är den färdiga profilen (bara att välja).
 */
export function fillProfile(current: PrintProfile, source: FillSource, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>,
  builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES): PrintProfile {
  const base = source === "FILE" ? builtIn.find(item => item.id === MAP_OWN_PRINT_PROFILE_ID)! : blProfileFor(source === "BL_SPRINT" ? "SPRINT" : "FOREST", builtIn);
  // Banans lager: saknas = överst (Purple Pens sätt), så att «Lägg banan i normens färgordning» följer med som den är ikryssad.
  const kept = { ...Object.fromEntries(KEPT.flatMap(key => current[key] !== undefined ? [[key, current[key]]] : [])), courseLayer: current.courseLayer ?? "TOP" } as Partial<PrintProfile>;
  if (!base.reference && KEPT.every(key => JSON.stringify(kept[key]) === JSON.stringify(base[key]))) return base;
  if (!base.reference) return { ...base, ...kept, id: `${base.id}-tavling`, name: `${base.name} – tävlingens`, basedOn: base.id };
  return { ...base, ...kept, id: `${base.id}-godkand`, name: `${base.name} – godkänd för kartan`, basedOn: base.id,
    colorDecisions: fillDecisions(base.reference, colors, usage) };
}

/** Äldre tävlingar: färger utan BL-val får det «Fyll i från» skulle ge (säker rad eller filens värde); andra val ändras inte. */
export function fillMissing(profile: PrintProfile, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>): PrintProfile {
  if (!profile.reference) return profile;
  return { ...profile, colorDecisions: fillDecisions(profile.reference, colors, usage, profile.colorDecisions ?? [], true) };
}

/** Använda färger som saknar BL-val (äldre tävlingar som inte godkänt alla); de trycks med filens värde. */
export function missingDecisions(profile: PrintProfile, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>): number {
  if (!profile.reference) return 0;
  return proposeColorMatches(profile.reference, sourceMapColors(colors, usage)).filter(item => !item.unused && !decisionFor(profile.colorDecisions, item.color)).length;
}

/** En profil som går att spara: en färdig kopieras (BL med `-godkand` som förut, andra med `-tavling`). */
export function workingCopy(profile: PrintProfile, builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES): PrintProfile {
  if (!builtIn.some(item => item.id === profile.id)) return profile;
  return profile.reference ? { ...profile, id: `${profile.id}-godkand`, name: `${profile.name} – godkänd för kartan`, basedOn: profile.id, colorDecisions: profile.colorDecisions ?? [] }
    : { ...profile, id: `${profile.id}-tavling`, name: `${profile.name} – tävlingens`, basedOn: profile.id };
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const percentOf = (cmyk: { c: number; m: number; y: number; k: number }): Cmyk100 =>
  ({ c: round1(cmyk.c * 100), m: round1(cmyk.m * 100), y: round1(cmyk.y * 100), k: round1(cmyk.k * 100) });

/** Värdet en färg får utan sin egna rad (det «Fyll i från» gav, med BL-valet och profilens mönster): CMYK i procent och ljushet. */
export function baseValue(profile: PrintProfile, color: { ocadId: number; name: string; cmyk: Cmyk100 }): { cmyk: Cmyk100; lighten: number } {
  const without = { ...profile, mapColors: profile.mapColors.filter(row => ownColor(row) !== color.ocadId) };
  const adjust = mapColorAdjust(without, [{ id: color.ocadId, name: color.name }])[color.ocadId];
  return { cmyk: adjust?.cmyk ? percentOf(adjust.cmyk) : color.cmyk, lighten: round1((adjust?.lighten ?? 0) * 100) };
}

/**
 * Tabellens rader: kartans använda färger i OCAD:s ordning. Före = kartfilens färg, fälten = värdet som gäller, Efter = det som
 * trycks (ljusheten och papperet inräknade, som `mapColorAdjust` och PDF:en). `changed` = ändrad för hand.
 */
export function colorRows(profile: PrintProfile, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>): PrinterColorRow[] {
  const list = linkColors(colors, usage);
  const adjust = mapColorAdjust(profile, list.map(color => ({ id: color.ocadId, name: color.name })));
  const hand = handColors(profile);
  return list.map(color => {
    const setting = adjust[color.ocadId];
    const cmyk = setting?.cmyk ? percentOf(setting.cmyk) : color.cmyk, lighten = round1((setting?.lighten ?? 0) * 100);
    return { ocadId: color.ocadId, name: color.name, before: color.cmyk, beforeShown: color.cmyk, cmyk, lighten,
      after: withPaper(lightened(cmyk, lighten), profile.paper), changed: hand.has(color.ocadId), hidden: setting?.hidden === true };
  });
}

/**
 * En färg ändrad för hand (null = tillbaka till det «Fyll i från» gav). Raden läggs först i `mapColors`; blir värdet lika med
 * grundvärdet tas den bort. Dold och dekorfärg från en äldre egen rad för färgen följer med.
 */
export function withColor(profile: PrintProfile, color: { ocadId: number; name: string; cmyk: Cmyk100 }, cmyk: Cmyk100 | null, lighten = 0): PrintProfile {
  const own = profile.mapColors.filter(row => ownColor(row) === color.ocadId);
  const others = profile.mapColors.filter(row => ownColor(row) !== color.ocadId);
  const hidden = own.find(row => row.hidden !== undefined)?.hidden;
  const spot = own.find(row => row.spot !== undefined)?.spot;
  const base = baseValue(profile, color);
  const same = cmyk === null || (sameCmyk(cmyk, base.cmyk) && round1(lighten) === base.lighten);
  const row: MapColorSetting = { match: { ocadIds: [color.ocadId] }, ...(same ? {} : { cmyk: { c: cmyk.c, m: cmyk.m, y: cmyk.y, k: cmyk.k }, lighten: round1(lighten) }),
    ...(hidden !== undefined ? { hidden } : {}), ...(spot !== undefined ? { spot } : {}) };
  return { ...profile, mapColors: Object.keys(row).length > 1 ? [row, ...others] : others };
}

/** Banans färg (null = den inbyggda profilens). */
export function withCourse(profile: PrintProfile, cmyk: Cmyk100 | null, builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES): PrintProfile {
  const next = cmyk ?? courseBase(profile, builtIn) ?? profile.course.cmyk;
  return { ...profile, course: { ...profile.course, cmyk: { c: next.c, m: next.m, y: next.y, k: next.k } } };
}

/** «Återställ alla»: inga färger för hand och banan som «Fyll i från» gav. */
export function withoutHand(profile: PrintProfile, builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES): PrintProfile {
  const rows = profile.mapColors.flatMap(row => {
    if (ownColor(row) === undefined || !handValues(row)) return [row];
    const rest: MapColorSetting = { match: row.match, ...(row.hidden !== undefined ? { hidden: row.hidden } : {}), ...(row.spot !== undefined ? { spot: row.spot } : {}) };
    return Object.keys(rest).length > 1 ? [rest] : [];
  });
  return withCourse({ ...profile, mapColors: rows }, null, builtIn);
}

/** Byt BL-rad för en färg (null = filens värde); färgens värden för hand tas bort, så att BL-raden syns. */
export function withBlRow(profile: PrintProfile, color: MapColor, usage: ReadonlyMap<number, ColorUsage>, row: string | null): PrintProfile {
  if (!profile.reference) return profile;
  if (row !== null && !referenceRow(profile.reference, row)?.cmyk) throw new Error(`Raden ${row} har inga värden`);
  const source = sourceMapColors([color], usage)[0]!;
  const cleared = withColor(profile, { ocadId: color.id, name: color.name, cmyk: source.cmyk }, null);
  return { ...cleared, colorDecisions: withDecision(profile.colorDecisions, source, row).sort((a, b) => a.ocadId - b.ocadId) };
}

/** BL-kolumnen: raden som gäller (null = filens värde, undefined = inget val) och raderna att välja, bäst först. */
export interface BlChoice { readonly current: string | null | undefined; readonly proposed: string | null; readonly options: readonly { id: string; name: string; cmyk: Cmyk100 }[] }

export function blChoices(profile: PrintProfile, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>): Map<number, BlChoice> {
  const table = profile.reference;
  if (!table) return new Map();
  const rows = table.rows.filter(item => item.cmyk && item.role !== "REGISTRATION");
  return new Map(proposeColorMatches(table, sourceMapColors(colors, usage)).map((proposal: ColorProposal) => {
    const best = proposal.candidates.flatMap(id => rows.filter(item => item.id === id));
    const options = [...best, ...rows.filter(item => !best.includes(item))].map(item => ({ id: item.id, name: item.name, cmyk: item.cmyk! }));
    return [proposal.color.ocadId, { current: decisionFor(profile.colorDecisions, proposal.color)?.row, proposed: proposal.row, options }];
  }));
}

/** Klara PDF:er som gjordes med andra färger än de som gäller nu (kontorsskrivarens ljusning räknas som samma färger). */
export function stalePdfCount(jobs: readonly Pick<PrintJob, "status" | "profileKey">[], profile: PrintProfile): number {
  const keys = new Set([printProfileColorKey(profile), printProfileColorKey(officePrintProfile(profile, { lighten: true }))]);
  return jobs.filter(job => job.status === "DONE" && job.profileKey !== undefined && !keys.has(job.profileKey)).length;
}

/**
 * Kolumnen «Banan» (ADR-0215, tillägg 2026-12-02): per kartfärg profilens val (`courseSides`) och normens förval (`pressOrder`
 * utan valen), med profilens färgjusteringar som PDF:en. Tom när banan ligger överst.
 */
export function courseSideCells(profile: PrintProfile, colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>, norm: PressNorm)
  : Map<number, { value: CourseSide | undefined; defaultSide: CourseSide }> {
  if (profile.courseLayer !== "REFERENCE" || colors.length === 0) return new Map();
  const own = courseSidesOf(profile);
  const classes = pressOrder(effectiveSourceMapColors(colors, usage, mapColorAdjust(profile, colors)), norm).classes;
  return new Map(classes.map(item => [item.ocadId, { value: own.get(item.ocadId), defaultSide: item.defaultSide }]));
}

/** Banans sida för en färg: lika med förvalet (eller null) tar bort valet; utan val kvar försvinner `courseSides`. */
export function withCourseSide(profile: PrintProfile, ocadId: number, side: CourseSide | null, defaultSide: CourseSide | undefined): PrintProfile {
  const rest = Object.fromEntries(Object.entries(profile.courseSides ?? {}).filter(([id]) => Number(id) !== ocadId)) as Record<number, CourseSide>;
  const next = side === null || side === defaultSide ? rest : { ...rest, [ocadId]: side };
  const without = Object.fromEntries(Object.entries(profile).filter(([key]) => key !== "courseSides")) as unknown as PrintProfile;
  return Object.keys(next).length > 0 ? { ...without, courseSides: next } : without;
}
