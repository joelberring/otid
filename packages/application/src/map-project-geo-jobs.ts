import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  geoJobCreateRequestSchema, geoWorkerFinishSchema, GEO_CLIP_MARGIN_M, geoWorkerProgressSchema, GEO_OUTPUT_MAX_BYTES, GEO_OUTPUT_NAME, MAP_PROJECT_LAYER_MAX_BYTES,
  type GeoJobEngine, type GeoJobList, type GeoJobView, type GeoServerView
} from "@o-tid/contracts";
import { schema, type Database } from "@o-tid/database";
import { gridToGeodetic, transverseMercatorFor } from "@o-tid/map-file";
import type { ClubFailure, ClubProof } from "./club-access";
import { imageDimensions, webpDimensions } from "./image-dimensions";
import { contentHead, contentLength, mapStorageQuota, readMapContent, storeMapContent, type MapContentInput } from "./map-content";
import { aiGate, mapProjectAllows, requireMapProject, requireMapProjectForAccount, sessionGate, type MapProjectGate } from "./map-project-access";
import { allowedLaserUrl, fetchLaserFile, type LaserRuntime } from "./map-project-laser";
import type { LantmaterietFailure } from "./map-project-lantmateriet";
import { missingMapSourceCredential, openMapSourceCredential, type MapSourceCredentialGap } from "./map-source-credentials";
import { geoRaceBlock } from "./geo-race-block";
import { claimedStages, completeStageMerge, geoMergeOf, queueStageMerge } from "./map-project-geo-merge";
import { geoServerForToken, geoServerSettings, geoServerStateView, noteGeoServerJob, storedGeoServerStateView } from "./geo-server";
import { adoptRegeneratedJob } from "./map-project-regenerate";
import { afterRegenerableStored, laserRecipe } from "./map-regenerable";
import { rawLaserViews } from "./map-project-raw-laser";
import { rawLaserAvailable } from "./raw-laser-store";
import { UUID_PATTERN } from "./serialization";
import type { DbExecutor } from "./snapshot";
import { assertHeavyWrite } from "./heavy-writes";

/**
 * ADR-0219 K5 (ägaren 2026-11-08): geo-arbetarens jobbkö. Webben lägger jobbet (Karttapullautin på laserrutor) och visar
 * läget; geo-arbetaren på en egen server hämtar jobbet, laserfilerna (genom servern, med kontots egna uppgifter till
 * Lantmäteriet) och skickar tillbaka resultatfilerna över HTTPS med sin nyckel. Bilden blir ett underlag i projektet; kurvor,
 * branter och formlinjer ligger kvar som filer som kan läsas in som kandidater (K4b). Resultaten räknas mot kontots kvot.
 */
const jobs = schema.mapProjectGeoJobs;
const outputs = schema.mapProjectGeoOutputs;
const ACTIVE = ["QUEUED", "RUNNING"] as const;
/** Ett jobb som inte hört av sig på så här länge räknas som avbrutet (arbetaren skickar livstecken varje minut). */
const STALE_MS = 10 * 60_000;
const MAX_ATTEMPTS = 2;
const ACTIVE_PER_ACCOUNT = 2;
const DEFAULT_TILES_PER_MONTH = 200;
/**
 * PLAN.md steg L3 (ägaren 2026-11-13): en körning som föll på serverns fel räknas inte mot kontots laserkvot. Felet märks i
 * `result.fault` när jobbet misslyckas: geo-servern tystnade (minnet) eller resultatet gick inte att skicka eller spara.
 * PLAN.md steg M4: en körning som återskapar en annan (`request.regenerates`, resultatet togs bort ur förrådet) räknas inte heller.
 */
export const GEO_JOB_COUNTS = sql.raw(`not (map_project_geo_job.status = 'FAILED' and coalesce(map_project_geo_job.result->>'fault', '') = 'SERVER')
  and map_project_geo_job.request->'regenerates' is null`);
const SERVER_FAULT = /kunde inte skickas|fick inte plats|lagring för kartfiler|minnet inte räckte/i;
const faultOf = (error: string): { fault: "SERVER" } | null => SERVER_FAULT.test(error) ? { fault: "SERVER" } : null;
/**
 * Ägaren 2026-11-13 (hela Järflotta, 30 km², dog två gånger; norra halvan, 15 km², gick på tre minuter): ett område som är
 * större än servern klarar delas i etapper som körs efter varandra, i stället för att starta och misslyckas. Etapp G5: med
 * `otidgeo` + bildmotorfri `pullautin` + Rust `otidgeo rasters` klarar 8 GB nu 25 km² i ett enda skarvfri klipp. Gränsen är
 * klipprutans yta i km² (`OTID_GEO_SPLIT_KM2`, förval 25; 0 = dela aldrig).
 */
const DEFAULT_SPLIT_KM2 = 25;
const MAX_SPLIT_PARTS = 8;
export function geoSplitKm2(environment: Record<string, string | undefined> = process.env): number {
  const value = environment.OTID_GEO_SPLIT_KM2?.trim();
  return value && /^\d{1,4}$/.test(value) ? Number(value) : DEFAULT_SPLIT_KM2;
}
type Clip = { minX: number; minY: number; maxX: number; maxY: number };
/**
 * Klipprutan i lika breda remsor tvärs över den längre sidan, raka snitt som tårtbitar; en ruta inom gränsen ger sig själv.
 * Remsorna överlappar inte: geo-arbetaren lägger själv sin marginal runt varje (G1), så kurvorna räknas förbi snittet.
 */
export function splitClip(clip: Clip, limitKm2: number): Clip[] {
  const width = clip.maxX - clip.minX, height = clip.maxY - clip.minY;
  const parts = limitKm2 > 0 ? Math.min(MAX_SPLIT_PARTS, Math.ceil(width * height / 1e6 / limitKm2)) : 1;
  if (!(parts > 1)) return [clip];
  return Array.from({ length: parts }, (_, index) => height >= width
    ? { minX: clip.minX, maxX: clip.maxX, minY: Math.round(clip.minY + height * index / parts), maxY: Math.round(clip.minY + height * (index + 1) / parts) }
    : { minY: clip.minY, maxY: clip.maxY, minX: Math.round(clip.minX + width * index / parts), maxX: Math.round(clip.minX + width * (index + 1) / parts) });
}

/**
 * Ägaren 2026-11-17 (reliefen för Järvsö östra hade raka skarvar mellan etapperna, norr ljust och söder mörkt): en etapp
 * räknades bara inom sin egen remsa, så reliefen, kurvorna och fuktigheten vid snittet räknades med halva grannskapet.
 * Etappen räknas nu på sin remsa med `GEO_CLIP_MARGIN_M` på var sida (inom hela klipprutan) och äger bara remsan.
 */
export function stageReach(part: Clip, whole: Clip, marginM = GEO_CLIP_MARGIN_M): Clip {
  return { minX: Math.max(whole.minX, part.minX - marginM), minY: Math.max(whole.minY, part.minY - marginM),
    maxX: Math.min(whole.maxX, part.maxX + marginM), maxY: Math.min(whole.maxY, part.maxY + marginM) };
}

/** Resultatfilerna från en körning som misslyckats eller avbrutits tas bort (ADR-0224 beslut 8); indata står kvar. */
const dropOutputs = (tx: DbExecutor, jobIds: string[]) => jobIds.length
  ? tx.delete(outputs).where(and(inArray(outputs.jobId, jobIds), sql`${outputs.name} not like 'indata.%'`)) : Promise.resolve();
