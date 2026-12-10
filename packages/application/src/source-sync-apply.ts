import { randomUUID } from "node:crypto";
import { canAddClassEntry } from "./class-capacity-guard";
import { raceDefaultStartRule } from "./race-start-rule";
import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import { syncConsequenceSchema, type SyncConsequence } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import {
  parseRaceClock, withProposedClass, withProposedClassSetup, withProposedCourse,
  withProposedCourseVersion, withProposedEntryClasses, withRogainingSettings, type RaceSnapshot
} from "@o-tid/domain";
import { storeControlMapPositions, storeControlPositions, storeCourseEnds } from "./course-positions";
import { insertCourseVersionControls, leastUsedVariantForClass, variantAfterClassChange } from "./course-variants";
import { applyEntryDecision } from "./entry-status";
import { strikeEntryRow } from "./race-removal";
import { courseFileVariantChanges, reassignVanishedVariants, renameTransferredVariants, type CourseFileVariantChange } from "./course-file-variant-changes";
import { importLegCourses, importPersonCourseAssignments, importTeamCourseAssignments } from "./import-iof";
import { loadRelayClassConfigs } from "./relay-model";
import { planNewRelayTeamVariants } from "./relay-variants";
import { synchronizeRelayTeams } from "./relay-sync";
import { assessReadOutEntries, recalculateAssessedEntries, summarizeAssessment, type AssessedEntry } from "./result-reassessment";
import { bumpReadoutPackageVersion, loadRaceSnapshot } from "./snapshot";
import { assignLateStartTime, fillMassStartTimes } from "./start-draw-basis";
import { recordTransferredForkLetters } from "./course-setting-fork-letters";
import {
  fullName, PLACEHOLDER_COURSE, type ClassRef, type CourseFileAction, type CourseFileProjection, type CourseRef, type CurrentState,
  type EventorAction, type EventorProjection, type PlannedRow
} from "./source-sync-model";

/**
 * Besked och sparande för en godkänd uppdatering (ADR-0170 beslut 4). Ändringar som påverkar
 * resultat (klassbyte, ny bana, ny banversion) prövas mot resultatmotorn med samma
 * omprövning som "Redigera bana"; vid sparande räknas berörda resultat om i samma
 * transaktion med nya revisioner. Råa avläsningar och äldre revisioner ändras aldrig.
 */
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
const EPOCH = new Date(0).toISOString();

export class SourceSyncConflictError extends Error {}

/** Nya id:n bestäms i förväg så att beskedets ögonblicksbild och det sparade har samma id:n. */
interface Ids { readonly classes: Map<string, string>; readonly courses: Map<string, { courseId: string; versionId: string }>;
  readonly versions: Map<string, string>; placeholder?: { courseId: string; versionId: string; exists: boolean } }

function newIds(): Ids { return { classes: new Map(), courses: new Map(), versions: new Map() }; }

function classIdOf(ref: ClassRef, ids: Ids): string {
  return "existing" in ref ? ref.existing : ids.classes.get(ref.newEventorClass)!;
}

/** Resultatet av prövningen: beskedet och vad som ska räknas om efter sparandet. */
export interface Assessment {
  readonly consequence: SyncConsequence;
  readonly assessed: readonly AssessedEntry[];
  /** Klassen som varje omprövad löpare har efter sparandet. */
  readonly finalClass: ReadonlyMap<string, string>;
}

function consequence(assessed: readonly AssessedEntry[], cardsAfterReadout: SyncConsequence["cardsAfterReadout"],
  variantChanges: readonly CourseFileVariantChange[] = []): SyncConsequence {
  const summary = summarizeAssessment(assessed);
  return syncConsequenceSchema.parse({ ...summary, cardsAfterReadout, ...(variantChanges.length > 0 ? { variantChanges } : {}),
    requiresConfirmation: summary.requiresConfirmation || cardsAfterReadout.length > 0 || variantChanges.length > 0 });
}

// ---------------------------------------------------------------- Eventor

function placeholderFor(state: CurrentState, ids: Ids) {
  if (!ids.placeholder) {
    const existing = state.courses.find(course => course.externalSource === PLACEHOLDER_COURSE.externalSource &&
      course.externalId === PLACEHOLDER_COURSE.externalId);
    ids.placeholder = existing ? { courseId: existing.id, versionId: existing.versionId, exists: true }
      : { courseId: randomUUID(), versionId: randomUUID(), exists: false };
  }
  return ids.placeholder;
}

