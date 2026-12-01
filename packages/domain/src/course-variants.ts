import { deriveCourseForking } from "./course-forking";
import { createRandom, shuffle } from "./seeded-random";
import type { CourseVariant, CourseVersion, RaceSnapshot } from "./types";

/**
 * Gafflingar (ADR-0169 beslut 2). En banversion kan ha flera varianter med var sin
 * hel kontrollföljd. Klassen pekar på banan och löparen bär sin variants kod.
 * Utan varianter fungerar allt som tidigare. Funktionerna här är rena.
 */

/** Banversionens varianter i visningsordning (tom lista = inte gafflad). */
export function courseVariantsOf(version: CourseVersion): readonly CourseVariant[] {
  return [...(version.variants ?? [])].sort((left, right) => left.sequence - right.sequence ||
    (left.code < right.code ? -1 : left.code > right.code ? 1 : 0));
}

/** Varianten med koden, om banversionen har den. */
export function assignedCourseVariant(version: CourseVersion, code: string | undefined | null): CourseVariant | undefined {
  if (code === undefined || code === null) return undefined;
  return version.variants?.find((variant) => variant.code === code);
}

export function courseVariantControlCodes(variant: CourseVariant): number[] {
  return [...variant.controls].sort((left, right) => left.sequence - right.sequence).map((control) => control.controlCode);
}

/** Banversionen som löparen springer: stafettsträckans egen bana, annars klassens (steg 47). */
export function entryCourseVersionId(entry: { readonly courseVersionId?: string | undefined },
  raceClass: { readonly courseVersionId: string }): string {
  return entry.courseVersionId ?? raceClass.courseVersionId;
}

function versionById(snapshot: RaceSnapshot, courseVersionId: string): CourseVersion | undefined {
  for (const course of snapshot.courses) {
    const version = course.versions.find((candidate) => candidate.id === courseVersionId);
    if (version) return version;
  }
  return undefined;
}

/**
 * Kontrollföljden som löparen ska springa: tilldelad variant, annars banans första
 * variant (gafflad bana utan tilldelning) eller banans egen kontrollföljd.
 */
export function entryCourseControls(snapshot: RaceSnapshot, entryId: string):
  { readonly variantCode?: string; readonly assigned: boolean; readonly controlCodes: readonly number[] } | undefined {
  const entry = snapshot.entries.find((candidate) => candidate.id === entryId);
  const raceClass = entry && snapshot.classes.find((candidate) => candidate.id === entry.classId);
  const version = raceClass && versionById(snapshot, entryCourseVersionId(entry, raceClass));
  if (!entry || !version) return undefined;
  const assigned = assignedCourseVariant(version, entry.courseVariantCode);
  if (assigned) return { variantCode: assigned.code, assigned: true, controlCodes: courseVariantControlCodes(assigned) };
  const first = courseVariantsOf(version)[0];
  if (first) return { variantCode: first.code, assigned: false, controlCodes: courseVariantControlCodes(first) };
  return { assigned: false, controlCodes: [...version.controls].sort((left, right) => left.sequence - right.sequence)
    .map((control) => control.controlCode) };
}

/** Ändpunkt för en sträcka: start, en kontrollkod eller mål. */
export type CourseLegPoint = "START" | "FINISH" | number;

export interface UnevenCourseLeg {
  readonly from: CourseLegPoint;
  readonly to: CourseLegPoint;
  /** Varianterna som har sträckan (en kod per förekomst). */
  readonly variantCodes: readonly string[];
}

function legKey(from: CourseLegPoint, to: CourseLegPoint): string {
  return `${from}>${to}`;
}

/**
 * Gafflingskontroll: varje variant ska innehålla samma sträckor (start–kontroll,
 * kontroll–kontroll och kontroll–mål), lika många gånger, men gärna i olika ordning.
 * Ger sträckorna som inte förekommer lika många gånger i alla varianter. Tom lista =
 * varianterna täcker samma sträckor.
 */