const MEDIA_TYPES: ReadonlySet<string> = new Set(["image/png", "image/webp", "text/plain", "application/dxf", "application/geo+json"]);
/** Bilden med det här namnet, som PNG eller som WebP (geo-arbetaren 33 skriver bilderna att titta på som WebP). */
const imageNamed = <T extends { name: string }>(files: readonly T[], name: string) => files.find(file => file.name === name) ?? files.find(file => file.name === name.replace(/\.png$/, ".webp"));
/** Bilden och dess världsfil från arbetaren; blir ett underlag när jobbet är klart. */
export const GEO_MAP_IMAGE = "karta.png";
export const GEO_MAP_WORLD = "karta.pgw";
/** K5c del 2: fuktighetens bild och världsfil (blir ett eget underlag). */
export const GEO_MOISTURE_IMAGE = "fukt.png";
export const GEO_MOISTURE_WORLD = "fukt.pgw";
/** Fuktdjupet (höjden över närmaste fuktstråk, ägaren 2026-11-11), som reglagen för blött och fuktigt läser i webbläsaren. */
export const GEO_DEPTH_IMAGE = "fuktdjup.png";
export const GEO_DEPTH_WORLD = "fuktdjup.pgw";
/** Den lokala reliefen ur markrastret (ägaren 2026-11-11, diken ur terrängformen); ett underlag att tona. */
export const GEO_RELIEF_IMAGE = "relief.png";
export const GEO_RELIEF_WORLD = "relief.pgw";
/** Vegetationens klasser (ägaren 2026-11-11), som reglagen för grönt läser i webbläsaren. */
export const GEO_GREEN_IMAGE = "vegetationsklasser.png";
export const GEO_GREEN_WORLD = "vegetationsklasser.pgw";
/** Bergbilden (ägaren 2026-11-13: reglaget «Berg i dagen med reglage»): ojämnhet, öppenhet, höjd över omgivningen och avstånd till vatten. */
/** Markens höjd (cm som 24 bitar), för sänkorna och lutningsstrecken när grundkartan läggs in. */
export const GEO_HEIGHT_IMAGE = "hojd.png";
export const GEO_HEIGHT_WORLD = "hojd.pgw";
export const GEO_ROCK_IMAGE = "berg.png";
export const GEO_ROCK_WORLD = "berg.pgw";
/** Terrängskuggningen ur laserns markraster (ägaren 2026-11-10); blir ett underlag att tona. */
export const GEO_SHADE_IMAGE = "skuggning.png";
export const GEO_SHADE_WORLD = "skuggning.pgw";

/** Om rutans utbredning (WGS 84, från sökningen) når klipprutan (SWEREF 99 TM); utan utbredning tas rutan med. */
function reaches(bbox: readonly [number, number, number, number] | null | undefined, clip: { minX: number; minY: number; maxX: number; maxY: number }): boolean {
  const projection = transverseMercatorFor(3006);
  if (!bbox || !projection) return true;
  const corners = [[clip.minX, clip.minY], [clip.maxX, clip.minY], [clip.minX, clip.maxY], [clip.maxX, clip.maxY]].map(([x, y]) => gridToGeodetic(projection, x!, y!));
  const west = Math.min(...corners.map(c => c.longitude)), east = Math.max(...corners.map(c => c.longitude));
  const south = Math.min(...corners.map(c => c.latitude)), north = Math.max(...corners.map(c => c.latitude));
  return bbox[0] <= east && bbox[2] >= west && bbox[1] <= north && bbox[3] >= south;
}

export type GeoJobFailure = ClubFailure | { status: "no-credential"; detail?: MapSourceCredentialGap } | { status: "busy" } | { status: "quota" };

/**
 * Ägaren 2026-11-30 («spärra otidgeo så länge på servern, så öppnar vi den när det går bra»): med `OTID_GEO_OTIDGEO=off`
 * körs alla nya laserjobb med Karttapullautin, också de som ber om `otidgeo` (panelen, guiden, AI-kopplingen och «Kör om»).
 * Allt annat värde, eller inget, lämnar motorn öppen. Se `claude/otidgeo-analys-2026-11-30.md` (hackiga kurvor).
 */
export const otidgeoBlocked = (environment: Record<string, string | undefined> = process.env): boolean =>
  environment.OTID_GEO_OTIDGEO?.trim().toLowerCase() === "off";

export function geoTilesPerMonth(environment: Record<string, string | undefined> = process.env): number {
  // En tom variabel (som compose skickar när den inte är satt) ger förvalet, inte noll.
  const raw = environment.OTID_GEO_TILES_PER_MONTH?.trim();
  const value = Number(raw);
  return raw && Number.isInteger(value) && value >= 0 ? value : DEFAULT_TILES_PER_MONTH;
}

async function rows(tx: DbExecutor, projectId: string, jobId?: string) {
  const list = await tx.select({ job: jobs, creator: schema.userAccounts.displayName }).from(jobs)
    .leftJoin(schema.userAccounts, eq(schema.userAccounts.id, jobs.accountId))
    .where(and(eq(jobs.projectId, projectId), jobId ? eq(jobs.id, jobId) : undefined)).orderBy(desc(jobs.createdAt)).limit(50);
  const files = list.length ? await tx.select({ jobId: outputs.jobId, name: outputs.name, mediaType: outputs.mediaType, byteSize: outputs.byteSize })
    .from(outputs).where(inArray(outputs.jobId, list.map(row => row.job.id))).orderBy(asc(outputs.name)) : [];
  return list.map(row => ({ ...row, files: files.filter(file => file.jobId === row.job.id) }));
}
function summaryOf(value: unknown): Readonly<Record<string, number | string>> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, number | string] => typeof entry[1] === "number" || typeof entry[1] === "string");
  return entries.length ? Object.fromEntries(entries) : null;
}
/** Äldre historiska jobb i databasen saknar `request.engine` och räknas som Karttapullautin. */
const engineOf = (value: unknown): GeoJobEngine | undefined => value === "otidgeo" || value === "pullautin" ? value : undefined;

