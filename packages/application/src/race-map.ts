import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  adminRaceMapStateSchema, publicLegRoutesSchema, raceMapGeoreferenceRequestSchema, participantRouteUploadResponseSchema,
  legKeySchema, type AdminRaceMapState, type ParticipantRouteUploadResponse, type PublicLegRoutes, type RaceMapProblem
} from "@o-tid/contracts";
import { deriveRasterGeoreference, layoutControlMap, projectRoute, RasterGeoreferenceError, routeLegs, routeSegment, runnerLegs, timedRoutePoints,
  type RoutePoint } from "@o-tid/domain";
import { schema, type Database } from "@o-tid/database";
import { GpxValidationError, parseGpxTrack } from "@o-tid/iof-xml";
import { lockRaceForMutation, lockRaceForSnapshot } from "./concurrency";
import { requireCourseSettingAccess } from "./course-setting-access";
import { requireRaceRole, type RaceSessionProof } from "./race-session";
import { publicRaceContentVersion } from "./public-race-version";
import { publicResultTimings, type PublicResultTiming } from "./results";
import { coursePoints, loadCourseMapPositions, loadCoursePositions } from "./course-positions";
import { loadMapFileFrame } from "./map-file-frame";
import { coursesArePublic } from "./course-secrecy";
import { storedResultVariantControls } from "./course-variants";
import { imageDimensions } from "./image-dimensions";
import { readAdminRaceMapSource } from "./race-map-source";
import { loadPublishedBestRoute, runnerCourseOf } from "./route-choice";
import { racePublicMapBlocked } from "./training-group-maps";
import { publicMapAllowedNow } from "./public-before-start";
import { UUID_PATTERN as uuid, sha256Hex as sha256 } from "./serialization";
import {
  contentHead, contentLength, contentSha256, mapStorageQuota, readMapContent, rowContent, storeMapContent, type MapContentInput, type MapQuotaExceeded,
  type MapStorageQuota
} from "./map-content";
import { pinRaceContentNow } from "./map-pin";
import { assertHeavyWrite } from "./heavy-writes";

/**
 * Karta och vägval (ADR-0171, PLAN.md steg 16). Kartbilden och GPX-filerna sparas i PostgreSQL. Bara admin
 * skriver (samma serverkontroll som resten av arbetsytan, ADR-0168 beslut 4). Det publika läser bara kartan när
 * den är georefererad och bara rutternas delar mellan stämplingarna för en sträcka, aldrig hela rutten.
 */
type Authentication = RaceSessionProof;
type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Failure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" };
type Problem = { status: "problem"; problem: RaceMapProblem; quota?: MapQuotaExceeded };
const fileName = (value: string, fallback: string) => value.replace(/\p{Cc}/gu, "").trim().slice(0, 200) || fallback;
const iso = (value: Date) => value.toISOString();

/** Sträckorna som rutten har ett vägval på, och hur många sträckor löparen har. Också den publika uppladdningen. */
export function routeCoverage(points: readonly RoutePoint[], timing: PublicResultTiming | undefined): { coveredLegs: number; legs: number; covered: string[] } {
  if (!timing || timing.startMs === null) return { coveredLegs: 0, legs: 0, covered: [] };
  const legs = runnerLegs(timing.splits, timing.elapsedMs);
  const covered = routeLegs(points, timing.startMs, legs);
  return { coveredLegs: covered.length, legs: legs.length, covered };
}

async function adminRead<T>(db: Database, input: Authentication, now: Date, read: (tx: DatabaseTransaction) => Promise<T>): Promise<Failure | T> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    return read(tx);
  });
}

async function adminWrite<T>(db: Database, input: Authentication, now: Date,
  write: (tx: DatabaseTransaction, actorId: string) => Promise<T>): Promise<Failure | T> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireRaceRole(tx, { ...input, role: "ADMIN", requireCsrf: true }, now, "update");
    if (auth.status !== "authenticated") return auth;
    await lockRaceForMutation(tx, input.raceId);
    return write(tx, auth.principal.accountId);
  });
}

