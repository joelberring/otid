import { runGeneralizeJob, runNormCheck, type GeneralizeJobRequest } from "./map-project-job-generalize";
import { decodeRgbaPng, runLabels, type LabelsRequest } from "./map-project-job-labels";
import { runBaseMap, type BaseMapJobRequest } from "./map-project-job-base-map";
import { runLaserArea, runLaserOutput, type LaserOutputRequest } from "./map-project-job-laser";
import { runMapPdf, type MapPdfRequest } from "./map-project-job-pdf";
import { runPhotoCellsJob, type PhotoCellsJobRequest } from "./map-project-job-photo";
import type { FontFiles } from "@o-tid/print-pdf";
import type { Box } from "./map-project-job-run";
import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import { consumeAccountRequestAllowance } from "./account-throttle";
import { mapForDocument, type CourseSettingDocument } from "@o-tid/course-setting";
import { readMapFile } from "@o-tid/map-file";
import type { RouteChoiceSettings } from "@o-tid/route-choice";
import { measureCourseLevels } from "./course-level";
import { autoPictureIsCurrent, autoPictureStamp, renderAutoPicture, storeAutoPicture } from "./map-project-auto-picture";
import { renderCourse, type CourseRenderRequest } from "./course-render";
import { readMapContent, rowContent } from "./map-content";
import { ensureMapProjectAwake } from "./map-project-sleep";
import {
  loadProjectMap, runCheck, runCompare, runObjects, runOverview, runPropose, runRender, underlayToMap, type CreateMapJobCanvas, type ProposalOperation,
  type RenderUnderlay, type RenderUnderlaySource
} from "./map-project-job-run";

/**
 * ADR-0219 (K2): kartjobbskön. Webben lägger ett jobb åt AI-kopplingen och väntar högst några sekunder på svaret;
 * utskriftsarbetaren (låg prioritet, barnprocess per jobb) tar jobben ett i taget och skriver resultatet. Resultaten är
 * tillfälliga (rensas efter en timme). `pg_notify('otid_map_job')` väcker arbetaren direkt.
 */
export const MAP_JOB_KINDS = ["OVERVIEW", "RENDER", "COMPARE", "OBJECTS", "CHECK", "PROPOSE", "COURSE_RENDER", "COURSE_LEVEL", "GENERALIZE", "LASER_AREA", "LASER_OUTPUT", "BASE_MAP", "MAP_PDF", "PHOTO_CELLS", "THUMBNAIL"] as const;
export type MapJobKind = typeof MAP_JOB_KINDS[number];
export const MAP_JOB_CHANNEL = "otid_map_job";
/** Högst så många jobb per konto och minut, och samtidigt. */
const JOBS_PER_MINUTE = 30;
const CONCURRENT_PER_ACCOUNT = 2;
const RESULT_RETENTION_MS = 60 * 60_000;
const STALE_MS = 2 * 60_000;
const MAX_ATTEMPTS = 2;

export type MapJobOutcome =
  | { status: "done"; result: unknown; image: Uint8Array | null }
  | { status: "failed"; error: string }
  | { status: "timeout" }
  | { status: "throttled" };

/**
 * Ägaren 2026-11-08: ett jobb som redan finns för samma tävling, slag och indata (`request.hash`) och inte misslyckats, så att
 * en lång mätning som inte hann klart kan hämtas med ett nytt anrop i stället för att räknas om.
 */
export async function reusableRaceJob(db: Database, input: { accountId: string; raceId: string; kind: MapJobKind; hash: string }): Promise<string | undefined> {
  const [row] = await db.select({ id: schema.mapProjectJobs.id }).from(schema.mapProjectJobs)
    .where(and(eq(schema.mapProjectJobs.raceId, input.raceId), eq(schema.mapProjectJobs.kind, input.kind), eq(schema.mapProjectJobs.accountId, input.accountId),
      inArray(schema.mapProjectJobs.status, ["QUEUED", "RUNNING", "DONE"]), sql`${schema.mapProjectJobs.request}->>'hash' = ${input.hash}`))
    .orderBy(sql`${schema.mapProjectJobs.createdAt} desc`).limit(1);
  return row?.id;
}