function prepareEventor(rows: readonly PlannedRow<EventorAction>[], state: CurrentState): Ids {
  const ids = newIds();
  for (const { action } of rows) if (action.type === "CREATE_CLASS") { ids.classes.set(action.eventorId, randomUUID()); placeholderFor(state, ids); }
  return ids;
}

export async function assessEventor(tx: Transaction, raceId: string, rows: readonly PlannedRow<EventorAction>[], state: CurrentState,
  ids: Ids = prepareEventor(rows, state)): Promise<Assessment & { ids: Ids }> {
  const moves = new Map<string, string>();
  const cardsAfterReadout: SyncConsequence["cardsAfterReadout"] = [];
  const entryById = new Map(state.entries.map(entry => [entry.id, entry]));
  // ADR-0188 beslut 4: nya klasser får tävlingstypens startsätt.
  const startRule = await raceDefaultStartRule(tx, raceId);
  for (const { action } of rows) {
    if (action.type !== "UPDATE_ENTRY") continue;
    const entry = entryById.get(action.entryId)!;
    if (action.classRef && entry.readOut) moves.set(entry.id, classIdOf(action.classRef, ids));
    if (action.cardNumber && entry.readOut) cardsAfterReadout.push({ displayName: fullName(entry.givenName, entry.familyName),
      cardNumber: action.cardNumber });
  }
  if (moves.size === 0) return { consequence: consequence([], cardsAfterReadout), assessed: [], finalClass: moves, ids };
  const snapshot = await loadRaceSnapshot(tx, raceId);
  let proposed: RaceSnapshot = snapshot;
  const placeholder = ids.placeholder;
  if (placeholder && !placeholder.exists) {
    proposed = withProposedCourse(proposed, { id: placeholder.courseId, raceId, name: PLACEHOLDER_COURSE.name });
    proposed = withProposedCourseVersion(proposed, placeholder.courseId, "", { id: placeholder.versionId, version: 1, createdAt: EPOCH, controlCodes: [] });
  }
  for (const { action } of rows) {
    if (action.type === "CREATE_CLASS") proposed = withProposedClass(proposed, { id: ids.classes.get(action.eventorId)!, raceId,
      name: action.name, courseVersionId: placeholder!.versionId, startRule: action.legCount > 0 ? "FIXED" : startRule });
  }
  proposed = withProposedEntryClasses(proposed, moves);
  const fromClasses = state.classes.filter(raceClass => [...moves.keys()].some(id => entryById.get(id)!.classId === raceClass.id));
  const assessed = await assessReadOutEntries(tx, raceId, fromClasses, snapshot, proposed);
  if (assessed === "too-large") throw new SourceSyncConflictError("too-large");
  const moved = assessed.filter(row => moves.has(row.entryId));
  return { consequence: consequence(moved, cardsAfterReadout), assessed: moved, finalClass: moves, ids };
}

/** Brickorna efter uppdateringen får inte krocka: varje bricka högst en aktiv deltagare. */
function assertCards(rows: readonly PlannedRow<EventorAction>[], state: CurrentState): void {
  const owner = new Map(state.entries.filter(entry => entry.cardNumber).map(entry => [entry.cardNumber!, entry.id]));
  const claims: [string, string][] = [];
  for (const { action } of rows) {
    if (action.type === "UPDATE_ENTRY" && action.cardNumber) {
      const current = state.entries.find(entry => entry.id === action.entryId)!.cardNumber;
      if (current) owner.delete(current);
      claims.push([action.cardNumber, action.entryId]);
    }
    if (action.type === "CREATE_ENTRY" && action.cardNumber) claims.push([action.cardNumber, `new:${action.eventorId}`]);
    if (action.type === "CREATE_TEAM") for (const runner of action.runners) if (runner.cardNumber) claims.push([runner.cardNumber, `new:${action.eventorId}:${runner.leg}`]);
  }
  for (const [card, claimer] of claims) {
    if (owner.has(card) && owner.get(card) !== claimer) throw new SourceSyncConflictError("card");
    owner.set(card, claimer);
  }
}

async function activateCard(tx: Transaction, raceId: string, entryId: string, cardNumber: string): Promise<void> {
  const [previous] = await tx.select({ id: schema.cardAssignments.id }).from(schema.cardAssignments).where(and(
    eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.entryId, entryId), eq(schema.cardAssignments.cardNumber, cardNumber)));
  if (previous) await tx.update(schema.cardAssignments).set({ active: true }).where(eq(schema.cardAssignments.id, previous.id));
  else await tx.insert(schema.cardAssignments).values({ raceId, entryId, cardNumber });
}

