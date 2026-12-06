import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { schema, type Database } from "@o-tid/database";
import { drawMap } from "@o-tid/map-file";
import { raceDayNow } from "./map-archive";
import { objectsBox, type CreateMapJobCanvas, type LoadedProjectMap } from "./map-project-job-run";
import type { DbExecutor } from "./snapshot";

/**
 * ADR-0230 tillägg 2026-11-30: kartprojektets automatiska bild. När ett kartprojekt saknar egen bild (`picture`) visas en liten
 * bild av kartan med projektets ändringar, ritad av utskriftsarbetaren (kartjobbet THUMBNAIL, barnprocess med lägsta prioritet,
 * tidsgräns och minnestak) och sparad i `map_project_auto_picture` (migration 0152). Den egna bilden går alltid före.
 *
 * När ritas den: när kontots kartlista hämtas (Kartor, Hem) läggs ett jobb för varje projekt i listan som saknar egen bild och
 * vars automatiska bild saknas eller är äldre än kartans läge (`stamp`) och minst `REDRAW_AFTER_MS` gammal – alltså inte vid
 * varje sparning. Kartjobben går före bildjobben i kön (`claimMapJob`), högst `MAX_QUEUED` bildjobb väntar samtidigt, ett jobb
 * som misslyckats försöks inte igen förrän kön rensats (en timme), och på ett tävlingsdygn (ADR-0178) ritas inga om och högst
 * `MAX_QUEUED_RACE_DAY` saknade väntar samtidigt (ett jobb är som en AI-bild: någon sekund i en barnprocess med lägsta prioritet).
 *
 * Vem ser den: samma regel som projektets egen bild (`pictures.ts`), med ett tillägg: den automatiska bilden är ett kartutsnitt
 * och delas med alla bara när projektet är publicerat i Kartbanken med förhandsbild och utan nedladdningsspärr; annars bara
 * projektets medlemmar (och klubbens administratörer) och superadmin, privat.
 */
export const AUTO_PICTURE_WIDTH = 640;
export const AUTO_PICTURE_HEIGHT = 480;
/** En ny bild ritas tidigast så här länge efter den förra, hur mycket kartan än ändras under tiden. */
export const REDRAW_AFTER_MS = 10 * 60_000;
/** Högst så många bildjobb i kön samtidigt (alla konton); på ett tävlingsdygn färre, och bara bilder som saknas. */
export const MAX_QUEUED = 40;
export const MAX_QUEUED_RACE_DAY = 2;
/** WebP får vara högst så stor (samma tak som de egna bilderna, `picture_image_check`). */
const MAX_BYTES = 307_200;
export const THUMBNAIL_JOB = "THUMBNAIL";

/** Kartans läge: grundfilen och projektets löpnummer (ökar för varje ändring). */
export const autoPictureStamp = (project: { baseSha256: string; seq: number }) => `${project.baseSha256.slice(0, 32)}:${project.seq}`;

/**
 * Lägger bildjobb för de projekt i listan som behöver en ny automatisk bild (se ovan). Ger hur många som lades. Anropas efter
 * att listan lästs; den som får listan väntar bara på två korta frågor.
 */
export async function queueMapProjectAutoPictures(db: Database, accountId: string, projectIds: readonly string[], now = new Date()): Promise<number> {
  if (projectIds.length === 0) return 0;
  return db.transaction(async tx => {
    // En i taget: två listor som hämtas samtidigt lägger inte samma jobb två gånger.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('otid_map_project_auto_picture'))`);
    const raceDay = await raceDayNow(tx, now);
    const [{ queued } = { queued: 0 }] = (await tx.execute<{ queued: number }>(sql`select count(*)::int as queued from map_project_job
      where kind = ${THUMBNAIL_JOB} and status in ('QUEUED', 'RUNNING')`)).rows;
    const room = (raceDay ? MAX_QUEUED_RACE_DAY : MAX_QUEUED) - queued;
    if (room <= 0) return 0;
    const before = new Date(now.getTime() - REDRAW_AFTER_MS);
    const rows = (await tx.execute<{ id: string }>(sql`select p.id from map_project p
      left join map_project_auto_picture a on a.map_project_id = p.id
      where p.id in (${sql.join([...new Set(projectIds)].map(id => sql`${id}::uuid`), sql`, `)})
        and not exists (select 1 from picture c where c.map_project_id = p.id)
        and p.archived_at is null
        and (a.map_project_id is null or (${!raceDay} and a.stamp <> (left(p.base_sha256, 32) || ':' || p.seq::text) and a.created_at < ${before}))
        and not exists (select 1 from map_project_job j where j.project_id = p.id and j.kind = ${THUMBNAIL_JOB}
          and j.status in ('QUEUED', 'RUNNING', 'FAILED'))
      order by a.map_project_id is not null, p.created_at desc
      limit ${room}`)).rows;
    if (rows.length === 0) return 0;
    await tx.insert(schema.mapProjectJobs).values(rows.map(row => ({ id: randomUUID(), projectId: row.id, raceId: null, accountId,
      kind: THUMBNAIL_JOB, request: {}, status: "QUEUED" as const, createdAt: now })));
    await tx.execute(sql`select pg_notify('otid_map_job', '')`);
    return rows.length;
  });
}

