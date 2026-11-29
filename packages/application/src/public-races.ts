import { and, asc, desc, eq, gt, ilike, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import type { RaceType } from "@o-tid/contracts";
import { RACE_SHORT_CODE_PATTERN } from "@o-tid/domain";
import { publicRaceCondition } from "./public-race-visibility";

/**
 * Den publika ytan (ADR-0172 beslut 4): startsidans listor och sök, tävlingssidan och den korta adressen.
 * Startsidan visar bara publicerade tävlingar som superadmin inte har dolt (`publicRaceCondition`).
 * "I dag" räknas i tävlingens egen tidszon.
 */

export type PublicRaceListItem = {
  raceId: string; shortCode: string; eventName: string; raceName: string; raceDate: string; raceType: RaceType;
  startListPublished: boolean;
  /** ADR-0230 (startsidan F3): arrangörsklubben (ADR-0209, `race_organiser`), eller null. */
  organiserName: string | null;
  /** Steg 33: första start (HH:MM), eller null. */
  firstStartTime: string | null;
};
export type PublicRaceListing = {
  ongoing: PublicRaceListItem[]; upcoming: PublicRaceListItem[]; recent: PublicRaceListItem[]; moreRecent: boolean;
};

const SECTION_LIMIT = 50;
export const PUBLIC_RECENT_STEP = 10;
export const PUBLIC_RECENT_MAX = 200;
const SEARCH_MAX = 100;

/** Senaste beslutet om startlistan är "publicera" (samma regel som den publika startlistan). */
const startListPublished = sql<boolean>`coalesce((select ${schema.startListPublications.action} = 'PUBLISH'
  from ${schema.startListPublications} where ${schema.startListPublications.raceId} = ${schema.races.id}
  order by ${schema.startListPublications.revision} desc limit 1), false) or ${schema.races.startListLive}`;

/**
 * Användartest 2026-11-12: om loppet har en publicerad startlista, med samma villkor som tävlingssidan använder för att
 * visa Startlista. Resultatsidan länkar dit bara då.
 */
export async function publicStartListPublished(db: Database, raceId: string): Promise<boolean> {
  const [race] = await db.select({ published: startListPublished }).from(schema.races).where(eq(schema.races.id, raceId)).limit(1);
  return race?.published === true;
}

/** ADR-0225: en bingoträning med telefonen syns på startsidan bara sin dag (Pågår nu), inte i Kommande eller Senaste. */
const notBingo = sql`not exists (select 1 from ${schema.bingoRaces} where ${schema.bingoRaces.raceId} = ${schema.races.id})`;

/** Tävlingens datum jämfört med dagens datum i tävlingens tidszon. */
const localToday = (now: Date) => sql`(${now.toISOString()}::timestamptz at time zone ${schema.events.timeZone})::date`;

/** Sökord som vanlig text: % och _ betyder inget särskilt. */
export function publicRaceSearchPattern(search: string): string | undefined {
  const value = search.trim().slice(0, SEARCH_MAX);
  if (!value) return undefined;
  return `%${value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
}

export async function listPublicRaces(db: Database, input: { search?: string | undefined; recentLimit?: number | undefined },
  now = new Date()): Promise<PublicRaceListing> {
  const pattern = publicRaceSearchPattern(input.search ?? "");
  const recentLimit = Math.min(Math.max(Math.trunc(input.recentLimit ?? PUBLIC_RECENT_STEP), 1), PUBLIC_RECENT_MAX);
  const today = localToday(now);
  const select = (when: SQL, order: SQL[], limit: number) => db.select({
    raceId: schema.races.id, shortCode: schema.races.shortCode, eventName: schema.events.name, raceName: schema.races.name,
    raceDate: schema.races.raceDate, raceType: schema.races.raceType, startListPublished, organiserName: schema.organisations.name,
    firstStartTime: schema.races.firstStartTime
  }).from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
    .leftJoin(schema.raceOrganisers, eq(schema.raceOrganisers.raceId, schema.races.id))
    .leftJoin(schema.organisations, eq(schema.organisations.id, schema.raceOrganisers.organisationId))
    // Steg 68 (ADR-0182 beslut 7): en träningsgrupps tillfällen listas inte på startsidan; de nås via gruppens länk.
    .where(and(publicRaceCondition(), isNull(schema.events.trainingGroupId), when,
      pattern ? or(ilike(schema.events.name, pattern), ilike(schema.races.name, pattern)) : undefined))
    .orderBy(...order).limit(limit);
  const [ongoing, upcoming, recent] = await Promise.all([
    select(eq(schema.races.raceDate, today), [asc(schema.events.name), asc(schema.races.name)], SECTION_LIMIT),
    select(and(gt(schema.races.raceDate, today), notBingo)!, [asc(schema.races.raceDate), asc(schema.events.name)], SECTION_LIMIT),
    select(and(lt(schema.races.raceDate, today), notBingo)!, [desc(schema.races.raceDate), asc(schema.events.name)], recentLimit + 1)
  ]);
  return { ongoing, upcoming, recent: recent.slice(0, recentLimit), moreRecent: recent.length > recentLimit };
}

/** Loppet bakom en kort adress (versaler godtas), oavsett publicering. Behörigheten avgörs av `publicRaceAccess`. */
export async function raceIdForShortCode(db: Database, code: string): Promise<string | undefined> {
  const shortCode = code.trim().toLowerCase();
  if (!RACE_SHORT_CODE_PATTERN.test(shortCode)) return undefined;
  const [race] = await db.select({ id: schema.races.id }).from(schema.races).where(eq(schema.races.shortCode, shortCode)).limit(1);
  return race?.id;
}

export type PublicRaceHub = {
  raceId: string; shortCode: string; eventName: string; raceName: string; raceDate: string; raceType: RaceType;
  timeZone: string; startListPublished: boolean; hasResults: boolean;
  /** Steg 33: kort info om tävlingen (ren text) och första start (HH:MM, bara information). null = inte ifyllt. */
  info: string | null; firstStartTime: string | null;
  /** Senaste ändringen som syns publikt: publiceringen, startlistan eller ett resultat. */
  lastUpdate: string | null;
  /** ADR-0225: bingo med telefonen är påslagen, och läget (Bingo eller Sänka skepp). */
  bingo: boolean;
  bingoMode: "BINGO" | "SHIPS" | "CONTROLS" | null;
  /** Steg F6: arrangemanget (för dess bild) och arrangörsklubben (ADR-0209) med O-Tid-klubben som är kopplad till den, eller null. */
  eventId: string; organiserName: string | null; organiserClubId: string | null;
};

/** Tävlingssidan. Anroparen har redan kontrollerat att tävlingen får visas (`publicRaceAccess`). */
export async function readPublicRaceHub(db: Database, raceId: string): Promise<PublicRaceHub | undefined> {
  const [race] = await db.select({
    raceId: schema.races.id, shortCode: schema.races.shortCode, eventName: schema.events.name, raceName: schema.races.name,
    raceDate: schema.races.raceDate, raceType: schema.races.raceType, timeZone: schema.events.timeZone, startListPublished,
    info: schema.races.info, firstStartTime: schema.races.firstStartTime, eventId: schema.events.id,
    organiserName: schema.organisations.name, organiserClubId: schema.clubSettings.clubId,
    publishedAt: schema.races.publishedAt, bingo: sql<boolean>`not ${notBingo}`,
    bingoMode: sql<"BINGO" | "SHIPS" | "CONTROLS" | null>`(select ${schema.bingoRaces.mode} from ${schema.bingoRaces} where ${schema.bingoRaces.raceId} = ${schema.races.id})`,
    lastResult: sql<string | null>`(select extract(epoch from max(${schema.resultRevisions.createdAt})) * 1000
      from ${schema.resultRevisions} where ${schema.resultRevisions.raceId} = ${schema.races.id} and ${schema.resultRevisions.published})`,
    lastStartList: sql<string | null>`(select extract(epoch from max(${schema.startListPublications.decidedAt})) * 1000
      from ${schema.startListPublications} where ${schema.startListPublications.raceId} = ${schema.races.id})`
  }).from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
    .leftJoin(schema.raceOrganisers, eq(schema.raceOrganisers.raceId, schema.races.id))
    .leftJoin(schema.organisations, eq(schema.organisations.id, schema.raceOrganisers.organisationId))
    .leftJoin(schema.clubSettings, eq(schema.clubSettings.organisationId, schema.raceOrganisers.organisationId))
    .where(eq(schema.races.id, raceId)).limit(1);
  if (!race) return undefined;
  const { publishedAt, lastResult, lastStartList, ...facts } = race;
  // Tiderna kommer som millisekunder (numeric som text från PostgreSQL).
  const times = [publishedAt?.getTime(), lastResult === null ? undefined : Number(lastResult),
    lastStartList === null ? undefined : Number(lastStartList)].filter((time): time is number => time !== undefined && Number.isFinite(time));
  return { ...facts, hasResults: lastResult !== null,
    lastUpdate: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null };
}