/** Senaste revisionen (null = ingen). Ett borttaget ej start (återställd efter en avanmälan) räknas inte som resultat. */
async function resultHead(tx: Transaction, entryId: string): Promise<{ revision: number; status: string; cause: string } | null> {
  const [head] = await tx.select({ revision: schema.resultRevisions.revision, status: schema.resultRevisions.status,
    cause: schema.resultRevisions.cause }).from(schema.resultRevisions).where(eq(schema.resultRevisions.entryId, entryId))
    .orderBy(desc(schema.resultRevisions.revision), desc(schema.resultRevisions.id)).limit(1);
  return head ?? null;
}
const withoutResult = (head: { cause: string } | null) => head === null || head.cause === "MANUAL_DID_NOT_START_WITHDRAWAL";

/**
 * Avanmäld i Eventor. Tävlingsdagen och efter: ej start. Före (ADR-0170 tillägg 2026-12-05): stryks (STRIKE) eller återbud
 * (LATE) med samma strykning som "Stryk" i arbetsytan och en auditpost per löpare som anger uppdateringen som orsak.
 */
async function withdraw(tx: Transaction, input: ApplyInput, entryIds: readonly string[], outcome: "DNS" | "STRIKE" | "LATE") {
  const { raceId, now } = input;
  for (const entryId of entryIds) {
    const [entry] = await tx.select({ id: schema.entries.id, version: schema.entries.version, struckAt: schema.entries.struckAt,
      teamId: schema.entries.teamId }).from(schema.entries)
      .where(and(eq(schema.entries.id, entryId), eq(schema.entries.raceId, raceId))).for("update");
    const head = await resultHead(tx, entryId);
    if (!entry || entry.struckAt !== null || !withoutResult(head)) throw new SourceSyncConflictError("withdraw");
    if (outcome === "DNS") {
      const applied = await applyEntryDecision(tx, { raceId, entryId, decision: { kind: "DID_NOT_START" }, expectedRevision: head?.revision ?? 0,
        requestId: randomUUID(), actorAccountId: null, decidedAt: now, snapshotVersion: input.snapshotVersionAfter });
      if (!applied?.ok) throw new SourceSyncConflictError("withdraw");
      continue;
    }
    if (entry.teamId !== null) throw new SourceSyncConflictError("withdraw");
    await strikeEntryRow(tx, entryId, now, { kind: outcome === "STRIKE" ? "STRUCK" : "LATE", seenAt: input.seenAt ?? now, source: "EVENTOR" });
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "entry", entityId: entryId,
      action: outcome === "STRIKE" ? "ENTRY_STRUCK_BY_EVENTOR_SYNC" : "ENTRY_LATE_WITHDRAWAL_BY_EVENTOR_SYNC",
      actorKind: "USER_ACCOUNT", actorId: input.actorAccountId, before: { version: entry.version },
      after: { outcome: outcome === "STRIKE" ? "STRUCK" : "LATE", seenAt: (input.seenAt ?? now).toISOString() }, createdAt: now });
  }
}

/**
 * Anmäld igen i Eventor (ADR-0170 tillägg 2026-12-05): strykningen tas bort, brickan kopplas igen om ingen annan har den,
 * varianten behålls om klassens bana har den (annars den minst använda, som en efteranmäld), en lottad klass ger tid som en
 * efteranmäld, och ej start tas bort med samma beslut som "Ta bort ej start" i deltagarkortet (en ny revision).
 */
