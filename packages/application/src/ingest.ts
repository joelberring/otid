import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  deviceBatchAcknowledgementSchema,
  deviceBatchSchema,
  evaluationResultSchema,
  serverResultSummarySchema,
  type DeviceBatch,
  type DeviceBatchAcknowledgement,
  type DeviceEventAcknowledgement,
  type ServerResultSummary
} from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { schema } from "@o-tid/database";
import { evaluateReadoutForEntry, RESULT_ENGINE_VERSION, type EvaluationResult } from "@o-tid/domain";
import { cardAlreadyReadOutBy } from "./card-reuse";
import { lockRaceForSnapshot } from "./concurrency";
import { contentHash, evaluationHash as hashEvaluation } from "./serialization";
import { loadRaceSnapshot, type DbExecutor } from "./snapshot";
import { appendResultRevision, evaluateAndStore, normalizedReadout } from "./result-revisions";
import { relayTeamOfEntry } from "./relay-model";
import { lockRelayClassOfEntry, synchronizeRelayTeams } from "./relay-sync";
import { loadTeamSprintRunners, storeTeamSprintReadoutAndRecalculate } from "./team-sprint-readout";
import { assignVariantFromPunches, previousCardOf, registeredAtReadout, useFittingVariant } from "./readout-link-variant";
import { recordLinkDetails } from "./unknown-readout-link";
import { autoArchiveAfterResult } from "./race-club-archive-auto";

async function findPersistedServerResult(
  tx: DbExecutor,
  rawMessageId: string
): Promise<ServerResultSummary | undefined> {
  const [outcome] = await tx.select({
    serverResult: schema.deviceIngestOutcomes.serverResult,
    evaluationHash: schema.deviceIngestOutcomes.evaluationHash
  }).from(schema.deviceIngestOutcomes)
    .where(eq(schema.deviceIngestOutcomes.rawMessageId, rawMessageId))
    .limit(1);
  if (outcome) {
    const serverResult = serverResultSummarySchema.parse(outcome.serverResult);
    if (serverResult.evaluationHash !== outcome.evaluationHash) {
      throw new Error("Det beständiga ingestutfallet har en motsägande bedömningshash");
    }
    return serverResult;
  }

  const [result] = await tx.select({
    resultRevisionId: schema.resultRevisions.id,
    revision: schema.resultRevisions.revision,
    status: schema.resultRevisions.status,
    reason: schema.resultRevisions.reason,
    engineVersion: schema.resultRevisions.engineVersion,
    snapshotVersion: schema.resultRevisions.snapshotVersion,
    courseVersionId: schema.resultRevisions.courseVersionId,
    evaluation: schema.resultRevisions.evaluation
  }).from(schema.resultRevisions)
    .innerJoin(schema.cardReadouts, eq(schema.resultRevisions.readoutId, schema.cardReadouts.id))
    .where(eq(schema.cardReadouts.rawMessageId, rawMessageId))
    .orderBy(desc(schema.resultRevisions.revision))
    .limit(1);
  if (!result) return undefined;
  return serverResultSummarySchema.parse({
    resultRevisionId: result.resultRevisionId,
    revision: result.revision,
    status: result.status as ServerResultSummary["status"],
    reason: result.reason as ServerResultSummary["reason"],
    engineVersion: result.engineVersion,
    snapshotVersion: result.snapshotVersion,
    courseVersionId: result.courseVersionId,
    evaluationHash: hashEvaluation(evaluationResultSchema.parse(result.evaluation))
  });
}

/** Avläsningens tolkade uppgifter, så som de sparas i `card_readout`. */
export interface IngestedReadout {
  readonly cardNumber: string;
  readonly startPunchedAt?: string | undefined;
  readonly finishPunchedAt?: string | undefined;
  readonly checkPunchedAt?: string | undefined;
  readonly clearPunchedAt?: string | undefined;
  readonly punches: readonly { code: number; punchedAt: string }[];
  readonly clockSource?: "station" | "device" | undefined;
  readonly clockOffsetMs?: number | undefined;
  /** Steg 44: från övningsstationen (räknas inte som festens köp). */
  readonly simulated?: boolean | undefined;
}

/**
 * Sparar den tolkade avläsningen till ett redan sparat råmeddelande, bedömer den och sparar mottagningens utfall.
 * Delas av mottagningen och (steg 45) av en otolkad avläsning som läses om från sina råramar.
 */
type IngestTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function storeIngestedReadout(tx: IngestTransaction, raceId: string, rawMessageId: string, input: IngestedReadout,
  readAt: Date): Promise<ServerResultSummary> {
  const [readoutRow] = await tx.insert(schema.cardReadouts).values({
    raceId,
    rawMessageId,
    cardNumber: input.cardNumber,
    startPunchedAt: input.startPunchedAt ? new Date(input.startPunchedAt) : null,
    finishPunchedAt: input.finishPunchedAt ? new Date(input.finishPunchedAt) : null,
    punches: input.punches.map((punch) => ({ code: punch.code, punchedAt: punch.punchedAt })),
    readAt,
    // Check och clear (steg 31): gamla stämplingar före dem räknas inte i bedömningen.
    checkPunchedAt: input.checkPunchedAt ? new Date(input.checkPunchedAt) : null,
    clearPunchedAt: input.clearPunchedAt ? new Date(input.clearPunchedAt) : null,
    clockSource: input.clockSource ?? null,
    clockOffsetMs: input.clockOffsetMs ?? null,
    simulated: input.simulated ?? false
  }).returning();
  if (!readoutRow) throw new Error("Normaliserad avläsning kunde inte sparas");
  // Steg 47: en stafettsträckas start kan bero på andra lag (flygande omstart). Klassen låses före ögonblicksbilden så att
  // avläsning på flera datorer samtidigt bedöms med samma starter.
  const [cardOwner] = await tx.select({ entryId: schema.cardAssignments.entryId }).from(schema.cardAssignments)
    .where(and(eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.active, true),
      eq(schema.cardAssignments.cardNumber, readoutRow.cardNumber))).limit(1);
  await lockRelayClassOfEntry(tx, cardOwner?.entryId);
  // Deltagarraden låses före "lånad bricka"-kontrollen och bedömningen (samma låsordning som `lockResultHead`: lopp, stafettklass,
  // deltagare). Annars läser två samtidiga avläsningar av samma bricka båda "inget tidigare resultat" och den andra skriver över.
  if (cardOwner) await tx.select({ id: schema.entries.id }).from(schema.entries).where(eq(schema.entries.id, cardOwner.entryId)).for("update");
  // Steg 54: bara brickans löpare och laget, inte hela tävlingen (samma bedömning, ADR-0177).
  const snapshot = await loadRaceSnapshot(tx, raceId, { cardNumber: readoutRow.cardNumber });
  const normalized = normalizedReadout(readoutRow);
  // Steg 31 (B4): har brickans deltagare redan ett resultat från en annan avläsning av samma bricka (lånad bricka,
  // två löpare efter varandra) skrivs det inte över. Avläsningen blir okänd tills någon väljer vem den hör till.
  const owner = snapshot.cardAssignments.find((assignment) => assignment.active && assignment.cardNumber === normalized.cardNumber);
  const unknown: EvaluationResult = { status: "UNKNOWN_CARD", reason: "UNKNOWN_CARD", missingControls: [], extraPunches: [], splits: [] };
  // Steg 50: teamsprint med utläsning efter varje sträcka – samma bricka läses ut efter varje sträcka. Utläsningen fördelas på
  // löparens sträckor i stället för att bli en lånad bricka.
  const sprintOwner = owner && snapshot.entries.find((entry) => entry.id === owner.entryId)?.teamSprint?.mode === "EACH_LEG";
  const sprintRunner = owner && sprintOwner ? (await loadTeamSprintRunners(tx, raceId, owner.entryId))[0] : undefined;
  const sprint = sprintRunner ? await storeTeamSprintReadoutAndRecalculate(tx, { runner: sprintRunner, snapshot, readout: normalized,
    cause: "CARD_READOUT", snapshotVersion: snapshot.race.snapshotVersion }) : undefined;
  const alreadyReadOutBy = sprintRunner ? undefined : await cardAlreadyReadOutBy(tx, owner?.entryId, normalized);
  // Användartestet 2026-11-12: direktanmäld utan nät (anmälan kom före avläsningen) får varianten som stämplingarna
  // passar sparad, som när avläsningen kommer först.
  // Utan nät kopplad till en anmäld (LINKED): samma variant som med nät, och ett byte syns i historiken.
  const registered = owner && !sprint && !alreadyReadOutBy ? await registeredAtReadout(tx, raceId, owner.entryId, normalized.cardNumber)
    : undefined;
  const fittedVariant = owner && registered ? await useFittingVariant(tx, snapshot, normalized, owner.entryId) : undefined;
  // Ägaren 2026-12-10: gafflad löpare utan variant får varianten som stämplingarna passar exakt (annars stoppar den
  // «Resultaten är klara»).
  const fitted = fittedVariant?.snapshot ?? (owner && !sprint && !alreadyReadOutBy
    ? await assignVariantFromPunches(tx, snapshot, normalized, owner.entryId, { raceId, cause: "CARD_READOUT", actorAccountId: null,
      requestId: null })
    : snapshot);
  if (owner && registered === "LINKED") {
    const cardBefore = await previousCardOf(tx, raceId, owner.entryId, normalized.cardNumber);
    if (cardBefore !== null || fittedVariant?.change) await recordLinkDetails(tx, { raceId, readoutId: readoutRow.id, entryId: owner.entryId,
      actorAccountId: null, requestId: null, details: { cardBefore, cardAfter: normalized.cardNumber, replacedResult: null,
        variant: fittedVariant?.change ?? null } });
  }
  const stored = sprint ? (sprint.kind === "stored" ? { stored: true as const, evaluation: sprint.evaluation, revision: sprint.revisions.at(-1)! }
    : { stored: false as const, evaluation: unknown })
    : alreadyReadOutBy ? { stored: false as const, evaluation: unknown }
    : await evaluateAndStore(tx, fitted, normalized, "CARD_READOUT");
  const evaluation = stored.evaluation;
  const resultEvaluationHash = hashEvaluation(evaluation);
  let serverResult: ServerResultSummary;

  if (stored.stored) {
    const revision = stored.revision.revision;
    const entryId = stored.revision.entryId;
    // Stafett: sträckans måltid ger nästa sträckas start; senare sträckor räknas om vid behov.
    const teamId = await relayTeamOfEntry(tx, entryId);
    if (teamId) {
      // Steg 48: teamsprint med utläsning efter sista sträckan – löparens övriga sträckor bedöms mot sina delar av brickan.
      if (!sprint) for (const sibling of await tx.select({ id: schema.entries.id }).from(schema.entries)
        .where(and(eq(schema.entries.relayCardEntryId, entryId), isNull(schema.entries.struckAt))).orderBy(asc(schema.entries.relayLeg))) {
        const part = evaluateReadoutForEntry(normalized, snapshot, sibling.id);
        if (part.entryId !== sibling.id || !part.courseVersionId) continue;
        await appendResultRevision(tx, { raceId, entryId: sibling.id, readoutId: readoutRow.id, cause: "CARD_READOUT", outcome: part,
          engineVersion: RESULT_ENGINE_VERSION, snapshotVersion: snapshot.race.snapshotVersion, courseVersionId: part.courseVersionId });
      }
      await synchronizeRelayTeams(tx, raceId, [teamId], snapshot.race.snapshotVersion);
    }
    serverResult = serverResultSummarySchema.parse({
      resultRevisionId: stored.revision.id,
      revision,
      status: evaluation.status,
      reason: evaluation.reason,
      engineVersion: RESULT_ENGINE_VERSION,
      snapshotVersion: snapshot.race.snapshotVersion,
      evaluationHash: resultEvaluationHash,
      courseVersionId: stored.revision.courseVersionId
    });
  } else {
    serverResult = serverResultSummarySchema.parse({
      status: evaluation.status,
      reason: evaluation.reason,
      engineVersion: RESULT_ENGINE_VERSION,
      snapshotVersion: snapshot.race.snapshotVersion,
      evaluationHash: resultEvaluationHash
    });
  }

  await tx.insert(schema.deviceIngestOutcomes).values({
    rawMessageId,
    serverResult,
    evaluationHash: resultEvaluationHash
  });
  return serverResult;
}