/** Samma för ett kartprojekt (apply_base_map: sammansättningen tar längre tid än ett anrop väntar). Ger också jobbets läge. */
export async function reusableProjectJob(db: Database, input: { accountId: string; projectId: string; kind: MapJobKind; hash: string }): Promise<string | undefined> {
  const [row] = await db.select({ id: schema.mapProjectJobs.id }).from(schema.mapProjectJobs)
    .where(and(eq(schema.mapProjectJobs.projectId, input.projectId), eq(schema.mapProjectJobs.kind, input.kind), eq(schema.mapProjectJobs.accountId, input.accountId),
      inArray(schema.mapProjectJobs.status, ["QUEUED", "RUNNING", "DONE"]), sql`${schema.mapProjectJobs.request}->>'hash' = ${input.hash}`))
    .orderBy(sql`${schema.mapProjectJobs.createdAt} desc`).limit(1);
  return row?.id;
}

/** Väntar på ett jobb som redan finns (utan att ta bort det när tiden gått ut). */
export async function waitForMapJob(db: Database, id: string, options: { timeoutMs?: number; pollMs?: number } = {}): Promise<MapJobOutcome> {
  const deadline = Date.now() + (options.timeoutMs ?? 25_000);
  for (;;) {
    const [row] = await db.select({ status: schema.mapProjectJobs.status, result: schema.mapProjectJobs.result, image: schema.mapProjectJobs.image,
      error: schema.mapProjectJobs.error }).from(schema.mapProjectJobs).where(eq(schema.mapProjectJobs.id, id));
    if (row?.status === "DONE") return { status: "done", result: row.result, image: row.image ? new Uint8Array(row.image) : null };
    if (row?.status === "FAILED" || !row) return { status: "failed", error: row?.error ?? "Jobbet försvann" };
    if (Date.now() >= deadline) return { status: "timeout" };
    await new Promise(resolve => setTimeout(resolve, options.pollMs ?? 150));
  }
}

/** Lägger jobbet och väntar på svaret (pollar raden). Ett jobb som fortfarande väntar i kön när tiden gått ut tas bort. */
/** Ett jobb gäller ett kartprojekt (`projectId`) eller, för COURSE_RENDER, en tävlings banläggning (`raceId`, migration 0101). */
export async function runMapJobAndWait(db: Database, input: { accountId: string; kind: MapJobKind; request: Record<string, unknown> }
  & ({ projectId: string; raceId?: undefined } | { raceId: string; projectId?: undefined }),
  options: { timeoutMs?: number; pollMs?: number; now?: () => Date } = {}): Promise<MapJobOutcome> {
  const clock = options.now ?? (() => new Date());
  const id = await queueMapJob(db, input, clock());
  if (!id) return { status: "throttled" };
  const deadline = Date.now() + (options.timeoutMs ?? 25_000);
  const pollMs = options.pollMs ?? 150;
  for (;;) {
    const [row] = await db.select({ status: schema.mapProjectJobs.status, result: schema.mapProjectJobs.result, image: schema.mapProjectJobs.image,
      error: schema.mapProjectJobs.error }).from(schema.mapProjectJobs).where(eq(schema.mapProjectJobs.id, id));
    if (row?.status === "DONE") return { status: "done", result: row.result, image: row.image ? new Uint8Array(row.image) : null };
    if (row?.status === "FAILED" || !row) return { status: "failed", error: row?.error ?? "Jobbet försvann" };
    if (Date.now() >= deadline) {
      await db.update(schema.mapProjectJobs).set({ status: "FAILED", finishedAt: clock(), error: "Tog för lång tid" })
        .where(and(eq(schema.mapProjectJobs.id, id), eq(schema.mapProjectJobs.status, "QUEUED")));
      return { status: "timeout" };
    }
    await new Promise(resolve => setTimeout(resolve, pollMs));
  }
}

