import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  classVariantDistributionIdempotencyKeySchema, classVariantDistributionRequestSchema, classVariantDistributionResponseSchema,
  entryVariantIdempotencyKeySchema, entryVariantPreviewRequestSchema, entryVariantPreviewResponseSchema, entryVariantRequestSchema,
  entryVariantResponseSchema, classVariantRebalancePreviewResponseSchema, type ClassVariantDistributionResponse,
  type ClassVariantRebalancePreviewResponse, type EntryVariantPreviewResponse, type EntryVariantResponse
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { withProposedEntryVariants, type RaceSnapshot } from "@o-tid/domain";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation, lockRaceForSnapshot } from "./concurrency";
import { bumpReadoutPackageVersion, loadRaceSnapshot } from "./snapshot";
import { assessReadOutEntries, recalculateAssessedEntries, summarizeAssessment, type AssessedEntry } from "./result-reassessment";
import { classVariantCodes, planVariantDistribution, planVariantRebalance, writeEntryVariants } from "./course-variants";
import { UUID_PATTERN as uuid } from "./serialization";
import { lockForkLettersFromRace } from "./course-setting-fork-letters";

/**
 * Gafflingar (ADR-0169 beslut 2): byt variant på en löpare och fördela varianter i en
 * klass. Avlästa löpare prövas mot den nya varianten med resultatmotorn och räknas om
 * i samma transaktion (ny revision, historik kvar). Bekräftelse krävs bara när en
 * löpares status ändras.
 */
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Authentication = RaceSessionProof;

/** Startlistan är publicerad (senaste beslutet är PUBLISH; tillbakadragen = inte publicerad). */
async function startListPublished(tx: Transaction, raceId: string): Promise<boolean> {
  const [latest] = await tx.select({ action: schema.startListPublications.action }).from(schema.startListPublications)
    .where(eq(schema.startListPublications.raceId, raceId)).orderBy(desc(schema.startListPublications.revision)).limit(1);
  return latest?.action === "PUBLISH";
}
const MAX_VERSION = 2_147_483_647;

async function loadEntry(tx: Transaction, raceId: string, entryId: string, lock: boolean) {
  const query = tx.select({ id: schema.entries.id, classId: schema.entries.classId, version: schema.entries.version,
    code: schema.entries.courseVariantCode, className: schema.classes.name }).from(schema.entries)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
    .where(and(eq(schema.entries.id, entryId), eq(schema.entries.raceId, raceId)));
  const [entry] = lock ? await query.for("update", { of: schema.entries }) : await query;
  return entry;
}

type LoadedEntry = NonNullable<Awaited<ReturnType<typeof loadEntry>>>;

/** Prövar löparens avläsning mot den nya varianten. */
async function assessEntry(tx: Transaction, raceId: string, entry: LoadedEntry, snapshot: RaceSnapshot, variantCode: string)
  : Promise<AssessedEntry[] | "too-large"> {
  const proposed = withProposedEntryVariants(snapshot, new Map([[entry.id, variantCode]]));
  const assessed = await assessReadOutEntries(tx, raceId, [{ id: entry.classId, name: entry.className }], snapshot, proposed);
  return assessed === "too-large" ? assessed : assessed.filter(row => row.entryId === entry.id);
}

function previewResponse(raceId: string, entry: LoadedEntry, snapshotVersion: number, variantCode: string,
  assessed: readonly AssessedEntry[]): EntryVariantPreviewResponse {
  return entryVariantPreviewResponseSchema.parse({ formatVersion: 1, raceId, entryId: entry.id, snapshotVersion,
    currentVariantCode: entry.code, variantCode, ...summarizeAssessment(assessed) });
}

export type EntryVariantPreviewResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" | "too-large" }
  | { status: "ok"; response: EntryVariantPreviewResponse };