function hasSameImmutableContext(
  existing: typeof schema.rawDeviceMessages.$inferSelect,
  raceId: string,
  batch: DeviceBatch,
  event: DeviceBatch["events"][number]
) {
  return existing.raceId === raceId &&
    existing.sessionId === batch.sessionId &&
    existing.packageVersion === batch.packageVersion &&
    existing.stationReceivedAt.getTime() === new Date(event.stationReceivedAt).getTime() &&
    existing.transport === event.transport;
}

export async function ingestDeviceBatch(
  db: Database,
  raceId: string,
  input: DeviceBatch
): Promise<DeviceBatchAcknowledgement> {
  const batch = deviceBatchSchema.parse(input);
  const [raceBeforeIngest] = await db.select({ id: schema.races.id })
    .from(schema.races).where(eq(schema.races.id, raceId));
  if (!raceBeforeIngest) throw new Error("Loppet finns inte");

  const acknowledgements: DeviceEventAcknowledgement[] = [];

  for (const event of batch.events) {
    if (contentHash(event.payload) !== event.contentHash) {
      acknowledgements.push({
        localSequence: event.localSequence,
        contentHash: event.contentHash,
        status: "rejected",
        reason: "CONTENT_HASH_MISMATCH"
      });
      continue;
    }

    const acknowledgement = await db.transaction(async (tx): Promise<DeviceEventAcknowledgement> => {
      await lockRaceForSnapshot(tx, raceId);
      const [inserted] = await tx.insert(schema.rawDeviceMessages).values({
        raceId,
        deviceId: batch.deviceId,
        sessionId: batch.sessionId,
        localSequence: event.localSequence,
        packageVersion: batch.packageVersion,
        stationReceivedAt: new Date(event.stationReceivedAt),
        transport: event.transport,
        rawPayload: event.payload,
        contentHash: event.contentHash
      }).onConflictDoNothing().returning();

      if (!inserted) {
        const [existing] = await tx.select().from(schema.rawDeviceMessages).where(and(
          eq(schema.rawDeviceMessages.deviceId, batch.deviceId),
          eq(schema.rawDeviceMessages.localSequence, event.localSequence)
        ));
        if (!existing) throw new Error("Sekvenskonflikten saknar en beständig råpost");
        if (existing.contentHash !== event.contentHash) {
          return {
            localSequence: event.localSequence,
            contentHash: event.contentHash,
            status: "rejected",
            reason: "SEQUENCE_HASH_CONFLICT"
          };
        }
        if (!hasSameImmutableContext(existing, raceId, batch, event)) {
          return {
            localSequence: event.localSequence,
            contentHash: event.contentHash,
            status: "rejected",
            reason: "SEQUENCE_CONTEXT_CONFLICT"
          };
        }
        const serverResult = await findPersistedServerResult(tx, existing.id);
        return {
          localSequence: event.localSequence,
          contentHash: event.contentHash,
          status: "duplicate",
          rawMessageId: existing.id,
          ...(serverResult ? { serverResult } : {})
        };
      }

      const payload = event.payload;
      const serverResult = await storeIngestedReadout(tx, raceId, inserted.id, {
        cardNumber: payload.cardNumber, startPunchedAt: payload.startPunchedAt, finishPunchedAt: payload.finishPunchedAt,
        checkPunchedAt: "checkPunchedAt" in payload ? payload.checkPunchedAt : undefined,
        clearPunchedAt: "clearPunchedAt" in payload ? payload.clearPunchedAt : undefined, punches: payload.punches,
        // Klockan bakom tiderna (PLAN.md steg 22) finns bara i SPORTident-nyttolasten.
        clockSource: event.transport === "sportident" ? event.payload.clockSource : undefined,
        clockOffsetMs: event.transport === "sportident" ? event.payload.clockOffsetMs : undefined,
        // Steg 44: övningsstationens avläsningar räknas inte som festens köp.
        simulated: event.transport === "sportident" && event.payload.simulated
      }, new Date(event.stationReceivedAt));
      // Ägaren 2026-11-12: den sista avläsningen kan göra träningen klar för klubbarkivet (gör ingenting annars).
      await autoArchiveAfterResult(tx, raceId, new Date());

      return {
        localSequence: event.localSequence,
        contentHash: event.contentHash,
        status: "stored",
        rawMessageId: inserted.id,
        serverResult
      };
    });
    acknowledgements.push(acknowledgement);
  }

  const [contiguous, currentRace] = await Promise.all([
    // Högsta sammanhängande löpnummer från 1, räknat i databasen (inte enhetens hela historik i Node): löpnumren är unika och
    // stigande, så raderna där numret är lika med radnumret är exakt de före första luckan.
    db.execute<{ highest: string | number | null }>(sql`select max(local_sequence) as highest from (
        select local_sequence, row_number() over (order by local_sequence) as position from raw_device_message
        where device_id = ${batch.deviceId} and local_sequence >= 1) numbered
      where local_sequence = position`),
    db.select({ snapshotVersion: schema.races.snapshotVersion })
      .from(schema.races).where(eq(schema.races.id, raceId)).then((rows) => rows[0])
  ]);
  if (!currentRace) throw new Error("Loppet finns inte");

  const highestContiguousSequence = Number(contiguous.rows[0]?.highest ?? 0);

  const packageVersionStatus = batch.packageVersion === currentRace.snapshotVersion
    ? "current"
    : batch.packageVersion < currentRace.snapshotVersion ? "stale" : "ahead";

  return deviceBatchAcknowledgementSchema.parse({
    deviceId: batch.deviceId,
    highestContiguousSequence,
    currentPackageVersion: currentRace.snapshotVersion,
    packageVersionStatus,
    packageUpdateRequired: packageVersionStatus === "stale",
    acknowledgements
  });
}
