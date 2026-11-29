import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { acceptAllInvitations } from "./account-arrival";
import { accountEmailVerified } from "./email-verification";
import { organisationById } from "./organisations";
import {
  organizerEventCreateIdempotencyKeySchema,
  organizerEventCreateRequestSchema,
  organizerEventCreateResponseSchema,
  organizerMyEventsResponseSchema,
  type OrganizerEventCreateResponse,
  type OrganizerMyEventsResponse, normalizeRaceType } from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { schema } from "@o-tid/database";
import {
  authenticateUserAccountSession,
  authenticateUserAccountSessionForMutation,
  authenticateUserAccountSessionForProtectedRead,
  type UserAccountSessionProof
} from "./user-account";
import { pictureUrls } from "./pictures";
import type { EventGrantRole } from "./race-session";
import type { DbExecutor } from "./snapshot";
import { inUuids } from "./sql-ids";


export type OrganizerEventCreateResult =
  | { status: "unauthorized" | "forbidden" | "invalid-request" | "conflict" }
  | { status: "created"; response: OrganizerEventCreateResponse };
export type OrganizerMyEventsResult =
  | { status: "unauthorized" | "forbidden" }
  | { status: "ok"; response: OrganizerMyEventsResponse };

export interface OrganizerEventCreateInput extends UserAccountSessionProof {
  idempotencyKey: string | null;
  readBody: () => Promise<unknown>;
}

function validDate(value: Date): Date {
  if (!Number.isFinite(value.getTime())) throw new Error("Ogiltig tidpunkt");
  return value;
}

const ROLE_ORDER: Record<EventGrantRole | "COURSE_SETTER", number> = { OWNER: 0, ADMIN: 1, FUNCTIONARY: 2, COURSE_SETTER: 3 };

function responseFor(row: {
  requestId: string; eventId: string; raceId: string; createdAt: Date;
}, replayed: boolean): OrganizerEventCreateResponse {
  return organizerEventCreateResponseSchema.parse({
    formatVersion: 1, replayed, requestId: row.requestId,
    eventId: row.eventId, raceId: row.raceId, createdAt: row.createdAt.toISOString()
  });
}

/**
 * Evenemanget och loppet (och ägaren, när en anges). Översynen B10: används av "Ny tävling" och av terminsplanens "Skapa
 * träningen", så att de två vägarna inte glider isär.
 */
export async function insertEventWithRace(tx: DbExecutor, input: { eventName: string; raceName: string; raceDate: string; timeZone: string;
  raceType: typeof schema.races.$inferInsert.raceType; firstStartTime: string | null; trainingGroupId: string | null;
  ownerAccountId: string | null; now: Date }): Promise<{ event: { id: string }; race: { id: string } }> {
  const [event] = await tx.insert(schema.events).values({ name: input.eventName, startsOn: input.raceDate, timeZone: input.timeZone,
    trainingGroupId: input.trainingGroupId, createdAt: input.now }).returning({ id: schema.events.id });
  if (!event) throw new Error("Eventskapandet kunde inte bekräftas");
  const [race] = await tx.insert(schema.races).values({ eventId: event.id, name: input.raceName, raceDate: input.raceDate,
    raceType: input.raceType, firstStartTime: input.firstStartTime, snapshotVersion: 1, createdAt: input.now }).returning({ id: schema.races.id });
  if (!race) throw new Error("Loppskapandet kunde inte bekräftas");
  if (input.ownerAccountId) {
    await tx.insert(schema.eventAdministrationGrants).values({ eventId: event.id, accountId: input.ownerAccountId, role: "OWNER", grantedAt: input.now });
  }
  return { event, race };
}

