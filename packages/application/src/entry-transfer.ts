import { courseSecrecyState, loadCourseSecrecy } from "./course-secrecy";
import { and, asc, desc, eq, getTableColumns, inArray, sql, isNull } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import { entryTransferCandidatesSchema, entryTransferIdempotencyKeySchema, entryTransferPlanSchema, entryTransferPreviewResponseSchema,
  entryTransferRequestSchema, entryTransferResponseSchema, type EntryTransferPlan, type EntryTransferRequest,
  speakerBoardEffectiveResultSchema, type SpeakerBoardEffectiveResult } from "@o-tid/contracts";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation, lockRaceForSnapshot } from "./concurrency";
import { canAddClassEntry } from "./class-capacity-guard";
import { loadRelayClassConfigs, loadRelayTeams } from "./relay-model";
import { loadCourseVersionVariants } from "./course-variants";
import { deriveTransfer, proposedSnapshot, transferPlan, type TargetClass } from "./entry-transfer-plan";
import { assessReadOutEntries, recalculateAssessedEntries } from "./result-reassessment";
import { resolveStoredResultHeadStates } from "./result-revision-state";
import { loadDecisionReviews } from "./decision-review";
import { isEffectiveResultCurrent, loadResultBasisHashes } from "./result-basis";
import { parseAdministratorStoredResultHead } from "./administrator-effective-result";
import { loadStartListFacts } from "./start-draw-basis";
import { applicableResultNotes, loadResultNotes } from "./result-notes";
import { bumpReadoutPackageVersion, loadRaceSnapshot } from "./snapshot";
import { UUID_PATTERN as uuid } from "./serialization";

type Authentication = RaceSessionProof;
const maxVersion = 2_147_483_647;


/**
 * Arbetsytans ögonblicksbild (klasser och deltagare). Funktionären läser den också: startlistan, direktanmälan
 * och kvar i skogen bygger på den (ADR-0172 beslut 3). Klassbytet nedan kräver administratör.
 */