async function audit(tx: DatabaseTransaction, raceId: string, entityId: string, actorId: string, action: string, after: Record<string, unknown>) {
  await tx.insert(schema.auditEvents).values({ raceId, entityType: "race_map", entityId, action,
    actorKind: "USER_ACCOUNT", actorId, after });
}

/** Kartan (utan bilden), löparna som kan få rutt och de uppladdade rutterna med hur många sträckor de täcker. */
export async function readRaceMapStateAsAdmin(db: Database, input: Authentication, now = new Date())
  : Promise<Failure | { status: "ok"; response: AdminRaceMapState }> {
  return adminRead(db, input, now, async tx => {
    const raceId = input.raceId;
    const [map] = await tx.select({ fileName: schema.raceMaps.fileName, mediaType: schema.raceMaps.mediaType, width: schema.raceMaps.width,
      height: schema.raceMaps.height, byteLength: schema.raceMaps.byteLength, uploadedAt: schema.raceMaps.uploadedAt,
      tiePoints: schema.raceMaps.tiePoints, georeferencedAt: schema.raceMaps.georeferencedAt })
      .from(schema.raceMaps).where(eq(schema.raceMaps.raceId, raceId));
    // Steg 47: stafettens sträcklöpare kan också få rutt ("Klass · sträcka N").
    const runners = (await tx.select({ entryId: schema.entries.id, givenName: schema.entries.givenName, familyName: schema.entries.familyName,
      club: schema.entries.organisationName, className: schema.classes.name, relayLeg: schema.entries.relayLeg })
      .from(schema.entries).innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
      .where(and(eq(schema.entries.raceId, raceId), isNull(schema.entries.struckAt)))
      .orderBy(asc(schema.classes.name), asc(schema.entries.relayLeg), asc(schema.entries.familyName), asc(schema.entries.givenName)))
      .map(runner => runner.relayLeg === null ? runner : { ...runner, className: `${runner.className} · sträcka ${runner.relayLeg}` });
    const routes = await tx.select({ entryId: schema.participantRoutes.entryId, fileName: schema.participantRoutes.fileName,
      pointCount: schema.participantRoutes.pointCount, startsAt: schema.participantRoutes.startsAt, endsAt: schema.participantRoutes.endsAt,
      uploadedAt: schema.participantRoutes.uploadedAt, points: schema.participantRoutes.points })
      .from(schema.participantRoutes).where(eq(schema.participantRoutes.raceId, raceId));
    const timings = routes.length === 0 ? new Map<string, PublicResultTiming>()
      : new Map((await publicResultTimings(tx, raceId, { includeRelay: true })).map(timing => [timing.entryId, timing]));
    const source = map ? await readAdminRaceMapSource(tx, raceId, map.georeferencedAt) : null;
    return { status: "ok" as const, response: adminRaceMapStateSchema.parse({
      formatVersion: 1, raceId, source,
      map: map ? { fileName: map.fileName, mediaType: map.mediaType, width: map.width, height: map.height, byteLength: map.byteLength,
        uploadedAt: iso(map.uploadedAt), tiePoints: map.tiePoints, georeferencedAt: map.georeferencedAt ? iso(map.georeferencedAt) : null } : null,
      runners: runners.map(runner => ({ entryId: runner.entryId, name: `${runner.givenName} ${runner.familyName}`, className: runner.className,
        club: runner.club?.trim() || null })),
      routes: routes.map(route => {
        const { coveredLegs, legs } = routeCoverage(route.points, timings.get(route.entryId));
        return { entryId: route.entryId, fileName: route.fileName, pointCount: route.pointCount, startsAt: iso(route.startsAt),
          endsAt: iso(route.endsAt), uploadedAt: iso(route.uploadedAt), coveredLegs, legs };
      })
    }) };
  });
}