async function restore(tx: Transaction, input: ApplyInput, action: Extract<EventorAction, { type: "RESTORE_ENTRY" }>) {
  const { raceId, now } = input;
  const [entry] = await tx.select({ id: schema.entries.id, version: schema.entries.version, struckAt: schema.entries.struckAt,
    classId: schema.entries.classId, code: schema.entries.courseVariantCode }).from(schema.entries)
    .where(and(eq(schema.entries.id, action.entryId), eq(schema.entries.raceId, raceId))).for("update");
  if (!entry) throw new SourceSyncConflictError("restore");
  let card: string | null = null;
  if (entry.struckAt !== null) {
    // Ägaren 2026-12-10: återställd tar en plats i klassen (strukna räknas inte); beskedet visade redan om klassen var full.
    if (!await canAddClassEntry(tx, raceId, entry.classId)) throw new SourceSyncConflictError("class-full");
    const courseVariantCode = await variantAfterClassChange(tx, raceId, entry.id, entry.classId, entry.code);
    const start = await assignLateStartTime(tx, raceId, entry.classId, now);
    await tx.update(schema.entries).set({ struckAt: null, withdrawalKind: null, withdrawalSeenAt: null, withdrawalSource: null,
      courseVariantCode, ...(start ? { fixedStartTime: start } : {}), version: sql`${schema.entries.version} + 1` })
      .where(eq(schema.entries.id, entry.id));
    if (action.cardNumber) {
      const [owner] = await tx.select({ id: schema.cardAssignments.id }).from(schema.cardAssignments).innerJoin(schema.entries,
        eq(schema.entries.id, schema.cardAssignments.entryId)).where(and(eq(schema.cardAssignments.raceId, raceId),
        eq(schema.cardAssignments.cardNumber, action.cardNumber), eq(schema.cardAssignments.active, true))).limit(1);
      if (!owner) { await activateCard(tx, raceId, entry.id, action.cardNumber); card = action.cardNumber; }
    }
  }
  if (action.clearDidNotStart) {
    const head = await resultHead(tx, entry.id);
    if (head?.status === "DNS" && !withoutResult(head)) {
      const applied = await applyEntryDecision(tx, { raceId, entryId: entry.id, decision: { kind: "WITHDRAW" }, expectedRevision: head.revision,
        requestId: randomUUID(), actorAccountId: input.actorAccountId, decidedAt: now, snapshotVersion: input.snapshotVersionAfter });
      if (!applied?.ok) throw new SourceSyncConflictError("restore");
    }
  }
  await tx.insert(schema.auditEvents).values({ raceId, entityType: "entry", entityId: entry.id, action: "ENTRY_RESTORED_BY_EVENTOR_SYNC",
    actorKind: "USER_ACCOUNT", actorId: input.actorAccountId, before: { version: entry.version, struck: entry.struckAt !== null },
    after: { cardNumber: card, clearedDidNotStart: action.clearDidNotStart }, createdAt: now });
}

export interface ApplyInput {
  readonly raceId: string; readonly actorAccountId: string; readonly snapshotVersionAfter: number; readonly now: Date;
  readonly state: CurrentState;
  /** När källan lästes (ögonblicksbildens tid): när O-Tid såg en avanmälan. Saknas = `now`. */
  readonly seenAt?: Date;
}

/** Sparar de godkända raderna från Eventor och räknar om berörda resultat. Ger antal omräknade. */
const EVENTOR_ID = /^[0-9A-Za-z_-]{1,64}$/;

/**
 * Eventors person- och klubb-id för anmälningarna (PLAN.md steg 25), så att IOF-resultatet kan bära dem. Sätts för
 * varje deltagare som är kopplad till anmälan i Eventor, även när inget annat ändrats.
 */
async function storeEventorIdentities(tx: Transaction, raceId: string, projection: EventorProjection): Promise<void> {
  const rows = projection.entries.map(entry => ({ id: entry.id, person: entry.personId && EVENTOR_ID.test(entry.personId) ? entry.personId : null,
    org: entry.clubId && EVENTOR_ID.test(entry.clubId) ? entry.clubId : null })).filter(row => row.person !== null || row.org !== null);
  if (rows.length === 0) return;
  await tx.execute(sql`update entry e set eventor_person_id = v.person, eventor_organisation_id = v.org
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as v(id text, person text, org text)
    where e.race_id = ${raceId} and e.external_source = 'eventor' and e.external_id = v.id`);
}