/** Lägger jobbet i kön (med kontots gränser per minut och samtidigt) och väcker arbetaren. Ger jobbets id, eller inget när gränsen är nådd. */
export async function queueMapJob(db: Database, input: { accountId: string; kind: MapJobKind; request: Record<string, unknown> }
  & ({ projectId: string; raceId?: undefined } | { raceId: string; projectId?: undefined }), now = new Date()): Promise<string | undefined> {
  const id = randomUUID();
  const queued = await db.transaction(async tx => {
    if (!await consumeAccountRequestAllowance(tx, { scope: "MCP_JOB_ACCOUNT", key: input.accountId, limit: JOBS_PER_MINUTE, windowMs: 60_000 }, now)) return false;
    const [{ running } = { running: 0 }] = await tx.select({ running: sql<number>`count(*)::int` }).from(schema.mapProjectJobs)
      .where(and(eq(schema.mapProjectJobs.accountId, input.accountId), inArray(schema.mapProjectJobs.status, ["QUEUED", "RUNNING"]),
        gt(schema.mapProjectJobs.createdAt, new Date(now.getTime() - STALE_MS)), sql`${schema.mapProjectJobs.kind} <> 'THUMBNAIL'`));
    if (running >= CONCURRENT_PER_ACCOUNT) return false;
    // ADR-0233: utskriftsarbetaren (rollen otid_print) kan inte väcka ett sovande projekt; det görs här, när jobbet läggs.
    if (input.projectId) await ensureMapProjectAwake(tx, input.projectId, now);
    await tx.insert(schema.mapProjectJobs).values({ id, projectId: input.projectId ?? null, raceId: input.raceId ?? null, accountId: input.accountId, kind: input.kind, request: input.request,
      status: "QUEUED", createdAt: now });
    await tx.execute(sql`select pg_notify(${MAP_JOB_CHANNEL}, '')`);
    return true;
  });
  return queued ? id : undefined;
}

/**
 * Väntar på ett jobb utan att läsa resultatet (grundkartans är stort och läses bit för bit med `mapJobResultPart`). Ett jobb
 * som inte hunnit klart står kvar i kön eller fortsätter.
 */
export async function waitForMapJobState(db: Database, id: string, options: { timeoutMs?: number; pollMs?: number } = {})
  : Promise<{ status: "done" } | { status: "failed"; error: string } | { status: "timeout" }> {
  const deadline = Date.now() + (options.timeoutMs ?? 25_000);
  for (;;) {
    const [row] = await db.select({ status: schema.mapProjectJobs.status, error: schema.mapProjectJobs.error }).from(schema.mapProjectJobs).where(eq(schema.mapProjectJobs.id, id));
    if (row?.status === "DONE") return { status: "done" };
    if (row?.status === "FAILED" || !row) return { status: "failed", error: row?.error ?? "Jobbet försvann" };
    if (Date.now() >= deadline) return { status: "timeout" };
    await new Promise(resolve => setTimeout(resolve, options.pollMs ?? 150));
  }
}

/** Ett klart jobbs resultat utan listan `parts`, och listans längd. */
export async function mapJobResultHead(db: Database, id: string): Promise<{ head: Record<string, unknown>; parts: number } | undefined> {
  const row = (await db.execute<{ head: Record<string, unknown> | null; parts: number | null }>(sql`select result - 'parts' as head,
    case when jsonb_typeof(result->'parts') = 'array' then jsonb_array_length(result->'parts') else 0 end as parts
    from map_project_job where id = ${id} and status = 'DONE'`)).rows[0];
  return row?.head ? { head: row.head, parts: row.parts ?? 0 } : undefined;
}
/** En del ur resultatets lista `parts`. */
export async function mapJobResultPart(db: Database, id: string, index: number): Promise<unknown> {
  return (await db.execute<{ part: unknown }>(sql`select result->'parts'->${index}::int as part from map_project_job where id = ${id} and status = 'DONE'`)).rows[0]?.part ?? undefined;
}

