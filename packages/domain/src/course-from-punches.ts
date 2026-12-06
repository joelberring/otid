import { prepareReadoutForEvaluation } from "./station-corrections";
import type { EvaluationReadout, RaceSnapshot } from "./types";

/**
 * «Ny bana från stämplingarna» (PLAN.md steg 29 punkt 5, ägaren 2026-12-06, som i MeOS): en okänd bricka blir en ny bana för
 * små tävlingar utan banor i förväg. Förslaget är brickans kontrollkoder i stämplingsordning:
 *
 * - samma stämplingar som bedömningen räknar (`prepareReadoutForEvaluation`: oröjd bricka och tidsjusteringar),
 * - bara stämplingar mellan start och mål när brickan har dem (stämpling före start eller efter mål betyder inget),
 * - samma kod flera gånger i rad (dubbelstämpling) blir en kontroll; samma kod senare igen (fjäril, slinga) står kvar.
 *
 * Start och mål är inte kontroller i banornas modell (de är brickans start- och målstämpling), så de ingår aldrig i koderna.
 * Felstämplingar stryks inte här: banan kan redigeras efteråt och då räknas de avlästa om.
 */
export function courseCodesFromPunches(readout: EvaluationReadout, snapshot: RaceSnapshot): number[] {
  const prepared = prepareReadoutForEvaluation(readout, snapshot).readout;
  const start = instant(prepared.startPunchedAt);
  const finish = instant(prepared.finishPunchedAt);
  const codes: number[] = [];
  for (const punch of prepared.punches) {
    const at = instant(punch.punchedAt);
    if (at !== undefined && ((start !== undefined && at < start) || (finish !== undefined && at > finish))) continue;
    if (!Number.isInteger(punch.code) || punch.code <= 0) continue;
    if (codes.at(-1) !== punch.code) codes.push(punch.code);
  }
  return codes;
}

function instant(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

/**
 * Ett namn som inte är upptaget (utan hänsyn till skiftläge, som databasens unika index): namnet självt, annars med nästa
 * lediga nummer – «Öppen» → «Öppen 2», «Bana 3» → «Bana 4».
 */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((value) => value.trim().toLocaleLowerCase("sv")));
  const wanted = name.trim();
  if (!used.has(wanted.toLocaleLowerCase("sv"))) return wanted;
  const numbered = /^(.*?)\s*(\d+)$/.exec(wanted);
  const base = numbered ? numbered[1]! : wanted;
  for (let number = numbered ? Number(numbered[2]) + 1 : 2; ; number += 1) {
    const candidate = base ? `${base} ${number}` : String(number);
    if (!used.has(candidate.toLocaleLowerCase("sv"))) return candidate;
  }
}

/** Förslagets bannamn: «Bana N» med N = antalet banor + 1, eller nästa lediga. */
export function proposedCourseName(snapshot: { readonly courses: readonly { readonly name: string }[] }): string {
  return freeName(`Bana ${snapshot.courses.length + 1}`, snapshot.courses.map((course) => course.name));
}

/** Förslagets klassnamn: «Öppen», eller «Öppen 2» … när det namnet redan finns (en befintlig klass har alltid en bana). */
export function proposedClassName(snapshot: { readonly classes: readonly { readonly name: string }[] }): string {
  return freeName("Öppen", snapshot.classes.map((raceClass) => raceClass.name));
}

/** En ny bana med klass ur stämplingarna, med id:n som klienten skapat (samma id = samma bana och klass). */
export interface CourseFromPunches {
  readonly courseId: string;
  readonly courseVersionId: string;
  readonly classId: string;
  readonly courseName: string;
  readonly className: string;
  readonly controlCodes: readonly number[];
  readonly createdAt: string;
}

/**
 * Ögonblicksbilden med banan och klassen (startstämpling), så att nästa bricka med samma stämplingar hittar banan i den vanliga
 * bästa-passningen (`rankClassesByCourseFit`) – i avläsningen även utan nät. Finns klassen eller banan redan (samma id) gäller
 * den som finns.
 */
export function withCourseFromPunches(snapshot: RaceSnapshot, course: CourseFromPunches): RaceSnapshot {
  const existingCourse = snapshot.courses.find((candidate) => candidate.id === course.courseId);
  const courses = existingCourse ? snapshot.courses : [...snapshot.courses, {
    id: course.courseId, raceId: snapshot.race.id, name: course.courseName,
    versions: [{ id: course.courseVersionId, courseId: course.courseId, version: 1, createdAt: course.createdAt,
      controls: course.controlCodes.map((controlCode, index) => ({ id: `${course.courseVersionId}:${index + 1}`,
        courseVersionId: course.courseVersionId, controlId: `${snapshot.race.id}:${controlCode}`, sequence: index + 1, controlCode })) }]
  }];
  if (snapshot.classes.some((candidate) => candidate.id === course.classId)) return existingCourse ? snapshot : { ...snapshot, courses };
  const versionId = existingCourse ? existingCourse.versions.at(-1)?.id ?? course.courseVersionId : course.courseVersionId;
  return { ...snapshot, courses, classes: [...snapshot.classes, { id: course.classId, raceId: snapshot.race.id, name: course.className,
    courseVersionId: versionId, startRule: "PUNCH" }] };
}