function matchesSha256(ifNoneMatch: string | null | undefined, expectedSha256: string): boolean {
  if (!ifNoneMatch) return false;
  const trimmed = ifNoneMatch.trim();
  if (trimmed === "*" || trimmed === expectedSha256) return true;
  return trimmed.split(",").some((raw) => {
    const tag = raw.trim().replace(/^W\//, "");
    return tag === "*" || tag === `"${expectedSha256}"` || tag === expectedSha256;
  });
}

/** Kartbilden för georeferensen i arbetsytan samt för nedladdningsspärrad banläggning (även för banläggningsbehöriga). */
export async function readRaceMapImageAsAdmin(
  db: Database,
  input: Authentication,
  now = new Date(),
  options: { readonly ifNoneMatch?: string | null } = {}
): Promise<Failure | { status: "not-modified"; sha256: string } | { status: "ok"; mediaType: string; image: Buffer; sha256: string }> {
  if (!uuid.test(input.raceId)) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const auth = await requireCourseSettingAccess(tx, { ...input, required: "MAP" }, now, "share");
    if (auth.status !== "authenticated") return auth;
    const [meta] = await tx.select({
      mediaType: schema.raceMaps.mediaType,
      sha256: schema.raceMaps.sha256,
      contentSha256: schema.raceMaps.contentSha256,
      hasInline: sql<boolean>`${schema.raceMaps.image} is not null`
    }).from(schema.raceMaps).where(eq(schema.raceMaps.raceId, input.raceId));
    if (!meta || (!meta.contentSha256 && !meta.hasInline)) return { status: "not-found" as const };
    if (matchesSha256(options.ifNoneMatch, meta.sha256)) return { status: "not-modified" as const, sha256: meta.sha256 };
    let image: Buffer | undefined;
    if (meta.contentSha256) {
      image = await readMapContent(tx, meta.contentSha256);
    } else {
      const [row] = await tx.select({ inline: schema.raceMaps.image }).from(schema.raceMaps).where(eq(schema.raceMaps.raceId, input.raceId));
      image = row?.inline ?? undefined;
    }
    return image ? { status: "ok" as const, mediaType: meta.mediaType, image, sha256: meta.sha256 } : { status: "not-found" as const };
  });
}

/**
 * Ny eller utbytt kartbild (PNG eller JPEG). En ny bild måste georefereras igen. Steg 59: bilden är inte längre ritad ur
 * kartfilen, så en sparad kartfil tas bort.
 */
export async function saveRaceMapAsAdmin(db: Database,
  input: Authentication & { bytes: MapContentInput; fileName: string; quota?: MapStorageQuota }, now = new Date())
  : Promise<Failure | Problem | { status: "ok" }> {
  const image = imageDimensions(contentHead(input.bytes));
  if (!image) return { status: "problem", problem: "INVALID_IMAGE" };
  const quota = input.quota ?? mapStorageQuota();
  return adminWrite(db, input, now, async (tx, actorId) => {
    // PLAN.md steg M2: i fönstret kring tävlingsdagen spikas bilden fast innan den läggs i mellanlagret.
    await pinRaceContentNow(tx, input.raceId, now, [contentSha256(input.bytes)]);
    // ADR-0189: bilden lagras en gång; tävlingen pekar på den.
    await assertHeavyWrite(tx, { accountId: null, diskOnly: true, raceId: input.raceId, now });
    const stored = await storeMapContent(tx, input.bytes, actorId, now, quota);
    if (stored.status === "quota") return { status: "problem" as const, problem: "STORAGE_QUOTA_EXCEEDED" as const, quota: stored.quota };
    const values = { fileName: fileName(input.fileName, "karta"), mediaType: image.mediaType, image: null, contentSha256: stored.sha256,
      sha256: stored.sha256, byteLength: contentLength(input.bytes), width: image.width, height: image.height,
      tiePoints: null, transform: null, uploadedAt: now, georeferencedAt: null };
    await tx.insert(schema.raceMaps).values({ raceId: input.raceId, ...values })
      .onConflictDoUpdate({ target: schema.raceMaps.raceId, set: values });
    await tx.delete(schema.raceMapSources).where(eq(schema.raceMapSources.raceId, input.raceId));
    await audit(tx, input.raceId, input.raceId, actorId, "RACE_MAP_SAVED", { fileName: values.fileName, sha256: values.sha256,
      width: image.width, height: image.height });
    return { status: "ok" as const };
  });
}