export interface ClaimedMapJob { id: string; projectId: string | null; raceId: string | null; kind: string; request: Record<string, unknown>; attempts: number }

/**
 * Arbetaren tar nästa jobb (äldst först; kartprojektens automatiska bilder sist, så att den som väntar på ett svar går före). Grundkartans stora underlag (OpenStreetMap, hyggen) följer inte med hit, så att
 * utskriftsarbetarens huvudprocess (litet minne) slipper dem; barnprocessen läser dem själv i `runMapJob`. Jobb vars arbetare dött läggs tillbaka (eller misslyckas efter två försök).
 */
export async function claimMapJob(db: Database, worker: string, now = new Date()): Promise<ClaimedMapJob | undefined> {
  const stale = new Date(now.getTime() - STALE_MS);
  await db.update(schema.mapProjectJobs).set({ status: "FAILED", finishedAt: now, error: "Jobbet avbröts (arbetaren startades om)" })
    .where(and(eq(schema.mapProjectJobs.status, "RUNNING"), lt(schema.mapProjectJobs.heartbeatAt, stale), sql`${schema.mapProjectJobs.attempts} >= ${MAX_ATTEMPTS}`));
  await db.update(schema.mapProjectJobs).set({ status: "QUEUED", worker: null })
    .where(and(eq(schema.mapProjectJobs.status, "RUNNING"), lt(schema.mapProjectJobs.heartbeatAt, stale)));
  const result = await db.execute<{ id: string; project_id: string | null; race_id: string | null; kind: string; request: Record<string, unknown>; attempts: number }>(sql`
    update map_project_job set status = 'RUNNING', started_at = ${now}, heartbeat_at = ${now}, attempts = attempts + 1, worker = ${worker}
    where id = (select id from map_project_job where status = 'QUEUED' order by kind = 'THUMBNAIL', created_at, id for update skip locked limit 1)
    returning id, project_id, race_id, kind, case when kind = 'BASE_MAP' then request - 'osm' - 'cuts' else request end as request, attempts`);
  const row = result.rows[0];
  return row ? { id: row.id, projectId: row.project_id, raceId: row.race_id, kind: row.kind, request: row.request, attempts: row.attempts } : undefined;
}

async function finish(db: Database, id: string, worker: string, values: { status: MapJobFinished; result?: unknown; image?: Uint8Array | null; error?: string },
  now: Date): Promise<boolean> {
  const updated = await db.update(schema.mapProjectJobs).set({ status: values.status, finishedAt: now, result: values.result ?? null,
    image: values.image ? Buffer.from(values.image) : null, error: values.error?.slice(0, 2000) ?? null })
    .where(and(eq(schema.mapProjectJobs.id, id), eq(schema.mapProjectJobs.status, "RUNNING"), eq(schema.mapProjectJobs.worker, worker)))
    .returning({ id: schema.mapProjectJobs.id });
  return updated.length > 0;
}
type MapJobFinished = "DONE" | "FAILED";

export const failMapJob = (db: Database, id: string, worker: string, error: string, now = new Date()) =>
  finish(db, id, worker, { status: "FAILED", error }, now);

/** Färdiga jobb äldre än en timme tas bort (resultaten kan göras om). */
export async function cleanupMapJobs(db: Database, now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - RESULT_RETENTION_MS);
  const deleted = await db.delete(schema.mapProjectJobs).where(or(lt(schema.mapProjectJobs.finishedAt, before),
    and(eq(schema.mapProjectJobs.status, "QUEUED"), lt(schema.mapProjectJobs.createdAt, before)))).returning({ id: schema.mapProjectJobs.id });
  return deleted.length;
}

