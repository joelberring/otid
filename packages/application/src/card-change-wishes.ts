import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  CARD_CHANGE_WISH_CLUB_MAX, CARD_CHANGE_WISH_MESSAGE_MAX, CARD_CHANGE_WISH_NAME_MAX, cardChangeWishDoneRequestSchema,
  cardChangeWishDoneResponseSchema, cardChangeWishesResponseSchema, cardChangeWishInfoSchema, cardChangeWishRequestSchema,
  cardChangeWishResponseSchema, type CardChangeWish, type CardChangeWishDoneResponse, type CardChangeWishesResponse,
  type CardChangeWishField, type CardChangeWishInfo, type CardChangeWishResponse
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { localRaceDate, normalizeSelfRegistrationName } from "@o-tid/domain";
import { consumeAccountRequestAllowance } from "./account-throttle";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { UUID_PATTERN as uuid } from "./serialization";
import type { DbExecutor } from "./snapshot";

/**
 * Ägaren 2026-12-06 (inför Stockholm by Night): «anmäl pinnbyte» på den publika tävlingssidan, «så får sekretariatet en lista
 * med önskningar som man sen går igenom manuellt och bockar av». Utan inloggning, som självregistreringen (steg 41): öppen när
 * administratören slagit på «Löpare kan anmäla brickbyte på tävlingssidan», tävlingen är publicerad (och inte dold) och fram
 * till och med tävlingsdagen i tävlingens tidszon. Spärr per IP (hashad) och per tävling; ingen IP-adress sparas. Inget ändras på
 * löparen: sekretariatet öppnar deltagaren och byter brickan med den vanliga funktionen och bockar av önskan («Klar»).
 */
export const CARD_CHANGE_WISHES_PER_IP = 10;
export const CARD_CHANGE_WISH_IP_WINDOW_MS = 10 * 60 * 1000;
export const CARD_CHANGE_WISHES_PER_RACE_AND_DAY = 300;
/** Högst så många önskningar per tävling (listan i arbetsytan). */
export const CARD_CHANGE_WISHES_MAX = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface RaceFacts { id: string; raceDate: string; timeZone: string; enabled: boolean }

/** Tävlingen när den syns publikt (publicerad och inte dold), annars undefined. */
async function publicRace(tx: DbExecutor, raceId: string): Promise<RaceFacts | undefined> {
  const [race] = await tx.select({ id: schema.races.id, raceDate: schema.races.raceDate, timeZone: schema.events.timeZone,
    enabled: schema.races.cardChangeWishes, raceType: schema.races.raceType, publishedAt: schema.races.publishedAt,
    hidden: schema.races.hiddenBySuperadmin }).from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
    .where(eq(schema.races.id, raceId));
  if (!race || race.hidden || !race.publishedAt || race.raceType === "PARTY") return undefined;
  return race;
}

/** Öppen: valet är på och det är tävlingsdagen eller tidigare i tävlingens tidszon. */
const isOpen = (race: RaceFacts, now: Date) => race.enabled && localRaceDate(now, race.timeZone) <= race.raceDate;

/** Om formuläret ska visas på tävlingssidan, och klasserna. Undefined när tävlingen inte syns publikt. */
export async function readCardChangeWishInfo(db: Database, raceId: string, now = new Date()): Promise<CardChangeWishInfo | undefined> {
  if (!uuid.test(raceId)) return undefined;
  return db.transaction(async tx => {
    const race = await publicRace(tx, raceId);
    if (!race) return undefined;
    if (!isOpen(race, now)) return cardChangeWishInfoSchema.parse({ open: false, classes: [] });
    const classes = await tx.select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes)
      .where(eq(schema.classes.raceId, raceId)).orderBy(asc(schema.classes.name), asc(schema.classes.id)).limit(1000);
    classes.sort((a, b) => a.name.localeCompare(b.name, "sv") || a.id.localeCompare(b.id));
    return cardChangeWishInfoSchema.parse({ open: true, classes });
  }, { isolationLevel: "repeatable read" });
}

