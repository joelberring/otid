import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { isRaceStaff, publicRaceGate, type PublicRaceAccess } from "@o-tid/application";
import { db } from "./db";
import { publicBusyResponse, publicLoad } from "./public-load";
import { organizerAccountSessionCookieName } from "./organizer-account-cookies";
import { logServerError } from "./server-error-log";

/**
 * Den enda grinden för publika sidor och API:er (ADR-0172 beslut 4): tävlingen syns när den är publicerad och
 * inte dold av superadmin (`publicRaceAccess`). Ägare, administratörer och funktionärer som är inloggade med
 * kontot ser en opublicerad tävling som förhandsvisning. Allt annat ger 404 utan namn.
 */
const SESSION_TOKEN = /^[A-Za-z0-9._~-]{1,256}$/;

/** Kontots sessionscookie, om den finns och ser rimlig ut. Själva kontrollen görs i tjänsterna. */
export async function accountSessionToken(): Promise<string | null> {
  const value = (await cookies()).get(organizerAccountSessionCookieName())?.value;
  return value && SESSION_TOKEN.test(value) ? value : null;
}

/** Hur länge en prövad session minns (som funktionär på tävlingen eller inte), och hur många som minns (granskningen 3.3). */
const VERIFIED_TTL_MS = 30_000;
const VERIFIED_MAX = 1000;
const verifiedStaff = new Map<string, number>();
/** Kakor som inte är tävlingens funktionärer minns kort (samma kaka i en flod ger en kontroll), och högst så här många kontroller pågår samtidigt. */
const REJECTED_TTL_MS = 10_000;
const REJECTED_MAX = 1000;
const MAX_CONCURRENT_CHECKS = 8;
const rejectedSessions = new Map<string, number>();
let checksInFlight = 0;

function remember(map: Map<string, number>, max: number, key: string, until: number, now: number): void {
  if (map.size >= max) {
    for (const [stored, expires] of map) if (expires <= now) map.delete(stored);
    if (map.size >= max) map.delete(map.keys().next().value as string);
  }
  map.set(key, until);
}

/**
 * Går anroparen före publikens kö och taket för strömmar? Bara tävlingens arrangörer och funktionärer (ägare, admin,
 * funktionär på eventet, `isRaceStaff`) – inte varje inloggad. Steg 54 släppte förbi alla inloggade, eftersom Caddy då skickade
 * dem till `web`; sedan 2026-12-01 (ADR-0177 tillägg) går vanliga inloggade åskådare till publikens instanser och står i
 * kön som alla andra. En påhittad kaka räcker inte: svaret minns i 30 sekunder per tävling och kaka (nyckeln är en hash),
 * ett nej i 10 sekunder, och högst `MAX_CONCURRENT_CHECKS` kontroller pågår samtidigt, så att en flod av kakor aldrig når
 * databaspoolen utan hamnar i den publika kön. Går kontrollen inte att göra räknas anroparen som publik.
 */
export async function hasVerifiedRaceStaffSession(raceId: string, now = Date.now()): Promise<boolean> {
  const token = await accountSessionToken();
  if (token === null) return false;
  const key = `${raceId}:${createHash("sha256").update(token).digest("hex")}`;
  const until = verifiedStaff.get(key);
  if (until !== undefined && until > now) return true;
  verifiedStaff.delete(key);
  const rejectedUntil = rejectedSessions.get(key);
  if (rejectedUntil !== undefined && rejectedUntil > now) return false;
  rejectedSessions.delete(key);
  if (checksInFlight >= MAX_CONCURRENT_CHECKS) return false;
  checksInFlight += 1;
  let staff: boolean;
  try {
    staff = await isRaceStaff(db, raceId, token);
  } catch (error) {
    logServerError("public-race-gate", "hasVerifiedRaceStaffSession", error);
    return false;
  } finally { checksInFlight -= 1; }
  if (staff) remember(verifiedStaff, VERIFIED_MAX, key, now + VERIFIED_TTL_MS, now);
  else remember(rejectedSessions, REJECTED_MAX, key, now + REJECTED_TTL_MS, now);
  return staff;
}

export async function raceAccess(raceId: string): Promise<PublicRaceAccess> {
  return (await raceGate(raceId)).access;
}

/** Steg 68: som `raceAccess`, och om svaret är privat (en träningsgrupp vars sida bara är för inloggade medlemmar). */
export async function raceGate(raceId: string): Promise<{ access: PublicRaceAccess; privateCache: boolean }> {
  return publicRaceGate(db, raceId, await accountSessionToken());
}

/** För publika sidor: ger PUBLIC eller PREVIEW, annars sidan "Tävlingen är inte publicerad" (404). */
export async function requirePublicRace(raceId: string): Promise<"PUBLIC" | "PREVIEW"> {
  const access = await raceAccess(raceId);
  if (access === "NONE") notFound();
  return access;
}

/**
 * För publika API:er, resultatströmmen och exporterna: 404 när tävlingen inte syns, annars svaret. En
 * förhandsvisning får aldrig sparas i en delad cache.
 */
export async function publicRaceResponse(raceId: string, respond: () => Promise<Response> | Response): Promise<Response> {
  // Steg 54 (ADR-0177): publiken får en plats i taget (kö, sist 503 med Retry-After); tävlingens arrangörer och
  // funktionärer (t.ex. speakern) går före (tillägg 2026-12-01: inte alla inloggade).
  const slot = await hasVerifiedRaceStaffSession(raceId) ? undefined : await publicLoad().admit();
  if (slot?.kind === "busy") return publicBusyResponse(slot.retryAfterSeconds);
  try {
    const { access, privateCache } = await raceGate(raceId);
    if (access === "NONE") return Response.json({ formatVersion: 1, error: "NOT_FOUND" }, { status: 404, headers: { "cache-control": "no-store" } });
    const response = await respond();
    if (access === "PREVIEW" || privateCache) response.headers.set("cache-control", "private, no-store, no-transform");
    return response;
  } finally {
    slot?.release();
  }
}

/** Steg 52 (ADR-0176): den inloggade är arrangör eller funktionär på tävlingen och ser banorna även när de är hemliga. */
export async function raceStaff(raceId: string): Promise<boolean> {
  return isRaceStaff(db, raceId, await accountSessionToken());
}

/**
 * Som `publicRaceResponse`, men svaret får veta om den som frågar är arrangör eller funktionär (banorna visas då även när
 * de är hemliga publikt). Ett sådant svar sparas aldrig i en delad cache.
 */
export async function publicRaceStaffResponse(raceId: string, respond: (staff: boolean) => Promise<Response> | Response): Promise<Response> {
  return publicRaceResponse(raceId, async () => {
    const staff = await raceStaff(raceId);
    const response = await respond(staff);
    if (staff) response.headers.set("cache-control", "private, no-store, no-transform");
    return response;
  });
}
