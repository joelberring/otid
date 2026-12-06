import { eq } from "drizzle-orm";
import { publicRouteUploadResponseSchema, type PublicRouteUploadResponse } from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { timedRoutePoints, type RoutePoint } from "@o-tid/domain";
import { GpxValidationError, parseGpxTrack } from "@o-tid/iof-xml";
import { consumeAccountRequestAllowance } from "./account-throttle";
import { routeCoverage } from "./race-map";
import { publicResultTimings } from "./results";
import { UUID_PATTERN as uuid, sha256Hex as sha256 } from "./serialization";
import type { DbExecutor } from "./snapshot";

/**
 * Ägaren 2026-12-06 (inför Stockholm by Night): «under resultat i oinloggat läge gå att ladda upp gps-spår och koppla till en
 * löpare», fritt för alla. Löparen letar upp sig själv på sin resultatsida och laddar upp GPX-filen; spåret kopplas till
 * sträckorna som administratörens (`saveParticipantRouteAsAdmin`) och syns i vägvalen direkt.
 *
 * Säkerhetsräcken trots «fritt för alla»: bara när tävlingen syns publikt (publicerad, inte dold; webbens grind
 * `publicRaceResponse` prövar dessutom träningsgruppens synlighet) och löparen har ett publicerat resultat; en publik
 * uppladdning ersätter ALDRIG ett spår som redan finns (administratören ersätter och tar bort i arbetsytan); spärr per IP
 * (hashad, ingen adress sparas) och per tävling; auditpost med källan publik, utan IP.
 */
export const PUBLIC_ROUTE_UPLOADS_PER_IP = 10;
export const PUBLIC_ROUTE_UPLOAD_IP_WINDOW_MS = 10 * 60 * 1000;
export const PUBLIC_ROUTE_UPLOADS_PER_RACE_AND_DAY = 300;
export const PUBLIC_ROUTE_UPLOAD_SOURCE = "PUBLIC_ROUTE_UPLOAD";
const DAY_MS = 24 * 60 * 60 * 1000;

const fileName = (value: string) => value.replace(/\p{Cc}/gu, "").trim().slice(0, 200) || "rutt.gpx";
const iso = (value: Date | number) => new Date(value).toISOString();

/** Tävlingen när den syns publikt (publicerad och inte dold, inte en fest), annars undefined. */
async function publicRace(tx: DbExecutor, raceId: string): Promise<{ id: string; timeZone: string } | undefined> {
  const [race] = await tx.select({ id: schema.races.id, timeZone: schema.events.timeZone, raceType: schema.races.raceType,
    publishedAt: schema.races.publishedAt, hidden: schema.races.hiddenBySuperadmin }).from(schema.races)
    .innerJoin(schema.events, eq(schema.events.id, schema.races.eventId)).where(eq(schema.races.id, raceId));
  if (!race || race.hidden || !race.publishedAt || race.raceType === "PARTY") return undefined;
  return { id: race.id, timeZone: race.timeZone };
}

export type PublicRouteUploadResult =
  | { status: "not-found" | "rate-limited" | "exists" | "invalid-gpx" | "without-times" }
  | { status: "ok"; response: PublicRouteUploadResponse };

/**
 * Sparar ett GPS-spår för löparen bakom `publicResultId`. `clientKey` är klientens adress; den sparas bara som hash i spärren.
 * Spärren per IP räknas före tolkningen av filen (en stor fil ska inte gå att skicka hur ofta som helst), tävlingens dagskvot
 * först när ett giltigt spår ska sparas.
 */
export async function savePublicParticipantRoute(db: Database,
  input: { raceId: string; publicResultId: string; clientKey: string; bytes: Uint8Array; fileName: string }, now = new Date())
  : Promise<PublicRouteUploadResult> {
  if (!uuid.test(input.raceId) || !uuid.test(input.publicResultId)) return { status: "not-found" };
  const gate = await db.transaction(async tx => {
    if (!await publicRace(tx, input.raceId)) return "not-found" as const;
    return await consumeAccountRequestAllowance(tx, { scope: "PUBLIC_ROUTE_UPLOAD_IP", key: input.clientKey,
      limit: PUBLIC_ROUTE_UPLOADS_PER_IP, windowMs: PUBLIC_ROUTE_UPLOAD_IP_WINDOW_MS }, now) ? "ok" as const : "rate-limited" as const;
  });
  if (gate !== "ok") return { status: gate };

  let points: RoutePoint[];
  try {
    points = timedRoutePoints(parseGpxTrack(input.bytes).points);
  } catch (error) {
    if (error instanceof GpxValidationError) return { status: "invalid-gpx" };
    throw error;
  }
  if (points.length < 2) return { status: "without-times" };

  return db.transaction(async tx => {
    const race = await publicRace(tx, input.raceId);
    if (!race) return { status: "not-found" as const };
    // Bara en löpare med publicerat resultat (samma urval som vägvalen, stafettens sträcklöpare med).
    const timing = (await publicResultTimings(tx, race.id, { includeRelay: true }))
      .find(row => row.publicResultId === input.publicResultId);
    if (!timing) return { status: "not-found" as const };
    const [existing] = await tx.select({ entryId: schema.participantRoutes.entryId }).from(schema.participantRoutes)
      .where(eq(schema.participantRoutes.entryId, timing.entryId));
    if (existing) return { status: "exists" as const };
    const raceAllowed = await consumeAccountRequestAllowance(tx, { scope: "PUBLIC_ROUTE_UPLOAD_RACE", key: race.id,
      limit: PUBLIC_ROUTE_UPLOADS_PER_RACE_AND_DAY, windowMs: DAY_MS }, now);
    if (!raceAllowed) return { status: "rate-limited" as const };
    const values = { entryId: timing.entryId, raceId: race.id, fileName: fileName(input.fileName), gpx: Buffer.from(input.bytes),
      sha256: sha256(input.bytes), byteLength: input.bytes.byteLength, points, pointCount: points.length,
      startsAt: new Date(points[0]![0]), endsAt: new Date(points.at(-1)![0]), uploadedAt: now };
    // Två samtidiga uppladdningar för samma löpare: bara den första sparas, den andra får samma besked som ett befintligt spår.
    const inserted = await tx.insert(schema.participantRoutes).values(values).onConflictDoNothing()
      .returning({ entryId: schema.participantRoutes.entryId });
    if (inserted.length === 0) return { status: "exists" as const };
    await tx.insert(schema.auditEvents).values({ raceId: race.id, entityType: "race_map", entityId: timing.entryId,
      action: "PARTICIPANT_ROUTE_SAVED", actorKind: null, actorId: null, before: null,
      after: { source: PUBLIC_ROUTE_UPLOAD_SOURCE, fileName: values.fileName, sha256: values.sha256, pointCount: values.pointCount },
      createdAt: now });
    const { coveredLegs, legs } = routeCoverage(points, timing);
    const run = timing.startMs !== null ? { runStartsAt: iso(timing.startMs),
      ...(timing.elapsedMs !== null ? { runEndsAt: iso(timing.startMs + timing.elapsedMs) } : {}) } : {};
    return { status: "ok" as const, response: publicRouteUploadResponseSchema.parse({ formatVersion: 1, coveredLegs, legs,
      timeZone: race.timeZone, routeStartsAt: iso(values.startsAt), routeEndsAt: iso(values.endsAt), ...run }) };
  });
}
