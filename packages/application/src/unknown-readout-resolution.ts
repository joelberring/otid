import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  unknownReadoutResolutionCandidateResponseSchema,
  unknownReadoutResolutionIdempotencyKeySchema,
  unknownReadoutResolutionRequestSchema,
  unknownReadoutResolutionResponseSchema,
  type UnknownReadoutResolutionCandidateResponse,
  type UnknownReadoutResolutionResponse
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import {
  evaluateCardReadout, evaluateReadoutForEntry, rankClassesByCourseFit, RESULT_ENGINE_VERSION, type EvaluationResult, type LinkVariantChange, type NormalizedCardReadout
} from "@o-tid/domain";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation, lockRaceForSnapshot } from "./concurrency";
import { bumpReadoutPackageVersion, loadRaceSnapshot, type DbExecutor } from "./snapshot";
import { canAddClassEntry } from "./class-capacity-guard";
import { relayTeamOfEntry } from "./relay-model";
import { loadDecisionReviews } from "./decision-review";
import { synchronizeRelayTeams } from "./relay-sync";
import { appendResultRevision } from "./result-revisions";
import { latestResultReadAt, readoutsWithResults } from "./readout-lookup";
import { directEntryStartTime } from "./start-draw-basis";
import { currentEntryResult, entryResultOf, recordLinkDetails } from "./unknown-readout-link";
import { useFittingVariant } from "./readout-link-variant";
import { cardAlreadyReadOutBy } from "./card-reuse";
import { normalizedReadout } from "./result-revisions";
import { loadTeamSprintRunners, storeTeamSprintReadoutAndRecalculate } from "./team-sprint-readout";
import { activeDismissals } from "./unknown-readout-dismissal";

type Authentication = RaceSessionProof;
/**
 * ADR-0172 beslut 3: funktionären får läsa okända brickor och direktanmäla en ny deltagare för en okänd bricka.
 * Att koppla brickan till en befintlig deltagare ändrar en anmälan och kräver administratör.
 */

function isUnknownOutcome(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const outcome = value as Record<string, unknown>;
  return outcome.status === "UNKNOWN_CARD" && outcome.reason === "UNKNOWN_CARD";
}

export type UnknownReadoutResolutionCandidateResult =
  | { status: "unauthorized" | "forbidden" }
  | { status: "ok"; response: UnknownReadoutResolutionCandidateResponse };