/** Underlagens bilder (innehållsnyckeln) med pixlarna → kartans mm; en bild som inte går att läsa eller ett okänt system hoppas över. */
async function loadUnderlays(db: Database, loaded: { base: { georeference?: Parameters<typeof underlayToMap>[1] | null | undefined } },
  sources: readonly RenderUnderlaySource[], loadImage: ((bytes: Uint8Array) => Promise<unknown>) | undefined, within?: Box) {
  const underlays: RenderUnderlay[] = [], used: string[] = [];
  for (const source of sources) {
    if (!loadImage || !loaded.base.georeference) break;
    let toMap: RenderUnderlay["toMap"];
    try { toMap = underlayToMap(source, loaded.base.georeference); } catch { continue; }
    // Bara bilder som når in i området (`within`), så att inte alla ortofoton läses.
    if (within) {
      const xs = [0, source.width].flatMap(c => [0, source.height].map(r => toMap.a * c + toMap.b * r + toMap.c));
      const ys = [0, source.width].flatMap(c => [0, source.height].map(r => toMap.d * c + toMap.e * r + toMap.f));
      if (Math.max(...xs) < within.minX || Math.min(...xs) > within.maxX || Math.max(...ys) < within.minY || Math.min(...ys) > within.maxY) continue;
    }
    const content = await readMapContent(db, source.sha256);
    if (!content) continue;
    try {
      underlays.push({ image: await loadImage(new Uint8Array(content)), toMap });
      used.push(source.name);
    } catch { /* En bild som inte går att läsa eller ett okänt koordinatsystem hoppas över. */ }
  }
  return { underlays, used };
}