export async function applyEventor(tx: Transaction, input: ApplyInput, projection: EventorProjection, rows: readonly PlannedRow<EventorAction>[],
  links: readonly { id: string; externalId: string }[], assessment: Assessment & { ids: Ids }): Promise<number> {
  const { raceId, state, now } = input;
  const { ids } = assessment;
  assertCards(rows, state);
  const startRule = await raceDefaultStartRule(tx, raceId);
  for (const link of links) await tx.update(schema.classes).set({ externalSource: "eventor", externalId: link.externalId })
    .where(and(eq(schema.classes.id, link.id), eq(schema.classes.raceId, raceId)));
  const placeholder = ids.placeholder;
  if (placeholder && !placeholder.exists) {
    await tx.insert(schema.courses).values({ id: placeholder.courseId, raceId, name: PLACEHOLDER_COURSE.name,
      externalSource: PLACEHOLDER_COURSE.externalSource, externalId: PLACEHOLDER_COURSE.externalId });
    await tx.insert(schema.courseVersions).values({ id: placeholder.versionId, courseId: placeholder.courseId, version: 1 });
  }
  const legCount = new Map(state.classes.map(raceClass => [raceClass.id, raceClass.legCount]));
  const massStart = parseRaceClock(state.raceDate, projection.event.clock ?? "10:00", state.timeZone);
  for (const { action } of rows) {
    if (action.type === "CREATE_CLASS") {
      const id = ids.classes.get(action.eventorId)!;
      await tx.insert(schema.classes).values({ id, raceId, name: action.name, courseVersionId: placeholder!.versionId,
        startRule: action.legCount > 0 ? "FIXED" : startRule, externalSource: "eventor", externalId: action.eventorId });
      legCount.set(id, action.legCount);
      if (action.legCount > 0) {
        if (!massStart) throw new SourceSyncConflictError("mass-start");
        await tx.insert(schema.relayLegs).values(Array.from({ length: action.legCount }, (_, index) => ({ classId: id, raceId, leg: index + 1,
          startMethod: index === 0 ? "MASS_START" as const : "CHANGEOVER" as const, startTime: index === 0 ? new Date(massStart) : null })));
      }
    }
    if (action.type === "RENAME_CLASS") await tx.update(schema.classes).set({ name: action.name }).where(eq(schema.classes.id, action.classId));
  }
  // Brickor som byts släpps först, så att två löpare kan byta brickor med varandra.
  const changingCards = rows.flatMap(({ action }) => action.type === "UPDATE_ENTRY" && action.cardNumber ? [action.entryId] : []);
  if (changingCards.length > 0) await tx.update(schema.cardAssignments).set({ active: false }).where(and(
    eq(schema.cardAssignments.raceId, raceId), inArray(schema.cardAssignments.entryId, changingCards), eq(schema.cardAssignments.active, true)));
  const relayTeams = new Set<string>();
  for (const { action } of rows) {
    if (action.type === "CREATE_ENTRY") {
      const classId = classIdOf(action.classRef, ids);
      const [entry] = await tx.insert(schema.entries).values({ raceId, classId, givenName: action.givenName, familyName: action.familyName,
        organisationName: action.club, externalSource: "eventor", externalId: action.eventorId,
        // Fel 2026-11-22: ny löpare i en lottad klass får tid som en efteranmäld i arbetsytan (masstartens tid,
        // annars första lediga minut); en klass som inte är lottad får tiden när den lottas.
        fixedStartTime: await assignLateStartTime(tx, raceId, classId, now),
        courseVariantCode: await leastUsedVariantForClass(tx, raceId, classId) }).returning({ id: schema.entries.id });
      if (action.cardNumber) await activateCard(tx, raceId, entry!.id, action.cardNumber);
    }
    if (action.type === "UPDATE_ENTRY") {
      const local = state.entries.find(entry => entry.id === action.entryId)!;
      const classId = action.classRef ? classIdOf(action.classRef, ids) : undefined;
      const [current] = await tx.select({ code: schema.entries.courseVariantCode }).from(schema.entries).where(eq(schema.entries.id, local.id));
      await tx.update(schema.entries).set({ ...(action.name ?? {}), ...(action.club !== undefined ? { organisationName: action.club } : {}),
        ...(classId ? { classId, courseVariantCode: await variantAfterClassChange(tx, raceId, local.id, classId, current?.code ?? null) } : {}),
        // Klassbyte till en lottad klass: den nya klassens tid, inte den gamla klassens (fel 2026-11-22).
        ...(classId && classId !== local.classId ? await lateStartAfterClassChange(tx, raceId, classId, now) : {}),
        ...(action.eventorId ? { externalSource: "eventor", externalId: action.eventorId } : {}),
        version: sql`${schema.entries.version} + 1` }).where(eq(schema.entries.id, local.id));
      if (action.cardNumber) await activateCard(tx, raceId, local.id, action.cardNumber);
      if (local.teamId) relayTeams.add(local.teamId);
    }
    if (action.type === "WITHDRAW") await withdraw(tx, input, action.entryIds, action.outcome ?? "DNS");
    if (action.type === "RESTORE_ENTRY") await restore(tx, input, action);
    if (action.type === "UPDATE_TEAM") {
      await tx.update(schema.teams).set({ ...(action.name ? { name: action.name } : {}),
        ...(action.club !== undefined ? { organisationName: action.club } : {}) }).where(eq(schema.teams.id, action.teamId));
    }
    if (action.type === "CREATE_TEAM") relayTeams.add(await createTeam(tx, raceId, action, classIdOf(action.classRef, ids), legCount));
  }
  await storeEventorIdentities(tx, raceId, projection);
  // Löpare som redan saknar tid i en masstartsklass (från en tidigare uppdatering) får masstartens tid nu.
  await fillMassStartTimes(tx, raceId);
  await bumpReadoutPackageVersion(tx, raceId);
  if (relayTeams.size > 0) await synchronizeRelayTeams(tx, raceId, [...relayTeams], input.snapshotVersionAfter);
  return recalculate(tx, raceId, assessment, input.snapshotVersionAfter);
}