export async function listEntryTransfersAsAdmin(db: Database, input: Authentication, now = new Date()) {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" as const };
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, { ...input, role: "FUNCTIONARY" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const race = await lockRaceForSnapshot(tx, input.raceId);
    const [metadata] = await tx.select({ eventName: schema.events.name, raceName: schema.races.name,
      raceDate: schema.races.raceDate, raceType: schema.races.raceType, timeZone: schema.events.timeZone,
      shortCode: schema.races.shortCode, publishedAt: schema.races.publishedAt, hiddenBySuperadmin: schema.races.hiddenBySuperadmin,
      publicStartListCardNumbers: schema.races.publicStartListCardNumbers, info: schema.races.info, firstStartTime: schema.races.firstStartTime,
      startListLive: schema.races.startListLive, selfRegistration: schema.races.selfRegistration, paidOnSite: schema.races.paidOnSite,
      cardChangeWishes: schema.races.cardChangeWishes,
      selfRegistrationMapsOnly: schema.races.selfRegistrationMapsOnly,
      entryDeadline: schema.races.entryDeadline })
      .from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
      .where(eq(schema.races.id, input.raceId));
    if (!metadata) throw new Error("Loppets metadata saknas");
    const { shortCode, publishedAt, hiddenBySuperadmin, entryDeadline, ...raceFacts } = metadata;
    const classRows = await tx.select({ id: schema.classes.id, name: schema.classes.name,
      courseVersionId: schema.classes.courseVersionId, startRule: schema.classes.startRule, courseRaceId: schema.courses.raceId,
      courseName: schema.courses.name, courseVersion: schema.courseVersions.version,
      courseLengthMeters: schema.courses.lengthMeters, courseClimbMeters: schema.courses.climbMeters, maxTimeMinutes: schema.classes.maxTimeMinutes,
      maxEntries: schema.classes.maxEntries, capacityVersion: schema.classes.capacityVersion, startDrawId: schema.classes.startDrawId
    }).from(schema.classes).leftJoin(schema.courseVersions, eq(schema.courseVersions.id, schema.classes.courseVersionId))
      .leftJoin(schema.courses, eq(schema.courses.id, schema.courseVersions.courseId))
      .where(eq(schema.classes.raceId, input.raceId)).orderBy(asc(schema.classes.name), asc(schema.classes.id)).limit(1001);
    if (classRows.some(row => row.courseRaceId !== input.raceId || row.courseName === null || row.courseVersion === null)) {
      throw new Error("Ogiltig klass–ban-koppling");
    }
    const rows = await tx.select({ id: schema.entries.id, publicResultId: schema.entries.publicResultId, givenName: schema.entries.givenName,
      familyName: schema.entries.familyName, organisationName: schema.entries.organisationName, selfRegisteredAt: schema.entries.selfRegisteredAt,
      classId: schema.entries.classId, version: schema.entries.version,
      fixedStartTime: schema.entries.fixedStartTime,
      courseVariantCode: schema.entries.courseVariantCode, teamId: schema.entries.teamId, relayLeg: schema.entries.relayLeg,
      exactTime: sql<boolean>`${schema.entries.fixedStartTime} IS NULL OR date_trunc('milliseconds', ${schema.entries.fixedStartTime}) = ${schema.entries.fixedStartTime}`
    }).from(schema.entries).where(and(eq(schema.entries.raceId, input.raceId), isNull(schema.entries.struckAt)))
      .orderBy(asc(schema.entries.familyName), asc(schema.entries.givenName), asc(schema.entries.id)).limit(10_001);
    if (rows.some(row => !row.exactTime)) throw new Error("Starttidens precision stöds inte");
    if (rows.length > 10_000) throw new Error("För många deltagare");
    const assignments = await tx.select({ id: schema.cardAssignments.id, entryId: schema.cardAssignments.entryId,
      cardNumber: schema.cardAssignments.cardNumber, isRental: schema.cardAssignments.isRental,
      rentalReturned: schema.cardAssignments.rentalReturned, entryStruck: sql<boolean>`${schema.entries.struckAt} is not null` })
      .from(schema.cardAssignments).innerJoin(schema.entries, eq(schema.entries.id, schema.cardAssignments.entryId))
      .where(and(eq(schema.cardAssignments.raceId, input.raceId), eq(schema.cardAssignments.active, true))).limit(20_001);
    if (assignments.length > 20_000) throw new Error("För många aktiva brickkopplingar");
    const entryIds = new Set(rows.map(row => row.id));
    const latestPublished = tx.selectDistinctOn([schema.resultRevisions.entryId], {
      ...getTableColumns(schema.resultRevisions)
    }).from(schema.resultRevisions).where(and(
      eq(schema.resultRevisions.raceId, input.raceId), eq(schema.resultRevisions.published, true),
      // Strukna deltagare (PLAN.md steg 27) finns inte i listan, men deras revisioner står kvar.
      sql`not exists (select 1 from entry struck where struck.id = ${schema.resultRevisions.entryId} and struck.struck_at is not null)`
    )).orderBy(asc(schema.resultRevisions.entryId), desc(schema.resultRevisions.revision),
      desc(schema.resultRevisions.id)).as("administrator_roster_latest_published");
    const publishedHeads = await tx.select().from(latestPublished).limit(10_001);
    if (publishedHeads.length > 10_000 || publishedHeads.some(head => !entryIds.has(head.entryId))) {
      throw new Error("Deltagarlistans publicerade resultathuvuden är ogiltiga");
    }
    // ADR-0169: CURRENT_SNAPSHOT/OLDER_SNAPSHOT avgörs av löparens eget bedömningsunderlag.
    const basisHashes = await loadResultBasisHashes(tx, input.raceId);
    const freshnessByEntry = new Map<string, "NO_ACTIVE_RESULT" | "CURRENT_SNAPSHOT" | "OLDER_SNAPSHOT">();
    const effectiveResultByEntry = new Map<string, {
      state: "NO_ACTIVE_RESULT"; selectedRevision: { id: string; revision: number }
    } | {
      state: "ACTIVE_RESULT"; selectedRevision: { id: string; revision: number };
      resultSnapshotVersion: number; result: SpeakerBoardEffectiveResult
    }>();
    const revisionMarkerByEntry = new Map<string, "MANUAL_FINISH_TIME_CORRECTION" | "MANUAL_FINISH_TIME_CORRECTION_WITHDRAWAL" |
      "MANUAL_TIME" | null>();
    /** Steg 38: felstämplade som arrangören har kontrollerat (bekräftad felstämpling eller manuell tid som felstämplad). */
    const mispunchConfirmed = new Set<string>();
    for (const state of await resolveStoredResultHeadStates(tx, input.raceId, publishedHeads)) {
      if (freshnessByEntry.has(state.selectedHead.entryId)) throw new Error("Deltagarlistan har dubbla resultathuvuden");
      const cause = state.selectedHead.cause;
      // Steg 31: en manuell eller rättad tid som gäller markeras diskret, även när en senare avläsning ligger under.
      revisionMarkerByEntry.set(state.selectedHead.entryId, state.governing === "MANUAL_TIME" ? "MANUAL_TIME"
        : state.governing === "FINISH_TIME" ? "MANUAL_FINISH_TIME_CORRECTION"
          : cause === "MANUAL_FINISH_TIME_CORRECTION_WITHDRAWAL" ? cause : null);
      const selectedRevision = { id: state.selectedHead.id, revision: state.selectedHead.revision };
      const outcome = parseAdministratorStoredResultHead(state);
      const result = speakerBoardEffectiveResultSchema.parse({ revision: state.head.revision,
        status: outcome.status, reason: outcome.reason,
        ...("elapsedMs" in outcome ? { elapsedMs: outcome.elapsedMs } : {}) });
      if (state.state === "ACTIVE_RESULT" && outcome.status === "MP" &&
        (state.governing === "MP_CONFIRMED" || state.governing === "MANUAL_TIME")) mispunchConfirmed.add(state.selectedHead.entryId);
      if (state.state === "NO_ACTIVE_RESULT") {
        freshnessByEntry.set(state.selectedHead.entryId, "NO_ACTIVE_RESULT");
        effectiveResultByEntry.set(state.selectedHead.entryId, { state: "NO_ACTIVE_RESULT", selectedRevision });
      } else if (state.head.snapshotVersion > race.snapshotVersion) {
        throw new Error("Deltagarlistans gällande resultat kommer från en framtida snapshot");
      } else {
        const current = isEffectiveResultCurrent(state, basisHashes.get(state.selectedHead.entryId), race.snapshotVersion);
        freshnessByEntry.set(state.selectedHead.entryId, current ? "CURRENT_SNAPSHOT" : "OLDER_SNAPSHOT");
        effectiveResultByEntry.set(state.selectedHead.entryId, { state: "ACTIVE_RESULT", selectedRevision,
          resultSnapshotVersion: state.head.snapshotVersion, result });
      }
    }
    if (freshnessByEntry.size !== publishedHeads.length || revisionMarkerByEntry.size !== publishedHeads.length ||
      effectiveResultByEntry.size !== publishedHeads.length) {
      throw new Error("Deltagarlistans resultathuvuden kunde inte resolveras");
    }
    const activeByEntry = new Map<string, typeof assignments>();
    for (const assignment of assignments) {
      // En struken deltagares bricka är släppt; skulle en gammal koppling ändå vara aktiv hoppas den över (fel under SBN 2026-12-09).
      if (assignment.entryStruck) continue;
      if (!entryIds.has(assignment.entryId)) throw new Error("Brickkopplingens deltagare saknas i loppet");
      const active = activeByEntry.get(assignment.entryId) ?? [];
      active.push(assignment); activeByEntry.set(assignment.entryId, active);
    }
    const entryCounts = new Map<string, number>();
    for (const row of rows) entryCounts.set(row.classId, (entryCounts.get(row.classId) ?? 0) + 1);
    const variants = await loadCourseVersionVariants(tx, classRows.map(row => row.courseVersionId));
    const relayClasses = await loadRelayClassConfigs(tx, input.raceId);
    const teams = new Map((relayClasses.size === 0 ? [] : await loadRelayTeams(tx, input.raceId)).map(team => [team.id, team]));
    const startFacts = await loadStartListFacts(tx, input.raceId);
    const resultNotes = await loadResultNotes(tx, input.raceId);
    // Steg 45: beslut som döljer en senare avläsning ("Beslut att se över").
    const decisionReviews = await loadDecisionReviews(tx, input.raceId, rows.map(row => row.id));
    return { status: "ok" as const, response: entryTransferCandidatesSchema.parse({
      formatVersion: 2, raceId: input.raceId, snapshotVersion: race.snapshotVersion,
      generatedAt: now.toISOString(), ...raceFacts, entryDeadline: entryDeadline?.toISOString() ?? null,
      publication: { shortCode, publishedAt: publishedAt?.toISOString() ?? null, hiddenBySuperadmin },
      courseSecrecy: courseSecrecyState(await loadCourseSecrecy(tx, input.raceId)),
      classes: classRows.map(row => ({ id: row.id, name: row.name, courseVersionId: row.courseVersionId,
        courseName: row.courseName, courseVersion: row.courseVersion, startRule: row.startRule,
        courseLengthMeters: row.courseLengthMeters, courseClimbMeters: row.courseClimbMeters, maxTimeMinutes: row.maxTimeMinutes,
        maxEntries: row.maxEntries, capacityVersion: row.capacityVersion, entryCount: entryCounts.get(row.id) ?? 0,
        startDrawn: row.startDrawId !== null,
        courseVariants: (variants.get(row.courseVersionId) ?? []).map(variant => variant.code),
        ...(relayClasses.has(row.id) ? { relayLegCount: relayClasses.get(row.id)!.legs.length } : {}),
        ...startFacts.get(row.id) })),
      entries: rows.map(row => {
        const active = activeByEntry.get(row.id) ?? [];
        const assignment = active.length === 1 ? active[0] : undefined;
        const effective = effectiveResultByEntry.get(row.id);
        const notes = applicableResultNotes(resultNotes.get(row.id), effective?.state === "ACTIVE_RESULT" ? effective.result.status : undefined);
        return {
        id: row.id, classId: row.classId, version: row.version, organisationName: row.organisationName,
        displayName: `${row.givenName} ${row.familyName}`, fixedStartTime: row.fixedStartTime?.toISOString() ?? null,
        courseVariantCode: row.courseVariantCode,
        ...(row.teamId && row.relayLeg ? { relay: { teamId: row.teamId, teamNumber: teams.get(row.teamId)!.number,
          teamName: teams.get(row.teamId)!.name, leg: row.relayLeg } } : {}),
        resultFreshness: freshnessByEntry.get(row.id) ?? "NO_PUBLISHED_RESULT",
        effectiveResult: effectiveResultByEntry.get(row.id) ?? { state: "NO_PUBLISHED_RESULT", selectedRevision: null },
        resultRevisionMarker: revisionMarkerByEntry.get(row.id) ?? null,
        ...(mispunchConfirmed.has(row.id) ? { mispunchConfirmed: true } : {}),
        ...(decisionReviews.has(row.id) && effective?.state === "ACTIVE_RESULT" ? { decisionReview: decisionReviews.get(row.id) } : {}),
        ...(row.selfRegisteredAt ? { selfRegistered: true as const } : {}),
        activeAssignment: assignment ? { id: assignment.id, cardNumber: assignment.cardNumber,
          isRental: assignment.isRental, rentalReturned: assignment.rentalReturned } : null,
        multipleActiveAssignments: active.length > 1,
        publicResultId: row.publicResultId,
        ...(notes ? { notes } : {})
      }; })
    }) };
  }, { isolationLevel: "repeatable read" });
}