/** Fritext: styrtecken bort, blanksteg ihop. Tomt blir null, för långt undefined (fel). */
function freeText(value: string | null | undefined, max: number): string | null | undefined {
  if (value === null || value === undefined) return null;
  const text = value.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ").trim();
  if (text.length === 0) return null;
  return text.length > max ? undefined : text;
}

export type CardChangeWishResult =
  | { status: "not-found" | "closed" | "rate-limited" }
  | { status: "invalid-request"; fields?: CardChangeWishField[] }
  | { status: "ok"; response: CardChangeWishResponse };

/** Sparar en önskan. `clientKey` är klientens adress; den sparas bara som hash i spärren. */
export async function submitCardChangeWish(db: Database, input: { raceId: string; clientKey: string; request: unknown }, now = new Date()):
  Promise<CardChangeWishResult> {
  if (!uuid.test(input.raceId)) return { status: "not-found" };
  const parsed = cardChangeWishRequestSchema.safeParse(input.request);
  if (!parsed.success) {
    const known = new Set<string>(["name", "club", "classId", "currentCardNumber", "newCardNumber", "message"]);
    const fields = [...new Set(parsed.error.issues.map(issue => issue.path[0]).filter((key): key is CardChangeWishField =>
      typeof key === "string" && known.has(key)))];
    return { status: "invalid-request", ...(fields.length ? { fields } : {}) };
  }
  const intent = parsed.data;
  return db.transaction(async tx => {
    const race = await publicRace(tx, input.raceId);
    if (!race) return { status: "not-found" as const };
    if (!isOpen(race, now)) return { status: "closed" as const };
    const ipAllowed = await consumeAccountRequestAllowance(tx, { scope: "CARD_CHANGE_WISH_IP", key: input.clientKey,
      limit: CARD_CHANGE_WISHES_PER_IP, windowMs: CARD_CHANGE_WISH_IP_WINDOW_MS }, now);
    if (!ipAllowed) return { status: "rate-limited" as const };

    const name = normalizeSelfRegistrationName(intent.name, CARD_CHANGE_WISH_NAME_MAX);
    const club = intent.club?.trim() ? normalizeSelfRegistrationName(intent.club, CARD_CHANGE_WISH_CLUB_MAX) : null;
    const message = freeText(intent.message, CARD_CHANGE_WISH_MESSAGE_MAX);
    const fields: CardChangeWishField[] = [];
    if (!name) fields.push("name");
    if (club === undefined) fields.push("club");
    if (message === undefined) fields.push("message");
    let classId: string | null = null;
    if (intent.classId) {
      const [raceClass] = await tx.select({ id: schema.classes.id }).from(schema.classes)
        .where(and(eq(schema.classes.id, intent.classId), eq(schema.classes.raceId, race.id)));
      if (raceClass) classId = raceClass.id; else fields.push("classId");
    }
    const currentCardNumber = intent.currentCardNumber ? String(Number(intent.currentCardNumber)) : null;
    const newCardNumber = String(Number(intent.newCardNumber));
    if (currentCardNumber !== null && currentCardNumber === newCardNumber) fields.push("newCardNumber");
    if (fields.length) return { status: "invalid-request" as const, fields };
    const response = cardChangeWishResponseSchema.parse({ formatVersion: 1, newCardNumber });
    // Fälla mot robotar: ett ifyllt dolt fält ger samma kvitto, men inget sparas.
    if (intent.website?.trim()) return { status: "ok" as const, response };
    // Tävlingens dagskvot och taket dras först när en giltig önskan ska sparas.
    const raceAllowed = await consumeAccountRequestAllowance(tx, { scope: "CARD_CHANGE_WISH_RACE", key: race.id,
      limit: CARD_CHANGE_WISHES_PER_RACE_AND_DAY, windowMs: DAY_MS }, now);
    if (!raceAllowed) return { status: "rate-limited" as const };
    await tx.select({ id: schema.races.id }).from(schema.races).where(eq(schema.races.id, race.id)).for("share");
    const stored = await tx.select({ id: schema.cardChangeWishes.id }).from(schema.cardChangeWishes)
      .where(eq(schema.cardChangeWishes.raceId, race.id)).limit(CARD_CHANGE_WISHES_MAX);
    if (stored.length >= CARD_CHANGE_WISHES_MAX) return { status: "rate-limited" as const };
    // Ingen auditpost: önskan innehåller namn som inte hör till någon deltagare och skulle annars stå kvar efter gallringen.
    await tx.insert(schema.cardChangeWishes).values({ id: randomUUID(), raceId: race.id, name: name!, club, classId, currentCardNumber,
      newCardNumber, message, createdAt: now });
    return { status: "ok" as const, response };
  });
}