/** Läser bara: ändras löparens resultat om löparen får varianten? */
export async function previewEntryVariantAsAdmin(db: Database, input: Authentication & { entryId: string; request: unknown },
  now = new Date()): Promise<EntryVariantPreviewResult> {
  const parsed = entryVariantPreviewRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId) || !uuid.test(input.entryId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const race = await lockRaceForSnapshot(tx, raceId);
    const entry = await loadEntry(tx, raceId, input.entryId, false);
    if (!entry) return { status: "not-found" };
    if (entry.version !== parsed.data.expectedEntryVersion) return { status: "conflict" };
    const codes = await classVariantCodes(tx, raceId, entry.classId);
    if (!codes.includes(parsed.data.variantCode) || entry.code === parsed.data.variantCode) return { status: "invalid-request" };
    const assessed = await assessEntry(tx, raceId, entry, await loadRaceSnapshot(tx, raceId), parsed.data.variantCode);
    if (assessed === "too-large") return { status: "too-large" };
    return { status: "ok", response: previewResponse(raceId, entry, race.snapshotVersion, parsed.data.variantCode, assessed) };
  }, { isolationLevel: "repeatable read" });
}

export type EntryVariantResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" | "too-large" }
  | { status: "confirmation-required"; preview: EntryVariantPreviewResponse }
  | { status: "changed"; response: EntryVariantResponse };

