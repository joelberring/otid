import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import {
  lateWithdrawalsResponseSchema, withdrawnBeforeRaceDecisionRequestSchema, withdrawnBeforeRaceDecisionResponseSchema,
  withdrawnBeforeRaceResponseSchema, type LateWithdrawalsResponse, type WithdrawnBeforeRaceResponse
} from "@o-tid/contracts";
import { effectiveEntryDeadline, raceDayStarted, raceDayWindow, withdrawalOutcome } from "@o-tid/domain";
import { schema, type Database } from "@o-tid/database";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { strikeEntryRow } from "./race-removal";
import { bumpReadoutPackageVersion, type DbExecutor } from "./snapshot";
import { UUID_PATTERN as uuid } from "./serialization";

/**
 * ADR-0170 tillägg 2026-12-05 (ägaren: «kunna stryka löpare per löpare som är avanmälda innan tävlingsdag»). Löpare som står
 * som ej start sedan före tävlingsdagen – från Eventor-uppdateringen eller satt för hand – och som arrangören inte tagit
 * ställning till visas i panelen "Avanmälda före tävlingen" under Anmälda, tills tävlingsdagen börjar. Varje löpare kan strykas
 * (samma strykning som "Stryk" i arbetsytan), bli återbud (struken och kvar i listan "Återbud (ska betala)") eller stå kvar som
 * ej start (`dns_kept_at`, visas inte igen). Ej start-revisionen står alltid kvar.
 */
type Authentication = RaceSessionProof;
type Failure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" };

interface RaceFacts { raceDate: string; timeZone: string; entryDeadline: Date | null; paidOnSite: boolean }

async function raceFacts(tx: DbExecutor, raceId: string): Promise<RaceFacts | undefined> {
  const [race] = await tx.select({ raceDate: schema.races.raceDate, timeZone: schema.events.timeZone,
    entryDeadline: schema.races.entryDeadline, paidOnSite: schema.races.paidOnSite }).from(schema.races)
    .innerJoin(schema.events, eq(schema.events.id, schema.races.eventId)).where(eq(schema.races.id, raceId));
  return race;
}

type Candidate = { entryId: string; version: number; givenName: string; familyName: string; organisationName: string | null;
  className: string; decidedAt: Date; source: "EVENTOR" | "MANUAL" };

/**
 * Löpare att ta ställning till: inte struken, inte stafett, inte "låt stå", gällande revision är ej start (beslutet, från
 * Eventor eller för hand) satt före tävlingsdagen och ingen avläsning av löparens bricka. Tom från tävlingsdagen.
 */
async function candidates(tx: DbExecutor, raceId: string, race: RaceFacts, now: Date, entryId?: string): Promise<Candidate[]> {
  const window = raceDayWindow(race.raceDate, race.timeZone);
  if (!window || raceDayStarted(race.raceDate, race.timeZone, now)) return [];
  const entries = await tx.select({ id: schema.entries.id, version: schema.entries.version, givenName: schema.entries.givenName,
    familyName: schema.entries.familyName, organisationName: schema.entries.organisationName, className: schema.classes.name })
    .from(schema.entries).innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
    .where(and(eq(schema.entries.raceId, raceId), isNull(schema.entries.struckAt), isNull(schema.entries.teamId),
      isNull(schema.entries.dnsKeptAt), entryId ? eq(schema.entries.id, entryId) : undefined))
    .orderBy(asc(schema.entries.familyName), asc(schema.entries.givenName), asc(schema.entries.id)).limit(10_001);
  if (entries.length === 0) return [];
  // Svensk ordning (å, ä, ö sist) oavsett databasens kollationering.
  entries.sort((a, b) => a.familyName.localeCompare(b.familyName, "sv") || a.givenName.localeCompare(b.givenName, "sv") || a.id.localeCompare(b.id));
  // Den senaste revisionen per löpare: ej start som beslut (från Eventor eller för hand), satt före tävlingsdagen.
  const heads = await tx.selectDistinctOn([schema.resultRevisions.entryId], { entryId: schema.resultRevisions.entryId,
    status: schema.resultRevisions.status, cause: schema.resultRevisions.cause, actorAccountId: schema.resultRevisions.actorAccountId,
    createdAt: schema.resultRevisions.createdAt }).from(schema.resultRevisions)
    .where(and(eq(schema.resultRevisions.raceId, raceId), inArray(schema.resultRevisions.entryId, entries.map(entry => entry.id))))
    .orderBy(asc(schema.resultRevisions.entryId), desc(schema.resultRevisions.revision), desc(schema.resultRevisions.id));
  const dns = new Map(heads.filter(head => head.status === "DNS" && head.cause === "MANUAL_DID_NOT_START" &&
    head.createdAt.getTime() < window.startMs).map(head => [head.entryId, head]));
  const wanted = entries.filter(entry => dns.has(entry.id));
  if (wanted.length === 0) return [];
  const readOut = new Set((await tx.selectDistinct({ entryId: schema.cardAssignments.entryId }).from(schema.cardAssignments)
    .innerJoin(schema.cardReadouts, and(eq(schema.cardReadouts.raceId, schema.cardAssignments.raceId),
      eq(schema.cardReadouts.cardNumber, schema.cardAssignments.cardNumber)))
    .where(and(eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.active, true),
      inArray(schema.cardAssignments.entryId, wanted.map(entry => entry.id))))).map(row => row.entryId));
  return wanted.filter(entry => !readOut.has(entry.id)).map(entry => {
    const head = dns.get(entry.id)!;
    return { entryId: entry.id, version: entry.version, givenName: entry.givenName, familyName: entry.familyName,
      organisationName: entry.organisationName, className: entry.className, decidedAt: head.createdAt,
      // Eventor-uppdateringen sätter ej start utan konto.
      source: head.actorAccountId === null ? "EVENTOR" : "MANUAL" };
  });
}

