import { and, asc, desc, eq, getTableColumns, inArray, isNotNull } from "drizzle-orm";
import { addedEntriesResponseSchema, entryPaidOnSiteRequestSchema, entryPaidOnSiteResponseSchema, type AddedEntriesResponse,
  type AddedEntrySource, type EntryPaidOnSiteResponse } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { resolveStoredResultHeadStates } from "./result-revision-state";
import { parseAdministratorStoredResultHead } from "./administrator-effective-result";
import type { DbExecutor } from "./snapshot";
import { UUID_PATTERN as uuid } from "./serialization";

/**
 * ADR-0170 tillägg 2026-12-01 (ägaren: «kunna kryssa i betalt på plats och kunna få en lista vilka som lagts in manuellt och
 * när (och av vem)»). Avgifterna faktureras i Eventor efter resultatfilen (migration 0163, `race-fees.ts`: den som lagts till i O-Tid
 * får klassens avgift där). Den som lagts till i O-Tid finns inte i Eventor; listan "Tillagda i O-Tid" visar vilka.
 *
 * Tillagd i O-Tid = deltagaren saknar externt id (Eventor eller en inläst IOF-fil) och hör inte till ett inläst lag. En deltagare
 * från Eventor som ändrats för hand står alltså inte här. Hur och av vem läses ur journalerna som redan skrivs när deltagaren
 * skapas: efteranmälan (`entry_registration_request`), direktanmälan vid avläsningen (`readout_registration` CREATED, också
 * köad utan nät: kontot som stationen var inloggad med), ny deltagare ur en okänd bricka (`unknown_readout_resolution`
 * NEW_ENTRY) och självregistrering (`entry.self_registered_at`). Allt annat (stafettlag skrivna för hand, deltagare från före
 * journalerna) är "Manuellt" med deltagarens `created_at` och utan konto.
 */
type Authentication = RaceSessionProof;
type Failure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" };

interface Origin { source: AddedEntrySource; at: Date; accountId: string | null }

async function accountNames(tx: DbExecutor, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0) return new Map();
  return new Map((await tx.select({ id: schema.userAccounts.id, name: schema.userAccounts.displayName }).from(schema.userAccounts)
    .where(inArray(schema.userAccounts.id, wanted))).map(row => [row.id, row.name.trim()]));
}

/** Deltagare vars gällande resultat är Ej start (samma avgörande som arbetsytans lista, struken eller inte). */
async function didNotStart(tx: Parameters<typeof resolveStoredResultHeadStates>[0], raceId: string): Promise<Set<string>> {
  const latest = tx.selectDistinctOn([schema.resultRevisions.entryId], { ...getTableColumns(schema.resultRevisions) })
    .from(schema.resultRevisions).where(and(eq(schema.resultRevisions.raceId, raceId), eq(schema.resultRevisions.published, true)))
    .orderBy(asc(schema.resultRevisions.entryId), desc(schema.resultRevisions.revision), desc(schema.resultRevisions.id))
    .as("added_entries_latest_published");
  const heads = await tx.select().from(latest).limit(20_001);
  if (heads.length > 20_000) throw new Error("För många resultathuvuden");
  const dns = new Set<string>();
  for (const state of await resolveStoredResultHeadStates(tx, raceId, heads)) {
    if (state.state === "ACTIVE_RESULT" && parseAdministratorStoredResultHead(state).status === "DNS") dns.add(state.selectedHead.entryId);
  }
  return dns;
}