type Failure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" | "conflict" };

/** Namn för jämförelse: gemener, blanksteg ihop. */
const nameKey = (value: string) => value.normalize("NFC").toLocaleLowerCase("sv").replace(/\s+/g, " ").trim();

async function accountNames(tx: DbExecutor, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  return new Map((await tx.select({ id: schema.userAccounts.id, name: schema.userAccounts.displayName }).from(schema.userAccounts)
    .where(inArray(schema.userAccounts.id, [...new Set(ids)]))).flatMap(row => row.name.trim() ? [[row.id, row.name.trim()] as const] : []));
}

/**
 * Arbetsytans lista «Önskade brickbyten»: nya överst (senaste först), klara sist. Varje önskan med de deltagare som O-Tid tror att
 * den gäller (samma nuvarande bricka eller samma namn, inte strukna). Bara administratören: brickbytet är administratörens.
 */
export async function listCardChangeWishesAsAdmin(db: Database, input: RaceSessionProof, now = new Date())
  : Promise<Failure | { status: "ok"; response: CardChangeWishesResponse }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const [race] = await tx.select({ timeZone: schema.events.timeZone, enabled: schema.races.cardChangeWishes }).from(schema.races)
      .innerJoin(schema.events, eq(schema.events.id, schema.races.eventId)).where(eq(schema.races.id, raceId));
    if (!race) return { status: "not-found" };
    const rows = await tx.select({ wish: schema.cardChangeWishes, className: schema.classes.name }).from(schema.cardChangeWishes)
      .leftJoin(schema.classes, eq(schema.classes.id, schema.cardChangeWishes.classId))
      .where(eq(schema.cardChangeWishes.raceId, raceId)).limit(CARD_CHANGE_WISHES_MAX);
    rows.sort((a, b) => Number(a.wish.doneAt !== null) - Number(b.wish.doneAt !== null)
      || b.wish.createdAt.getTime() - a.wish.createdAt.getTime() || a.wish.id.localeCompare(b.wish.id));
    let byCard = new Map<string, Match[]>(), byName = new Map<string, Match[]>();
    if (rows.length > 0) ({ byCard, byName } = await matchIndex(tx, raceId));
    const names = await accountNames(tx, rows.flatMap(row => row.wish.doneByAccountId ? [row.wish.doneByAccountId] : []));
    const wishes: CardChangeWish[] = rows.map(({ wish, className }) => {
      const matches = new Map<string, CardChangeWish["matches"][number]>();
      for (const match of wish.currentCardNumber ? byCard.get(wish.currentCardNumber) ?? [] : []) matches.set(match.entryId, { ...match, by: "CARD" });
      for (const match of byName.get(nameKey(wish.name)) ?? []) if (!matches.has(match.entryId)) matches.set(match.entryId, { ...match, by: "NAME" });
      return { id: wish.id, createdAt: wish.createdAt.toISOString(), name: wish.name, club: wish.club, className: className ?? null,
        currentCardNumber: wish.currentCardNumber, newCardNumber: wish.newCardNumber, message: wish.message,
        done: wish.doneAt ? { at: wish.doneAt.toISOString(), byName: wish.doneByAccountId ? names.get(wish.doneByAccountId) ?? null : null } : null,
        matches: [...matches.values()].slice(0, 5) };
    });
    return { status: "ok", response: cardChangeWishesResponseSchema.parse({ formatVersion: 1, raceId, timeZone: race.timeZone,
      enabled: race.enabled, wishes }) };
  }, { isolationLevel: "repeatable read" });
}

type Match = { entryId: string; name: string; className: string | null; cardNumber: string | null };

