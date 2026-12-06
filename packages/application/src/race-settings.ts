import { and, eq, sql } from "drizzle-orm";
import {
  raceSettingsIdempotencyKeySchema, raceSettingsRequestSchema, raceSettingsResponseSchema, type RaceSettingsResponse, normalizeRaceType } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { lockRaceForMutation } from "./concurrency";
import { applyRaceDateMove, hasStartTimes, planRaceDateMove, type RaceDateMovePlan } from "./race-date-move";
import { clearAutoArchiveInactive } from "./race-club-archive-auto-state";
import { bumpReadoutPackageVersion } from "./snapshot";
import { UUID_PATTERN as uuid } from "./serialization";

type Authentication = RaceSessionProof;
type Failure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" };
export type RaceSettingsResult = Failure | { status: "saved"; response: RaceSettingsResponse };
const MAX_VERSION = 2_147_483_647;

/**
 * Inställningar (ADR-0170 beslut 1): tävlingens namn, loppets namn, datum och tävlingstyp, och (steg 33) bricka i den
 * publika startlistan, kort info om tävlingen och första start (bara information, påverkar inga tider).
 * Sparas direkt med request-id (samma id ger samma kvitto) och ökar tävlingsversionen så att
 * avläsningspaketet hämtas på nytt med de nya namnen. Typen styr bara vad arbetsytan visar:
 * att byta typ tar aldrig bort data. Datumet kan bara ändras så länge loppet saknar fasta
 * starttider och avläsningar, eftersom tiderna tolkas mot loppets datum.
 */