/** Barnprocessen: läser grundfilen och projektets objekt, gör jobbet och skriver resultatet. */
export async function runMapJob(db: Database, job: ClaimedMapJob, deps: { worker: string; createCanvas: CreateMapJobCanvas; fonts?: () => FontFiles;
  /** Underlagens bilder (JPEG, PNG, WebP) för render_view (ägaren 2026-11-17); utan den ritas inga underlag. */
  loadImage?: ((bytes: Uint8Array) => Promise<unknown>) | undefined }, now = new Date())
  : Promise<"DONE" | "FAILED"> {
  if (job.kind === "COURSE_RENDER" || job.kind === "COURSE_LEVEL") return runCourseRenderJob(db, job, deps, now);
  if (!job.projectId) { await failMapJob(db, job.id, deps.worker, "Jobbet saknar kartprojekt"); return "FAILED"; }
  const [project] = await db.select({ baseSha256: schema.mapProjects.baseSha256, baseFormat: schema.mapProjects.baseFormat, area: schema.mapProjects.area,
    seq: schema.mapProjects.seq, archivedAt: schema.mapProjects.archivedAt,
    colors: schema.mapProjects.colors, symbolColors: schema.mapProjects.symbolColors, textSymbols: schema.mapProjects.textSymbols, normSymbols: schema.mapProjects.normSymbols })
    .from(schema.mapProjects).where(eq(schema.mapProjects.id, job.projectId));
  if (!project) { await failMapJob(db, job.id, deps.worker, "Projektet finns inte"); return "FAILED"; }
  // ADR-0233: ett sovande projekt väcks inte här (arbetarens roll får bara läsa). Den automatiska bilden hoppar över det; andra
  // jobb väckte projektet när de lades och kan bara mötas av ett sovande projekt om det sövts under tiden.
  if (project.archivedAt) {
    if (job.kind === "THUMBNAIL") { await finish(db, job.id, deps.worker, { status: "DONE", result: { asleep: true } }, now); return "DONE"; }
    await failMapJob(db, job.id, deps.worker, "Kartan ligger i arkivet; öppna kartprojektet och försök igen");
    return "FAILED";
  }
  // ADR-0230 tillägg 2026-11-30: bilden är redan ritad för kartans läge (två listor lade jobbet): inget att göra.
  const stamp = autoPictureStamp(project);
  if (job.kind === "THUMBNAIL" && await autoPictureIsCurrent(db, job.projectId, stamp)) {
    await finish(db, job.id, deps.worker, { status: "DONE", result: { current: true } }, now);
    return "DONE";
  }
  const bytes = await readMapContent(db, project.baseSha256);
  if (!bytes) { await failMapJob(db, job.id, deps.worker, "Grundfilen saknas"); return "FAILED"; }
  const rows = await db.select({ objectKey: schema.mapProjectObjects.objectKey, ref: schema.mapProjectObjects.ref, state: schema.mapProjectObjects.state,
    lastEditId: schema.mapProjectObjects.lastEditId }).from(schema.mapProjectObjects).where(eq(schema.mapProjectObjects.projectId, job.projectId));
  const [after] = await db.select({ archivedAt: schema.mapProjects.archivedAt }).from(schema.mapProjects).where(eq(schema.mapProjects.id, job.projectId));
  if (after?.archivedAt) { await failMapJob(db, job.id, deps.worker, "Kartan lades i arkivet medan jobbet lästes; försök igen"); return "FAILED"; }
  const loaded = loadProjectMap(new Uint8Array(bytes), project.baseFormat === "OCD" ? "grund.ocd" : "grund.omap", project.baseSha256, rows, {
    colors: project.colors, symbolColors: project.symbolColors, textSymbols: project.textSymbols, normSymbols: project.normSymbols
  });
  const request = job.request;
  const area = project.area ?? null;
  let output: { result: unknown; image?: Uint8Array | null } | { error: string };
  switch (job.kind as MapJobKind) {
    case "OVERVIEW": output = { result: runOverview(loaded, area) }; break;
    // ADR-0230 tillägg 2026-11-30: kartprojektets automatiska bild sparas direkt (jobbets resultat rensas efter en timme).
    case "THUMBNAIL": {
      const rendered = renderAutoPicture(loaded, deps.createCanvas);
      await storeAutoPicture(db, job.projectId, stamp, rendered, now);
      output = { result: { stored: rendered !== null } };
      break;
    }
    case "RENDER": {
      // Klassrastret för att lära av en karta (map-project-job-labels.ts) är en bild utan canvas.
      if (request.labels) { const labels = runLabels(loaded, request.labels as LabelsRequest); output = "error" in labels ? labels : { result: labels.meta, image: labels.png }; break; }
      const { underlays, used } = await loadUnderlays(db, loaded, (request.underlays ?? []) as RenderUnderlaySource[], deps.loadImage);
      const rendered = runRender(loaded, request, area, deps.createCanvas, underlays);
      output = { result: { ...rendered.meta, ...(used.length ? { underlays: used } : {}) }, image: rendered.png }; break;
    }
    case "COMPARE": { const rendered = runCompare(loaded, request, area, deps.createCanvas); output = { result: rendered.meta, image: rendered.png }; break; }
    case "OBJECTS": output = { result: runObjects(loaded, request) }; break;
    // K6 del 2: den grundläggande kontrollen och normkontrollen (samma regler som editorn).
    case "CHECK": output = { result: { ...runCheck(loaded, request), norm: runNormCheck(loaded, request.area as Box | undefined) } }; break;
    case "GENERALIZE": output = { result: runGeneralizeJob(loaded, request as GeneralizeJobRequest, now) }; break;
    case "PROPOSE": {
      const proposed = runPropose(loaded, (request.operations ?? []) as ProposalOperation[], now, typeof request.maxSideM === "number" ? request.maxSideM : undefined);
      output = proposed.status === "ok" ? { result: { edits: proposed.edits } } : { result: { errors: proposed.errors } };
      break;
    }
    // Ägaren 2026-11-13: AI-kopplingens laserkörningar. Rutorna för en ny körning och en resultatfil i kartans mm. Webben har
    // prövat behörigheten och skickar med etappens polygon och filens innehållsnyckel, så att utskriftsarbetarens roll
    // (otid_print) inte behöver läsa delområdena eller geo-jobben.
    case "LASER_AREA": output = { result: runLaserArea(loaded, area, (request.stage ?? null) as Parameters<typeof runLaserArea>[2]) }; break;
    case "LASER_OUTPUT": {
      const file = request.file as { name: string; sha256: string; laser: boolean };
      const content = await readMapContent(db, file.sha256);
      output = { result: content ? runLaserOutput(loaded, { name: file.name, text: content.toString("utf8"), laser: file.laser }, request as LaserOutputRequest)
        : { problem: "Filens innehåll saknas." } };
      break;
    }
    // Ägaren 2026-11-13: AI-kopplingen lägger in grundkartan (apply_base_map). Filerna läses en och en ur lagret.
    case "BASE_MAP": {
      const [full] = await db.select({ request: schema.mapProjectJobs.request }).from(schema.mapProjectJobs).where(eq(schema.mapProjectJobs.id, job.id));
      const base = (full?.request ?? request) as unknown as BaseMapJobRequest;
      const texts = new Map<string, string>();
      for (const sha256 of new Set([...base.files.map(file => file.sha256), ...(base.knolls ? [base.knolls.sha256] : []), ...(base.cliffs ? [base.cliffs.sha256] : []),
        ...(base.depth ? [base.depth.world] : []), ...(base.rock ? [base.rock.world] : []), ...(base.height ? [base.height.world] : [])])) {
        const content = await readMapContent(db, sha256);
        if (content) texts.set(sha256, content.toString("utf8"));
      }
      // Fuktdjupets bild (lutningen, för de lugnade kurvorna); går den inte att läsa lämnas kurvorna som de är.
      const depthBytes = base.depth ? await readMapContent(db, base.depth.image) : undefined;
      const rockBytes = base.rock ? await readMapContent(db, base.rock.image) : undefined;
      // Höjdbilden (sänkorna och lutningsstrecken); går den inte att läsa sätts strecken efter lagrens namn som förut.
      const heightBytes = base.height ? await readMapContent(db, base.height.image) : undefined;
      output = { result: runBaseMap(loaded, area, base, texts, now, depthBytes ? decodeRgbaPng(depthBytes) : undefined, rockBytes ? decodeRgbaPng(rockBytes) : undefined,
        heightBytes ? decodeRgbaPng(heightBytes) : undefined) };
      break;
    }
    // Ägaren 2026-11-15: hela kartan som PDF (knappen i kartläget); PDF:en ligger i jobbets bild-kolumn.
    case "MAP_PDF": {
      if (!deps.fonts) { output = { error: "Arbetaren saknar typsnitt" }; break; }
      const pdf = await runMapPdf(loaded, request as MapPdfRequest, deps.fonts(), now);
      output = "error" in pdf ? pdf : { result: pdf.result, image: pdf.pdf };
      break;
    }
    // Ägaren 2026-11-23: Fyll ytor ur flygbilden (classify_cells); ortofotona och IR-bilderna läses som underlagen ovan.
    case "PHOTO_CELLS": {
      if (!deps.loadImage) { output = { error: "Arbetaren kan inte läsa bilder" }; break; }
      const within = request.area as Box;
      const rgb = await loadUnderlays(db, loaded, (request.rgb ?? []) as RenderUnderlaySource[], deps.loadImage, within);
      const ir = await loadUnderlays(db, loaded, (request.ir ?? []) as RenderUnderlaySource[], deps.loadImage, within);
      output = runPhotoCellsJob(loaded, request as unknown as PhotoCellsJobRequest, { createCanvas: deps.createCanvas, rgb: rgb.underlays, ir: ir.underlays }, now);
      break;
    }
    default: output = { error: `Okänt jobb ${job.kind}` };
  }
  if ("error" in output) { await failMapJob(db, job.id, deps.worker, output.error); return "FAILED"; }
  await finish(db, job.id, deps.worker, { status: "DONE", result: output.result, image: output.image ?? null }, now);
  return "DONE";
}