function deadlineOf(race: RaceFacts) {
  return effectiveEntryDeadline({ raceDate: race.raceDate, timeZone: race.timeZone, explicit: race.entryDeadline });
}

/** Panelen "Avanmälda före tävlingen": bara administratören. */
export async function listWithdrawnBeforeRaceAsAdmin(db: Database, input: Authentication, now = new Date())
  : Promise<Failure | { status: "ok"; response: WithdrawnBeforeRaceResponse }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const race = await raceFacts(tx, raceId);
    if (!race) return { status: "not-found" };
    const deadline = deadlineOf(race);
    const entries = (await candidates(tx, raceId, race, now)).map(entry => {
      const outcome = withdrawalOutcome({ seenAt: entry.decidedAt, raceDate: race.raceDate, timeZone: race.timeZone, deadline: deadline?.at ?? null });
      return { ...entry, decidedAt: entry.decidedAt.toISOString(), suggested: outcome === "STRIKE" ? "STRIKE" as const : "LATE" as const };
    });
    return { status: "ok", response: withdrawnBeforeRaceResponseSchema.parse({ formatVersion: 1, raceId, timeZone: race.timeZone,
      entryDeadline: deadline, entries }) };
  }, { isolationLevel: "repeatable read" });
}

const ACTIONS = { STRIKE: "ENTRY_STRUCK_AS_WITHDRAWN_BY_ADMIN", LATE: "ENTRY_LATE_WITHDRAWAL_BY_ADMIN",
  KEEP: "ENTRY_DID_NOT_START_KEPT_BY_ADMIN" } as const;

/**
 * Stryk, återbud eller låt stå för en löpare i panelen. Bara administratören (CSRF). Löparen måste fortfarande stå i panelen
 * (annars `conflict`, också från tävlingsdagen) och ha samma version som när panelen lästes. Samma request-id igen ger samma
 * kvitto. Stryk och återbud går genom samma strykning som "Stryk" i arbetsytan och höjer avläsningspaketets version.
 */