async function lateStartAfterClassChange(tx: Transaction, raceId: string, classId: string, now: Date): Promise<{ fixedStartTime?: Date }> {
  const time = await assignLateStartTime(tx, raceId, classId, now);
  return time ? { fixedStartTime: time } : {};
}

async function createTeam(tx: Transaction, raceId: string, action: Extract<EventorAction, { type: "CREATE_TEAM" }>, classId: string,
  legCount: ReadonlyMap<string, number>): Promise<string> {
  const legs = legCount.get(classId) ?? 0;
  const [highest] = await tx.select({ value: max(schema.teams.number) }).from(schema.teams).where(eq(schema.teams.raceId, raceId));
  const config = (await loadRelayClassConfigs(tx, raceId)).get(classId);
  // Steg 47: rättvis fördelning utifrån klassens befintliga lag (sträckans bana och bestämda variant).
  const variants = config ? await planNewRelayTeamVariants(tx, config) : new Map<number, string>();
  const [team] = await tx.insert(schema.teams).values({ raceId, classId, number: (highest?.value ?? 0) + 1, name: action.name,
    organisationName: action.club, externalSource: "eventor", externalId: action.eventorId }).returning({ id: schema.teams.id });
  for (let leg = 1; leg <= legs; leg += 1) {
    const runner = action.runners.find(row => row.leg === leg);
    // Sträcka utan löpare i Eventor: platsen finns och fylls i när laget anmält löparen.
    const named = runner?.familyName ? runner : undefined;
    const [entry] = await tx.insert(schema.entries).values({ raceId, classId, teamId: team!.id, relayLeg: leg,
      givenName: named?.givenName ?? "Vakant", familyName: named?.familyName ?? `sträcka ${leg}`, organisationName: runner?.club ?? action.club,
      courseVariantCode: variants.get(leg) ?? null, externalSource: "eventor", externalId: `${action.eventorId}:${leg}` })
      .returning({ id: schema.entries.id });
    if (runner?.cardNumber) await activateCard(tx, raceId, entry!.id, runner.cardNumber);
  }
  return team!.id;
}

async function recalculate(tx: Transaction, raceId: string, assessment: Assessment, snapshotVersion: number): Promise<number> {
  if (assessment.assessed.length === 0) return 0;
  const classes = await tx.select({ id: schema.classes.id, courseVersionId: schema.classes.courseVersionId }).from(schema.classes)
    .where(eq(schema.classes.raceId, raceId));
  const versions = new Map(classes.map(row => [row.id, row.courseVersionId]));
  const assessed = assessment.assessed.map(row => ({ ...row, classId: assessment.finalClass.get(row.entryId) ?? row.classId }));
  const recalculated = await recalculateAssessedEntries(tx, { raceId, assessed, snapshot: await loadRaceSnapshot(tx, raceId),
    snapshotVersion, courseVersionId: versions });
  return recalculated.length;
}

// ---------------------------------------------------------------- Banfil

function prepareCourseFile(rows: readonly PlannedRow<CourseFileAction>[]): Ids {
  const ids = newIds();
  for (const { action } of rows) {
    if (action.type === "CREATE_COURSE") ids.courses.set(action.externalId, { courseId: randomUUID(), versionId: randomUUID() });
    if (action.type === "CHANGE_COURSE") ids.versions.set(action.courseId, randomUUID());
  }
  return ids;
}

function versionOf(ref: CourseRef, ids: Ids, state: CurrentState): string {
  if ("newCourse" in ref) return ids.courses.get(ref.newCourse)!.versionId;
  return ids.versions.get(ref.existing) ?? state.courses.find(course => course.id === ref.existing)!.versionId;
}