async function priorRequest(tx: Transaction, requestId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"course-variant:" + requestId}, 0))`);
  const [prior] = await tx.select().from(schema.courseVariantAssignmentRequests)
    .where(eq(schema.courseVariantAssignmentRequests.requestId, requestId));
  return prior;
}

/** Byter löparens variant. Kräver `confirmResultChanges` när löparens status ändras; annars sparas direkt. */
export async function changeEntryVariantAsAdmin(db: Database, input: Authentication & { idempotencyKey: string | null; request: unknown },
  now = new Date()): Promise<EntryVariantResult> {
  const parsed = entryVariantRequestSchema.safeParse(input.request);
  const key = entryVariantIdempotencyKeySchema.safeParse(input.idempotencyKey);
  if (!parsed.success || !key.success || key.data !== `entry-variant:${parsed.data.requestId}` || !uuid.test(input.raceId)) {
    return { status: "invalid-request" };
  }
  const intent = parsed.data;
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const initial = await requireRaceRole(db, authentication, now);
  if (initial.status !== "authenticated") return initial;
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, authentication, now, "update");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const race = await lockRaceForMutation(tx, raceId);
    const prior = await priorRequest(tx, intent.requestId);
    if (prior) {
      if (prior.kind !== "ENTRY") return { status: "conflict" };
      const response = entryVariantResponseSchema.parse(prior.response);
      if (prior.raceId !== raceId || prior.actorAccountId !== auth.principal.accountId ||
          JSON.stringify(response.request) !== JSON.stringify(intent)) return { status: "conflict" };
      return { status: "changed", response: { ...response, replayed: true } };
    }
    if (race.snapshotVersion >= MAX_VERSION) return { status: "conflict" };
    const entry = await loadEntry(tx, raceId, intent.entryId, true);
    if (!entry) return { status: "not-found" };
    if (entry.version !== intent.expectedEntryVersion || entry.version >= MAX_VERSION) return { status: "conflict" };
    const codes = await classVariantCodes(tx, raceId, entry.classId);
    if (!codes.includes(intent.variantCode) || entry.code === intent.variantCode) return { status: "invalid-request" };
    const assessed = await assessEntry(tx, raceId, entry, await loadRaceSnapshot(tx, raceId), intent.variantCode);
    if (assessed === "too-large") return { status: "too-large" };
    const preview = previewResponse(raceId, entry, race.snapshotVersion, intent.variantCode, assessed);
    if (preview.requiresConfirmation && !intent.confirmResultChanges) return { status: "confirmation-required", preview };

    await writeEntryVariants(tx, raceId, new Map([[entry.id, intent.variantCode]]));
    const snapshotVersionAfter = race.snapshotVersion + 1;
    await bumpReadoutPackageVersion(tx, raceId);
    const [courseVersion] = await tx.select({ id: schema.classes.courseVersionId }).from(schema.classes)
      .where(eq(schema.classes.id, entry.classId));
    const recalculated = await recalculateAssessedEntries(tx, { raceId, assessed, snapshot: await loadRaceSnapshot(tx, raceId),
      snapshotVersion: snapshotVersionAfter, courseVersionId: courseVersion!.id });
    const response = entryVariantResponseSchema.parse({ formatVersion: 1, replayed: false, requestId: intent.requestId, raceId,
      entryId: entry.id, request: intent, previousVariantCode: entry.code, entryVersionAfter: entry.version + 1,
      snapshotVersionBefore: race.snapshotVersion, snapshotVersionAfter, recalculated, changedAt: now.toISOString() });
    await tx.insert(schema.courseVariantAssignmentRequests).values({ requestId: intent.requestId, raceId, kind: "ENTRY",
      classId: entry.classId, entryId: entry.id, seed: null, actorAccountId: auth.principal.accountId,
      request: intent, response, assignedAt: now });
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "entry", entityId: entry.id, requestId: intent.requestId,
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId, action: "ENTRY_COURSE_VARIANT_CHANGED_BY_ADMIN",
      before: { courseVariantCode: entry.code, entryVersion: entry.version, snapshotVersion: race.snapshotVersion },
      after: { courseVariantCode: intent.variantCode, entryVersion: entry.version + 1, snapshotVersion: snapshotVersionAfter,
        recalculatedCount: recalculated.length, ...(intent.reason === "WRONG_MAP" ? { reason: "Fel karta vid starten" } : {}) }, createdAt: now });
    // ADR-0175, tillägg 2026-11-21 (b): en tilldelad variant låser nycklarna i banläggningen.
    await lockForkLettersFromRace(tx, raceId, auth.principal.accountId, now, { forceAssigned: true });
    return { status: "changed", response };
  });
}

function randomSeed(): number {
  let seed = 0;
  while (seed === 0) seed = randomBytes(4).readUInt32BE(0);
  return seed;
}

export type ClassVariantDistributionResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" | "too-large" }
  | { status: "distributed"; response: ClassVariantDistributionResponse };

/**
 * "Fördela gafflingar": löpare i klassen som saknar variant får en. Avlästa löpare får
 * varianten som stämplingarna passar (resultatet ändras inte, men räknas om med varianten);
 * övriga fördelas jämnt med ett lottat frö som sparas men aldrig visas.
 */
export async function distributeClassVariantsAsAdmin(db: Database,
  input: Authentication & { idempotencyKey: string | null; request: unknown }, now = new Date()): Promise<ClassVariantDistributionResult> {
  const parsed = classVariantDistributionRequestSchema.safeParse(input.request);
  const key = classVariantDistributionIdempotencyKeySchema.safeParse(input.idempotencyKey);
  if (!parsed.success || !key.success || key.data !== `variant-distribution:${parsed.data.requestId}` || !uuid.test(input.raceId)) {
    return { status: "invalid-request" };
  }
  const intent = parsed.data;
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const initial = await requireRaceRole(db, authentication, now);
  if (initial.status !== "authenticated") return initial;
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, authentication, now, "update");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const race = await lockRaceForMutation(tx, raceId);
    const prior = await priorRequest(tx, intent.requestId);
    if (prior) {
      if (prior.kind !== "CLASS") return { status: "conflict" };
      const response = classVariantDistributionResponseSchema.parse(prior.response);
      if (prior.raceId !== raceId || prior.actorAccountId !== auth.principal.accountId ||
          JSON.stringify(response.request) !== JSON.stringify(intent)) return { status: "conflict" };
      return { status: "distributed", response: { ...response, replayed: true } };
    }
    if (race.snapshotVersion >= MAX_VERSION) return { status: "conflict" };
    const [raceClass] = await tx.select({ id: schema.classes.id, name: schema.classes.name, courseVersionId: schema.classes.courseVersionId })
      .from(schema.classes).where(and(eq(schema.classes.id, intent.classId), eq(schema.classes.raceId, raceId)));
    if (!raceClass) return { status: "not-found" };
    if ((await classVariantCodes(tx, raceId, raceClass.id)).length === 0) return { status: "invalid-request" };
    await tx.select({ id: schema.entries.id }).from(schema.entries).where(and(eq(schema.entries.raceId, raceId),
      eq(schema.entries.classId, raceClass.id))).orderBy(asc(schema.entries.id)).for("update");
    const seed = randomSeed();
    const snapshot = await loadRaceSnapshot(tx, raceId);
    // "Fördela om jämnt": samma byten som beskedet visade, bara om tävlingen inte ändrats sedan dess.
    if (intent.rebalance && intent.rebalance.expectedSnapshotVersion !== race.snapshotVersion) return { status: "conflict" };
    // Ägaren 2026-11-21: en publicerad startlista låser nycklarna. "Fördela om jämnt" byter då varianter bara med uttrycklig
    // bekräftelse (kartor kan redan vara utskrivna); utan den blir det en konflikt och sidan visar beskedet igen med varningen.
    // Byte av en löpares variant, efteranmälan och avläsningens koppling påverkas inte.
    if (intent.rebalance && !intent.rebalance.startListConfirmed && await startListPublished(tx, raceId)) return { status: "conflict" };
    const planned = intent.rebalance
      ? new Map((await planVariantRebalance(tx, raceId, raceClass.id, race.snapshotVersion)).map(row => [row.entryId, row.to]))
      : await planVariantDistribution(tx, raceId, [raceClass.id], seed, snapshot);
    if (planned.size === 0) return { status: "conflict" };
    const assessedAll = await assessReadOutEntries(tx, raceId, [raceClass], snapshot, withProposedEntryVariants(snapshot, planned));
    if (assessedAll === "too-large") return { status: "too-large" };
    const assessed = assessedAll.filter(row => planned.has(row.entryId));
    // Avlästa löpare får sin stämplade variant: bedömningen blir densamma, så ingen bekräftelse behövs.
    await writeEntryVariants(tx, raceId, planned);
    const snapshotVersionAfter = race.snapshotVersion + 1;
    await bumpReadoutPackageVersion(tx, raceId);
    const recalculated = await recalculateAssessedEntries(tx, { raceId, assessed, snapshot: await loadRaceSnapshot(tx, raceId),
      snapshotVersion: snapshotVersionAfter, courseVersionId: raceClass.courseVersionId });
    const response = classVariantDistributionResponseSchema.parse({ formatVersion: 1, replayed: false, requestId: intent.requestId,
      raceId, classId: raceClass.id, request: intent, assignedCount: planned.size, recalculatedCount: recalculated.length,
      snapshotVersionBefore: race.snapshotVersion, snapshotVersionAfter, distributedAt: now.toISOString() });
    await tx.insert(schema.courseVariantAssignmentRequests).values({ requestId: intent.requestId, raceId, kind: "CLASS",
      classId: raceClass.id, entryId: null, seed, actorAccountId: auth.principal.accountId,
      request: intent, response, assignedAt: now });
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "class", entityId: raceClass.id, requestId: intent.requestId,
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId,
      action: intent.rebalance ? "CLASS_COURSE_VARIANTS_REBALANCED_BY_ADMIN" : "CLASS_COURSE_VARIANTS_DISTRIBUTED_BY_ADMIN",
      before: { snapshotVersion: race.snapshotVersion },
      after: { snapshotVersion: snapshotVersionAfter, assignedCount: planned.size, recalculatedCount: recalculated.length,
        ...(intent.rebalance ? { changes: Object.fromEntries(planned) } : {}) }, createdAt: now });
    await lockForkLettersFromRace(tx, raceId, auth.principal.accountId, now, { forceAssigned: true });
    return { status: "distributed", response };
  });
}

export type ClassVariantRebalancePreviewResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" }
  | { status: "ok"; response: ClassVariantRebalancePreviewResponse };

/** Läser bara: vilka löpare som byter variant vid "Fördela om jämnt" (fel 2026-11-22). Avlästa byter aldrig. */
export async function previewClassVariantRebalanceAsAdmin(db: Database, input: Authentication & { classId: string },
  now = new Date()): Promise<ClassVariantRebalancePreviewResult> {
  if (!uuid.test(input.raceId) || !uuid.test(input.classId)) return { status: "invalid-request" };
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, authentication, now);
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const race = await lockRaceForSnapshot(tx, raceId);
    const [raceClass] = await tx.select({ id: schema.classes.id }).from(schema.classes)
      .where(and(eq(schema.classes.id, input.classId), eq(schema.classes.raceId, raceId)));
    if (!raceClass) return { status: "not-found" };
    const changes = await planVariantRebalance(tx, raceId, raceClass.id, race.snapshotVersion);
    return { status: "ok", response: classVariantRebalancePreviewResponseSchema.parse({ formatVersion: 1, raceId, classId: raceClass.id,
      snapshotVersion: race.snapshotVersion, startListPublished: await startListPublished(tx, raceId), changes }) };
  });
}