export function unevenCourseVariantLegs(variants: readonly { readonly code: string; readonly controlCodes: readonly number[] }[]): UnevenCourseLeg[] {
  if (variants.length < 2) return [];
  const legs = new Map<string, { from: CourseLegPoint; to: CourseLegPoint; counts: Map<string, number>; order: number }>();
  for (const variant of variants) {
    const points: CourseLegPoint[] = ["START", ...variant.controlCodes, "FINISH"];
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1]!, to = points[index]!;
      const key = legKey(from, to);
      const leg = legs.get(key) ?? { from, to, counts: new Map<string, number>(), order: legs.size };
      leg.counts.set(variant.code, (leg.counts.get(variant.code) ?? 0) + 1);
      legs.set(key, leg);
    }
  }
  const uneven: UnevenCourseLeg[] = [];
  for (const leg of [...legs.values()].sort((left, right) => left.order - right.order)) {
    const counts = variants.map((variant) => leg.counts.get(variant.code) ?? 0);
    if (counts.every((count) => count === counts[0])) continue;
    uneven.push({ from: leg.from, to: leg.to, variantCodes: variants.flatMap((variant) =>
      Array.from({ length: leg.counts.get(variant.code) ?? 0 }, () => variant.code)) });
  }
  return uneven;
}

/** En variants kontrollföljd: underlaget för att jämna ut gafflingspunkterna. */
export interface CourseVariantControls { readonly code: string; readonly controlCodes: readonly number[] }

/**
 * Nycklarna för variantens val vid varje gafflingspunkt ("punkt:val"), härledda ur kontrollföljderna. Undefined när
 * banan inte har två varianter. Fel 2026-11-22: med fler varianter än löpare (16 varianter, 6 löpare) jämnade
 * fördelningen bara ut antalet per variant, så att en gaffling kunde bli A 5, B 1.
 */
export function courseVariantForkKeys(variants: readonly CourseVariantControls[] | undefined): Map<string, readonly string[]> | undefined {
  if (!variants || variants.length < 2) return undefined;
  const { choices } = deriveCourseForking(variants);
  return new Map(variants.map((variant) => [variant.code, (choices.get(variant.code) ?? [])
    .flatMap((choice, index) => choice === null ? [] : [`${index}:${JSON.stringify(choice)}`])] as const));
}

/** Löpare per val vid gafflingspunkterna, för de koder som räknas. */
function forkKeyCounts(keys: ReadonlyMap<string, readonly string[]> | undefined, codes: readonly (string | null | undefined)[]): Map<string, number> {
  const counts = new Map<string, number>();
  if (!keys) return counts;
  for (const code of codes) for (const key of (code ? keys.get(code) : undefined) ?? []) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

function forkScore(keys: ReadonlyMap<string, readonly string[]> | undefined, counts: ReadonlyMap<string, number>, code: string): number {
  return (keys?.get(code) ?? []).reduce((sum, key) => sum + (counts.get(key) ?? 0), 0);
}

/**
 * Koden som används minst. Bland lika använda väljs den vars val vid gafflingspunkterna har minst löpare (när
 * kontrollföljderna är kända), så att varje gaffling blir jämn även med färre löpare än varianter; därefter den
 * första i variantordningen.
 */
export function leastUsedCourseVariant(variantCodes: readonly string[], usedCodes: readonly (string | null | undefined)[],
  variants?: readonly CourseVariantControls[]): string | undefined {
  return nextCourseVariants(variantCodes, usedCodes, 1, variants)[0];
}

/**
 * Varianterna som de nästa `count` efteranmälda i klassen får, i ordning: var och en den minst använda
 * (`leastUsedCourseVariant`) räknat med de tidigare. Samma funktion ger efteranmälans variant (count 1), de lediga
 * starttidernas varianter och klassens reservkartor (fel 2026-11-30: reserven trycktes per variant, så att en
 * efteranmäld kunde få en variant utan karta). Tom när klassen inte är gafflad.
 */
export function nextCourseVariants(variantCodes: readonly string[], usedCodes: readonly (string | null | undefined)[], count: number,
  variants?: readonly CourseVariantControls[]): string[] {
  const keys = courseVariantForkKeys(variants);
  const points = forkKeyCounts(keys, usedCodes.filter((code) => code && variantCodes.includes(code)));
  const counts = new Map(variantCodes.map((code) => [code, 0]));
  for (const code of usedCodes) if (code && counts.has(code)) counts.set(code, counts.get(code)! + 1);
  const result: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let best: { code: string; count: number; score: number } | undefined;
    for (const code of variantCodes) {
      const used = counts.get(code)!;
      const score = forkScore(keys, points, code);
      if (!best || used < best.count || (used === best.count && score < best.score)) best = { code, count: used, score };
    }
    if (!best) break;
    result.push(best.code);
    counts.set(best.code, best.count + 1);
    for (const key of keys?.get(best.code) ?? []) points.set(key, (points.get(key) ?? 0) + 1);
  }
  return result;
}