export async function listUnknownReadoutResolutionCandidatesAsAdmin(
  db: Database,
  input: Authentication,
  now = new Date()
): Promise<UnknownReadoutResolutionCandidateResult> {
  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, { ...input, role: "FUNCTIONARY" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const race = await lockRaceForSnapshot(tx, input.raceId);
    const resolved = await tx.select({ readoutId: schema.unknownReadoutResolutions.readoutId })
      .from(schema.unknownReadoutResolutions).where(eq(schema.unknownReadoutResolutions.raceId, input.raceId));
    const resolvedIds = new Set(resolved.map((row) => row.readoutId));
    // Ägaren 2026-12-09: avfärdade («Inte en löpare») visas för sig och kan ångras.
    const dismissed = await activeDismissals(tx, input.raceId);
    const readoutRows = await tx.select({
      id: schema.cardReadouts.id,
      cardNumber: schema.cardReadouts.cardNumber,
      readAt: schema.cardReadouts.readAt,
      finishPunchedAt: schema.cardReadouts.finishPunchedAt,
      punchCount: sql<number>`jsonb_array_length(${schema.cardReadouts.punches})`,
      serverResult: schema.deviceIngestOutcomes.serverResult
    }).from(schema.cardReadouts)
      .innerJoin(schema.deviceIngestOutcomes, eq(schema.deviceIngestOutcomes.rawMessageId, schema.cardReadouts.rawMessageId))
      .where(eq(schema.cardReadouts.raceId, input.raceId))
      .orderBy(desc(schema.cardReadouts.readAt), desc(schema.cardReadouts.id)).limit(10_001);
    if (readoutRows.length > 10_000) throw new Error("För många okända avläsningar");
    const assignments = await tx.select({ id: schema.cardAssignments.id, entryId: schema.cardAssignments.entryId,
      cardNumber: schema.cardAssignments.cardNumber }).from(schema.cardAssignments)
      .where(and(eq(schema.cardAssignments.raceId, input.raceId), eq(schema.cardAssignments.active, true)))
      .orderBy(asc(schema.cardAssignments.entryId), asc(schema.cardAssignments.id)).limit(20_001);
    if (assignments.length > 20_000) throw new Error("För många aktiva brickkopplingar");
    const entries = await tx.select({ id: schema.entries.id, givenName: schema.entries.givenName,
      familyName: schema.entries.familyName, organisationName: schema.entries.organisationName,
      classId: schema.entries.classId, entryVersion: schema.entries.version, courseVariantCode: schema.entries.courseVariantCode })
      .from(schema.entries)
      // Strukna erbjuds inte att kopplas till (deras resultat syns ingenstans); granskningen inför tävlingskvällar 2026-12-10.
      .where(and(eq(schema.entries.raceId, input.raceId), isNull(schema.entries.struckAt)))
      .orderBy(asc(schema.entries.familyName), asc(schema.entries.givenName), asc(schema.entries.id)).limit(10_001);
    if (entries.length > 10_000) throw new Error("För många deltagare");
    const revisions = entries.length === 0 ? [] : await tx.selectDistinctOn([schema.resultRevisions.entryId], {
      id: schema.resultRevisions.id, entryId: schema.resultRevisions.entryId, revision: schema.resultRevisions.revision,
      status: schema.resultRevisions.status, evaluation: schema.resultRevisions.evaluation
    }).from(schema.resultRevisions).where(and(eq(schema.resultRevisions.raceId, input.raceId),
      inArray(schema.resultRevisions.entryId, entries.map((row) => row.id))))
      .orderBy(asc(schema.resultRevisions.entryId), desc(schema.resultRevisions.revision));
    const classes = await tx.select({ id: schema.classes.id, name: schema.classes.name,
      courseVersionId: schema.classes.courseVersionId, maxEntries: schema.classes.maxEntries,
      entryCount: count(schema.entries.id) }).from(schema.classes)
      // Strukna räknas inte: gränsen sätts mot icke strukna (`class-capacity.ts`), och kontraktet fäller hela listan om
      // antalet överstiger gränsen (en struken i en klass vars gräns sänkts gav annars fel på «Okända brickor»).
      .leftJoin(schema.entries, and(eq(schema.entries.classId, schema.classes.id), eq(schema.entries.raceId, input.raceId),
        isNull(schema.entries.struckAt)))
      .where(eq(schema.classes.raceId, input.raceId)).groupBy(schema.classes.id)
      .orderBy(asc(schema.classes.name), asc(schema.classes.id)).limit(1_001);
    if (classes.length > 1_000) throw new Error("För många klasser");
    const byEntry = new Map<string, typeof assignments>();
    for (const assignment of assignments) {
      const rows = byEntry.get(assignment.entryId) ?? [];
      rows.push(assignment); byEntry.set(assignment.entryId, rows);
    }
    const revisionByEntry = new Map(revisions.map((row) => [row.entryId, row]));
    // Användartestet 2026-11-12: deltagare med ett resultat från en avläsning, som en koppling skulle ersätta.
    const readOut = new Set(entries.length === 0 ? [] : (await tx.selectDistinct({ entryId: schema.resultRevisions.entryId })
      .from(schema.resultRevisions).where(and(eq(schema.resultRevisions.raceId, input.raceId), isNotNull(schema.resultRevisions.readoutId))))
      .map((row) => row.entryId));
    // Direktanmälan på avläsningssidan (PLAN.md steg 25) bedömer avläsningen utan resolutionsjournal.
    const withResults = await readoutsWithResults(tx, readoutRows.filter((row) => isUnknownOutcome(row.serverResult)).map((row) => row.id));
    const unknownRows = readoutRows.filter((row) => isUnknownOutcome(row.serverResult) && !resolvedIds.has(row.id) &&
      !withResults.has(row.id) && !dismissed.has(row.id));
    // Steg 31 (B4): en okänd avläsning av en bricka som redan lästs ut för en annan deltagare (lånad bricka?).
    const ownerByCard = new Map(assignments.map((row) => [row.cardNumber, row.entryId]));
    const entryById = new Map(entries.map((row) => [row.id, row]));
    const alreadyReadOutBy = new Map<string, { entryId: string; name: string }>();
    const fullRows = unknownRows.length === 0 ? [] : await tx.select().from(schema.cardReadouts)
      .where(inArray(schema.cardReadouts.id, unknownRows.filter((row) => ownerByCard.has(row.cardNumber)).map((row) => row.id)));
    for (const row of fullRows) {
      const ownerId = await cardAlreadyReadOutBy(tx, ownerByCard.get(row.cardNumber), normalizedReadout(row));
      const owner = ownerId ? entryById.get(ownerId) : undefined;
      if (owner) alreadyReadOutBy.set(row.id, { entryId: owner.id, name: `${owner.givenName} ${owner.familyName}` });
    }
    // Användartestet 2026-11-12: klasserna (och för gafflad bana varianten) som stämplingarna passar, som i avläsningsvyn.
    const fits = await unknownReadoutFits(tx, input.raceId, unknownRows.map((row) => row.id));
    return { status: "ok", response: unknownReadoutResolutionCandidateResponseSchema.parse({
      formatVersion: 1, raceId: input.raceId, snapshotVersion: race.snapshotVersion,
      engineVersion: RESULT_ENGINE_VERSION,
      readouts: unknownRows
        .map((row) => ({
          id: row.id, cardNumber: row.cardNumber,
          readAt: row.readAt.toISOString(), finishPunchedAt: row.finishPunchedAt?.toISOString() ?? null,
          alreadyReadOutBy: alreadyReadOutBy.get(row.id) ?? null, fits: fits.get(row.id) ?? [], punchCount: Number(row.punchCount)
        })),
      dismissed: readoutRows.filter((row) => dismissed.has(row.id) && !resolvedIds.has(row.id)).map((row) => ({
        id: row.id, cardNumber: row.cardNumber, readAt: row.readAt.toISOString(), punchCount: Number(row.punchCount),
        dismissedAt: dismissed.get(row.id)!.at.toISOString(), dismissedByName: dismissed.get(row.id)!.byName })),
      classes,
      entries: entries.map((entry) => {
        const active = byEntry.get(entry.id) ?? [];
        const revision = revisionByEntry.get(entry.id);
        return { ...entry, activeAssignment: active.length === 1 ? { id: active[0]!.id, cardNumber: active[0]!.cardNumber } : null,
          latestResultRevision: revision ? { id: revision.id, revision: revision.revision } : null,
          latestResult: revision ? entryResultOf(revision) : null, readOut: readOut.has(entry.id) };
      })
    }) };
  });
}