function receipt(row: typeof schema.entryTransferRequests.$inferSelect, replayed: boolean, plan?: EntryTransferPlan) {
  const request = entryTransferRequestSchema.parse(row.request);
  if (row.previousClassId !== request.expectedClassId ||
    row.targetClassId !== request.targetClassId || row.entryVersionBefore !== request.expectedEntryVersion) {
    throw new Error("Ogiltig bytesjournal");
  }
  return entryTransferResponseSchema.parse({ formatVersion: 1, replayed, requestId: row.requestId,
    raceId: row.raceId, entryId: row.entryId, request, entryVersionAfter: row.entryVersionAfter,
    snapshotVersionAfter: row.snapshotVersionAfter, changedAt: row.changedAt.toISOString(), ...(plan ? { plan } : {}) });
}

type TransferInput = Authentication & { entryId: string; idempotencyKey: string | null; request: unknown };
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Deltagaren och målklassen, kontrollerade mot begärans förväntningar (delas av förhandsvisningen och bytet). */
async function lockedTransferSources(tx: Tx, raceId: string, entryId: string, intent: EntryTransferRequest) {
  const [entry] = await tx.select({ row: schema.entries,
    exactTime: sql<boolean>`${schema.entries.fixedStartTime} IS NULL OR date_trunc('milliseconds', ${schema.entries.fixedStartTime}) = ${schema.entries.fixedStartTime}`
  }).from(schema.entries).where(and(eq(schema.entries.id, entryId), eq(schema.entries.raceId, raceId))).for("update");
  if (!entry) return "not-found" as const;
  if (!entry.exactTime || entry.row.version >= maxVersion || entry.row.version !== intent.expectedEntryVersion ||
    entry.row.classId !== intent.expectedClassId ||
    (entry.row.fixedStartTime?.toISOString() ?? null) !== intent.expectedFixedStartTime ||
    entry.row.teamId !== null) return "conflict" as const;
  const classes = await tx.select({ id: schema.classes.id, name: schema.classes.name, courseVersionId: schema.classes.courseVersionId,
    startRule: schema.classes.startRule, courseRaceId: schema.courses.raceId })
    .from(schema.classes).innerJoin(schema.courseVersions, eq(schema.courseVersions.id, schema.classes.courseVersionId))
    .innerJoin(schema.courses, eq(schema.courses.id, schema.courseVersions.courseId)).where(and(
      inArray(schema.classes.id, [intent.targetClassId, entry.row.classId]), eq(schema.classes.raceId, raceId)));
  const target = classes.find(row => row.id === intent.targetClassId && row.courseRaceId === raceId);
  const current = classes.find(row => row.id === entry.row.classId);
  if (!target || !current || target.courseVersionId !== intent.expectedTargetCourseVersionId ||
    target.startRule !== intent.expectedTargetStartRule) return "conflict" as const;
  return { entry: entry.row, target: target as TargetClass, current };
}

