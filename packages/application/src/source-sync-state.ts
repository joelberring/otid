import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import { loadCourseVersionVariants } from "./course-variants";
import { effectiveEntryDeadline } from "@o-tid/domain";
import type { CurrentState } from "./source-sync-model";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Tävlingens nuvarande klasser, deltagare, lag och banor (gällande versioner) för skillnaderna. */
export async function loadCurrentState(tx: Transaction, raceId: string): Promise<CurrentState> {
  const [race] = await tx.select({ raceDate: schema.races.raceDate, timeZone: schema.events.timeZone,
    entryDeadline: schema.races.entryDeadline }).from(schema.races)
    .innerJoin(schema.events, eq(schema.events.id, schema.races.eventId)).where(eq(schema.races.id, raceId));
  if (!race) throw new Error("Loppet saknas");
  const courseRows = await tx.select({ id: schema.courses.id, name: schema.courses.name, externalSource: schema.courses.externalSource,
    externalId: schema.courses.externalId, lengthMeters: schema.courses.lengthMeters, climbMeters: schema.courses.climbMeters })
    .from(schema.courses).where(eq(schema.courses.raceId, raceId)).orderBy(asc(schema.courses.name));
  const versions = await tx.selectDistinctOn([schema.courseVersions.courseId], { id: schema.courseVersions.id,
    courseId: schema.courseVersions.courseId, version: schema.courseVersions.version, excludedVariants: schema.courseVersions.excludedVariants })
    .from(schema.courseVersions)
    .innerJoin(schema.courses, eq(schema.courses.id, schema.courseVersions.courseId)).where(eq(schema.courses.raceId, raceId))
    .orderBy(asc(schema.courseVersions.courseId), desc(schema.courseVersions.version));
  const versionByCourse = new Map(versions.map(row => [row.courseId, row]));
  const controls = await tx.select({ courseVersionId: schema.courseControls.courseVersionId, code: schema.controls.code })
    .from(schema.courseControls).innerJoin(schema.controls, eq(schema.controls.id, schema.courseControls.controlId))
    .where(eq(schema.controls.raceId, raceId)).orderBy(asc(schema.courseControls.courseVersionId), asc(schema.courseControls.sequence));
  const variants = await loadCourseVersionVariants(tx, versions.map(row => row.id));
  const courses = courseRows.flatMap(course => {
    const version = versionByCourse.get(course.id);
    return version ? [{ ...course, versionId: version.id, version: version.version,
      controlCodes: controls.filter(row => row.courseVersionId === version.id).map(row => row.code),
      variants: variants.get(version.id) ?? [], ...(version.excludedVariants?.length ? { excludedVariants: version.excludedVariants } : {}) }] : [];
  });
  const versionToCourse = new Map<string, string>();
  for (const row of await tx.select({ id: schema.courseVersions.id, courseId: schema.courseVersions.courseId }).from(schema.courseVersions)
    .innerJoin(schema.courses, eq(schema.courses.id, schema.courseVersions.courseId)).where(eq(schema.courses.raceId, raceId))) {
    versionToCourse.set(row.id, row.courseId);
  }
  const legs = await tx.select({ classId: schema.relayLegs.classId, leg: schema.relayLegs.leg }).from(schema.relayLegs)
    .where(eq(schema.relayLegs.raceId, raceId));
  const classes = (await tx.select({ id: schema.classes.id, name: schema.classes.name, externalSource: schema.classes.externalSource,
    externalId: schema.classes.externalId, courseVersionId: schema.classes.courseVersionId, startRule: schema.classes.startRule,
    sourceName: schema.classes.sourceName, maxEntries: schema.classes.maxEntries })
    .from(schema.classes).where(eq(schema.classes.raceId, raceId)).orderBy(asc(schema.classes.name), asc(schema.classes.id)))
    .map(row => ({ ...row, courseId: versionToCourse.get(row.courseVersionId)!, legCount: legs.filter(leg => leg.classId === row.id).length }));

  const entryRows = await tx.select({ id: schema.entries.id, classId: schema.entries.classId, givenName: schema.entries.givenName,
    familyName: schema.entries.familyName, organisationName: schema.entries.organisationName, externalSource: schema.entries.externalSource,
    externalId: schema.entries.externalId, teamId: schema.entries.teamId, relayLeg: schema.entries.relayLeg, version: schema.entries.version,
    struckAt: schema.entries.struckAt, withdrawalKind: schema.entries.withdrawalKind, withdrawalSource: schema.entries.withdrawalSource,
    courseVariantCode: schema.entries.courseVariantCode })
    .from(schema.entries).where(eq(schema.entries.raceId, raceId)).orderBy(asc(schema.entries.familyName), asc(schema.entries.givenName));
  const allCards = await tx.select({ entryId: schema.cardAssignments.entryId, cardNumber: schema.cardAssignments.cardNumber,
    active: schema.cardAssignments.active }).from(schema.cardAssignments).where(eq(schema.cardAssignments.raceId, raceId))
    .orderBy(asc(schema.cardAssignments.createdAt), asc(schema.cardAssignments.id));
  const cards = allCards.filter(row => row.active);
  // Den senaste kopplingen per deltagare (för en struken den släppta brickan), för återställning.
  const lastCard = new Map(allCards.map(row => [row.entryId, row.cardNumber]));
  const readCards = new Set((await tx.selectDistinct({ cardNumber: schema.cardReadouts.cardNumber }).from(schema.cardReadouts)
    .where(eq(schema.cardReadouts.raceId, raceId))).map(row => row.cardNumber));
  const heads = await tx.selectDistinctOn([schema.resultRevisions.entryId], { entryId: schema.resultRevisions.entryId,
    status: schema.resultRevisions.status, cause: schema.resultRevisions.cause, actorAccountId: schema.resultRevisions.actorAccountId }).from(schema.resultRevisions).where(eq(schema.resultRevisions.raceId, raceId))
    .orderBy(asc(schema.resultRevisions.entryId), desc(schema.resultRevisions.revision), desc(schema.resultRevisions.id));
  const headByEntry = new Map(heads.map(row => [row.entryId, row]));
  const entries = entryRows.map(({ struckAt, ...entry }) => {
    const active = cards.filter(row => row.entryId === entry.id);
    const cardNumber = active.length === 1 ? active[0]!.cardNumber : null;
    const head = headByEntry.get(entry.id);
    // Ett borttaget ej start (återställd efter en avanmälan) räknas inte som resultat; revisionen bär ej start-statusen
    // men lämnar löparen utan gällande resultat.
    const removedDns = head?.cause === "MANUAL_DID_NOT_START_WITHDRAWAL";
    return { ...entry, cardNumber, readOut: cardNumber !== null && readCards.has(cardNumber),
      hasResult: head !== undefined && !removedDns, didNotStart: head?.status === "DNS" && !removedDns,
      // ADR-0170 tillägg 2026-12-05: Eventor-uppdateringen sätter ej start utan konto.
      didNotStartFromSync: head?.status === "DNS" && head.cause === "MANUAL_DID_NOT_START" && head.actorAccountId === null,
      struck: struckAt !== null, lastCardNumber: lastCard.get(entry.id) ?? null };
  });
  const teams = await tx.select({ id: schema.teams.id, classId: schema.teams.classId, name: schema.teams.name,
    organisationName: schema.teams.organisationName, externalSource: schema.teams.externalSource, externalId: schema.teams.externalId })
    .from(schema.teams).where(eq(schema.teams.raceId, raceId)).orderBy(asc(schema.teams.number));
  const pointRows = await tx.select({ code: schema.controls.code, points: schema.controls.points }).from(schema.controls)
    .where(and(eq(schema.controls.raceId, raceId), isNotNull(schema.controls.points)));
  const controlPoints = new Map(pointRows.map(row => [row.code, row.points!]));
  const entryDeadline = effectiveEntryDeadline({ raceDate: race.raceDate, timeZone: race.timeZone, explicit: race.entryDeadline });
  return { timeZone: race.timeZone, raceDate: race.raceDate, entryDeadline, classes, entries, teams, courses, controlPoints };
}

/** Avlästa löpare per klass (för om en ändring av klassens bana påverkar resultat). */
export function readOutByClass(state: CurrentState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of state.entries) if (entry.readOut) counts.set(entry.classId, (counts.get(entry.classId) ?? 0) + 1);
  return counts;
}