export async function heartbeatMapJob(db: Database, id: string, worker: string, now = new Date()): Promise<void> {
  await db.update(schema.mapProjectJobs).set({ heartbeatAt: now })
    .where(and(eq(schema.mapProjectJobs.id, id), eq(schema.mapProjectJobs.status, "RUNNING"), eq(schema.mapProjectJobs.worker, worker)));
}

/** Barnprocessen hämtar jobbet som huvudprocessen tagit (bara om det fortfarande är arbetarens). */
export async function loadClaimedMapJob(db: Database, id: string, worker: string): Promise<ClaimedMapJob | undefined> {
  const [job] = await db.select().from(schema.mapProjectJobs).where(and(eq(schema.mapProjectJobs.id, id), eq(schema.mapProjectJobs.worker, worker),
    eq(schema.mapProjectJobs.status, "RUNNING")));
  return job ? { id: job.id, projectId: job.projectId, raceId: job.raceId, kind: job.kind, request: job.request, attempts: job.attempts } : undefined;
}

/**
 * Ägaren 2026-11-08: en bild av en bana (AI-banläggningsassistenten). Dokumentet följer med jobbet (som utskriftsjobben);
 * tävlingens kartfil läses här. Utan kartfil ritas bara banan.
 */
async function runCourseRenderJob(db: Database, job: ClaimedMapJob, deps: { worker: string; createCanvas: CreateMapJobCanvas }, now: Date)
  : Promise<"DONE" | "FAILED"> {
  if (!job.raceId) { await failMapJob(db, job.id, deps.worker, "Jobbet saknar tävling"); return "FAILED"; }
  const request = job.request as { document?: unknown; course?: unknown; widthPx?: unknown; grid?: unknown; area?: unknown };
  const [source] = await db.select({ inline: schema.raceMapSources.file, contentSha256: schema.raceMapSources.contentSha256, fileName: schema.raceMapSources.fileName })
    .from(schema.raceMapSources).where(eq(schema.raceMapSources.raceId, job.raceId));
  const file = source ? await rowContent(db, source) : undefined;
  try {
    if (job.kind === "COURSE_LEVEL") {
      if (!file || !source) { await failMapJob(db, job.id, deps.worker, "Tävlingen har ingen kartfil; nivån kan inte mätas"); return "FAILED"; }
      // ADR-0223 del 3: kartan vriden som banläggningen visar den.
      const map = mapForDocument(readMapFile(new Uint8Array(file), source.fileName), request.document as CourseSettingDocument);
      const result = measureCourseLevels(map, request.document as CourseSettingDocument, (job.request.settings ?? { version: 1 }) as RouteChoiceSettings,
        typeof request.course === "string" ? request.course : undefined);
      await finish(db, job.id, deps.worker, { status: "DONE", result: { courses: result }, image: null }, now);
      return "DONE";
    }
    const rendered = renderCourse(file && source ? { bytes: new Uint8Array(file), fileName: source.fileName } : null,
      request.document as CourseSettingDocument, { course: typeof request.course === "string" ? request.course : "", widthPx: typeof request.widthPx === "number" ? request.widthPx : undefined,
        grid: request.grid !== false, area: request.area as CourseRenderRequest["area"] }, deps.createCanvas);
    await finish(db, job.id, deps.worker, { status: "DONE", result: rendered.meta, image: rendered.png }, now);
    return "DONE";
  } catch (error) {
    await failMapJob(db, job.id, deps.worker, error instanceof Error ? error.message : String(error));
    return "FAILED";
  }
}