/**
 * Bilden: kartans objekt beskurna till 4:3 kring mitten (som bildrutan i listorna), 640 × 480 på vit botten, WebP när canvasen
 * kan (annars PNG). En karta utan objekt ger ingen bild.
 */
export function renderAutoPicture(loaded: LoadedProjectMap, createCanvas: CreateMapJobCanvas)
  : { image: Uint8Array; mediaType: "image/webp" | "image/png"; width: number; height: number } | null {
  if (loaded.objects.length === 0) return null;
  const box = objectsBox(loaded.objects);
  if (!box) return null;
  const ratio = AUTO_PICTURE_WIDTH / AUTO_PICTURE_HEIGHT;
  let width = Math.max(4, box.maxX - box.minX), height = Math.max(3, box.maxY - box.minY);
  if (width / height > ratio) width = height * ratio; else height = width / ratio;
  const centre = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  const canvas = createCanvas(AUTO_PICTURE_WIDTH, AUTO_PICTURE_HEIGHT);
  const ctx = canvas.context;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, AUTO_PICTURE_WIDTH, AUTO_PICTURE_HEIGHT);
  drawMap(ctx, { ...loaded.base, objects: [...loaded.objects] }, { pxPerMm: AUTO_PICTURE_WIDTH / width,
    origin: { x: centre.x - width / 2, y: centre.y + height / 2 }, cull: true, background: true });
  for (const quality of [80, 60, 40]) {
    const webp = canvas.webp?.(quality);
    if (!webp) break;
    if (webp.byteLength <= MAX_BYTES) return { image: webp, mediaType: "image/webp", width: AUTO_PICTURE_WIDTH, height: AUTO_PICTURE_HEIGHT };
  }
  const png = canvas.png();
  return png.byteLength <= MAX_BYTES ? { image: png, mediaType: "image/png", width: AUTO_PICTURE_WIDTH, height: AUTO_PICTURE_HEIGHT } : null;
}

/** Är bilden redan ritad för kartans läge? Då behöver jobbet inte läsa kartan. */
export async function autoPictureIsCurrent(db: DbExecutor, projectId: string, stamp: string): Promise<boolean> {
  const [row] = await db.select({ stamp: schema.mapProjectAutoPictures.stamp }).from(schema.mapProjectAutoPictures)
    .where(eq(schema.mapProjectAutoPictures.mapProjectId, projectId));
  return row?.stamp === stamp;
}

/** Sparar bilden (eller att kartan är tom) för kartans läge; ersätter den förra. */
export async function storeAutoPicture(db: DbExecutor, projectId: string, stamp: string,
  rendered: ReturnType<typeof renderAutoPicture>, now: Date): Promise<void> {
  const values = { stamp, image: rendered ? Buffer.from(rendered.image) : null, mediaType: rendered?.mediaType ?? null,
    width: rendered?.width ?? null, height: rendered?.height ?? null,
    sha256: rendered ? createHash("sha256").update(rendered.image).digest("hex") : null, createdAt: now };
  await db.insert(schema.mapProjectAutoPictures).values({ mapProjectId: projectId, ...values })
    .onConflictDoUpdate({ target: schema.mapProjectAutoPictures.mapProjectId, set: values });
}

/** De automatiska bilderna (innehållsnyckeln) för projekten som har en; tomma kartor och projekt utan bild saknas. */
export async function autoPictureShas(tx: DbExecutor, projectIds: readonly string[]): Promise<Map<string, string>> {
  if (projectIds.length === 0) return new Map();
  const rows = await tx.select({ id: schema.mapProjectAutoPictures.mapProjectId, sha256: schema.mapProjectAutoPictures.sha256 })
    .from(schema.mapProjectAutoPictures)
    .where(and(inArray(schema.mapProjectAutoPictures.mapProjectId, [...projectIds]), sql`${schema.mapProjectAutoPictures.image} is not null`));
  return new Map(rows.flatMap(row => row.sha256 ? [[row.id, row.sha256] as const] : []));
}