/** Georeferens med tre punkter (pixel och WGS84). Domänen räknar ut och kontrollerar den affina transformen. */
export async function georeferenceRaceMapAsAdmin(db: Database, input: Authentication & { request: unknown }, now = new Date())
  : Promise<Failure | Problem | { status: "ok" }> {
  const request = raceMapGeoreferenceRequestSchema.safeParse(input.request);
  if (!request.success) return { status: "invalid-request" };
  return adminWrite(db, input, now, async (tx, actorId) => {
    const [map] = await tx.select({ width: schema.raceMaps.width, height: schema.raceMaps.height })
      .from(schema.raceMaps).where(eq(schema.raceMaps.raceId, input.raceId));
    if (!map) return { status: "problem" as const, problem: "NO_MAP" as const };
    let derived;
    try {
      derived = deriveRasterGeoreference({ imageWidth: map.width, imageHeight: map.height, tiePoints: request.data.tiePoints });
    } catch (error) {
      if (error instanceof RasterGeoreferenceError) return { status: "problem" as const, problem: "INVALID_GEOREFERENCE" as const };
      throw error;
    }
    await tx.update(schema.raceMaps).set({ tiePoints: request.data.tiePoints, transform: { ...derived.transform }, georeferencedAt: now })
      .where(eq(schema.raceMaps.raceId, input.raceId));
    await audit(tx, input.raceId, input.raceId, actorId, "RACE_MAP_GEOREFERENCED", { tiePoints: request.data.tiePoints });
    return { status: "ok" as const };
  });
}

/** Tar bort kartan (och kartfilen, steg 59). Rutterna finns kvar men visas inte förrän en ny karta är georefererad. */
export async function removeRaceMapAsAdmin(db: Database, input: Authentication, now = new Date()): Promise<Failure | { status: "ok" }> {
  return adminWrite(db, input, now, async (tx, actorId) => {
    await tx.delete(schema.raceMapSources).where(eq(schema.raceMapSources.raceId, input.raceId));
    // Steg 68: avtalet hör till kartan som tas bort. (En ny bild eller kartfil ersätter inte avtalet: det gäller tills någon
    // tar bort kartan eller ändrar avtalet i gruppens bibliotek, hellre för strängt än för lite.)
    await tx.delete(schema.raceMapAgreements).where(eq(schema.raceMapAgreements.raceId, input.raceId));
    const removed = await tx.delete(schema.raceMaps).where(eq(schema.raceMaps.raceId, input.raceId)).returning({ raceId: schema.raceMaps.raceId });
    if (removed.length === 0) return { status: "not-found" as const };
    await audit(tx, input.raceId, input.raceId, actorId, "RACE_MAP_REMOVED", {});
    return { status: "ok" as const };
  });
}

/** Löparens GPX-rutt; ersätter en tidigare. Bara punkter med tid sparas, eftersom de kopplas till stämplingarna. */
export async function saveParticipantRouteAsAdmin(db: Database,
  input: Authentication & { entryId: string; bytes: Uint8Array; fileName: string }, now = new Date())
  : Promise<Failure | Problem | { status: "ok"; response: ParticipantRouteUploadResponse }> {
  if (!uuid.test(input.entryId)) return { status: "invalid-request" };
  let points: RoutePoint[];
  try {
    points = timedRoutePoints(parseGpxTrack(input.bytes).points);
  } catch (error) {
    if (error instanceof GpxValidationError) return { status: "problem", problem: "INVALID_GPX" };
    throw error;
  }
  if (points.length < 2) return { status: "problem", problem: "ROUTE_WITHOUT_TIMES" };
  return adminWrite(db, input, now, async (tx, actorId) => {
    const [entry] = await tx.select({ id: schema.entries.id }).from(schema.entries)
      .where(and(eq(schema.entries.id, input.entryId), eq(schema.entries.raceId, input.raceId)));
    if (!entry) return { status: "not-found" as const };
    const values = { raceId: input.raceId, fileName: fileName(input.fileName, "rutt.gpx"), gpx: Buffer.from(input.bytes),
      sha256: sha256(input.bytes), byteLength: input.bytes.byteLength, points, pointCount: points.length,
      startsAt: new Date(points[0]![0]), endsAt: new Date(points.at(-1)![0]), uploadedAt: now };
    await tx.insert(schema.participantRoutes).values({ entryId: input.entryId, ...values })
      .onConflictDoUpdate({ target: schema.participantRoutes.entryId, set: values });
    await audit(tx, input.raceId, input.entryId, actorId, "PARTICIPANT_ROUTE_SAVED", { fileName: values.fileName, sha256: values.sha256,
      pointCount: values.pointCount });
    const timing = (await publicResultTimings(tx, input.raceId, { includeRelay: true })).find(row => row.entryId === input.entryId);
    const { coveredLegs, legs } = routeCoverage(points, timing);
    // Användartestet 2026-11-12: tiderna, så att webben kan säga varför en rutt inte täcker någon sträcka.
    const run = timing?.startMs != null ? { runStartsAt: iso(new Date(timing.startMs)),
      ...(timing.elapsedMs != null ? { runEndsAt: iso(new Date(timing.startMs + timing.elapsedMs)) } : {}) } : {};
    return { status: "ok" as const, response: participantRouteUploadResponseSchema.parse({ formatVersion: 1, raceId: input.raceId,
      entryId: input.entryId, pointCount: points.length, coveredLegs, legs, routeStartsAt: iso(values.startsAt), routeEndsAt: iso(values.endsAt),
      ...run }) };
  });
}

