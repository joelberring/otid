import { sql } from "drizzle-orm";
import type { Database } from "@o-tid/database";
import type { ArchiveStore } from "./map-archive-store";
import { readMapContent } from "./map-content";
import { packArchive, sha256Of, unpackArchive } from "./map-project-archive-format";
import { registerArchiveBlob } from "./map-project-archive-settings";
import { uploadToArchive } from "./map-project-history-archive";
import type { DbExecutor } from "./snapshot";

/**
 * ADR-0233 beslut 2 (ägaren 2026-12-06, punkt 4): vilande projekt i förrådet. Ett projekt som ingen använt på
 * `OTID_MAP_PROJECT_SLEEP_DAYS` dygn söver: alla rader i `map_project_object` (alla kolumner, exakt: seq, version,
 * lastEditId, ref, state, tider med mikrosekunder) packas i en fil i förrådet, raderna tas bort och projektet får
 * `archived_at`, `archive_sha256`, `archive_bytes`, `archive_objects` (och `archive_changes` för listan).
 *
 * Allt som behöver objekten går genom `ensureMapProjectAwake` (synken, ändringarna, förslagen, utskrift och export,
 * banläggningens ögonblicksbild, AI-kopplingens kartjobb, huvudkällans ursprung). Den låser projektets rad, hämtar filen,
 * prövar sha256 och längd, lägger tillbaka raderna exakt och nollställer fälten i anroparens transaktion. Två samtidiga
 * väckningar ordnas av radlåset: den andra ser att projektet redan är vaket. Bakgrundsjobb som bara går igenom projekt
 * (den automatiska bilden, listorna) väcker aldrig utan hoppar över sovande projekt.
 */
const PAGE_ROWS = 2000;
const PROJECTS_PER_ROUND = 5;

/** Villkoren för att få söva (förutom tiden): ingen körning eller kartjobb i gång, ingen som synkat inom gränsen. */
const idle = (cutoff: Date) => sql`p.archived_at is null
  and coalesce(p.last_used_at, p.last_opened_at, p.created_at) < ${cutoff}
  and not exists (select 1 from map_project_geo_job j where j.project_id = p.id and j.status in ('QUEUED', 'RUNNING'))
  and not exists (select 1 from map_project_job j where j.project_id = p.id and j.status in ('QUEUED', 'RUNNING'))
  and not exists (select 1 from map_project_member m where m.project_id = p.id and m.last_seen_at >= ${cutoff})`;

/** Projekt som kan sövas nu (med objekt), äldst använda först. */
export async function sleepCandidates(db: DbExecutor, cutoff: Date, limit = PROJECTS_PER_ROUND): Promise<{ id: string; objects: number }[]> {
  const rows = (await db.execute<{ id: string; objects: string }>(sql`select p.id, (select count(*) from map_project_object o where o.project_id = p.id)::text as objects
    from map_project p where ${idle(cutoff)} and exists (select 1 from map_project_object o where o.project_id = p.id)
    order by coalesce(p.last_used_at, p.last_opened_at, p.created_at) limit ${limit}`)).rows;
  return rows.map(row => ({ id: row.id, objects: Number(row.objects) }));
}

/** Objektens sidor (keyset på objektets nyckel), som PostgreSQL skriver dem. */
async function* objectPages(tx: DbExecutor, projectId: string): AsyncGenerator<string> {
  let after = "";
  for (;;) {
    const [row] = (await tx.execute<{ page: string | null; last: string | null }>(sql`select jsonb_agg(to_jsonb(o) order by o.object_key)::text as page,
      max(o.object_key) as last from (select * from map_project_object where project_id = ${projectId}::uuid and object_key > ${after}
      order by object_key limit ${PAGE_ROWS}) o`)).rows;
    if (!row?.page || row.last === null) return;
    yield row.page;
    after = row.last;
  }
}

const CHANGED = sql`not (object_key like 'n:%' and state->>'kind' = 'DELETED') and state->>'kind' <> 'UNCHANGED'`;

export type SleepOutcome = { status: "slept"; objects: number; bytes: number } | { status: "skipped"; reason: string };

/**
 * Söver ett projekt. Läser objekten under ett delat lås på projektets rad (ingen ändring kan göras under tiden), packar,
 * laddar upp och läser tillbaka utanför transaktionen, och tar sedan i en transaktion projektets rad (hoppar över om någon
 * annan håller den), prövar att projektet fortfarande är vilande och oförändrat (samma seq och antal), registrerar filen,
 * tar bort raderna och sätter fälten. Förrådet nere ger `StoreUnavailable` och ingenting ändras.
 */