/**
 * Förhandsvisningen av ett klassbyte (ägaren 2026-12-09): starttiden enligt nya klassens startsätt, varianten ur
 * stämplingarna och resultatet före och efter. Ändrar inget.
 */
export async function previewEntryTransferAsAdmin(db: Database, input: Omit<TransferInput, "idempotencyKey">, now = new Date()) {
  const parsed = entryTransferRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId) || !uuid.test(input.entryId)) return { status: "invalid-request" as const };
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN", requireCsrf: true }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const race = await lockRaceForSnapshot(tx, input.raceId);
    const sources = await lockedTransferSources(tx, input.raceId, input.entryId, parsed.data);
    if (typeof sources === "string") return { status: sources };
    const snapshot = await loadRaceSnapshot(tx, input.raceId);
    const derived = await deriveTransfer(tx, input.raceId, sources.entry, sources.target, parsed.data.fixedStartTime, snapshot);
    const plan = await transferPlan(tx, input.raceId, sources.entry, sources.current, derived, snapshot,
      proposedSnapshot(snapshot, sources.entry.id, sources.target, derived));
    return { status: "ok" as const, response: entryTransferPreviewResponseSchema.parse({ formatVersion: 1, raceId: input.raceId,
      entryId: input.entryId, targetClassId: sources.target.id, snapshotVersion: race.snapshotVersion, plan }) };
  });
}