export async function removeParticipantRouteAsAdmin(db: Database, input: Authentication & { entryId: string }, now = new Date())
  : Promise<Failure | { status: "ok" }> {
  if (!uuid.test(input.entryId)) return { status: "invalid-request" };
  return adminWrite(db, input, now, async (tx, actorId) => {
    const removed = await tx.delete(schema.participantRoutes).where(and(eq(schema.participantRoutes.entryId, input.entryId),
      eq(schema.participantRoutes.raceId, input.raceId))).returning({ entryId: schema.participantRoutes.entryId });
    if (removed.length === 0) return { status: "not-found" as const };
    await audit(tx, input.raceId, input.entryId, actorId, "PARTICIPANT_ROUTE_REMOVED", {});
    return { status: "ok" as const };
  });
}

/** Publikt läsande i en ögonblicksbild av loppet; ett okänt lopp ger undefined. */
async function publicRead<T>(db: Database, raceId: string, read: (tx: DatabaseTransaction) => Promise<T>): Promise<T | undefined> {
  if (!uuid.test(raceId)) return undefined;
  return db.transaction(async tx => {
    const [race] = await tx.select({ id: schema.races.id }).from(schema.races).where(eq(schema.races.id, raceId));
    if (!race) return undefined;
    await lockRaceForSnapshot(tx, raceId);
    return read(tx);
  }, { isolationLevel: "repeatable read" });
}

/**
 * Kartbilden är dold publikt: avtalet i träningsgruppen spärrar den (steg 68), eller (ADR-0186) tävlingen har inte startat och
 * banorna är inte publika, om inte arrangören valt "Visa kartan publikt: direkt" under Publicera.
 */
async function publicMapHidden(tx: DatabaseTransaction, raceId: string): Promise<boolean> {
  return await racePublicMapBlocked(tx, raceId) || !await publicMapAllowedNow(tx, raceId);
}

/** Den georefererade kartan för de publika vägvalen och GPS-rutterna; undefined också när kartan är dold publikt. */
async function georeferencedMap(tx: DatabaseTransaction, raceId: string) {
  if (await publicMapHidden(tx, raceId)) return undefined;
  const [map] = await tx.select({ width: schema.raceMaps.width, height: schema.raceMaps.height, sha256: schema.raceMaps.sha256,
    transform: schema.raceMaps.transform }).from(schema.raceMaps).where(eq(schema.raceMaps.raceId, raceId));
  return map?.transform ? { ...map, transform: map.transform } : undefined;
}

/** Metadata för publik kartbild utan byte-läsning (för 304 före läsning och strömning via `streamMapContentParts`). */
export type PublicRaceMapImageHead = {
  readonly mediaType: string;
  readonly sha256: string;
  readonly byteLength: number;
  /** När bilden ligger i `map_content` (ADR-0189): strömmas del för del utan 60 MB heap-topp; annars inline-fallback. */
  readonly contentId: string | null;
};