/** "Tillagda i O-Tid" (underlag för fakturering): bara administratören. */
export async function listAddedEntriesAsAdmin(db: Database, input: Authentication, now = new Date())
  : Promise<Failure | { status: "ok"; response: AddedEntriesResponse }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const [race] = await tx.select({ eventName: schema.events.name, raceName: schema.races.name, raceDate: schema.races.raceDate,
      timeZone: schema.events.timeZone, paidOnSite: schema.races.paidOnSite })
      .from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId)).where(eq(schema.races.id, raceId));
    if (!race) return { status: "not-found" };
    const [link] = await tx.select({ eventId: schema.raceEventorLinks.eventId }).from(schema.raceEventorLinks)
      .where(eq(schema.raceEventorLinks.raceId, raceId));
    const rows = await tx.select({ id: schema.entries.id, givenName: schema.entries.givenName, familyName: schema.entries.familyName,
      organisationName: schema.entries.organisationName, className: schema.classes.name, externalSource: schema.entries.externalSource,
      teamId: schema.entries.teamId, selfRegisteredAt: schema.entries.selfRegisteredAt, struckAt: schema.entries.struckAt,
      createdAt: schema.entries.createdAt, paidOnSiteAt: schema.entries.paidOnSiteAt, paidOnSiteBy: schema.entries.paidOnSiteByAccountId })
      .from(schema.entries).innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
      .where(eq(schema.entries.raceId, raceId)).orderBy(asc(schema.entries.createdAt), asc(schema.entries.id)).limit(10_001);
    if (rows.length > 10_000) throw new Error("För många deltagare");
    const importedTeams = new Set((await tx.select({ id: schema.teams.id }).from(schema.teams)
      .where(and(eq(schema.teams.raceId, raceId), isNotNull(schema.teams.externalSource)))).map(row => row.id));
    const imported = (row: typeof rows[number]) => row.externalSource !== null || (row.teamId !== null && importedTeams.has(row.teamId));
    const added = rows.filter(row => !imported(row));

    // Hur deltagaren kom in: den första journalen som skapade den (efteranmälan går före de andra).
    const origins = new Map<string, Origin>();
    const note = (entryId: string, origin: Origin) => { if (!origins.has(entryId)) origins.set(entryId, origin); };
    for (const row of await tx.select({ entryId: schema.entryRegistrationRequests.entryId, at: schema.entryRegistrationRequests.createdAt,
      accountId: schema.entryRegistrationRequests.actorAccountId }).from(schema.entryRegistrationRequests)
      .where(eq(schema.entryRegistrationRequests.raceId, raceId))) note(row.entryId, { source: "LATE_ENTRY", at: row.at, accountId: row.accountId });
    for (const row of await tx.select({ entryId: schema.readoutRegistrations.entryId, at: schema.readoutRegistrations.createdAt,
      accountId: schema.readoutRegistrations.actorAccountId }).from(schema.readoutRegistrations)
      .where(and(eq(schema.readoutRegistrations.raceId, raceId), eq(schema.readoutRegistrations.outcome, "CREATED")))
      .orderBy(asc(schema.readoutRegistrations.createdAt))) note(row.entryId, { source: "READOUT", at: row.at, accountId: row.accountId });
    for (const row of await tx.select({ entryId: schema.unknownReadoutResolutions.entryId, at: schema.unknownReadoutResolutions.resolvedAt,
      accountId: schema.unknownReadoutResolutions.actorAccountId }).from(schema.unknownReadoutResolutions)
      .where(and(eq(schema.unknownReadoutResolutions.raceId, raceId), eq(schema.unknownReadoutResolutions.target, "NEW_ENTRY")))
      .orderBy(asc(schema.unknownReadoutResolutions.resolvedAt))) note(row.entryId, { source: "UNKNOWN_CARD", at: row.at, accountId: row.accountId });
    for (const row of added) {
      note(row.id, row.selfRegisteredAt ? { source: "SELF", at: row.selfRegisteredAt, accountId: null }
        : { source: "MANUAL", at: row.createdAt, accountId: null });
    }

    // Brickan: den aktiva kopplingen, för en struken deltagare den senaste.
    const cards = new Map<string, string>();
    for (const row of await tx.select({ entryId: schema.cardAssignments.entryId, cardNumber: schema.cardAssignments.cardNumber })
      .from(schema.cardAssignments).where(eq(schema.cardAssignments.raceId, raceId))
      .orderBy(asc(schema.cardAssignments.active), asc(schema.cardAssignments.createdAt))) cards.set(row.entryId, row.cardNumber);
    const names = await accountNames(tx, [...added.map(row => origins.get(row.id)!.accountId), ...added.map(row => row.paidOnSiteBy)]);
    const dns = added.length > 0 ? await didNotStart(tx, raceId) : new Set<string>();
    const entries = added.map(row => {
      const origin = origins.get(row.id)!;
      return { entryId: row.id, givenName: row.givenName, familyName: row.familyName, organisationName: row.organisationName,
        className: row.className, cardNumber: cards.get(row.id) ?? null, addedAt: origin.at.toISOString(), source: origin.source,
        addedByName: origin.accountId ? names.get(origin.accountId) ?? null : null,
        struck: row.struckAt !== null, didNotStart: dns.has(row.id),
        paidOnSite: row.paidOnSiteAt ? { at: row.paidOnSiteAt.toISOString(),
          byName: row.paidOnSiteBy ? names.get(row.paidOnSiteBy) ?? null : null } : null };
    }).sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.entryId.localeCompare(b.entryId));
    return { status: "ok", response: addedEntriesResponseSchema.parse({ formatVersion: 1, raceId, eventName: race.eventName,
      raceName: race.raceName, raceDate: race.raceDate, timeZone: race.timeZone, eventorLinked: !!link?.eventId,
      importedCount: rows.length - added.length, paidOnSiteEnabled: race.paidOnSite, entries }) };
  }, { isolationLevel: "repeatable read" });
}