function toView(row: Awaited<ReturnType<typeof rows>>[number], viewer: string): GeoJobView {
  const job = row.job, request = job.request as { name?: string; engine?: unknown; tiles?: unknown[]; settings?: Record<string, number>; clip?: GeoJobView["clip"]; areaId?: string; extras?: { kind: GeoJobView["extras"][number] }[]; cliffs?: GeoJobView["cliffs"];
    moisture?: GeoJobView["moisture"]; vegetation?: GeoJobView["vegetation"] };
  const progress = job.progress as GeoJobView["progress"] | null;
  const dates = (request.tiles ?? []).map(tile => (tile as { datetime?: unknown }).datetime).filter((date): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}/.test(date));
  return { jobId: job.id, scannedAt: dates.length ? dates.map(date => date.slice(0, 10)).sort().at(-1)! : null, name: request.name ?? "Karttapullautin", kind: job.kind, status: job.status,
    ...(job.kind === "PULLAUTIN" ? { engine: engineOf(request.engine) ?? "pullautin" } : {}),
    tiles: request.tiles?.length ?? 0,
    settings: request.settings ?? {}, clip: request.clip ?? null, areaId: request.areaId ?? null, extras: (request.extras ?? []).map(extra => extra.kind), cliffs: request.cliffs ?? null, progress: job.status === "RUNNING" ? progress : null, error: job.error,
    layerId: typeof job.result?.layerId === "string" ? job.result.layerId : null, skippedSteps: skippedSteps(job.result?.summary),
    moistureLayerId: typeof job.result?.moistureLayerId === "string" ? job.result.moistureLayerId : null, moisture: request.moisture ?? null,
    vegetation: request.vegetation ?? null, outputs: row.files.map(file => ({ name: file.name, mediaType: file.mediaType, byteSize: file.byteSize })),
    createdBy: { accountId: job.accountId ?? null, name: row.creator }, own: job.accountId === viewer, createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null, finishedAt: job.finishedAt?.toISOString() ?? null, attempts: job.attempts,
    summary: summaryOf(job.result?.summary), ...(geoMergeOf(job) ? { mergedStages: geoMergeOf(job)!.stages.length } : {}),
    ...((job.request as { rawLaser?: boolean }).rawLaser ? { rawLaserRequested: true } : {}) };
}
/** Jobben med zip-filerna med rå laserdata (PLAN.md M6). */
async function viewsWithRawLaser(tx: DbExecutor, list: Awaited<ReturnType<typeof rows>>, viewer: string, now: Date,
  environment: Record<string, string | undefined>): Promise<GeoJobView[]> {
  const raw = await rawLaserViews(tx, list.map(row => row.job), viewer, now, environment);
  return list.map(row => ({ ...toView(row, viewer), ...(raw.has(row.job.id) ? { rawLaser: raw.get(row.job.id)! } : {}) }));
}

export async function listGeoJobs(db: Database, input: ClubProof & { projectId: string }, server: GeoServerView, now = new Date(),
  environment: Record<string, string | undefined> = process.env)
  : Promise<ClubFailure | { status: "ok"; list: GeoJobList }> {
  return db.transaction(async tx => {
    const access = await requireMapProject(tx, input, now, "view", false);
    if (access.status !== "ok") return access;
    // Kön över alla projekt: jobben körs ett i taget, äldst först.
    const active = await tx.select({ id: jobs.id, projectId: jobs.projectId, status: jobs.status, accountId: jobs.accountId, createdAt: jobs.createdAt }).from(jobs)
      .where(inArray(jobs.status, ["QUEUED", "RUNNING"])).orderBy(asc(jobs.createdAt));
    const running = active.filter(job => job.status === "RUNNING").length, ahead: Record<string, number> = {};
    let waiting = 0;
    for (const job of active) {
      if (job.status !== "QUEUED") continue;
      if (job.projectId === access.project.id) ahead[job.id] = running + waiting;
      waiting += 1;
    }
    const queue = { running, waiting, users: new Set(active.map(job => job.accountId)).size, ahead };
    const raceBlock = await geoRaceBlock(tx, now, environment);
    return { status: "ok", list: { formatVersion: 1, jobs: await viewsWithRawLaser(tx, await rows(tx, access.project.id), access.accountId, now, environment), server, queue,
      rawLaserAvailable: rawLaserAvailable(environment), ...(otidgeoBlocked(environment) ? { otidgeoBlocked: true } : {}), ...(raceBlock ? { raceBlock } : {}) } } as const;
  });
}

/** Projektets jobb för AI-kopplingen (kontot bakom den; att se jobben går också när AI-läget är bara läsa). */
export async function listGeoJobsForAccount(db: Database, input: { accountId: string; projectId: string },
  environment: Record<string, string | undefined> = process.env, now = new Date())
  : Promise<ClubFailure | { status: "ok"; list: GeoJobList; workerVersions: ReadonlyMap<string, number> }> {
  return db.transaction(async tx => {
    const access = await requireMapProjectForAccount(tx, input.accountId, input.projectId, now, "view", false);
    if (access.status !== "ok") return access;
    const list = await rows(tx, access.project.id);
    // Geo-arbetarens version står i jobbets sammanfattning (`summary.worker`) när jobbet är klart.
    const workerVersions = new Map(list.flatMap(row => {
      const version = (row.job.result?.summary as { worker?: unknown } | undefined)?.worker;
      return typeof version === "number" ? [[row.job.id, version] as const] : [];
    }));
    const raceBlock = await geoRaceBlock(tx, now, environment);
    return { status: "ok", list: { formatVersion: 1, jobs: await viewsWithRawLaser(tx, list, access.accountId, now, environment), server: await geoServerView(tx, environment, now),
      rawLaserAvailable: rawLaserAvailable(environment), ...(otidgeoBlocked(environment) ? { otidgeoBlocked: true } : {}), ...(raceBlock ? { raceBlock } : {}) }, workerVersions } as const;
  });
}

type GeoJobCreated = GeoJobFailure | { status: "created"; replayed: boolean; job: GeoJobView; /** Satt när området delades i etapper. */ split?: { total: number } | undefined };
/** Nytt jobb (Föreslå eller mer, projektet öppet, uppgifter till Lantmäteriet sparade). Idempotent på `requestId`. */
export async function createGeoJob(db: Database, input: ClubProof & { projectId: string; request: unknown }, runtime: LaserRuntime, now = new Date()): Promise<GeoJobCreated> {
  return createJob(db, sessionGate(input, now), input.request, runtime, now);
}
/**
 * Samma jobb lagt av AI-kopplingen (kontot bakom den, med kontots uppgifter till Lantmäteriet och kontots kvot); inte när
 * projektets AI-läge är bara läsa. En körning ändrar inte kartan, så lägena PROPOSE och AUTONOMOUS behandlas lika.
 */
export async function createGeoJobAsAi(db: Database, input: { accountId: string; projectId: string; request: unknown }, runtime: LaserRuntime, now = new Date()): Promise<GeoJobCreated> {
  return createJob(db, aiGate(input.accountId, input.projectId, now), input.request, runtime, now);
}