export async function assessCourseFile(tx: Transaction, raceId: string, rows: readonly PlannedRow<CourseFileAction>[], state: CurrentState,
  ids: Ids = prepareCourseFile(rows)): Promise<Assessment & { ids: Ids }> {
  const affected = new Set<string>();
  const points = new Map<number, number | null>();
  for (const { action } of rows) {
    if (action.type === "CHANGE_COURSE") for (const raceClass of state.classes) if (raceClass.courseId === action.courseId) affected.add(raceClass.id);
    if (action.type === "CHANGE_CLASS_COURSE") affected.add(action.classId);
    if (action.type === "SET_CONTROL_POINTS") points.set(action.code, action.points);
  }
  // Rogaining: ändrade poäng prövas i rogainingklasserna vars bana har kontrollen.
  if (points.size > 0) {
    for (const raceClass of state.classes) {
      const course = state.courses.find(row => row.id === raceClass.courseId);
      const codes = new Set([...(course?.controlCodes ?? []), ...(course?.variants ?? []).flatMap(variant => variant.controlCodes)]);
      if ([...points.keys()].some(code => codes.has(code))) affected.add(raceClass.id);
    }
  }
  const readOut = state.entries.some(entry => entry.readOut && affected.has(entry.classId));
  // Tillägg 2026-11-12 (c): tilldelade löpare vars kod får andra kontroller eller försvinner står med namn i beskedet.
  const variantChanges = await courseFileVariantChanges(tx, raceId, rows, state);
  if (!readOut) return { consequence: consequence([], [], variantChanges), assessed: [], finalClass: new Map(), ids };
  const snapshot = await loadRaceSnapshot(tx, raceId);
  let proposed = snapshot;
  for (const { action } of rows) {
    if (action.type === "CREATE_COURSE") {
      const created = ids.courses.get(action.externalId)!;
      proposed = withProposedCourse(proposed, { id: created.courseId, raceId, name: action.name });
      proposed = withProposedCourseVersion(proposed, created.courseId, "", { id: created.versionId, version: 1, createdAt: EPOCH,
        controlCodes: action.controlCodes, ...(action.variants.length > 0 ? { variants: action.variants } : {}) });
    }
    if (action.type === "CHANGE_COURSE") {
      const current = state.courses.find(course => course.id === action.courseId)!;
      proposed = withProposedCourseVersion(proposed, current.id, current.versionId, { id: ids.versions.get(current.id)!,
        version: current.version + 1, createdAt: EPOCH, controlCodes: action.controlCodes, ...(action.variants.length > 0 ? { variants: action.variants } : {}) });
    }
  }
  for (const { action } of rows) {
    if (action.type !== "CHANGE_CLASS_COURSE") continue;
    const raceClass = state.classes.find(row => row.id === action.classId)!;
    proposed = withProposedClassSetup(proposed, { classId: raceClass.id, courseVersionId: versionOf(action.courseRef, ids, state),
      startRule: raceClass.startRule });
  }
  if (points.size > 0) proposed = withRogainingSettings(proposed, { points });
  const assessed = await assessReadOutEntries(tx, raceId, state.classes.filter(raceClass => affected.has(raceClass.id)), snapshot, proposed);
  if (assessed === "too-large") throw new SourceSyncConflictError("too-large");
  return { consequence: consequence(assessed, [], variantChanges), assessed, finalClass: new Map(), ids };
}

/**
 * Banans längd och stigning ur banfilen (PLAN.md steg 25). Uppgifterna påverkar inga resultat. ADR-0190: en befintlig
 * bana får dem när dess rad är vald (ändrade kontroller, eller bara ändrad längd eller stigning); nya banor alltid.
 */
async function storeCourseMeasurements(tx: Transaction, raceId: string, projection: CourseFileProjection, state: CurrentState,
  links: readonly { id: string; externalId: string }[], ids: Ids, measured: ReadonlySet<string>): Promise<void> {
  // Steg 49: kontrollernas lägen (äldre förhandsvisningar saknar dem).
  await storeControlPositions(tx, raceId, projection.data.controlPositions ?? []);
  // Steg 52: kartlägena och kartans skala.
  await storeControlMapPositions(tx, raceId, projection.data.controlMapPositions ?? [], projection.data.mapScale);
  for (const course of projection.data.courses) {
    const courseId = ids.courses.get(course.externalId)?.courseId ?? links.find(link => link.externalId === course.externalId)?.id ??
      state.courses.find(row => row.externalSource === "iof" && row.externalId === course.externalId)?.id;
    if (!courseId) continue;
    await storeCourseEnds(tx, raceId, courseId, course);
    if (course.lengthMeters === undefined && course.climbMeters === undefined) continue;
    if (!ids.courses.has(course.externalId) && !measured.has(courseId)) continue;
    await tx.update(schema.courses).set({ ...(course.lengthMeters !== undefined ? { lengthMeters: course.lengthMeters } : {}),
      ...(course.climbMeters !== undefined ? { climbMeters: course.climbMeters } : {}) })
      .where(and(eq(schema.courses.id, courseId), eq(schema.courses.raceId, raceId)));
  }
}

/** ADR-0198: bortvalda varianter till banversionen (NULL = inga). */
function excludedColumn(rows: readonly { readonly code: string; readonly controlCodes: readonly number[] }[] | undefined) {
  return rows && rows.length > 0 ? { excludedVariants: rows.map(row => ({ code: row.code, controlCodes: [...row.controlCodes] })) } : {};
}