async function paidState(tx: DbExecutor, raceId: string, entryId: string, enabled: boolean,
  row: { paidOnSiteAt: Date | null; paidOnSiteByAccountId: string | null }): Promise<EntryPaidOnSiteResponse> {
  const names = await accountNames(tx, [row.paidOnSiteByAccountId]);
  return entryPaidOnSiteResponseSchema.parse({ formatVersion: 1, raceId, entryId, enabled,
    paidOnSite: row.paidOnSiteAt ? { at: row.paidOnSiteAt.toISOString(),
      byName: row.paidOnSiteByAccountId ? names.get(row.paidOnSiteByAccountId) ?? null : null } : null });
}

/** Deltagarkortets "Betald på plats": läget för en deltagare. Bara administratören. */
export async function readEntryPaidOnSiteAsAdmin(db: Database, input: Authentication & { entryId: string }, now = new Date())
  : Promise<Failure | { status: "ok"; response: EntryPaidOnSiteResponse }> {
  if (!uuid.test(input.raceId) || !uuid.test(input.entryId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const [row] = await tx.select({ enabled: schema.races.paidOnSite, paidOnSiteAt: schema.entries.paidOnSiteAt,
      paidOnSiteByAccountId: schema.entries.paidOnSiteByAccountId }).from(schema.entries)
      .innerJoin(schema.races, eq(schema.races.id, schema.entries.raceId))
      .where(and(eq(schema.entries.id, input.entryId), eq(schema.entries.raceId, raceId)));
    if (!row) return { status: "not-found" };
    return { status: "ok", response: await paidState(tx, raceId, input.entryId, row.enabled, row) };
  });
}

/**
 * Kryssa i eller ur "Betald på plats". Bara administratören (CSRF). Att kryssa i kräver att tävlingen har "Betalning på plats"
 * (annars `conflict`); att kryssa ur går alltid, så att ett kryss kan tas bort också efter att valet stängts av. Samma läge igen
 * ändrar inget (första tiden och kontot står kvar). Höjer varken deltagarens version eller tävlingens: avläsningen, startlistan
 * och resultaten påverkas inte. En auditpost per ändring.
 */
export async function setEntryPaidOnSiteAsAdmin(db: Database, input: Authentication & { entryId: string; request: unknown },
  now = new Date()): Promise<Failure | { status: "ok"; response: EntryPaidOnSiteResponse }> {
  const parsed = entryPaidOnSiteRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId) || !uuid.test(input.entryId)) return { status: "invalid-request" };
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const preflight = await requireRaceRole(db, authentication, now);
  if (preflight.status !== "authenticated") return preflight;
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, authentication, now, "update");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const [race] = await tx.select({ enabled: schema.races.paidOnSite }).from(schema.races).where(eq(schema.races.id, raceId));
    const [entry] = await tx.select({ paidOnSiteAt: schema.entries.paidOnSiteAt, paidOnSiteByAccountId: schema.entries.paidOnSiteByAccountId })
      .from(schema.entries).where(and(eq(schema.entries.id, input.entryId), eq(schema.entries.raceId, raceId))).for("update");
    if (!race || !entry) return { status: "not-found" };
    const paid = entry.paidOnSiteAt !== null;
    if (parsed.data.paid === paid) return { status: "ok", response: await paidState(tx, raceId, input.entryId, race.enabled, entry) };
    if (parsed.data.paid && !race.enabled) return { status: "conflict" };
    const next = parsed.data.paid ? { paidOnSiteAt: now, paidOnSiteByAccountId: auth.principal.accountId }
      : { paidOnSiteAt: null, paidOnSiteByAccountId: null };
    await tx.update(schema.entries).set(next).where(eq(schema.entries.id, input.entryId));
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "entry", entityId: input.entryId,
      action: parsed.data.paid ? "ENTRY_PAID_ON_SITE_SET_BY_ADMIN" : "ENTRY_PAID_ON_SITE_CLEARED_BY_ADMIN",
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId,
      before: { paidOnSiteAt: entry.paidOnSiteAt?.toISOString() ?? null }, after: { paidOnSiteAt: next.paidOnSiteAt?.toISOString() ?? null },
      createdAt: now });
    return { status: "ok", response: await paidState(tx, raceId, input.entryId, race.enabled, next) };
  });
}