/** All owner facts and the request receipt commit together or not at all. */
export async function createOrganizerEvent(
  db: Database,
  input: OrganizerEventCreateInput,
  now = new Date()
): Promise<OrganizerEventCreateResult> {
  const createdAt = validDate(now);
  const idempotencyKey = organizerEventCreateIdempotencyKeySchema.safeParse(input.idempotencyKey);
  if (!idempotencyKey.success) return { status: "invalid-request" };
  let body: unknown;
  try { body = await input.readBody(); } catch { return { status: "invalid-request" }; }
  const request = organizerEventCreateRequestSchema.safeParse(body);
  if (!request.success) return { status: "invalid-request" };
  const organisationId = request.data.organisationId ?? null;
  const requestId = idempotencyKey.data.slice("organizer-event-create:".length);

  return db.transaction(async (tx) => {
    const auth = await authenticateUserAccountSessionForMutation(tx, { ...input, requireCsrf: true }, createdAt);
    if (auth.status !== "authenticated") return auth;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${requestId}, 0))`);
    const [existing] = await tx.select().from(schema.userAccountEventCreationRequests)
      .where(eq(schema.userAccountEventCreationRequests.requestId, requestId));
    if (existing) {
      if (existing.actorAccountId !== auth.principal.accountId ||
        existing.eventName !== request.data.eventName || existing.raceName !== request.data.raceName ||
        existing.raceDate !== request.data.raceDate || existing.timeZone !== request.data.timeZone ||
        existing.raceType !== request.data.raceType) {
        return { status: "conflict" } as const;
      }
      return { status: "created", response: responseFor(existing, true) } as const;
    }
    const { event, race } = await insertEventWithRace(tx, { eventName: request.data.eventName, raceName: request.data.raceName,
      raceDate: request.data.raceDate, timeZone: request.data.timeZone,
      // ADR-0188 beslut 5: FORKED är ett alias för Tävling; begäran sparas som den kom (omsändning jämförs med den).
      raceType: normalizeRaceType(request.data.raceType), firstStartTime: null, trainingGroupId: null,
      ownerAccountId: auth.principal.accountId, now: createdAt });
    // Ägaren 2026-11-17 (ADR-0209 tillägg): arrangörsklubben är den som valdes i formuläret, annars ingen. Inget förval på servern.
    if (organisationId) {
      const organisation = await organisationById(tx, organisationId);
      if (!organisation || organisation.removedAt) return { status: "invalid-request" } as const;
      await tx.insert(schema.raceOrganisers).values({ raceId: race.id, organisationId, setBy: auth.principal.accountId, setAt: createdAt });
    }
    const [journal] = await tx.insert(schema.userAccountEventCreationRequests).values({
      requestId, actorAccountId: auth.principal.accountId,
      eventName: request.data.eventName, raceName: request.data.raceName,
      raceDate: request.data.raceDate, timeZone: request.data.timeZone, raceType: request.data.raceType,
      eventId: event.id, raceId: race.id, createdAt
    }).returning();
    if (!journal) throw new Error("Skapanderequesten kunde inte bekräftas");
    await tx.insert(schema.auditEvents).values({
      raceId: race.id, entityType: "event", entityId: event.id,
      action: "EVENT_CREATED_BY_ACCOUNT", actorKind: "USER_ACCOUNT",
      actorId: auth.principal.accountId, requestId,
      after: {
        eventName: request.data.eventName, raceName: request.data.raceName,
        raceDate: request.data.raceDate, timeZone: request.data.timeZone, raceType: request.data.raceType,
        eventId: event.id, raceId: race.id, snapshotVersion: 1, createdAt: createdAt.toISOString()
      }
    });
    return { status: "created", response: responseFor(journal, false) } as const;
  });
}

/** Mina tävlingar: där kontot är ägare, administratör eller funktionär (ADR-0172 beslut 3). */
export async function listMyEvents(
  db: Database,
  proof: UserAccountSessionProof,
  now = new Date()
): Promise<OrganizerMyEventsResult> {
  return db.transaction(async (tx) => {
    const auth = await authenticateUserAccountSessionForProtectedRead(tx, proof, validDate(now));
    if (auth.status !== "authenticated") return auth;
    // ADR-0188 beslut 6, ADR-0189 beslut 9: Mina tävlingar är en ankomst; alla inbjudningar för kontots adress gäller från nu.
    await acceptAllInvitations(tx, auth.principal.accountId, validDate(now));
    const grants = await tx.select({ id: schema.eventAdministrationGrants.id,
      eventId: schema.eventAdministrationGrants.eventId,
      role: schema.eventAdministrationGrants.role })
      .from(schema.eventAdministrationGrants)
      .where(and(eq(schema.eventAdministrationGrants.accountId, auth.principal.accountId),
        inArray(schema.eventAdministrationGrants.role, ["OWNER", "ADMIN", "FUNCTIONARY"])))
      .orderBy(asc(schema.eventAdministrationGrants.grantedAt), asc(schema.eventAdministrationGrants.id))
      .limit(10_001).for("share");
    if (grants.length > 10_000) throw new Error("För många administrerade event för detta kontrakt");
    const verified = grants.every(grant => grant.role === "OWNER")
      ? true : await accountEmailVerified(tx, auth.principal.accountId);
    const eligibleGrants = verified ? grants : grants.filter(grant => grant.role === "OWNER");
    const events: OrganizerMyEventsResponse["events"] = [];
    const eventIndexes = new Map<string, number>();
    if (eligibleGrants.length > 0) {
      const grantIds = eligibleGrants.map(grant => grant.id);
      // Lås guard-raderna med FOR SHARE innan återkallelser läses (samma MVCC-skydd som activeEventAdministrationGrant).
      const guardRows = await tx.select({ grantId: schema.eventAdministrationGrantGuards.grantId })
        .from(schema.eventAdministrationGrantGuards)
        .where(inUuids(schema.eventAdministrationGrantGuards.grantId, grantIds))
        .orderBy(asc(schema.eventAdministrationGrantGuards.grantId))
        .for("share");
      const guardedIds = new Set(guardRows.map(row => row.grantId));
      const revokedRows = guardedIds.size === 0 ? [] : await tx.select({ grantId: schema.eventAdministrationGrantRevocations.grantId })
        .from(schema.eventAdministrationGrantRevocations)
        .where(inUuids(schema.eventAdministrationGrantRevocations.grantId, [...guardedIds]));
      const revokedIds = new Set(revokedRows.map(row => row.grantId));
      const activeByEvent: { eventId: string; role: EventGrantRole }[] = [];
      const activeIndex = new Map<string, number>();
      for (const grant of eligibleGrants) {
        if (!guardedIds.has(grant.id) || revokedIds.has(grant.id)) continue;
        const existingIndex = activeIndex.get(grant.eventId);
        if (existingIndex !== undefined) {
          const existing = activeByEvent[existingIndex]!;
          if (ROLE_ORDER[grant.role] < ROLE_ORDER[existing.role]) existing.role = grant.role;
          continue;
        }
        activeIndex.set(grant.eventId, activeByEvent.length);
        activeByEvent.push({ eventId: grant.eventId, role: grant.role });
      }
      if (activeByEvent.length > 0) {
        const eventIds = activeByEvent.map(entry => entry.eventId);
        const eventRows = await tx.select({ id: schema.events.id, name: schema.events.name,
          startsOn: schema.events.startsOn, timeZone: schema.events.timeZone, createdAt: schema.events.createdAt })
          .from(schema.events).where(inUuids(schema.events.id, eventIds));
        const eventById = new Map(eventRows.map(row => [row.id, row]));
        const raceRows = await tx.select({ id: schema.races.id, eventId: schema.races.eventId,
          name: schema.races.name, raceDate: schema.races.raceDate, raceType: schema.races.raceType })
          .from(schema.races).where(inUuids(schema.races.eventId, eventIds))
          .orderBy(asc(schema.races.raceDate), asc(schema.races.id));
        const racesByEvent = new Map<string, { raceId: string; raceName: string; raceDate: string; raceType: (typeof raceRows)[number]["raceType"] }[]>();
        for (const race of raceRows) {
          let list = racesByEvent.get(race.eventId);
          if (!list) { list = []; racesByEvent.set(race.eventId, list); }
          list.push({ raceId: race.id, raceName: race.name, raceDate: race.raceDate, raceType: race.raceType });
          if (list.length > 10_000) throw new Error("För många lopp för detta kontrakt");
        }
        for (const { eventId, role } of activeByEvent) {
          const event = eventById.get(eventId);
          if (!event) throw new Error("Eventgrant utan event");
          eventIndexes.set(event.id, events.length);
          events.push({ eventId: event.id, eventName: event.name, startsOn: event.startsOn,
            timeZone: event.timeZone, createdAt: event.createdAt.toISOString(), role, races: racesByEvent.get(event.id) ?? [] });
        }
      }
    }
    // Steg 66: banläggningens behörighet per lopp; utan roll på eventet syns bara de loppen.
    const courseGrants = await tx.select({ raceId: schema.courseSettingGrants.raceId, level: schema.courseSettingGrants.level,
      raceName: schema.races.name, raceDate: schema.races.raceDate, raceType: schema.races.raceType, eventId: schema.events.id,
      eventName: schema.events.name, startsOn: schema.events.startsOn, timeZone: schema.events.timeZone })
      .from(schema.courseSettingGrants).innerJoin(schema.races, eq(schema.races.id, schema.courseSettingGrants.raceId))
      .innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
      .where(eq(schema.courseSettingGrants.accountId, auth.principal.accountId)).orderBy(asc(schema.races.raceDate)).limit(1000);
    for (const grant of courseGrants) {
      let index = eventIndexes.get(grant.eventId);
      if (index === undefined) {
        index = events.length;
        eventIndexes.set(grant.eventId, index);
        events.push({ eventId: grant.eventId, eventName: grant.eventName, startsOn: grant.startsOn, timeZone: grant.timeZone,
          role: "COURSE_SETTER", races: [] });
      }
      const event = events[index]!;
      const race = event.races.find(row => row.raceId === grant.raceId);
      if (race) race.courseSetting = grant.level;
      else event.races.push({ raceId: grant.raceId, raceName: grant.raceName, raceDate: grant.raceDate, raceType: grant.raceType,
        courseSetting: grant.level });
    }
    await addRaceFacts(tx, auth.principal.accountId, events);
    // Steg F5: arrangemangets bild (alla här är arrangörer, så också en bild över tävlingskartan).
    const pictures = await pictureUrls(tx, "event", events.map(event => event.eventId));
    for (const event of events) event.pictureUrl = pictures.get(event.eventId) ?? null;
    return { status: "ok", response: organizerMyEventsResponseSchema.parse({ formatVersion: 1, events }) } as const;
  });
}

/**
 * Steg F4 (Mitt O-Tid): det som raderna och «Fortsätt där du var» visar om varje lopp – arrangörsklubben, första start,
 * kartfilens namn, antal banor och när kontot senast öppnade loppet. Fyra läsningar för alla lopp tillsammans.
 */
async function addRaceFacts(tx: DbExecutor, accountId: string, events: OrganizerMyEventsResponse["events"]): Promise<void> {
  const races = events.flatMap(event => event.races);
  if (races.length === 0) return;
  const ids = races.map(race => race.raceId);
  const [starts, organisers, maps, courses, visits] = await Promise.all([
    tx.select({ id: schema.races.id, firstStartTime: schema.races.firstStartTime }).from(schema.races).where(inUuids(schema.races.id, ids)),
    tx.select({ raceId: schema.raceOrganisers.raceId, name: schema.organisations.name }).from(schema.raceOrganisers)
      .innerJoin(schema.organisations, eq(schema.organisations.id, schema.raceOrganisers.organisationId))
      .where(inUuids(schema.raceOrganisers.raceId, ids)),
    tx.select({ raceId: schema.raceMaps.raceId, fileName: schema.raceMaps.fileName }).from(schema.raceMaps)
      .where(inUuids(schema.raceMaps.raceId, ids)),
    tx.select({ raceId: schema.courses.raceId, count: sql<number>`count(*)::int` }).from(schema.courses)
      .where(inUuids(schema.courses.raceId, ids)).groupBy(schema.courses.raceId),
    tx.select({ raceId: schema.accountRaceVisits.raceId, openedAt: schema.accountRaceVisits.openedAt }).from(schema.accountRaceVisits)
      .where(and(eq(schema.accountRaceVisits.accountId, accountId), inUuids(schema.accountRaceVisits.raceId, ids)))
  ]);
  const start = new Map(starts.map(row => [row.id, row.firstStartTime]));
  const organiser = new Map(organisers.map(row => [row.raceId, row.name]));
  const map = new Map(maps.map(row => [row.raceId, row.fileName]));
  const count = new Map(courses.map(row => [row.raceId, Number(row.count)]));
  const visit = new Map(visits.map(row => [row.raceId, row.openedAt]));
  for (const race of races) {
    const first = start.get(race.raceId), club = organiser.get(race.raceId)?.trim(), file = map.get(race.raceId)?.trim();
    const courseCount = count.get(race.raceId), opened = visit.get(race.raceId);
    if (first) race.firstStartTime = first;
    if (club) race.organiser = club.slice(0, 200);
    if (file) race.mapName = file.slice(0, 300);
    if (courseCount !== undefined) race.courseCount = courseCount;
    if (opened) race.lastOpenedAt = opened.toISOString();
  }
}

/**
 * Steg F4: kontot öppnade loppets arbetsyta eller banläggning (sätts av sidorna, högst en gång i minuten per konto och lopp).
 * Utan giltig session händer inget. Raden säger bara när; vad kontot får se avgörs som förut av rollerna.
 */
export async function recordRaceVisit(db: Database, input: { raceId: string; sessionToken: string | null }, now = new Date()): Promise<void> {
  if (!input.sessionToken || !/^[0-9a-f-]{36}$/.test(input.raceId)) return;
  const auth = await authenticateUserAccountSession(db, { sessionToken: input.sessionToken, allowGuest: true }, validDate(now));
  if (auth.status !== "authenticated") return;
  // Migration 0151: nyckeln till loppet; en adress till ett lopp som inte finns ger ingen rad (och inget fel).
  await db.execute(sql`insert into account_race_visit (account_id, race_id, opened_at)
    select ${auth.principal.accountId}::uuid, r.id, ${now.toISOString()}::timestamptz from race r where r.id = ${input.raceId}::uuid
    on conflict (account_id, race_id) do update set opened_at = excluded.opened_at
    where account_race_visit.opened_at < excluded.opened_at - interval '1 minute'`);
}