export interface CourseVariantRunner {
  readonly entryId: string;
  /** Nuvarande kod, om löparen har en. En kod som banan inte har räknas som saknad. */
  readonly variantCode: string | null;
  /** Varianten som löparens avläsning passar, om löparen redan läst ut. */
  readonly readoutVariantCode?: string | null;
}

/**
 * Fördelar varianter på löpare som saknar giltig variant, jämnt och deterministiskt
 * med fröet. Löpare som har läst ut får varianten som avläsningen passar (så att
 * resultatet inte ändras). Övriga blandas med fröet och får den minst använda
 * varianten; lika antal avgörs av en lottad variantordning. Ger nya koder per deltagare.
 */
export function distributeCourseVariants(input: {
  readonly seed: number;
  readonly variantCodes: readonly string[];
  readonly runners: readonly CourseVariantRunner[];
  /** Kontrollföljderna: bland lika använda varianter väljs den som jämnar ut gafflingspunkterna. */
  readonly variants?: readonly CourseVariantControls[];
}): Map<string, string> {
  const assigned = new Map<string, string>();
  if (input.variantCodes.length === 0) return assigned;
  const valid = new Set(input.variantCodes);
  const counts = new Map(input.variantCodes.map((code) => [code, 0]));
  const sorted = [...input.runners].sort((left, right) => left.entryId < right.entryId ? -1 : left.entryId > right.entryId ? 1 : 0);
  const open: CourseVariantRunner[] = [];
  for (const runner of sorted) {
    if (runner.variantCode !== null && valid.has(runner.variantCode)) {
      counts.set(runner.variantCode, counts.get(runner.variantCode)! + 1);
    } else if (runner.readoutVariantCode && valid.has(runner.readoutVariantCode)) {
      assigned.set(runner.entryId, runner.readoutVariantCode);
      counts.set(runner.readoutVariantCode, counts.get(runner.readoutVariantCode)! + 1);
    } else {
      open.push(runner);
    }
  }
  const keys = courseVariantForkKeys(input.variants);
  const points = forkKeyCounts(keys, [...counts.entries()].flatMap(([code, count]) => Array<string>(count).fill(code)));
  const random = createRandom(input.seed);
  const order = shuffle(input.variantCodes, random);
  for (const runner of shuffle(open, random)) {
    let best = order[0]!;
    for (const code of order) {
      const fewer = counts.get(code)! - counts.get(best)!;
      if (fewer < 0 || (fewer === 0 && forkScore(keys, points, code) < forkScore(keys, points, best))) best = code;
    }
    assigned.set(runner.entryId, best);
    counts.set(best, counts.get(best)! + 1);
    for (const key of keys?.get(best) ?? []) points.set(key, (points.get(key) ?? 0) + 1);
  }
  return assigned;
}

/** Ögonblicksbilden med löparnas nya varianter (null tar bort varianten). */
export function withProposedEntryVariants(snapshot: RaceSnapshot, variants: ReadonlyMap<string, string | null>): RaceSnapshot {
  return {
    ...snapshot,
    entries: snapshot.entries.map((entry) => {
      if (!variants.has(entry.id)) return entry;
      const code = variants.get(entry.id)!;
      const rest = { ...entry };
      delete (rest as { courseVariantCode?: string }).courseVariantCode;
      return code === null ? rest : { ...rest, courseVariantCode: code };
    })
  };
}

/**
 * Varianten som ett sparat resultat hör till: löparens variant om banversionen har den,
 * annars den variant där flest av sträcktidernas kontroller finns i ordning (vid lika
 * den första). Används för att visa ett gafflat resultat mot rätt kontrollföljd.
 */