export async function sleepMapProject(db: Database, store: ArchiveStore, projectId: string, cutoff: Date, now: Date): Promise<SleepOutcome> {
  const packed = await db.transaction(async tx => {
    const [project] = (await tx.execute<{ seq: string }>(sql`select p.seq::text as seq from map_project p where p.id = ${projectId}::uuid and ${idle(cutoff)}
      for share of p skip locked`)).rows;
    if (!project) return undefined;
    const [counts] = (await tx.execute<{ n: string; changed: string }>(sql`select count(*)::text as n, (count(*) filter (where ${CHANGED}))::text as changed
      from map_project_object where project_id = ${projectId}::uuid`)).rows;
    const objects = Number(counts?.n ?? 0);
    if (objects === 0) return undefined;
    const seq = Number(project.seq);
    const bytes = await packArchive({ formatVersion: 1, kind: "OBJECTS", projectId, rows: objects, seq }, objectPages(tx, projectId));
    return { bytes, seq, objects, changed: Number(counts?.changed ?? 0) };
  });
  if (!packed) return { status: "skipped", reason: "i bruk" };
  const check = unpackArchive(packed.bytes);
  const pageRows = check.pages.reduce((sum, page) => sum + (JSON.parse(page) as unknown[]).length, 0);
  if (check.header.rows !== packed.objects || pageRows !== packed.objects) throw new Error("Arkivet för projektet går inte att läsa tillbaka");
  const blob = await uploadToArchive(db, store, packed.bytes, now);
  return db.transaction(async tx => {
    const [project] = (await tx.execute<{ seq: string }>(sql`select p.seq::text as seq from map_project p where p.id = ${projectId}::uuid and ${idle(cutoff)}
      for update of p skip locked`)).rows;
    if (!project || Number(project.seq) !== packed.seq) return { status: "skipped", reason: "ändrat under tiden" } as const;
    if (!await registerArchiveBlob(tx, blob, now)) return { status: "skipped", reason: "reservationen gick ut" } as const;
    const removed = await tx.execute(sql`delete from map_project_object where project_id = ${projectId}::uuid`);
    if ((removed.rowCount ?? 0) !== packed.objects) throw new Error("Projektets objekt ändrades medan det söv; inget söves");
    await tx.execute(sql`update map_project set archived_at = ${now}, archive_sha256 = ${blob.sha256}, archive_bytes = ${blob.byteLength},
      archive_objects = ${packed.objects}, archive_changes = ${packed.changed} where id = ${projectId}::uuid`);
    return { status: "slept", objects: packed.objects, bytes: blob.byteLength } as const;
  });
}

/**
 * Väcker projektet om det sover (anroparens transaktion, se överst). Ger sant när det väcktes här. Ett vaket projekt kostar
 * en fråga och ett delat lås på raden till transaktionens slut, så att det inte kan sövas medan anroparen läser objekten.
 */
export async function ensureMapProjectAwake(tx: DbExecutor, projectId: string, now = new Date()): Promise<boolean> {
  const [peek] = (await tx.execute<{ archived: boolean }>(sql`select archived_at is not null as archived from map_project where id = ${projectId}::uuid`)).rows;
  if (!peek) return false;
  if (!peek.archived) {
    const [shared] = (await tx.execute<{ archived: boolean }>(sql`select archived_at is not null as archived from map_project
      where id = ${projectId}::uuid for share`)).rows;
    if (!shared?.archived) return false;
  }
  return wakeLocked(tx, projectId, now);
}

async function wakeLocked(tx: DbExecutor, projectId: string, now: Date): Promise<boolean> {
  const [project] = (await tx.execute<{ sha: string | null; bytes: string | null; objects: number | null }>(sql`select archive_sha256 as sha,
    archive_bytes::text as bytes, archive_objects as objects from map_project where id = ${projectId}::uuid for update`)).rows;
  if (!project?.sha) return false;
  const [present] = (await tx.execute(sql`select 1 from map_project_object where project_id = ${projectId}::uuid limit 1`)).rows;
  if (present) throw new Error("Kartprojektet har objekt fast det sover; ingenting läggs tillbaka");
  const bytes = await readMapContent(tx, project.sha);
  if (!bytes || bytes.byteLength !== Number(project.bytes) || sha256Of(bytes) !== project.sha) {
    throw new Error("Kartprojektets arkiv i förrådet saknas eller stämmer inte med sin kontrollsumma");
  }
  const { header, pages } = unpackArchive(bytes);
  if (header.kind !== "OBJECTS" || header.projectId !== projectId || header.rows !== project.objects) throw new Error("Kartprojektets arkiv hör inte till projektet");
  let inserted = 0;
  for (const page of pages) {
    const result = await tx.execute(sql`insert into map_project_object select * from jsonb_populate_recordset(null::map_project_object, ${page}::jsonb)`);
    inserted += result.rowCount ?? 0;
  }
  if (inserted !== header.rows) throw new Error("Kartprojektets arkiv gav fel antal objekt");
  await tx.execute(sql`update map_project set archived_at = null, archive_sha256 = null, archive_bytes = null, archive_objects = null,
    archive_changes = null, last_used_at = ${now} where id = ${projectId}::uuid`);
  console.info(`Kartprojektet väcktes ur förrådet: ${inserted} objekt`);
  return true;
}