/** Sparar de godkända raderna ur banfilen och räknar om berörda resultat. Ger antal omräknade. */
export async function applyCourseFile(tx: Transaction, input: ApplyInput, projection: CourseFileProjection,
  rows: readonly PlannedRow<CourseFileAction>[], links: readonly { id: string; externalId: string }[],
  assessment: Assessment & { ids: Ids }): Promise<number> {
  const { raceId, state } = input;
  const { ids } = assessment;
  const startRule = await raceDefaultStartRule(tx, raceId);
  for (const link of links) await tx.update(schema.courses).set({ externalSource: "iof", externalId: link.externalId })
    .where(and(eq(schema.courses.id, link.id), eq(schema.courses.raceId, raceId)));
  for (const { action } of rows) {
    if (action.type === "CREATE_COURSE") {
      const created = ids.courses.get(action.externalId)!;
      await tx.insert(schema.courses).values({ id: created.courseId, raceId, name: action.name, externalSource: "iof", externalId: action.externalId });
      await tx.insert(schema.courseVersions).values({ id: created.versionId, courseId: created.courseId, version: 1,
        ...excludedColumn(action.excludedVariants) });
      await insertCourseVersionControls(tx, raceId, created.versionId, action.controlCodes, action.variants);
    }
    if (action.type === "CHANGE_COURSE") {
      const current = state.courses.find(course => course.id === action.courseId)!;
      const versionId = ids.versions.get(current.id)!;
      await tx.insert(schema.courseVersions).values({ id: versionId, courseId: current.id, version: current.version + 1,
        ...excludedColumn(action.excludedVariants) });
      await insertCourseVersionControls(tx, raceId, versionId, action.controlCodes, action.variants);
      await tx.update(schema.classes).set({ courseVersionId: versionId })
        .where(and(eq(schema.classes.raceId, raceId), eq(schema.classes.courseVersionId, current.versionId)));
    }
  }
  for (const { action } of rows) {
    if (action.type === "CREATE_CLASS") await tx.insert(schema.classes).values({ raceId, name: action.name,
      courseVersionId: versionOf(action.courseRef, ids, state), startRule, externalSource: "iof", externalId: action.externalId });
    if (action.type === "CHANGE_CLASS_COURSE") await tx.update(schema.classes).set({ courseVersionId: versionOf(action.courseRef, ids, state) })
      .where(and(eq(schema.classes.id, action.classId), eq(schema.classes.raceId, raceId)));
  }
  // Rogaining: kontrollernas poäng (efter banorna, så att kontrollerna finns; null = förvalet).
  for (const { action } of rows) {
    if (action.type !== "SET_CONTROL_POINTS") continue;
    await tx.insert(schema.controls).values({ raceId, code: action.code, points: action.points })
      .onConflictDoUpdate({ target: [schema.controls.raceId, schema.controls.code], set: { points: action.points } });
  }
  const measured = new Set(rows.flatMap(({ action }) => action.type === "CHANGE_COURSE" || action.type === "SET_COURSE_MEASURES" ? [action.courseId] : []));
  await storeCourseMeasurements(tx, raceId, projection, state, links, ids, measured);
  // Tillägg 2026-11-21 (b): koder som bytts i banläggningen (AG → AC) följer med till löparna, före fördelningen.
  const renamed = await renameTransferredVariants(tx, raceId, rows);
  // Varianter per löpare och lag ur filen; den som läst ut behåller sin variant.
  const keep = new Set(state.entries.filter(entry => entry.readOut || entry.hasResult).map(entry => entry.id));
  // Steg 47: AllowedOnLeg ger stafettsträckornas banor.
  await importLegCourses(tx, raceId, { legAssignments: projection.data.legAssignments ?? [] });
  await importPersonCourseAssignments(tx, raceId, projection.data, keep);
  await importTeamCourseAssignments(tx, raceId, projection.data, keep);
  // Ägaren 2026-11-17: den vars variant försvann (och inte läst ut) får en ny; giltiga koder behålls.
  await reassignVanishedVariants(tx, raceId, state,
    new Set(rows.flatMap(({ action }) => action.type === "CHANGE_COURSE" ? [action.courseId] : [])), renamed.vanished);
  // Tillägg 2026-11-21 (b): bokstäverna som fördes över sparas i banläggningen, och banorna låses om tävlingen kräver det.
  if (projection.data.fromCourseSetting) await recordTransferredForkLetters(tx, raceId, input.actorAccountId, input.now, projection, rows, state);
  await bumpReadoutPackageVersion(tx, raceId);
  return recalculate(tx, raceId, assessment, input.snapshotVersionAfter);
}
