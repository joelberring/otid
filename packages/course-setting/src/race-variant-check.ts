/**
 * Ägaren 2026-12-01 ("löparen ska alltid ha samma gaffling på kartan som i programmet"): en karta som skrivs ut för
 * tävlingen ska ha samma kontroller som tävlingen bedömer löparen mot. Banläggningens variant och tävlingens variant med
 * samma kod kan glida isär: «Ordna nycklarna» utan en följande «Överför», en gren som tagits bort (gamla "xC" är då den
 * förra "xD"), ändringar i tävlingens egen gafflingsredigerare eller kontrollkoder som ändrats efter överföringen.
 *
 * Jämförelsen är kontrollkoderna i ordning (utan start och mål), som överföringen för över dem (`courseSettingProjection`).
 * Banorna paras på namnet (överföringen ger tävlingens bana banläggningens namn). En bana som tävlingen inte har (inte
 * överförd), en poängbana (ordningen spelar ingen roll) och en bortvald variant (ingen löpare får den) jämförs inte.
 */
import { allCourseVariantList } from "./summary";
import type { CourseSettingDocument } from "./types";

/** Tävlingens kontrollföljd för en bana (variantCode null = ogafflad), en rad per banversion som används. */
export interface RaceCourseControls {
  readonly courseName: string;
  readonly variantCode: string | null;
  readonly controlCodes: readonly number[];
}

export interface RaceVariantDifference {
  readonly courseName: string;
  /** null = den ogafflade banan. */
  readonly variantCode: string | null;
}

const normalized = (name: string) => name.trim().toLocaleLowerCase("sv-SE");
const sameCodes = (race: readonly number[], document: readonly string[]) =>
  race.length === document.length && race.every((code, index) => String(code) === document[index]);

/**
 * Skiljer sig banläggningens bana (och variant) från tävlingens? Ger banan och varianten när kontrollerna inte är desamma
 * (eller när tävlingen inte har varianten), annars undefined. `variantCode` saknas = banan utan variant: jämförs bara när
 * banan är ogafflad i banläggningen.
 */
export function raceVariantDifference(document: CourseSettingDocument, race: readonly RaceCourseControls[], courseId: string,
  variantCode: string | undefined): RaceVariantDifference | undefined {
  const course = document.courses.find(row => row.id === courseId);
  if (!course || course.kind === "SCORE") return undefined;
  const rows = race.filter(row => normalized(row.courseName) === normalized(course.name));
  if (rows.length === 0) return undefined;
  let variants;
  try { variants = allCourseVariantList(document, courseId); } catch { return undefined; }
  const forked = variants.length > 1 || (variants[0] !== undefined && variants[0].code !== "");
  if (variantCode !== undefined && variantCode !== "") {
    const own = variants.find(row => row.code === variantCode);
    if (!own || own.excluded) return undefined;
    const matching = rows.filter(row => row.variantCode === variantCode);
    return matching.length === 0 || matching.some(row => !sameCodes(row.controlCodes, own.controlCodes))
      ? { courseName: course.name, variantCode } : undefined;
  }
  if (forked || !variants[0]) return undefined;
  const own = variants[0];
  return rows.some(row => row.variantCode !== null || !sameCodes(row.controlCodes, own.controlCodes))
    ? { courseName: course.name, variantCode: null } : undefined;
}

/** Kartorna som skiljer sig (en rad per bana och variant, i kartornas ordning). */
export function raceVariantDifferences(document: CourseSettingDocument, race: readonly RaceCourseControls[],
  items: readonly { readonly course: string; readonly variant?: string | undefined }[]): RaceVariantDifference[] {
  const seen = new Map<string, RaceVariantDifference | undefined>();
  const out: RaceVariantDifference[] = [];
  for (const item of items) {
    const key = `${item.course}|${item.variant ?? ""}`;
    if (seen.has(key)) continue;
    const found = raceVariantDifference(document, race, item.course, item.variant);
    seen.set(key, found);
    if (found) out.push(found);
  }
  return out;
}

/** Beskedet (servern och sidan) när banläggningen och tävlingen skiljer sig för en variant. */
export function raceVariantDifferenceMessage(difference: RaceVariantDifference): string {
  const what = difference.variantCode === null ? difference.courseName : `${difference.courseName} variant ${difference.variantCode}`;
  return `${what}: banläggningen och tävlingen har olika kontroller. Kör «Överför till tävlingen» (eller ångra ändringen) innan kartorna skrivs ut.`;
}