/**
 * Metadata för den publika kartbilden utan att läsa bildens bytes ur databasen.
 * Samma synlighets- och georeferensregler som `readPublicRaceMapImage`.
 */
export async function readPublicRaceMapImageHead(db: Database, raceId: string): Promise<PublicRaceMapImageHead | undefined> {
  return publicRead(db, raceId, async tx => {
    if (await publicMapHidden(tx, raceId)) return undefined;
    const [map] = await tx.select({
      mediaType: schema.raceMaps.mediaType,
      sha256: schema.raceMaps.sha256,
      byteLength: schema.raceMaps.byteLength,
      contentId: schema.mapContents.contentId,
      storedIn: schema.mapContents.storedIn,
      hasTransform: sql<boolean>`${schema.raceMaps.transform} is not null`,
      hasInline: sql<boolean>`${schema.raceMaps.image} is not null`
    })
      .from(schema.raceMaps)
      .leftJoin(schema.mapContents, eq(schema.mapContents.sha256, schema.raceMaps.contentSha256))
      .where(eq(schema.raceMaps.raceId, raceId));
    if (!map || !map.hasTransform) return undefined;
    const contentId = map.storedIn === "GONE" ? null : map.contentId;
    if (!contentId && !map.hasInline) return undefined;
    return { mediaType: map.mediaType, sha256: map.sha256, byteLength: map.byteLength, contentId };
  });
}

/**
 * Kartbilden publikt, bara när den är georefererad (annars finns inga vägval att visa). Steg 68 (ADR-0182 beslut 4): inte
 * när kartans avtal har gått ut eller inte tillåter publik visning, om inte admin medvetet valt att visa den ändå. ADR-0186:
 * inte heller före start (`publicMapHidden`). Den
 * publika vägvalskartan, GPS-rutterna och kontrollkartan ritas alla på den här bilden.
 */
export async function readPublicRaceMapImage(db: Database, raceId: string)
  : Promise<{ mediaType: string; image: Buffer; sha256: string } | undefined> {
  return publicRead(db, raceId, async tx => {
    if (await publicMapHidden(tx, raceId)) return undefined;
    const [map] = await tx.select({ mediaType: schema.raceMaps.mediaType, inline: schema.raceMaps.image,
      contentSha256: schema.raceMaps.contentSha256, sha256: schema.raceMaps.sha256, transform: schema.raceMaps.transform })
      .from(schema.raceMaps).where(eq(schema.raceMaps.raceId, raceId));
    if (!map?.transform) return undefined;
    const image = await rowContent(tx, map);
    return image ? { mediaType: map.mediaType, image, sha256: map.sha256 } : undefined;
  });
}

/**
 * Lättviktsnyckel för cachens `readPublicRouteIndex`: tävlingsversion + antal GPS-spår + senaste `uploaded_at` + spårdigest
 * + kartans synlighet och sha256/georeferens. Undviker att läsa och projicera GPS-punkter på varje besök.
 */
export async function publicRouteIndexVersion(db: Database, raceId: string): Promise<string | null> {
  if (!uuid.test(raceId)) return null;
  const base = await publicRaceContentVersion(db, raceId);
  if (base === null) return null;
  const meta = await db.transaction(async tx => {
    const hidden = await publicMapHidden(tx, raceId);
    const [map] = await tx.select({
      sha256: schema.raceMaps.sha256,
      georeferencedAt: schema.raceMaps.georeferencedAt,
      hasTransform: sql<boolean>`${schema.raceMaps.transform} is not null`
    }).from(schema.raceMaps).where(eq(schema.raceMaps.raceId, raceId));
    const [routes] = (await tx.execute<{ count: string; latest_ms: string | null; digest: string }>(sql`
      select count(*)::text as count,
        (extract(epoch from max(uploaded_at)) * 1000)::bigint::text as latest_ms,
        md5(coalesce(string_agg(sha256, ',' order by entry_id), '')) as digest
      from participant_route where race_id = ${raceId}`)).rows;
    const mapKey = map?.hasTransform ? `${map.sha256}.${map.georeferencedAt ? map.georeferencedAt.getTime() : "0"}` : "-";
    return `${routes?.count ?? "0"}:${routes?.latest_ms ?? "-"}:${routes?.digest ?? "-"}:${hidden ? "H" : "V"}:${mapKey}`;
  });
  return `${base}:routes:${meta}`;
}