export function storedResultCourseVariant<T extends { readonly code: string; readonly controlCodes: readonly number[] }>(
  variants: readonly T[], assignedCode: string | null | undefined, splitCodes: readonly number[]): T | undefined {
  const assigned = variants.find((variant) => variant.code === assignedCode);
  if (assigned) return assigned;
  let best: { variant: T; matched: number } | undefined;
  for (const variant of variants) {
    let index = 0, matched = 0;
    for (const code of splitCodes) {
      const found = variant.controlCodes.indexOf(code, index);
      if (found >= 0) { matched += 1; index = found + 1; }
    }
    if (!best || matched > best.matched) best = { variant, matched };
  }
  return best?.variant;
}

export interface RebalanceRunner {
  readonly entryId: string;
  readonly variantCode: string;
  /** Avläst (eller med resultat): behåller sin variant men räknas. */
  readonly fixed: boolean;
}

/**
 * "Fördela om jämnt" (fel 2026-11-22): flyttar så få löpare som möjligt tills varje gafflingspunkt och varje variant är
 * så jämn som det går. En flytt i taget, den som minskar ojämnheten mest (antal per variant väger tyngst, sedan antal per
 * val vid gafflingspunkterna, kvadratsumma); lika avgörs av fröets ordning. Fasta löpare flyttas aldrig. Ger bara de
 * löpare som får en ny kod.
 */
export function rebalanceCourseVariants(input: {
  readonly seed: number;
  readonly variants: readonly CourseVariantControls[];
  readonly runners: readonly RebalanceRunner[];
}): Map<string, string> {
  const keys = courseVariantForkKeys(input.variants);
  const codes = input.variants.map((variant) => variant.code);
  const valid = new Set(codes);
  const runners = input.runners.filter((runner) => valid.has(runner.variantCode))
    .sort((left, right) => left.entryId < right.entryId ? -1 : left.entryId > right.entryId ? 1 : 0);
  const current = new Map(runners.map((runner) => [runner.entryId, runner.variantCode]));
  const variantCounts = new Map(codes.map((code) => [code, 0]));
  for (const code of current.values()) variantCounts.set(code, variantCounts.get(code)! + 1);
  const points = forkKeyCounts(keys, [...current.values()]);
  const random = createRandom(input.seed);
  const order = shuffle(codes, random);
  const movable = shuffle(runners.filter((runner) => !runner.fixed), random);
  const VARIANT_WEIGHT = 1_000;
  // Ändringen i kvadratsumman när en löpare flyttas från `from` till `to`.
  const delta = (from: string, to: string): number => {
    const a = variantCounts.get(from)!, b = variantCounts.get(to)!;
    let change = VARIANT_WEIGHT * (((a - 1) ** 2 + (b + 1) ** 2) - (a ** 2 + b ** 2));
    const leaving = keys?.get(from) ?? [], joining = keys?.get(to) ?? [];
    const shared = new Set(leaving.filter((key) => joining.includes(key)));
    for (const key of leaving) if (!shared.has(key)) { const n = points.get(key) ?? 0; change += (n - 1) ** 2 - n ** 2; }
    for (const key of joining) if (!shared.has(key)) { const n = points.get(key) ?? 0; change += (n + 1) ** 2 - n ** 2; }
    return change;
  };
  const limit = movable.length * 4 + 10;
  for (let step = 0; step < limit; step += 1) {
    let best: { entryId: string; from: string; to: string; change: number } | undefined;
    for (const runner of movable) {
      const from = current.get(runner.entryId)!;
      for (const to of order) {
        if (to === from) continue;
        const change = delta(from, to);
        if (change < 0 && (!best || change < best.change)) best = { entryId: runner.entryId, from, to, change };
      }
    }
    if (!best) break;
    current.set(best.entryId, best.to);
    variantCounts.set(best.from, variantCounts.get(best.from)! - 1);
    variantCounts.set(best.to, variantCounts.get(best.to)! + 1);
    for (const key of keys?.get(best.from) ?? []) points.set(key, (points.get(key) ?? 0) - 1);
    for (const key of keys?.get(best.to) ?? []) points.set(key, (points.get(key) ?? 0) + 1);
  }
  const changed = new Map<string, string>();
  for (const runner of runners) if (current.get(runner.entryId) !== runner.variantCode) changed.set(runner.entryId, current.get(runner.entryId)!);
  return changed;
}