/** Klasserna som avläsningens stämplingar passar (alla godkända, annars den närmaste), med varianten för en gafflad bana. */
async function unknownReadoutFits(tx: DbExecutor, raceId: string, readoutIds: readonly string[]) {
  const fits = new Map<string, { classId: string; variantCode?: string; ok: boolean }[]>();
  if (readoutIds.length === 0) return fits;
  const snapshot = await loadRaceSnapshot(tx, raceId);
  const rows = await tx.select({ id: schema.cardReadouts.id, punches: schema.cardReadouts.punches }).from(schema.cardReadouts)
    .where(inArray(schema.cardReadouts.id, [...readoutIds]));
  for (const row of rows) {
    const ranked = rankClassesByCourseFit(row.punches, snapshot);
    const chosen = ranked.some((fit) => fit.ok) ? ranked.filter((fit) => fit.ok) : ranked.slice(0, 1);
    fits.set(row.id, chosen.map((fit) => ({ classId: fit.classId, ...(fit.variantCode ? { variantCode: fit.variantCode } : {}), ok: fit.ok })));
  }
  return fits;
}

export type UnknownReadoutResolutionResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" | "result-exists" }
  | { status: "resolved"; response: UnknownReadoutResolutionResponse };

export async function resolveUnknownReadoutAsAdmin(
  db: Database,
  input: Authentication & { idempotencyKey: string | null; request: unknown },
  now = new Date()
): Promise<UnknownReadoutResolutionResult> {
  const key = unknownReadoutResolutionIdempotencyKeySchema.safeParse(input.idempotencyKey);
  const parsed = unknownReadoutResolutionRequestSchema.safeParse(input.request);
  if (!key.success || !parsed.success) return { status: "invalid-request" };
  const intent = parsed.data;
  const requestId = key.data.slice("unknown-readout-resolution:".length);
  if (intent.requestId !== requestId) return { status: "invalid-request" };
  const resolvedAt = new Date(now);
  if (!Number.isFinite(resolvedAt.getTime())) throw new Error("Resolutionstiden är ogiltig");
  const authentication = { ...input, role: "FUNCTIONARY" as const, requireCsrf: true };
  const preflight = await requireRaceRole(db, authentication, resolvedAt);
  if (preflight.status !== "authenticated") return preflight;
  if (intent.target !== "NEW_ENTRY" && preflight.principal.role !== "ADMIN") return { status: "forbidden" };

  return db.transaction(async (tx) => {
    const auth = await requireRaceRole(tx, authentication, resolvedAt, "update");
    if (auth.status !== "authenticated") return auth;
    if (intent.target !== "NEW_ENTRY" && auth.principal.role !== "ADMIN") return { status: "forbidden" };
    const race = await lockRaceForMutation(tx, input.raceId);
    const [journalBeforeRequestLock] = await tx.select({ entryId: schema.unknownReadoutResolutions.entryId })
      .from(schema.unknownReadoutResolutions).where(eq(schema.unknownReadoutResolutions.requestId, requestId));
    let lockedEntry: typeof schema.entries.$inferSelect | undefined;
    const targetEntryId = journalBeforeRequestLock?.entryId ??
      (intent.target === "EXISTING_ENTRY" ? intent.entryId : undefined);
    if (targetEntryId) {
      [lockedEntry] = await tx.select().from(schema.entries).where(and(eq(schema.entries.id, targetEntryId),
        eq(schema.entries.raceId, input.raceId))).for("update");
      if (!lockedEntry) return { status: "not-found" };
      // En struken deltagare får ingen avläsning kopplad (resultatet skulle inte synas någonstans); anmäl på nytt i stället.
      if (intent.target === "EXISTING_ENTRY" && !journalBeforeRequestLock && lockedEntry.struckAt !== null) return { status: "conflict" };
    }
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`);
    const [existing] = await tx.select().from(schema.unknownReadoutResolutions)
      .where(eq(schema.unknownReadoutResolutions.requestId, requestId));
    if (existing) {
      if (existing.raceId !== input.raceId || existing.actorAccountId !== auth.principal.accountId ||
        JSON.stringify(unknownReadoutResolutionRequestSchema.parse(existing.request)) !== JSON.stringify(intent)) {
        return { status: "conflict" };
      }
      return { status: "resolved", response: unknownReadoutResolutionResponseSchema.parse({ ...existing.response, replayed: true }) };
    }
    if (race.snapshotVersion >= 2_147_483_647 ||
      intent.expectedEngineVersion !== RESULT_ENGINE_VERSION) return { status: "conflict" };
    const [readout] = await tx.select({ readout: schema.cardReadouts, outcome: schema.deviceIngestOutcomes.serverResult })
      .from(schema.cardReadouts)
      .innerJoin(schema.deviceIngestOutcomes, eq(schema.deviceIngestOutcomes.rawMessageId, schema.cardReadouts.rawMessageId))
      .where(and(eq(schema.cardReadouts.id, intent.readoutId), eq(schema.cardReadouts.raceId, input.raceId)));
    if (!readout || readout.readout.cardNumber !== intent.cardNumber || !isUnknownOutcome(readout.outcome)) {
      return { status: "conflict" };
    }
    const [alreadyResolved] = await tx.select({ requestId: schema.unknownReadoutResolutions.requestId })
      .from(schema.unknownReadoutResolutions).where(eq(schema.unknownReadoutResolutions.readoutId, intent.readoutId));
    // En avfärdad avläsning kopplas inte; ångra avfärdandet först (ägaren 2026-12-09).
    if ((await activeDismissals(tx, input.raceId, [intent.readoutId])).size > 0) return { status: "conflict" };
    if (alreadyResolved || (await readoutsWithResults(tx, [intent.readoutId])).size > 0) return { status: "conflict" };
    const [activeOwner] = await tx.select().from(schema.cardAssignments).where(and(
      eq(schema.cardAssignments.raceId, input.raceId), eq(schema.cardAssignments.cardNumber, intent.cardNumber),
      eq(schema.cardAssignments.active, true)));
    // Steg 31 (B4): brickan är kopplad till någon som redan har ett resultat från en annan avläsning (lånad bricka). Den
    // nya avläsningen får kopplas till en annan deltagare (brickan flyttas, den förstes resultat står kvar) eller till
    // samma deltagare ("det är samma löpare – använd den nya avläsningen").
    const borrowedFrom = activeOwner
      ? await cardAlreadyReadOutBy(tx, activeOwner.entryId, normalizedReadout(readout.readout)) : undefined;
    // Steg 50: teamsprint – brickan sitter på löparens första sträcka och avläsningen kopplas till en av löparens sträckor
    // (t.ex. en utläsning som inte gick att lägga automatiskt). Brickan stannar hos löparen.
    const sprintOwnerId = intent.target === "EXISTING_ENTRY" && lockedEntry?.teamId ? lockedEntry.relayCardEntryId ?? lockedEntry.id : undefined;
    const sprintEntries = sprintOwnerId ? await tx.select({ id: schema.entries.id }).from(schema.entries)
      .where(and(eq(schema.entries.relayCardEntryId, sprintOwnerId), isNull(schema.entries.struckAt))).orderBy(asc(schema.entries.relayLeg)) : [];
    const teamSprintSame = sprintEntries.length > 0 && activeOwner?.entryId === sprintOwnerId;
    if (activeOwner && !borrowedFrom && !teamSprintSame) return { status: "conflict" };
    const sameRunner = teamSprintSame || (borrowedFrom !== undefined && intent.target === "EXISTING_ENTRY" && intent.entryId === borrowedFrom);
    // Översynen 2026-11-02 (`card-assignment.ts` regel 2): en inaktiv koppling hos en annan deltagare är historik och hindrar
    // inte. Deltagarens egen tidigare koppling till brickan återanvänds.
    const [cardOwner] = sameRunner ? [activeOwner] : intent.target === "EXISTING_ENTRY" && lockedEntry
      ? await tx.select().from(schema.cardAssignments).where(and(
        eq(schema.cardAssignments.raceId, input.raceId), eq(schema.cardAssignments.cardNumber, intent.cardNumber),
        eq(schema.cardAssignments.entryId, lockedEntry.id), eq(schema.cardAssignments.active, false)))
        .orderBy(desc(schema.cardAssignments.createdAt)).limit(1)
      : [];

    let entry: typeof schema.entries.$inferSelect;
    let targetClassId: string;
    let previousAssignment: typeof schema.cardAssignments.$inferSelect | undefined;
    let replacedResult: ReturnType<typeof entryResultOf> | null = null;
    if (intent.target === "EXISTING_ENTRY") {
      entry = lockedEntry!;
      if (entry.version !== intent.expectedEntryVersion || entry.classId !== intent.expectedClassId ||
        entry.version >= 2_147_483_647 || (cardOwner && cardOwner.entryId !== (teamSprintSame ? sprintOwnerId : entry.id))) return { status: "conflict" };
      const active = await tx.select().from(schema.cardAssignments).where(and(eq(schema.cardAssignments.raceId, input.raceId),
        eq(schema.cardAssignments.entryId, entry.id), eq(schema.cardAssignments.active, true))).orderBy(asc(schema.cardAssignments.id)).limit(2);
      if (active.length > 1 || (active[0]?.id ?? null) !== (intent.expectedAssignment?.id ?? null) ||
        (active[0]?.cardNumber ?? null) !== (intent.expectedAssignment?.cardNumber ?? null)) return { status: "conflict" };
      const [latest] = await tx.select({ id: schema.resultRevisions.id, revision: schema.resultRevisions.revision })
        .from(schema.resultRevisions).where(and(eq(schema.resultRevisions.raceId, input.raceId),
          eq(schema.resultRevisions.entryId, entry.id))).orderBy(desc(schema.resultRevisions.revision)).limit(1);
      if ((latest?.id ?? null) !== (intent.expectedLatestResultRevision?.id ?? null) ||
        (latest?.revision ?? null) !== (intent.expectedLatestResultRevision?.revision ?? null)) return { status: "conflict" };
      // Användartestet 2026-11-12: kopplingen ersätter löparens resultat bara med uttryckligt medgivande i begäran.
      // Ett beslut utan avläsning (t.ex. brutit utan bricka) ersätts inte: det gäller fortfarande (steg 45).
      const replaces = latest !== undefined && await latestResultReadAt(tx, entry.id) !== null;
      if (replaces && intent.replaceExistingResult !== true) return { status: "result-exists" };
      replacedResult = replaces ? await currentEntryResult(tx, input.raceId, entry.id) : null;
      previousAssignment = active[0];
      targetClassId = entry.classId;
    } else {
      const [raceClass] = await tx.select({ id: schema.classes.id, courseVersionId: schema.classes.courseVersionId })
        .from(schema.classes).where(and(eq(schema.classes.id, intent.classId), eq(schema.classes.raceId, input.raceId)));
      if (!raceClass || raceClass.courseVersionId !== intent.expectedCourseVersionId || cardOwner ||
        !await canAddClassEntry(tx, input.raceId, intent.classId)) return { status: "conflict" };
      const [total] = await tx.select({ value: count() }).from(schema.entries).where(eq(schema.entries.raceId, input.raceId));
      if (!total || total.value >= 10_000) return { status: "conflict" };
      // Användartestet 2026-11-12: en klass med masstart ger masstartens tid, som vid direktanmälan i avläsningsvyn.
      const [created] = await tx.insert(schema.entries).values({ raceId: input.raceId, classId: intent.classId,
        givenName: intent.givenName, familyName: intent.familyName, organisationName: intent.organisationName,
        fixedStartTime: await directEntryStartTime(tx, input.raceId, intent.classId), version: 1 }).returning();
      if (!created) throw new Error("Deltagaren kunde inte sparas");
      entry = created; targetClassId = intent.classId;
    }

    if (activeOwner && !sameRunner) await tx.update(schema.cardAssignments).set({ active: false })
      .where(eq(schema.cardAssignments.id, activeOwner.id));
    if (previousAssignment && previousAssignment.id !== cardOwner?.id) await tx.update(schema.cardAssignments).set({ active: false })
      .where(eq(schema.cardAssignments.id, previousAssignment.id));
    let assignmentId: string;
    if (cardOwner) {
      await tx.update(schema.cardAssignments).set({ active: true }).where(eq(schema.cardAssignments.id, cardOwner.id));
      assignmentId = cardOwner.id;
    } else {
      const [created] = await tx.insert(schema.cardAssignments).values({ raceId: input.raceId,
        entryId: entry.id, cardNumber: intent.cardNumber }).returning({ id: schema.cardAssignments.id });
      if (!created) throw new Error("Brickkopplingen kunde inte sparas");
      assignmentId = created.id;
    }
    const entryVersionAfter = intent.target === "EXISTING_ENTRY" ? entry.version + 1 : 1;
    if (intent.target === "EXISTING_ENTRY") await tx.update(schema.entries).set({ version: entryVersionAfter })
      .where(and(eq(schema.entries.id, entry.id), eq(schema.entries.version, entry.version)));
    const snapshotVersionAfter = race.snapshotVersion + 1;
    await bumpReadoutPackageVersion(tx, input.raceId);
    let snapshot = await loadRaceSnapshot(tx, input.raceId);
    const normalized: NormalizedCardReadout = { id: readout.readout.id, raceId: input.raceId,
      cardNumber: readout.readout.cardNumber,
      ...(readout.readout.startPunchedAt ? { startPunchedAt: readout.readout.startPunchedAt.toISOString() } : {}),
      ...(readout.readout.finishPunchedAt ? { finishPunchedAt: readout.readout.finishPunchedAt.toISOString() } : {}), punches: readout.readout.punches,
      ...(readout.readout.checkPunchedAt ? { checkPunchedAt: readout.readout.checkPunchedAt.toISOString() } : {}),
      ...(readout.readout.clearPunchedAt ? { clearPunchedAt: readout.readout.clearPunchedAt.toISOString() } : {}),
      rawMessageId: readout.readout.rawMessageId, readAt: readout.readout.readAt.toISOString() };
    // Direktanmäld i en gafflad klass har redan sprungit: den får varianten som stämplingarna passar. Användartestet
    // 2026-11-12: likadant när brickan kopplas till en anmäld löpare (som i avläsningsvyn); bytet syns i historiken.
    let variantChange: LinkVariantChange | undefined;
    if (!entry.teamId) {
      const fitted = await useFittingVariant(tx, snapshot, normalized, entry.id);
      snapshot = fitted.snapshot; variantChange = fitted.change;
    }
    const sprintRunner = teamSprintSame ? (await loadTeamSprintRunners(tx, input.raceId, sprintOwnerId))[0] : undefined;
    let evaluation: EvaluationResult;
    let result: { id: string; revision: number; cause: string };
    if (sprintRunner) {
      // Utläsning efter varje sträcka: den valda sträckan.
      const part = sprintRunner.parts.findIndex(row => row.entryId === entry.id) + 1;
      const stored = await storeTeamSprintReadoutAndRecalculate(tx, { runner: sprintRunner, snapshot, readout: normalized,
        cause: "UNKNOWN_READOUT_RESOLUTION", snapshotVersion: snapshotVersionAfter, createdAt: resolvedAt,
        route: { kind: "LEGS", from: part, to: part, byChangeover: false, missing: [] } });
      if (stored.kind !== "stored") throw new Error("Den valda avläsningen kunde inte bedömas mot deltagaren");
      evaluation = stored.evaluation;
      result = { id: stored.revisions[0]!.id, revision: stored.revisions[0]!.revision, cause: "UNKNOWN_READOUT_RESOLUTION" };
    } else {
      // Utläsning efter sista sträckan: brickan gäller löparens alla sträckor (delad vid växlingarna).
      const targets = teamSprintSame ? [sprintOwnerId!, ...sprintEntries.map(row => row.id)] : [entry.id];
      let own: { evaluation: EvaluationResult; row: { id: string; revision: number; cause: string } } | undefined;
      for (const target of targets) {
        const outcome = teamSprintSame ? evaluateReadoutForEntry(normalized, snapshot, target) : evaluateCardReadout(normalized, snapshot);
        if (outcome.entryId !== target || !outcome.courseVersionId || outcome.status === "UNKNOWN_CARD") {
          throw new Error("Den valda avläsningen kunde inte bedömas mot deltagaren");
        }
        const row = await appendResultRevision(tx, { raceId: input.raceId, entryId: target, readoutId: readout.readout.id,
          cause: "UNKNOWN_READOUT_RESOLUTION", outcome, engineVersion: RESULT_ENGINE_VERSION,
          snapshotVersion: snapshotVersionAfter, courseVersionId: outcome.courseVersionId, createdAt: resolvedAt });
        if (target === entry.id) own = { evaluation: outcome, row };
      }
      if (!own) throw new Error("Den valda avläsningen kunde inte bedömas mot deltagaren");
      evaluation = own.evaluation;
      result = own.row;
    }
    const revision = result.revision;
    const teamId = await relayTeamOfEntry(tx, entry.id);
    if (teamId) await synchronizeRelayTeams(tx, input.raceId, [teamId], snapshotVersionAfter);
    // Steg 45: ett beslut som ligger kvar (t.ex. brutit utan bricka) gäller fortfarande; kvittot säger det.
    const decisionReview = (await loadDecisionReviews(tx, input.raceId, [entry.id])).get(entry.id);
    const response = unknownReadoutResolutionResponseSchema.parse({ formatVersion: 1, replayed: false,
      requestId, raceId: input.raceId, readoutId: readout.readout.id, cardNumber: intent.cardNumber,
      target: intent.target, entryId: entry.id, entryVersion: entryVersionAfter, classId: targetClassId,
      assignmentId, resultRevisionId: result.id, revision, cause: "UNKNOWN_READOUT_RESOLUTION",
      status: evaluation.status, reason: evaluation.reason, engineVersion: RESULT_ENGINE_VERSION,
      snapshotVersionBefore: race.snapshotVersion, snapshotVersionAfter,
      courseVersionId: evaluation.courseVersionId, resolvedAt: resolvedAt.toISOString(), ...(decisionReview ? { decisionReview } : {}) });
    await tx.insert(schema.unknownReadoutResolutions).values({ requestId, raceId: input.raceId,
      readoutId: readout.readout.id, rawMessageId: readout.readout.rawMessageId, cardNumber: intent.cardNumber,
      actorAccountId: auth.principal.accountId, role: auth.principal.role, target: intent.target,
      entryId: entry.id, classId: targetClassId, assignmentId, createdResultRevisionId: result.id,
      createdResultRevision: revision, snapshotVersionAfter,
      request: intent, response, resolvedAt });
    // Deltagarkortets historik: bricka före och efter och resultatet som ersattes.
    const cardBefore = previousAssignment?.cardNumber ?? (sameRunner ? intent.cardNumber : null);
    if (intent.target === "EXISTING_ENTRY" && (cardBefore !== intent.cardNumber || replacedResult || variantChange)) {
      await recordLinkDetails(tx, { raceId: input.raceId, readoutId: readout.readout.id, entryId: entry.id,
        actorAccountId: auth.principal.accountId, requestId, createdAt: resolvedAt,
        details: { cardBefore, cardAfter: intent.cardNumber, replacedResult, variant: variantChange ?? null } });
    }
    await tx.insert(schema.auditEvents).values({ raceId: input.raceId, entityType: "card_readout",
      entityId: readout.readout.id, action: "UNKNOWN_READOUT_RESOLVED_BY_ADMIN",
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId, requestId,
      before: { serverResult: "UNKNOWN_CARD", snapshotVersion: race.snapshotVersion, alreadyReadOutBy: borrowedFrom ?? null },
      after: { entryId: entry.id, classId: targetClassId, assignmentId, resultRevisionId: result.id,
        revision, cause: result.cause, snapshotVersion: snapshotVersionAfter } });
    return { status: "resolved", response };
  });
}