/** Vilka sträckor varje löpare (publikt resultat-id) har vägval på. Tomt utan georefererad karta. */
export type PublicRouteIndex = { legs: Record<string, string[]> };

export async function readPublicRouteIndex(db: Database, raceId: string): Promise<PublicRouteIndex> {
  return await publicRead(db, raceId, async tx => {
    if (!await georeferencedMap(tx, raceId)) return { legs: {} };
    const routes = await tx.select({ entryId: schema.participantRoutes.entryId, points: schema.participantRoutes.points })
      .from(schema.participantRoutes).where(eq(schema.participantRoutes.raceId, raceId));
    if (routes.length === 0) return { legs: {} };
    const timings = new Map((await publicResultTimings(tx, raceId, { includeRelay: true })).map(timing => [timing.entryId, timing]));
    const legs: Record<string, string[]> = {};
    for (const route of routes) {
      const timing = timings.get(route.entryId);
      const { covered } = routeCoverage(route.points, timing);
      if (timing && covered.length > 0) legs[timing.publicResultId] = covered;
    }
    return { legs };
  }) ?? { legs: {} };
}

/**
 * Steg 49: löparens bana på kartan (variant för en gafflad klass): start, kontroller och mål med kända lägen som pixlar,
 * med sträckans ändpunkter markerade. Undefined när färre än två lägen är kända.
 */
async function runnerCourseOnMap(tx: DatabaseTransaction, raceId: string, timing: PublicResultTiming, leg: string,
  transform: NonNullable<Awaited<ReturnType<typeof georeferencedMap>>>["transform"]) {
  const [row] = await tx.select({ courseVersionId: schema.classes.courseVersionId, courseId: schema.courseVersions.courseId,
    code: schema.entries.courseVariantCode }).from(schema.entries)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.entries.classId))
    .innerJoin(schema.courseVersions, eq(schema.courseVersions.id, schema.classes.courseVersionId))
    .where(and(eq(schema.entries.id, timing.entryId), eq(schema.entries.raceId, raceId)));
  if (!row) return undefined;
  const variant = await storedResultVariantControls(tx, row.courseVersionId, row.code, timing.splits.map(split => split.controlCode));
  const codes = variant ? variant.controls.map(control => control.controlCode) : (await tx.select({ code: schema.controls.code })
    .from(schema.courseControls).innerJoin(schema.controls, eq(schema.controls.id, schema.courseControls.controlId))
    .where(eq(schema.courseControls.courseVersionId, row.courseVersionId)).orderBy(asc(schema.courseControls.sequence))).map(item => item.code);
  const positions = await loadCoursePositions(tx, raceId, row.courseId, codes);
  const seen = new Map<number, number>();
  const keys = ["S", ...codes.map(code => { const count = (seen.get(code) ?? 0) + 1; seen.set(code, count); return `${code}.${count}`; }), "F"];
  const [from, to] = leg.split("-");
  const geo = coursePoints(positions, codes);
  // Steg 59: kartlägena direkt på kartfilens mm när bilden är ritad ur kartfilen och banfilen hör till kartan.
  const mapFile = await loadMapFileFrame(tx, raceId, { requireGeoreferenced: true });
  let onFile: ({ x: number; y: number } | undefined)[] | undefined;
  if (mapFile) {
    const paper = await loadCourseMapPositions(tx, raceId, row.courseId, codes);
    const papers = [paper.start, ...codes.map(code => paper.controls.get(code)), paper.finish];
    const layout = layoutControlMap({ places: papers.map((point, index) => ({ key: String(index), paper: point, geo: geo[index] })),
      map: { transform, width: mapFile.image.width, height: mapFile.image.height }, mapFile });
    if (layout.mapFile === "USED") onFile = papers.map((_point, index) => layout.points.get(String(index)));
  }
  const points = geo.flatMap((point, index) => {
    let xy: { x: number; y: number } | undefined;
    if (onFile) xy = onFile[index];
    else if (point) { const [x, y] = projectRoute(transform, [[0, point.latitude, point.longitude]])[0]!; xy = { x, y }; }
    if (!xy) return [];
    const label = index === 0 ? "S" : index === codes.length + 1 ? "M" : String(codes[index - 1]);
    return [{ label, x: xy.x, y: xy.y, leg: keys[index] === from || keys[index] === to }];
  });
  return points.length >= 2 ? { points } : undefined;
}

