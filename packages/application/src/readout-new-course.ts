import { and, desc, eq } from "drizzle-orm";
import type { ReadoutNewCourse } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { freeName } from "@o-tid/domain";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface ReadoutCreatedCourse {
  readonly courseId: string;
  readonly courseName: string;
  readonly classId: string;
  readonly className: string;
  readonly created: boolean;
}

/**
 * «Ny bana från stämplingarna» (PLAN.md steg 29 punkt 5, ägaren 2026-12-06): banan (version 1 med koderna, kontrollerna
 * skapas vid behov som i Snabbstart) och klassen (startstämpling) med avläsningssidans id:n. Samma id = samma bana och klass:
 * finns de redan i loppet ändras inget (en senare redigering av banan står kvar). Ett id i ett annat lopp är en konflikt.
 * Ett upptaget namn får nästa lediga nummer (två datorer utan nät kan båda ha föreslagit «Bana 3»). Anroparen har låst loppet
 * och kontrollerat att kontot är admin.
 */
export async function ensureReadoutCourse(tx: Transaction, raceId: string, classId: string, intent: ReadoutNewCourse,
  actor: { accountId: string; requestId: string }, now: Date)
  : Promise<{ status: "ok"; course: ReadoutCreatedCourse } | { status: "conflict" }> {
  const [course] = await tx.select({ id: schema.courses.id, raceId: schema.courses.raceId, name: schema.courses.name })
    .from(schema.courses).where(eq(schema.courses.id, intent.courseId));
  if (course && course.raceId !== raceId) return { status: "conflict" };
  const [raceClass] = await tx.select({ id: schema.classes.id, raceId: schema.classes.raceId, name: schema.classes.name })
    .from(schema.classes).where(eq(schema.classes.id, classId));
  if (raceClass && raceClass.raceId !== raceId) return { status: "conflict" };
  let courseName = course?.name;
  let versionId: string;
  if (course) {
    const [latest] = await tx.select({ id: schema.courseVersions.id }).from(schema.courseVersions)
      .where(eq(schema.courseVersions.courseId, course.id)).orderBy(desc(schema.courseVersions.version)).limit(1);
    if (!latest) throw new Error("Banan saknar version");
    versionId = latest.id;
  } else {
    const [usedVersion] = await tx.select({ id: schema.courseVersions.id }).from(schema.courseVersions)
      .where(eq(schema.courseVersions.id, intent.courseVersionId));
    if (usedVersion) return { status: "conflict" };
    const names = await tx.select({ name: schema.courses.name }).from(schema.courses).where(eq(schema.courses.raceId, raceId));
    courseName = freeName(intent.courseName, names.map((row) => row.name));
    await tx.insert(schema.courses).values({ id: intent.courseId, raceId, name: courseName });
    await tx.insert(schema.courseVersions).values({ id: intent.courseVersionId, courseId: intent.courseId, version: 1 });
    for (const [index, code] of intent.controlCodes.entries()) {
      await tx.insert(schema.controls).values({ raceId, code }).onConflictDoNothing();
      const [control] = await tx.select({ id: schema.controls.id }).from(schema.controls)
        .where(and(eq(schema.controls.raceId, raceId), eq(schema.controls.code, code)));
      if (!control) throw new Error("Kontrollen kunde inte skapas");
      await tx.insert(schema.courseControls).values({ courseVersionId: intent.courseVersionId, controlId: control.id, sequence: index + 1 });
    }
    versionId = intent.courseVersionId;
  }
  let className = raceClass?.name;
  if (!raceClass) {
    const names = await tx.select({ name: schema.classes.name }).from(schema.classes).where(eq(schema.classes.raceId, raceId));
    className = freeName(intent.className, names.map((row) => row.name));
    await tx.insert(schema.classes).values({ id: classId, raceId, name: className, courseVersionId: versionId, startRule: "PUNCH" });
  }
  const created = !course || !raceClass;
  if (created) {
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "class", entityId: classId, actorKind: "USER_ACCOUNT",
      actorId: actor.accountId, requestId: actor.requestId, action: "READOUT_COURSE_CLASS_CREATED", before: null, after: { courseId: intent.courseId, courseVersionId: versionId,
        courseName, className, controlCodes: intent.controlCodes, courseCreated: !course, classCreated: !raceClass }, createdAt: now });
  }
  return { status: "ok", course: { courseId: intent.courseId, courseName: courseName!, classId, className: className!, created } };
}