export async function saveRaceSettingsAsAdmin(db: Database, input: Authentication & { idempotencyKey: string | null; request: unknown },
  now = new Date()): Promise<RaceSettingsResult> {
  const parsed = raceSettingsRequestSchema.safeParse(input.request);
  const key = raceSettingsIdempotencyKeySchema.safeParse(input.idempotencyKey);
  if (!parsed.success || !key.success || key.data !== `race-settings:${parsed.data.requestId}` || !uuid.test(input.raceId)) {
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
    const locked = await lockRaceForMutation(tx, raceId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"race-settings:" + intent.requestId}, 0))`);
    const [prior] = await tx.select().from(schema.raceSettingsRequests).where(eq(schema.raceSettingsRequests.requestId, intent.requestId));
    if (prior) {
      const response = raceSettingsResponseSchema.parse(prior.response);
      if (prior.raceId !== raceId || prior.actorAccountId !== auth.principal.accountId ||
          JSON.stringify(response.request) !== JSON.stringify(intent)) return { status: "conflict" };
      return { status: "saved", response: { ...response, replayed: true } };
    }
    if (locked.snapshotVersion >= MAX_VERSION) return { status: "conflict" };
    const [race] = await tx.select({ eventId: schema.races.eventId, name: schema.races.name, raceDate: schema.races.raceDate,
      raceType: schema.races.raceType, eventName: schema.events.name, publicStartListCardNumbers: schema.races.publicStartListCardNumbers,
      info: schema.races.info, firstStartTime: schema.races.firstStartTime, startListLive: schema.races.startListLive,
      selfRegistration: schema.races.selfRegistration, paidOnSite: schema.races.paidOnSite, cardChangeWishes: schema.races.cardChangeWishes,
      selfRegistrationMapsOnly: schema.races.selfRegistrationMapsOnly, timeZone: schema.events.timeZone,
      entryDeadline: schema.races.entryDeadline })
      .from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
      .where(eq(schema.races.id, raceId));
    if (!race) return { status: "not-found" };
    // ADR-0188 beslut 3: med starttider följer de med till det nya datumet (samma klockslag) när arrangören har sett
    // förhandsvisningen. Har tävlingen börjat (avläsning, stämpling, incheckning eller resultat) ändras inget datum.
    let datePlan: RaceDateMovePlan | undefined;
    if (race.raceDate !== intent.raceDate) {
      datePlan = await planRaceDateMove(tx, raceId, race.raceDate, intent.raceDate, race.timeZone);
      if (datePlan.blocked.length > 0 || (hasStartTimes(datePlan) && intent.moveStartTimes !== true)) return { status: "conflict" };
    }
    const snapshotVersionAfter = locked.snapshotVersion + 1;
    // Steg 33: fält som saknas i förfrågan (äldre klient) behåller sitt värde.
    const info = { publicStartListCardNumbers: intent.publicStartListCardNumbers ?? race.publicStartListCardNumbers,
      info: intent.info === undefined ? race.info : intent.info,
      firstStartTime: intent.firstStartTime === undefined ? race.firstStartTime : intent.firstStartTime,
      startListLive: intent.startListLive ?? race.startListLive,
      // Steg 41: självregistrering finns inte för stafett (en deltagare per lag och sträcka).
      selfRegistration: intent.raceType === "RELAY" ? false : intent.selfRegistration ?? race.selfRegistration,
      // ADR-0170 tillägg 2026-12-01: "Betalning på plats". Av döljer bara rutan; redan ikryssade står kvar i listan.
      paidOnSite: intent.paidOnSite ?? race.paidOnSite,
      // Ägaren 2026-12-06: "Löpare kan anmäla brickbyte på tävlingssidan". Av stänger formuläret; önskningarna står kvar.
      cardChangeWishes: intent.cardChangeWishes ?? race.cardChangeWishes,
      // Ägaren 2026-12-06: "Direktanmälan bara så länge det finns kartor kvar" (gäller självregistreringen).
      selfRegistrationMapsOnly: intent.selfRegistrationMapsOnly ?? race.selfRegistrationMapsOnly };
    // ADR-0170 tillägg 2026-12-05: "Ordinarie anmälningsstopp" (null = förvalet en vecka före).
    const entryDeadline = intent.entryDeadline === undefined ? race.entryDeadline : intent.entryDeadline === null ? null : new Date(intent.entryDeadline);
    const nextRaceType = normalizeRaceType(intent.raceType);
    await tx.update(schema.races).set({ name: intent.raceName, raceDate: intent.raceDate, raceType: nextRaceType, ...info, entryDeadline,
      snapshotVersion: snapshotVersionAfter }).where(eq(schema.races.id, raceId));
    if (nextRaceType !== race.raceType) clearAutoArchiveInactive(raceId);
    if (datePlan && hasStartTimes(datePlan)) {
      await applyRaceDateMove(tx, { raceId, plan: datePlan, requestId: intent.requestId, actorAccountId: auth.principal.accountId,
        snapshotVersionBefore: locked.snapshotVersion, now });
      await bumpReadoutPackageVersion(tx, raceId);
    }
    // Ett event med ett enda lopp (så skapar kontot tävlingar) får samma namn och startdatum som loppet.
    const [otherRace] = await tx.select({ id: schema.races.id }).from(schema.races)
      .where(and(eq(schema.races.eventId, race.eventId), sql`${schema.races.id} <> ${raceId}`)).limit(1);
    await tx.update(schema.events).set(otherRace ? { name: intent.eventName } : { name: intent.eventName, startsOn: intent.raceDate })
      .where(eq(schema.events.id, race.eventId));
    const response = raceSettingsResponseSchema.parse({ formatVersion: 1, replayed: false, requestId: intent.requestId, raceId,
      request: intent, snapshotVersionAfter, savedAt: now.toISOString() });
    await tx.insert(schema.raceSettingsRequests).values({ requestId: intent.requestId, raceId,
      actorAccountId: auth.principal.accountId,
      request: intent as unknown as Record<string, unknown>, response: response as unknown as Record<string, unknown>, createdAt: now });
    await tx.insert(schema.auditEvents).values({ raceId, entityType: "race", entityId: raceId, requestId: intent.requestId,
      actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId, action: "RACE_SETTINGS_SAVED_BY_ADMIN",
      before: { eventName: race.eventName, raceName: race.name, raceDate: race.raceDate, raceType: race.raceType,
        publicStartListCardNumbers: race.publicStartListCardNumbers, info: race.info, firstStartTime: race.firstStartTime,
        startListLive: race.startListLive, selfRegistration: race.selfRegistration, paidOnSite: race.paidOnSite,
        cardChangeWishes: race.cardChangeWishes,
        selfRegistrationMapsOnly: race.selfRegistrationMapsOnly,
        entryDeadline: race.entryDeadline?.toISOString() ?? null, snapshotVersion: locked.snapshotVersion },
      after: { eventName: intent.eventName, raceName: intent.raceName, raceDate: intent.raceDate, raceType: intent.raceType,
        ...info, entryDeadline: entryDeadline?.toISOString() ?? null, snapshotVersion: snapshotVersionAfter }, createdAt: now });
    return { status: "saved", response };
  });
}