/** Andra löpares vägval som visas för jämförelse på samma sträcka (snabbast först). */
const MAX_COMPARED_ROUTES = 50;

/**
 * Vägvalen på en sträcka: den valda löparens del av rutten och andra löpares (alla klasser) på samma sträcka,
 * dvs. samma från- och till-kontroll, som pixlar på kartan. Undefined om löparen saknar vägval på sträckan.
 */
export async function readPublicLegRoutes(db: Database, raceId: string, publicResultId: string, leg: string,
  options: { readonly staff?: boolean } = {}): Promise<PublicLegRoutes | undefined> {
  if (!uuid.test(publicResultId) || !legKeySchema.safeParse(leg).success) return undefined;
  return publicRead(db, raceId, async tx => {
    const map = await georeferencedMap(tx, raceId);
    if (!map) return undefined;
    const routes = await tx.select({ entryId: schema.participantRoutes.entryId, points: schema.participantRoutes.points })
      .from(schema.participantRoutes).where(eq(schema.participantRoutes.raceId, raceId));
    const timings = new Map((await publicResultTimings(tx, raceId, { includeRelay: true })).map(timing => [timing.entryId, timing]));
    const classes = new Map((await tx.select({ id: schema.classes.id, name: schema.classes.name }).from(schema.classes)
      .where(eq(schema.classes.raceId, raceId))).map(row => [row.id, row.name]));
    const candidates = routes.flatMap(route => {
      const timing = timings.get(route.entryId);
      if (!timing || timing.startMs === null) return [];
      const match = runnerLegs(timing.splits, timing.elapsedMs).find(candidate => candidate.leg === leg);
      const segment = match ? routeSegment(route.points, timing.startMs + match.fromElapsedMs, timing.startMs + match.toElapsedMs) : [];
      if (!match || segment.length < 2) return [];
      return [{ publicResultId: timing.publicResultId, name: `${timing.givenName} ${timing.familyName}`,
        className: classes.get(timing.classId) ?? "", legMs: match.toElapsedMs - match.fromElapsedMs,
        selected: timing.publicResultId === publicResultId, segment }];
    });
    const selected = candidates.find(runner => runner.selected);
    if (!selected) return undefined;
    const others = candidates.filter(runner => !runner.selected).sort((a, b) => a.legMs - b.legMs).slice(0, MAX_COMPARED_ROUTES);
    // Projicera först efter urvalet till högst MAX_COMPARED_ROUTES + 1 (sparar WGS84→pixel för bortklippta spår).
    const projected = [selected, ...others].map(({ segment, ...runner }) => ({ ...runner, points: projectRoute(map.transform, segment) }));
    const timing = [...timings.values()].find(row => row.publicResultId === publicResultId);
    // Steg 52 (ADR-0176): banan med kontrollägena bara när banorna är publika (eller för arrangören och funktionärerna).
    const showCourse = options.staff === true || await coursesArePublic(tx, raceId);
    const course = timing && showCourse ? await runnerCourseOnMap(tx, raceId, timing, leg, map.transform) : undefined;
    // Steg 60: bästa vägvalet enligt kartan, med samma regler som banan (publicerat av arrangören, samma kartfil).
    const runnerCourse = timing && showCourse ? await runnerCourseOf(tx, raceId, timing.entryId) : undefined;
    const bestRoute = runnerCourse ? await loadPublishedBestRoute(tx, raceId, runnerCourse, leg) : undefined;
    return publicLegRoutesSchema.parse({ formatVersion: 1, raceId, leg, map: { width: map.width, height: map.height,
      version: map.sha256.slice(0, 16) }, runners: projected, ...(course ? { course } : {}),
      ...(bestRoute && bestRoute.length >= 2 ? { bestRoute: { points: bestRoute } } : {}) });
  });
}