/** Gemensamt för användaren, AI-kopplingen och «Återskapa» (`regenerates`: körningen som ersätts, räknas inte mot laserkvoten). */
export async function createJob(db: Database, gate: MapProjectGate, body: unknown, runtime: LaserRuntime, now: Date,
  regenerates?: string): Promise<GeoJobCreated> {
  const parsed = geoJobCreateRequestSchema.safeParse(body);
  return db.transaction(async tx => {
    const access = await gate(tx, "propose", true);
    if (access.status !== "ok") return access;
    if (!parsed.success) return { status: "invalid-request" } as const;
    let request = parsed.data;
    // G6: «Kör om med andra inställningar» tar rutorna, klipprutan, motorn (om ingen ny anges) och Lantmäteriets produkter från ett jobb i samma projekt.
    if (request.rerunOf) {
      const [source] = await tx.select({ request: jobs.request, kind: jobs.kind }).from(jobs)
        .where(and(eq(jobs.id, request.rerunOf), eq(jobs.projectId, access.project.id)));
      const prior = source?.kind === "PULLAUTIN" ? source.request as { engine?: unknown; tiles?: typeof request.tiles; clip?: typeof request.clip; areaId?: string; extras?: typeof request.extras } : undefined;
      if (!prior?.tiles?.length) return { status: "not-found" } as const;
      // En provruta (en egen, mindre klippruta) tar bara rutorna som når den, så att den går fort och tar lite av kvoten.
      const tiles = request.clip ? prior.tiles.filter(tile => reaches(tile.bbox, request.clip!)) : prior.tiles;
      request = { ...request, engine: request.engine ?? engineOf(prior.engine) ?? "pullautin", tiles: tiles.length ? tiles : prior.tiles,
        clip: request.clip ?? prior.clip, extras: request.extras ?? prior.extras,
        ...(prior.areaId && !request.clip ? { areaId: prior.areaId } : {}) };
    }
    const engine: GeoJobEngine = otidgeoBlocked(runtime.environment) ? "pullautin" : request.engine ?? "pullautin";
    const tileList = request.tiles ?? [];
    if (tileList.length === 0 || [...tileList, ...(request.extras ?? [])].some(item => !allowedLaserUrl(item.href, runtime))) return { status: "invalid-request" } as const;
    const [prior] = await tx.select().from(jobs).where(eq(jobs.requestId, request.requestId));
    if (prior) {
      if (prior.projectId !== access.project.id || prior.accountId !== access.accountId) return { status: "conflict" } as const;
      const split = (prior.request as { split?: { total: number } }).split;
      return { status: "created", replayed: true, job: toView((await rows(tx, access.project.id, prior.id))[0]!, access.accountId),
        split: split ? { total: split.total } : undefined } as const;
    }
    const [credential] = await tx.select({ accountId: schema.mapSourceCredentials.accountId }).from(schema.mapSourceCredentials)
      .where(and(eq(schema.mapSourceCredentials.accountId, access.accountId), eq(schema.mapSourceCredentials.provider, "LANTMATERIET")));
    if (!credential) return { status: "no-credential" } as const;
    // ADR-0232: en ny laserkörning är tung (den blir grundkarta); «Återskapa» ersätter bara det som fanns och prövas inte.
    if (!regenerates) await assertHeavyWrite(tx, { accountId: access.accountId, projectId: access.project.id, now });
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"geo-job:" + access.accountId}, 0))`);
    // En delad körning (etapperna nedan) räknas som en.
    const [{ active } = { active: 0 }] = await tx.select({ active: sql<number>`count(distinct coalesce(${jobs.request}->'split'->>'group', ${jobs.id}::text))::int` }).from(jobs)
      // Sammanläggningen av en delad körnings etapper (geo-servern köar den själv) räknas inte som en körning.
      .where(and(eq(jobs.accountId, access.accountId), inArray(jobs.status, [...ACTIVE]), sql`${jobs.request}->'merge' is null`));
    if (active >= ACTIVE_PER_ACCOUNT) return { status: "busy" } as const;
    // Kvoten räknar rutor i jobb som väntar eller har körts (även avbrutna och misslyckade efter start: servern har haft dem).
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [{ tiles } = { tiles: 0 }] = await tx.select({ tiles: sql<number>`coalesce(sum(jsonb_array_length(${jobs.request}->'tiles')), 0)::int` }).from(jobs)
      .where(and(eq(jobs.accountId, access.accountId), gte(jobs.createdAt, month), sql`(${jobs.status} = 'QUEUED' or ${jobs.startedAt} is not null)`, sql`${GEO_JOB_COUNTS}`));
    // Kontots egen gräns (superadmin, migration 0118) går före installationens förval.
    const [limits] = await tx.select({ own: schema.userAccounts.geoTilesPerMonth }).from(schema.userAccounts).where(eq(schema.userAccounts.id, access.accountId));
    // Större än servern klarar: klipprutan delas i etapper, var och en med rutorna som når den. Etapperna körs i tur och ordning.
    const clips = request.clip ? splitClip(request.clip, geoSplitKm2(runtime.environment)) : [undefined];
    const group = randomUUID();
    const partJobs = clips.map((clip, index) => {
      const reach = clip && clips.length > 1 ? stageReach(clip, request.clip!) : undefined;
      const reaching = reach ? tileList.filter(tile => reaches(tile.bbox, reach)) : tileList;
      const suffix = clips.length > 1 ? ` – etapp ${index + 1} av ${clips.length}` : "";
      return { id: randomUUID(), clip, reach, tiles: reaching.length ? reaching : tileList, name: `${request.name.slice(0, 80 - suffix.length)}${suffix}`,
        split: clips.length > 1 ? { group, index: index + 1, total: clips.length } : undefined, requestId: index === 0 ? request.requestId : randomUUID() };
    });
    const wanted = partJobs.reduce((sum, part) => sum + part.tiles.length, 0);
    if (!regenerates && tiles + wanted > (limits?.own ?? geoTilesPerMonth(runtime.environment))) return { status: "quota" } as const;
    for (const part of partJobs) {
      await tx.insert(jobs).values({ id: part.id, projectId: access.project.id, accountId: access.accountId, kind: "PULLAUTIN", status: "QUEUED",
        request: { name: part.name, engine, tiles: part.tiles, settings: request.settings, ...(part.split ? { split: part.split } : {}), ...(request.cliffs ? { cliffs: request.cliffs } : {}), ...(part.clip ? { clip: part.clip } : {}), ...(part.reach ? { reach: part.reach } : {}), ...(request.areaId ? { areaId: request.areaId } : {}), ...(request.extras?.length ? { extras: request.extras } : {}),
        ...(request.moisture ? { moisture: request.moisture } : {}),
        ...(request.vegetation ? { vegetation: request.vegetation } : {}), ...(regenerates ? { regenerates } : {}),
        // PLAN.md M6: bara när förrådet är i bruk; annars visar panelen inte rutan.
        ...(request.rawLaser && rawLaserAvailable(runtime.environment) ? { rawLaser: true } : {}) },
      createdAt: new Date(now.getTime() + (part.split ? part.split.index - 1 : 0)), requestId: part.requestId });
    }
    const id = partJobs[0]!.id;
    return { status: "created", replayed: false, job: toView((await rows(tx, access.project.id, id))[0]!, access.accountId),
      split: clips.length > 1 ? { total: clips.length } : undefined } as const;
  });
}

/** Avbryter ett väntande eller pågående jobb, eller tar bort ett färdigt med dess filer (den som lade det och ägarna). */
export async function removeGeoJob(db: Database, input: ClubProof & { projectId: string; jobId: string }, now = new Date())
  : Promise<ClubFailure | { status: "cancelled" } | { status: "deleted" }> {
  return db.transaction(async tx => {
    const access = await requireMapProject(tx, input, now, "view", true);
    if (access.status !== "ok") return access;
    if (!UUID_PATTERN.test(input.jobId)) return { status: "not-found" } as const;
    const [job] = await tx.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.projectId, access.project.id))).for("update");
    if (!job) return { status: "not-found" } as const;
    if (job.accountId !== access.accountId && !mapProjectAllows(access.role, access.project, "manage")) return { status: "forbidden" } as const;
    if (job.status === "QUEUED" || job.status === "RUNNING") {
      await tx.update(jobs).set({ status: "CANCELLED", finishedAt: now, error: "Avbrutet" }).where(eq(jobs.id, job.id));
      await dropOutputs(tx, [job.id]);
      return { status: "cancelled" } as const;
    }
    await tx.delete(jobs).where(eq(jobs.id, job.id));
    return { status: "deleted" } as const;
  });
}

/**
 * PLAN.md steg L3: "Ta bort äldre körningar". Projektets avslutade körningar som kontot får ta bort (de egna, eller allas för
 * den som förvaltar projektet) tas bort med sina filer och underlagsbilderna de gav, utom projektets senaste klara körning.
 * Pågående och köade körningar rörs inte. Innehållet frigörs av den vanliga städningen (`sweepMapContent`).
 */
export async function pruneGeoJobs(db: Database, input: ClubProof & { projectId: string }, now = new Date())
  : Promise<ClubFailure | { status: "pruned"; removedRuns: number; removedLayers: number }> {
  return db.transaction(async tx => {
    const access = await requireMapProject(tx, input, now, "view", true);
    if (access.status !== "ok") return access;
    const all = await tx.select().from(jobs).where(eq(jobs.projectId, access.project.id)).orderBy(desc(jobs.finishedAt), asc(jobs.id)).for("update");
    // Den senaste klara körningen behålls, och är den en etapp av en delad körning behålls alla dess etapper.
    const latest = all.find(job => job.status === "DONE");
    const groupOf = (job: typeof all[number]) => (job.request as { split?: { group?: string } }).split?.group;
    const keepGroup = latest ? groupOf(latest) : undefined;
    const kept = (job: typeof all[number]) => job.id === latest?.id || (keepGroup !== undefined && groupOf(job) === keepGroup);
    const manage = mapProjectAllows(access.role, access.project, "manage");
    const remove = all.filter(job => !kept(job) && (job.status === "DONE" || job.status === "FAILED" || job.status === "CANCELLED")
      && (manage || job.accountId === access.accountId));
    if (remove.length === 0) return { status: "pruned", removedRuns: 0, removedLayers: 0 } as const;
    const layerIds = remove.flatMap(job => Object.entries(job.result ?? {})
      .filter(([key, value]) => /LayerId$|^layerId$/.test(key) && typeof value === "string" && UUID_PATTERN.test(value)).map(([, value]) => value as string));
    const removedLayers = layerIds.length ? (await tx.delete(schema.mapProjectLayers)
      .where(and(eq(schema.mapProjectLayers.projectId, access.project.id), inArray(schema.mapProjectLayers.id, layerIds)))
      .returning({ id: schema.mapProjectLayers.id })).length : 0;
    await tx.delete(jobs).where(inArray(jobs.id, remove.map(job => job.id)));
    return { status: "pruned", removedRuns: remove.length, removedLayers } as const;
  });
}

/** Stegen som arbetaren hoppade över, ur sammanfattningens kommaseparerade lista. */
function skippedSteps(summary: unknown): string[] {
  const value = (summary as { skippedSteps?: unknown } | null | undefined)?.skippedSteps;
  return typeof value === "string" ? value.split(",").filter(Boolean) : [];
}

/** Metadata för en resultatfil för strömning via `streamMapContentParts` (upp till 200 MB utan att buffra i Node-heapen). */
export async function readGeoOutput(db: Database, input: ClubProof & { projectId: string; jobId: string; name: string }, now = new Date())
  : Promise<ClubFailure | { status: "ok"; contentId: string; sha256: string; byteLength: number; mediaType: string; immutable: boolean }> {
  return db.transaction(async tx => {
    const access = await requireMapProject(tx, input, now, "view", false);
    if (access.status !== "ok") return access;
    if (!UUID_PATTERN.test(input.jobId) || !GEO_OUTPUT_NAME.test(input.name)) return { status: "not-found" } as const;
    const [file] = await tx.select({
      contentId: schema.mapContents.contentId,
      sha256: outputs.contentSha256,
      byteLength: schema.mapContents.byteLength,
      storedIn: schema.mapContents.storedIn,
      mediaType: outputs.mediaType,
      jobStatus: jobs.status
    })
      .from(outputs)
      .innerJoin(jobs, eq(jobs.id, outputs.jobId))
      .innerJoin(schema.mapContents, eq(schema.mapContents.sha256, outputs.contentSha256))
      .where(and(eq(outputs.jobId, input.jobId), eq(outputs.name, input.name), eq(jobs.projectId, access.project.id)));
    if (!file || file.storedIn === "GONE") return { status: "not-found" } as const;
    return {
      status: "ok",
      contentId: file.contentId,
      sha256: file.sha256,
      byteLength: file.byteLength,
      mediaType: file.mediaType,
      immutable: file.jobStatus === "DONE"
    } as const;
  });
}

/**
 * Ett raster ur projektets senaste klara laserkörning (eller ett utpekat jobb) med sin världsfil, för AI-kopplingens
 * träningsdata (ägaren 2026-11-11). Behörigheten prövas av anroparen.
 */
export async function readGeoRaster(db: Database, projectId: string, name: string, jobId?: string)
  : Promise<{ jobId: string; png: Buffer; mediaType: "image/png" | "image/webp"; world: string | null } | undefined> {
  return db.transaction(async tx => {
    // Bilderna att titta på (relief, skuggning) är WebP från geo-arbetaren 33; mätvärdena är alltid PNG.
    const rows = await tx.select({ jobId: jobs.id, sha: outputs.contentSha256, name: outputs.name }).from(outputs).innerJoin(jobs, eq(jobs.id, outputs.jobId))
      .where(and(eq(jobs.projectId, projectId), eq(jobs.status, "DONE"), inArray(outputs.name, [`${name}.png`, `${name}.webp`]), ...(jobId ? [eq(jobs.id, jobId)] : [])))
      .orderBy(desc(jobs.createdAt), asc(outputs.name)).limit(1);
    const row = rows[0];
    const png = row ? await readMapContent(tx, row.sha) : undefined;
    if (!row || !png) return undefined;
    const [world] = await tx.select({ sha: outputs.contentSha256 }).from(outputs).where(and(eq(outputs.jobId, row.jobId), eq(outputs.name, `${name}.pgw`)));
    const text = world ? await readMapContent(tx, world.sha) : undefined;
    return { jobId: row.jobId, png, mediaType: row.name.endsWith(".webp") ? "image/webp" : "image/png", world: text ? text.toString("utf8") : null };
  });
}

/**
 * Vektorfilen som AI-kopplingens read_laser_output ska läsa: ur det utpekade jobbet, annars projektets senaste klara jobb som
 * har filen. `file` är filens namn (kurvor.dxf) eller bara dess början (kurvor); finns båda formaten tas GeoJSON, som har
 * egenskaperna. Behörigheten prövas av anroparen; innehållet läses av kartjobbet med nyckeln härifrån.
 */
export async function findGeoVectorOutput(db: Database, projectId: string, file: string, jobId?: string)
  : Promise<{ jobId: string; name: string; sha256: string; byteSize: number; laser: boolean } | undefined> {
  const names = /\.(dxf|geojson)$/.test(file) ? [file] : [`${file}.geojson`, `${file}.dxf`];
  const [row] = await db.select({ jobId: jobs.id, kind: jobs.kind, name: outputs.name, sha256: outputs.contentSha256, byteSize: outputs.byteSize }).from(outputs)
    .innerJoin(jobs, eq(jobs.id, outputs.jobId)).where(and(eq(jobs.projectId, projectId), eq(jobs.status, "DONE"), inArray(outputs.name, names),
      inArray(outputs.mediaType, ["application/dxf", "application/geo+json"]), ...(jobId ? [eq(jobs.id, jobId)] : [])))
    .orderBy(desc(jobs.createdAt), desc(outputs.name)).limit(1);
  return row ? { jobId: row.jobId, name: row.name, sha256: row.sha256, byteSize: row.byteSize, laser: row.kind === "PULLAUTIN" } : undefined;
}

/** Ett jobbs vektorfiler med innehållsnyckel och storlek (AI-kopplingens apply_base_map; behörigheten prövas av anroparen). */
export async function geoVectorOutputs(db: Database, jobId: string): Promise<{ name: string; sha256: string; byteSize: number }[]> {
  return db.select({ name: outputs.name, sha256: outputs.contentSha256, byteSize: outputs.byteSize }).from(outputs)
    .where(and(eq(outputs.jobId, jobId), inArray(outputs.mediaType, ["application/dxf", "application/geo+json"]))).orderBy(asc(outputs.name));
}

/** Fuktdjupets bild och världsfil i ett jobb (innehållsnycklarna), för lutningen i «Lugna kurvor på flack mark». */
export async function geoDepthOutputs(db: Database, jobId: string): Promise<{ image: string; world: string } | undefined> {
  const rows = await db.select({ name: outputs.name, sha256: outputs.contentSha256 }).from(outputs)
    .where(and(eq(outputs.jobId, jobId), inArray(outputs.name, [GEO_DEPTH_IMAGE, GEO_DEPTH_WORLD])));
  const image = rows.find(row => row.name === GEO_DEPTH_IMAGE)?.sha256, world = rows.find(row => row.name === GEO_DEPTH_WORLD)?.sha256;
  return image && world ? { image, world } : undefined;
}

/** Höjdbildens bild och världsfil i ett jobb (innehållsnycklarna), för sänkorna och lutningsstrecken när grundkartan läggs in. */
export async function geoHeightOutputs(db: Database, jobId: string): Promise<{ image: string; world: string } | undefined> {
  const rows = await db.select({ name: outputs.name, sha256: outputs.contentSha256 }).from(outputs)
    .where(and(eq(outputs.jobId, jobId), inArray(outputs.name, [GEO_HEIGHT_IMAGE, GEO_HEIGHT_WORLD])));
  const image = rows.find(row => row.name === GEO_HEIGHT_IMAGE)?.sha256, world = rows.find(row => row.name === GEO_HEIGHT_WORLD)?.sha256;
  return image && world ? { image, world } : undefined;
}

/** Bergbildens bild och världsfil i ett jobb (innehållsnycklarna), för berg i dagen med förvalet när grundkartan läggs in. */
export async function geoRockOutputs(db: Database, jobId: string): Promise<{ image: string; world: string } | undefined> {
  const rows = await db.select({ name: outputs.name, sha256: outputs.contentSha256 }).from(outputs)
    .where(and(eq(outputs.jobId, jobId), inArray(outputs.name, [GEO_ROCK_IMAGE, GEO_ROCK_WORLD])));
  const image = rows.find(row => row.name === GEO_ROCK_IMAGE)?.sha256, world = rows.find(row => row.name === GEO_ROCK_WORLD)?.sha256;
  return image && world ? { image, world } : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geo-arbetarens sida (nyckeln prövas av anropet; jobbet måste vara arbetarens och pågå).

const digest = (value: string) => createHash("sha256").update(value).digest();
/**
 * Geo-arbetarens nyckel: driftens `OTID_GEO_WORKER_TOKEN` (minst 32 tecken; arbetarens namn ur anropet) eller nyckeln till en
 * geo-server som O-Tid startat (K5b; serverns namn). Ger arbetarens namn eller inget.
 */
export async function authenticateGeoWorker(db: Database, authorization: string | null, name: string | null,
  environment: Record<string, string | undefined> = process.env, now = new Date()): Promise<string | undefined> {
  const given = authorization?.match(/^Bearer (\S{32,512})$/)?.[1];
  if (!given) return undefined;
  const expected = environment.OTID_GEO_WORKER_TOKEN?.trim();
  if (expected && expected.length >= 32 && timingSafeEqual(digest(expected), digest(given))) return name && /^[A-Za-z0-9_.:-]{1,80}$/.test(name) ? name : undefined;
  return geoServerForToken(db, given, now);
}

export interface ClaimedGeoJob {
  readonly jobId: string; readonly kind: "PULLAUTIN" | "DWG"; readonly attempt: number;
  /** Motor som ska köra laserjobbet (`otidgeo` eller `pullautin`); utelämnat för DWG. */
  readonly engine?: GeoJobEngine | undefined;
  readonly tiles: readonly { readonly index: number; readonly id: string; readonly epsg: number | null }[];
  readonly settings: Readonly<Record<string, number>>;
  /** Grundkartan G1: laserdatan klipps till rutan (SWEREF 99 TM) före körningen. */
  readonly clip: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number } | null;
  /** En etapps ruta att räkna på: klipprutan (som etappen äger) med marginal mot grannetapperna. */
  readonly reach?: ClaimedGeoJob["clip"] | undefined;
  readonly cliffs: { readonly minDrop: number; readonly impassableDrop: number; readonly impassableLength?: number | undefined; readonly tags?: boolean | undefined; readonly rawTicks?: boolean | undefined } | null;
  /** G8: Lantmäteriets vektorprodukter att läsa (hämtas med `/laser/x<index>`). */
  readonly extras: readonly { readonly index: number; readonly kind: "LAND_COVER" | "BUILDINGS" | "PARCELS" }[];
  readonly moisture: { readonly channelHa: number; readonly wetMeters: number; readonly moistMeters: number } | null;
  readonly vegetation: { readonly minAreaM2: number } | null;
  /** Jobbet är en etapp i en delad körning: bilderna lämnas som PNG, så att sammanläggningen kan läsa dem. */
  readonly stage?: boolean | undefined;
  /** PLAN.md M6: laserfilerna packas i en zip till förrådet (`/raw-laser`) innan Karttapullautin körs. */
  readonly rawLaser?: boolean | undefined;
  /** Etapperna som jobbet lägger ihop (ägaren 2026-11-14), med filernas namn; annars inget. */
  readonly merge?: { readonly stages: readonly { readonly jobId: string; readonly clip: NonNullable<ClaimedGeoJob["clip"]>; readonly outputs: readonly string[] }[] } | undefined;
}

/**
 * Jobb som inte fått livstecken på tio minuter: tillbaka i kön, eller misslyckade efter sista försöket. Körs när en arbetare
 * frågar efter jobb och i geo-serverns varv (översynen C1: dör arbetaren frågar ingen, och då står jobbet annars kvar).
 */
export async function releaseStaleGeoJobs(db: DbExecutor, now: Date): Promise<void> {
  const stale = new Date(now.getTime() - STALE_MS);
  const failed = await db.update(jobs).set({ status: "FAILED", finishedAt: now, result: { fault: "SERVER" },
    error: "Geo-servern avbröt jobbet två gånger utan att svara, troligen för att minnet inte räckte för området. Dela området i etapper och kör igen." })
    .where(and(eq(jobs.status, "RUNNING"), lt(jobs.heartbeatAt, stale), sql`${jobs.attempts} >= ${MAX_ATTEMPTS}`)).returning({ id: jobs.id });
  await dropOutputs(db, failed.map(row => row.id));
  await db.update(jobs).set({ status: "QUEUED", worker: null }).where(and(eq(jobs.status, "RUNNING"), lt(jobs.heartbeatAt, stale)));
}

/**
 * Nästa jobb i kön till arbetaren. ADR-0219 tillägg 2026-12-01 (tävlingsspärren): under en tävling lämnas inget jobb ut
 * (inte heller etapper eller en sammanläggning); jobb som redan körs får köra klart och kön går vidare när fönstret är slut.
 */
export async function claimGeoJob(db: Database, worker: string, now = new Date(), environment: Record<string, string | undefined> = process.env)
  : Promise<ClaimedGeoJob | undefined> {
  await releaseStaleGeoJobs(db, now);
  if (await geoRaceBlock(db, now, environment)) return undefined;
  const result = await db.execute<{ id: string; kind: "PULLAUTIN" | "DWG"; request: { engine?: unknown; tiles?: { id: string; epsg: number | null }[]; settings?: Record<string, number>;
    clip?: ClaimedGeoJob["clip"]; reach?: ClaimedGeoJob["clip"]; extras?: { kind: "LAND_COVER" | "BUILDINGS" | "PARCELS" }[]; cliffs?: ClaimedGeoJob["cliffs"]; moisture?: ClaimedGeoJob["moisture"]; vegetation?: ClaimedGeoJob["vegetation"]; rawLaser?: boolean }; attempts: number }>(sql`
    update map_project_geo_job set status = 'RUNNING', started_at = ${now}, heartbeat_at = ${now}, attempts = attempts + 1, worker = ${worker},
      progress = null
    where id = (select id from map_project_geo_job where status = 'QUEUED' order by created_at, id for update skip locked limit 1)
    returning id, kind, request, attempts`);
  const row = result.rows[0];
  if (!row) return undefined;
  await noteGeoServerJob(db, worker, now);
  // Filer från ett tidigare försök tas bort, så att resultatet bara kommer från ett försök (indata står kvar).
  await db.delete(outputs).where(and(eq(outputs.jobId, row.id), sql`${outputs.name} not like 'indata.%'`));
  const merge = geoMergeOf(row);
  return { ...(merge ? { merge: { stages: await claimedStages(db, merge) } } : {}), ...((row.request as { split?: unknown }).split ? { stage: true } : {}),
    ...(row.request.rawLaser === true && !merge && row.kind === "PULLAUTIN" ? { rawLaser: true } : {}),
    ...(row.kind === "PULLAUTIN" ? { engine: engineOf(row.request.engine) ?? "pullautin" } : {}),
    jobId: row.id, kind: row.kind, attempt: row.attempts, settings: row.request.settings ?? {}, clip: row.request.clip ?? null,
    ...(row.request.reach ? { reach: row.request.reach } : {}), extras: (row.request.extras ?? []).map((extra, index) => ({ index, kind: extra.kind })), cliffs: row.request.cliffs ?? null, moisture: row.request.moisture ?? null,
    vegetation: row.request.vegetation ?? null, tiles: (row.request.tiles ?? []).map((tile, index) => ({ index, id: tile.id, epsg: tile.epsg ?? null })) };
}

async function runningJob(db: DbExecutor, jobId: string, worker: string) {
  if (!UUID_PATTERN.test(jobId)) return undefined;
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.worker, worker)));
  return job;
}

/** Livstecken med förloppet; svaret säger om jobbet fortfarande ska köras (det kan ha avbrutits). */
export async function heartbeatGeoJob(db: Database, jobId: string, worker: string, progress: unknown, now = new Date())
  : Promise<"running" | "stop"> {
  const parsed = geoWorkerProgressSchema.safeParse(progress);
  const updated = await db.update(jobs).set({ heartbeatAt: now, ...(parsed.success ? { progress: parsed.data } : {}) })
    .where(and(eq(jobs.id, jobId), eq(jobs.worker, worker), eq(jobs.status, "RUNNING"))).returning({ id: jobs.id });
  return updated.length ? "running" : "stop";
}

/** Laserfilen för jobbets ruta, hämtad med jobbkontots uppgifter (de lämnar aldrig servern). */
export async function openGeoJobLaser(db: Database, jobId: string, worker: string, index: number, runtime: LaserRuntime, extra = false)
  : Promise<LantmaterietFailure | { status: "ok"; response: Response }> {
  const job = await runningJob(db, jobId, worker);
  if (!job || job.status !== "RUNNING") return { status: "not-found" };
  const request = job.request as { tiles?: { href: string }[]; extras?: { href: string }[] };
  const tile = (extra ? request.extras : request.tiles)?.[index];
  if (!tile) return { status: "not-found" };
  if (!job.accountId) return { status: "not-found" };
  const secret = await openMapSourceCredential(db, job.accountId, runtime.environment);
  if (!secret) return missingMapSourceCredential(db, job.accountId, runtime.environment, "laserhämtning i geo-jobb");
  return fetchLaserFile(secret, tile.href, runtime);
}

export async function storeGeoOutput(db: Database, input: { jobId: string; worker: string; name: string; mediaType: string; file: MapContentInput },
  now = new Date()): Promise<{ status: "stored" } | { status: "not-found" } | { status: "invalid-request" } | { status: "quota" } | { status: "too-large" }> {
  if (!GEO_OUTPUT_NAME.test(input.name) || !MEDIA_TYPES.has(input.mediaType)) return { status: "invalid-request" };
  if (contentLength(input.file) > GEO_OUTPUT_MAX_BYTES) return { status: "too-large" };
  return db.transaction(async tx => {
    const job = await runningJob(tx, input.jobId, input.worker);
    if (!job || job.status !== "RUNNING" || !job.accountId) return { status: "not-found" } as const;
    // PLAN.md steg M4: Karttapullautins resultat är återskapbart (receptet är körningen); indata och DWG är det inte.
    const recipe = job.kind === "PULLAUTIN" && !input.name.startsWith("indata.") ? laserRecipe(job, input.name, now) : undefined;
    const stored = await storeMapContent(tx, input.file, job.accountId, now, mapStorageQuota(), { recipe });
    if (stored.status === "quota") return { status: "quota" } as const;
    await tx.insert(outputs).values({ jobId: job.id, name: input.name, contentSha256: stored.sha256, mediaType: input.mediaType,
      byteSize: contentLength(input.file), createdAt: now })
      .onConflictDoUpdate({ target: [outputs.jobId, outputs.name], set: { contentSha256: stored.sha256, mediaType: input.mediaType,
        byteSize: contentLength(input.file), createdAt: now } });
    return { status: "stored", accountId: recipe ? job.accountId : null } as const;
  }).then(async result => {
    if (result.status !== "stored") return result;
    await afterRegenerableStored(db, result.accountId, now);
    return { status: "stored" } as const;
  });
}

/** Världsfilens sex tal (A, D, B, E, C, F). */
export function parseWorld(text: string): { a: number; b: number; c: number; d: number; e: number; f: number } | undefined {
  const numbers = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(Number);
  if (numbers.length < 6 || numbers.slice(0, 6).some(value => !Number.isFinite(value))) return undefined;
  const [a, d, b, e, c, f] = numbers as [number, number, number, number, number, number];
  return Math.abs(a * e - b * d) > 1e-18 ? { a, b, c, d, e, f } : undefined;
}

/** Ett underlag av en bild och dess världsfil bland jobbets filer (i rutornas koordinatsystem), eller inget. */
async function layerFrom(tx: DbExecutor, job: typeof jobs.$inferSelect, files: (typeof outputs.$inferSelect)[], imageName: string, worldName: string,
  name: string, opacity: number, requestId: string, now: Date): Promise<string | null> {
  const image = imageNamed(files, imageName), world = files.find(file => file.name === worldName);
  if (!job.accountId || !image || !world || image.byteSize > MAP_PROJECT_LAYER_MAX_BYTES) return null;
  const [head, worldBytes] = await Promise.all([readMapContent(tx, image.contentSha256), readMapContent(tx, world.contentSha256)]);
  const start = head ? contentHead(new Uint8Array(head)) : undefined;
  const dimensions = start ? imageDimensions(start) ?? webpDimensions(start) : undefined;
  const transform = worldBytes ? parseWorld(worldBytes.toString("utf8")) : undefined;
  if (!dimensions || !transform || dimensions.width > 30_000 || dimensions.height > 30_000) return null;
  const request = job.request as { tiles?: { epsg?: number | null }[] };
  const [{ value: sort } = { value: 0 }] = await tx.select({ value: sql<number>`count(*)::int` }).from(schema.mapProjectLayers)
    .where(eq(schema.mapProjectLayers.projectId, job.projectId));
  const id = randomUUID();
  await tx.insert(schema.mapProjectLayers).values({ id, projectId: job.projectId, name, contentSha256: image.contentSha256, mediaType: dimensions.mediaType,
    width: dimensions.width, height: dimensions.height, // Laserrutornas 5845 (SWEREF 99 TM + RH 2000) är 3006 i planet; underlaget sparas med det kartan känner.
    crs: request.tiles?.[0]?.epsg === 5845 ? 3006 : request.tiles?.[0]?.epsg ?? 3006, transform, opacity, sort, createdBy: job.accountId,
    createdAt: now, requestId }).onConflictDoNothing();
  return id;
}

/**
 * Jobbet är klart eller misslyckades. När det är klart blir bilden (med världsfilen) ett underlag i projektet, i rutornas
 * koordinatsystem (Lantmäteriets laser är SWEREF 99 TM om inget annat anges).
 */
export async function finishGeoJob(db: Database, jobId: string, worker: string, body: unknown, now = new Date())
  : Promise<{ status: "ok"; layerId: string | null } | { status: "not-found" } | { status: "invalid-request" }> {
  const parsed = geoWorkerFinishSchema.safeParse(body);
  if (!parsed.success) return { status: "invalid-request" };
  return db.transaction(async tx => {
    const job = await runningJob(tx, jobId, worker);
    if (!job || job.status !== "RUNNING") return { status: "not-found" } as const;
    if (parsed.data.status === "FAILED") {
      await tx.update(jobs).set({ status: "FAILED", finishedAt: now, error: parsed.data.error, progress: null, result: faultOf(parsed.data.error) })
        .where(eq(jobs.id, job.id));
      await dropOutputs(tx, [job.id]);
      await noteGeoServerJob(tx, worker, now);
      return { status: "ok", layerId: null, accountId: null } as const;
    }
    const files = await tx.select().from(outputs).where(eq(outputs.jobId, job.id));
    // En sammanläggning av etapper: rutorna (och koordinatsystemet) är etappernas.
    const merge = geoMergeOf(job);
    if (merge) job.request = { ...job.request, tiles: [...merge.tiles] };
    const request = job.request as { name?: string; tiles?: { epsg?: number | null }[] };
    const name = (request.name ?? "Karttapullautin").slice(0, 80);
    const layerId = await layerFrom(tx, job, files, GEO_MAP_IMAGE, GEO_MAP_WORLD, name, 0.6, job.id, now);
    const moistureLayerId = await layerFrom(tx, job, files, GEO_MOISTURE_IMAGE, GEO_MOISTURE_WORLD, `${name.slice(0, 66)} – fuktighet`, 0.7, randomUUID(), now);
    const shadeLayerId = await layerFrom(tx, job, files, GEO_SHADE_IMAGE, GEO_SHADE_WORLD, `${name.slice(0, 60)} – terrängskuggning`, 0.5, randomUUID(), now);
    const depthLayerId = await layerFrom(tx, job, files, GEO_DEPTH_IMAGE, GEO_DEPTH_WORLD, `${name.slice(0, 66)} – fuktdjup`, 0.5, randomUUID(), now);
    const greenLayerId = await layerFrom(tx, job, files, GEO_GREEN_IMAGE, GEO_GREEN_WORLD, `${name.slice(0, 60)} – vegetationsklasser`, 0.4, randomUUID(), now);
    const reliefLayerId = await layerFrom(tx, job, files, GEO_RELIEF_IMAGE, GEO_RELIEF_WORLD, `${name.slice(0, 66)} – relief`, 0.5, randomUUID(), now);
    const rockLayerId = await layerFrom(tx, job, files, GEO_ROCK_IMAGE, GEO_ROCK_WORLD, `${name.slice(0, 70)} – berg`, 0.3, randomUUID(), now);
    await noteGeoServerJob(tx, worker, now);
    await tx.update(jobs).set({ status: "DONE", finishedAt: now, progress: null, error: null,
      result: { layerId, moistureLayerId, shadeLayerId, depthLayerId, reliefLayerId, greenLayerId, rockLayerId, ...(parsed.data.summary ? { summary: parsed.data.summary } : {}) } }).where(eq(jobs.id, job.id));
    // Sista etappen i en delad körning köar sammanläggningen; en klar sammanläggning tar bort etapperna.
    if (merge) await completeStageMerge(tx, job, merge);
    else await queueStageMerge(tx, job, now, job.accountId);
    // PLAN.md steg M4: en körning som återskapar en annan tar över dess underlag och ersätter den (inte en etapp).
    const replaced = (job.request as { split?: unknown }).split ? undefined : await adoptRegeneratedJob(tx, job.id);
    return { status: "ok", layerId: replaced?.layerId ?? layerId, accountId: job.accountId } as const;
  }).then(async result => {
    if (result.status !== "ok") return result;
    await afterRegenerableStored(db, result.accountId, now, true);
    return { status: "ok", layerId: result.layerId } as const;
  });
}

/**
 * Geo-serverns läge som användaren ser det. Med den automatiska starten (K5b) gäller läget som `web` senast skrev i
 * `geo_server_state` (gäller även instanser som `web-public` utan Hetzner-nyckel). Saknas både registrerad serverstatus och
 * `OTID_GEO_WORKER_TOKEN` är geo-arbetaren inte inställd; annars visar nyss hörda jobb om en fristående arbetare är igång.
 */
export async function geoServerView(db: DbExecutor, environment: Record<string, string | undefined> = process.env, now = new Date()): Promise<GeoServerView> {
  if (geoServerSettings(environment)) return geoServerStateView(db);
  const stored = await storedGeoServerStateView(db);
  if (stored) return stored;
  if (!environment.OTID_GEO_WORKER_TOKEN?.trim()) return { state: "NOT_CONFIGURED", detail: null };
  const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(jobs)
    .where(and(eq(jobs.status, "RUNNING"), gte(jobs.heartbeatAt, new Date(now.getTime() - 3 * 60_000))));
  return { state: (row?.value ?? 0) > 0 ? "READY" : "OFF", detail: null };
}