/** Tävlingens deltagare (inte strukna) efter aktiv bricka och efter namn (båda ordningarna). */
async function matchIndex(tx: DbExecutor, raceId: string): Promise<{ byCard: Map<string, Match[]>; byName: Map<string, Match[]> }> {
  const entries = await tx.select({ id: schema.entries.id, givenName: schema.entries.givenName, familyName: schema.entries.familyName,
    struckAt: schema.entries.struckAt, className: schema.classes.name }).from(schema.entries)
    .leftJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
    .where(eq(schema.entries.raceId, raceId)).limit(20_000);
  const cards = new Map((await tx.select({ entryId: schema.cardAssignments.entryId, cardNumber: schema.cardAssignments.cardNumber })
    .from(schema.cardAssignments).where(and(eq(schema.cardAssignments.raceId, raceId), eq(schema.cardAssignments.active, true))))
    .map(row => [row.entryId, row.cardNumber]));
  const byCard = new Map<string, Match[]>(), byName = new Map<string, Match[]>();
  const add = (map: Map<string, Match[]>, key: string, match: Match) => map.set(key, [...map.get(key) ?? [], match]);
  for (const entry of entries) {
    if (entry.struckAt) continue;
    const name = `${entry.givenName} ${entry.familyName}`.trim();
    const match: Match = { entryId: entry.id, name: name || "–", className: entry.className ?? null, cardNumber: cards.get(entry.id) ?? null };
    if (match.cardNumber) add(byCard, match.cardNumber, match);
    add(byName, nameKey(name), match);
    const reversed = nameKey(`${entry.familyName} ${entry.givenName}`);
    if (reversed !== nameKey(name)) add(byName, reversed, match);
  }
  return { byCard, byName };
}

/**
 * «Klar» eller «Ångra» för en önskan: sparar vem och när (ångra tömmer båda) och en auditpost utan namn. Bara administratören
 * (CSRF). Samma värde igen ändrar inget och ger samma svar.
 */
export async function setCardChangeWishDoneAsAdmin(db: Database, input: RaceSessionProof & { request: unknown }, now = new Date())
  : Promise<Failure | { status: "saved"; response: CardChangeWishDoneResponse }> {
  const parsed = cardChangeWishDoneRequestSchema.safeParse(input.request);
  if (!parsed.success || !uuid.test(input.raceId)) return { status: "invalid-request" };
  const request = parsed.data;
  const authentication = { ...input, role: "ADMIN" as const, requireCsrf: true };
  const preflight = await requireRaceRole(db, authentication, now);
  if (preflight.status !== "authenticated") return preflight;
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, authentication, now, "share");
    if (auth.status !== "authenticated") return auth;
    const raceId = auth.principal.raceId;
    const [wish] = await tx.select({ id: schema.cardChangeWishes.id, doneAt: schema.cardChangeWishes.doneAt,
      doneBy: schema.cardChangeWishes.doneByAccountId }).from(schema.cardChangeWishes)
      .where(and(eq(schema.cardChangeWishes.id, request.wishId), eq(schema.cardChangeWishes.raceId, raceId))).for("update");
    if (!wish) return { status: "not-found" as const };
    let done = wish.doneAt ? { at: wish.doneAt, by: wish.doneBy } : null;
    if (request.done !== (wish.doneAt !== null)) {
      done = request.done ? { at: now, by: auth.principal.accountId } : null;
      await tx.update(schema.cardChangeWishes).set({ doneAt: done?.at ?? null, doneByAccountId: done?.by ?? null })
        .where(eq(schema.cardChangeWishes.id, wish.id));
      await tx.insert(schema.auditEvents).values({ raceId, entityType: "card_change_wish", entityId: wish.id,
        action: request.done ? "CARD_CHANGE_WISH_DONE_BY_ADMIN" : "CARD_CHANGE_WISH_REOPENED_BY_ADMIN",
        actorKind: "USER_ACCOUNT", actorId: auth.principal.accountId, before: { done: !request.done }, after: { done: request.done },
        createdAt: now });
    }
    const names = await accountNames(tx, done?.by ? [done.by] : []);
    return { status: "saved" as const, response: cardChangeWishDoneResponseSchema.parse({ formatVersion: 1, raceId, wishId: wish.id,
      done: done ? { at: done.at.toISOString(), byName: done.by ? names.get(done.by) ?? null : null } : null }) };
  });
}