export async function decideWithdrawnBeforeRaceAsAdmin(db: Database, input: Authentication & { request: unknown }, now = new Date()) {
  const parsed = withdrawnBeforeRaceDecisionRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId)) return { status: "invalid-request" } as const;
  const request = parsed.data;
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const preflight = await requireRaceRole(db, authentication, now);
  if (preflight.status !== "authenticated") return preflight;
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, authentication, now, "update");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    await tx.select({ id: schema.races.id }).from(schema.races).where(eq(schema.races.id, raceId)).for("update");
    const respond = (replayed: boolean) => ({ status: "saved" as const, response: withdrawnBeforeRaceDecisionResponseSchema.parse({
      formatVersion: 1, replayed, requestId: request.requestId, raceId, entryId: request.entryId, decision: request.decision }) });
    const [earlier] = await tx.select({ entityId: schema.auditEvents.entityId, action: schema.auditEvents.action }).from(schema.auditEvents)
      .where(and(eq(schema.auditEvents.raceId, raceId), eq(schema.auditEvents.requestId, request.requestId))).limit(1);
    if (earlier) return earlier.entityId === request.entryId && earlier.action === ACTIONS[request.decision] ? respond(true)
      : { status: "conflict" as const };
    const race = await raceFacts(tx, raceId);
    if (!race) return { status: "not-found" as const };
    const [locked] = await tx.select({ id: schema.entries.id }).from(schema.entries)
      .where(and(eq(schema.entries.id, request.entryId), eq(schema.entries.raceId, raceId))).for("update");
    if (!locked) return { status: "not-found" as const };
    const [entry] = await candidates(tx, raceId, race, now, request.entryId);
    if (!entry || entry.version !== request.expectedEntryVersion) return { status: "conflict" as const };
    if (request.decision === "KEEP") {
      await tx.update(schema.entries).set({ dnsKeptAt: now }).where(eq(schema.entries.id, entry.entryId));
    } else {
      await strikeEntryRow(tx, entry.entryId, now, { kind: request.decision === "STRIKE" ? "STRUCK" : "LATE", seenAt: entry.decidedAt,
        source: entry.source });
      await bumpReadoutPackageVersion(tx, raceId);
    }
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "entry", entityId: entry.entryId, action: ACTIONS[request.decision],
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId, requestId: request.requestId,
      before: { version: entry.version, decidedAt: entry.decidedAt.toISOString(), source: entry.source },
      after: { decision: request.decision }, createdAt: now });
    return respond(false);
  });
}

/** "Återbud (ska betala)" under Resultat → Efterarbete: bara administratören. */
export async function listLateWithdrawalsAsAdmin(db: Database, input: Authentication, now = new Date())
  : Promise<Failure | { status: "ok"; response: LateWithdrawalsResponse }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const race = await raceFacts(tx, raceId);
    if (!race) return { status: "not-found" };
    const rows = await tx.select({ id: schema.entries.id, givenName: schema.entries.givenName, familyName: schema.entries.familyName,
      organisationName: schema.entries.organisationName, className: schema.classes.name, seenAt: schema.entries.withdrawalSeenAt,
      source: schema.entries.withdrawalSource, paidOnSiteAt: schema.entries.paidOnSiteAt, paidOnSiteBy: schema.entries.paidOnSiteByAccountId })
      .from(schema.entries).innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
      .where(and(eq(schema.entries.raceId, raceId), eq(schema.entries.withdrawalKind, "LATE"), isNotNull(schema.entries.struckAt)))
      .orderBy(asc(schema.entries.withdrawalSeenAt), asc(schema.entries.id)).limit(10_001);
    if (rows.length > 10_000) throw new Error("För många återbud");
    const ids = rows.map(row => row.id);
    // Brickan: den senaste kopplingen (släppt vid strykningen).
    const cards = new Map<string, string>();
    if (ids.length > 0) for (const row of await tx.select({ entryId: schema.cardAssignments.entryId, cardNumber: schema.cardAssignments.cardNumber })
      .from(schema.cardAssignments).where(and(eq(schema.cardAssignments.raceId, raceId), inArray(schema.cardAssignments.entryId, ids)))
      .orderBy(asc(schema.cardAssignments.createdAt), asc(schema.cardAssignments.id))) cards.set(row.entryId, row.cardNumber);
    const accountIds = [...new Set(rows.flatMap(row => row.paidOnSiteBy ? [row.paidOnSiteBy] : []))];
    const names = new Map(accountIds.length === 0 ? [] : (await tx.select({ id: schema.userAccounts.id, name: schema.userAccounts.displayName })
      .from(schema.userAccounts).where(inArray(schema.userAccounts.id, accountIds))).map(row => [row.id, row.name.trim()]));
    return { status: "ok", response: lateWithdrawalsResponseSchema.parse({ formatVersion: 1, raceId, raceDate: race.raceDate,
      timeZone: race.timeZone, paidOnSiteEnabled: race.paidOnSite,
      entries: rows.map(row => ({ entryId: row.id, givenName: row.givenName, familyName: row.familyName,
        organisationName: row.organisationName, className: row.className, cardNumber: cards.get(row.id) ?? null,
        seenAt: (row.seenAt ?? now).toISOString(), source: row.source ?? "MANUAL",
        paidOnSite: row.paidOnSiteAt ? { at: row.paidOnSiteAt.toISOString(), byName: row.paidOnSiteBy ? names.get(row.paidOnSiteBy) ?? null : null }
          : null })) }) };
  }, { isolationLevel: "repeatable read" });
}