export async function transferEntryAsAdmin(db: Database, input: TransferInput, now = new Date()) {
  const key = entryTransferIdempotencyKeySchema.safeParse(input.idempotencyKey);
  const parsed = entryTransferRequestSchema.safeParse(input.request);
  if (!key.success || !parsed.success || !uuid.test(input.raceId) || !uuid.test(input.entryId)) return { status: "invalid-request" as const };
  const intent = parsed.data, requestId = key.data.slice("entry-transfer:".length);
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const preflight = await requireRaceRole(db, authentication, now);
  if (preflight.status !== "authenticated") return preflight;
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, authentication, now, "update");
    if (auth.status !== "authenticated") return auth;
    const race = await lockRaceForMutation(tx, input.raceId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`);
    const [existing] = await tx.select().from(schema.entryTransferRequests).where(eq(schema.entryTransferRequests.requestId, requestId));
    if (existing) {
      const [audit] = await tx.select({ after: schema.auditEvents.after }).from(schema.auditEvents).where(and(
        eq(schema.auditEvents.raceId, existing.raceId), eq(schema.auditEvents.requestId, requestId),
        eq(schema.auditEvents.action, "ENTRY_CLASS_AND_START_TRANSFERRED_BY_ADMIN"))).limit(1);
      const storedPlan = entryTransferPlanSchema.safeParse((audit?.after as { plan?: unknown } | null)?.plan);
      const original = receipt(existing, true, storedPlan.success ? storedPlan.data : undefined);
      if (existing.raceId !== input.raceId || existing.entryId !== input.entryId ||
        existing.actorAccountId !== auth.principal.accountId ||
        JSON.stringify(original.request) !== JSON.stringify(intent)) return { status: "conflict" as const };
      return { status: "transferred" as const, response: original };
    }
    if (race.snapshotVersion >= maxVersion) return { status: "conflict" as const };
    const sources = await lockedTransferSources(tx, input.raceId, input.entryId, intent);
    if (typeof sources === "string") return { status: sources };
    const { entry, target, current } = sources;
    if (!await canAddClassEntry(tx, input.raceId, intent.targetClassId)) return { status: "conflict" as const };
    const entryVersionAfter = entry.version + 1, snapshotVersionAfter = race.snapshotVersion + 1;
    const snapshotBefore = await loadRaceSnapshot(tx, input.raceId);
    const derived = await deriveTransfer(tx, input.raceId, entry, target, intent.fixedStartTime, snapshotBefore);
    const plan = await transferPlan(tx, input.raceId, entry, current, derived, snapshotBefore,
      proposedSnapshot(snapshotBefore, entry.id, target, derived));
    await tx.update(schema.entries).set({ classId: intent.targetClassId, courseVariantCode: derived.courseVariantCode,
      fixedStartTime: derived.fixedStartTime, version: entryVersionAfter
    }).where(and(eq(schema.entries.id, input.entryId), eq(schema.entries.raceId, input.raceId)));
    await bumpReadoutPackageVersion(tx, input.raceId);
    // Ett avläst resultat räknas om direkt på den nya banan och med den nya starttiden (inget extra «Räkna om»).
    const snapshotAfter = await loadRaceSnapshot(tx, input.raceId);
    const assessed = await assessReadOutEntries(tx, input.raceId, [{ id: target.id, name: target.name }], snapshotBefore,
      snapshotAfter, [entry.id]);
    if (assessed === "too-large") throw new Error("Klassen har för många deltagare för omräkning");
    const recalculated = await recalculateAssessedEntries(tx, { raceId: input.raceId, assessed, snapshot: snapshotAfter,
      snapshotVersion: snapshotVersionAfter, courseVersionId: target.courseVersionId, cause: "CLASS_CHANGE_RECALCULATION" });
    const [saved] = await tx.insert(schema.entryTransferRequests).values({ requestId, raceId: input.raceId,
      entryId: input.entryId, actorAccountId: auth.principal.accountId,
      previousClassId: intent.expectedClassId, targetClassId: intent.targetClassId, request: intent,
      entryVersionBefore: entry.version, entryVersionAfter, snapshotVersionBefore: race.snapshotVersion,
      snapshotVersionAfter, changedAt: now }).returning();
    if (!saved) throw new Error("Bytesjournalen kunde inte sparas");
    await tx.insert(schema.auditEvents).values({ raceId: input.raceId, entityType: "entry", entityId: input.entryId,
      action: "ENTRY_CLASS_AND_START_TRANSFERRED_BY_ADMIN", actorKind: "USER_ACCOUNT",
      actorId: auth.principal.accountId, requestId,
      before: { classId: intent.expectedClassId, fixedStartTime: intent.expectedFixedStartTime,
        courseVariantCode: entry.courseVariantCode, entryVersion: entry.version, snapshotVersion: race.snapshotVersion },
      after: { classId: intent.targetClassId, fixedStartTime: derived.fixedStartTime?.toISOString() ?? null,
        courseVariantCode: derived.courseVariantCode, entryVersion: entryVersionAfter, snapshotVersion: snapshotVersionAfter,
        recalculatedRevisions: recalculated.map(item => item.revision), plan }
    });
    return { status: "transferred" as const, response: receipt(saved, false, plan) };
  });
}
