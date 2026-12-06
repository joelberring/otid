import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database } from "@o-tid/database";
import type { ArchiveStore } from "./map-archive-store";
import { readMapContent } from "./map-content";
import { packArchive, unpackArchive, type ArchiveKind } from "./map-project-archive-format";
import { registerArchiveBlob, uploadArchiveBlob } from "./map-project-archive-settings";
import type { DbExecutor } from "./snapshot";

/**
 * ADR-0233 beslut 1 (ägaren 2026-12-06, punkt 3): historiken och avgjorda förslag till förrådet. `state` i ändringsloggen
 * (`map_project_edit`) för rader äldre än `OTID_MAP_PROJECT_HISTORY_HOURS`, och i förslagens ändringar
 * (`map_project_proposal_edit`) när förslaget avgjordes (godkänt, avvisat, återkallat) före samma gräns, packas per projekt i
 * bitar (`map-project-archive-format.ts`) och laddas upp till förrådet. Först när biten lästs tillbaka och stämmer sätts
 * `state` till null och raden pekar på biten, i samma transaktion som biten registreras. Den smala raden står kvar, så att
 * synkens idempotens (editId + APPLIED), statistiken och vem som ritade vad fungerar som förut. Öppna förslag rörs inte.
 *
 * Ett avbrott före transaktionen lämnar bara ett släppt objekt i förrådet (reservationen), som städningen tar bort efter
 * fristen; ett avbrott i transaktionen rullar tillbaka allt. Svarar inte förrådet ändras ingenting och varvet slutar.
 */
const CHUNK_ROWS = 5000;
/** En bit håller högst så mycket `state` (okomprimerat), så att den ryms i minnet när den packas och läses. */
const CHUNK_STATE_BYTES = 32 * 1024 * 1024;
const PROJECTS_PER_ROUND = 50;
const DECIDED = sql`('ACCEPTED', 'REJECTED', 'WITHDRAWN')`;

export interface HistoryRoundResult {
  chunks: number; rows: number; stateBytes: number; uploadedBytes: number; failed: number; errors: string[]; storeDown: boolean;
}

interface Candidate { key: string; size: number }
interface Page { page: string; count: number; seqFrom: number | null; seqTo: number | null; fromAt: Date; toAt: Date; stateBytes: number }

/** Vad som skulle flyttas nu (läget `log`): rader och ungefär hur mycket `state` de håller. */
export async function pendingHistory(db: DbExecutor, cutoff: Date): Promise<{ rows: number; stateBytes: number }> {
  const [row] = (await db.execute<{ rows: string; bytes: string }>(sql`select
      ((select count(*) from map_project_edit where state is not null and received_at < ${cutoff})
        + (select count(*) from map_project_proposal_edit e join map_project_proposal p on p.id = e.proposal_id
          where e.state is not null and p.status in ${DECIDED} and p.decided_at < ${cutoff}))::text as rows,
      ((select coalesce(sum(pg_column_size(state)), 0) from map_project_edit where state is not null and received_at < ${cutoff})
        + (select coalesce(sum(pg_column_size(e.state)), 0) from map_project_proposal_edit e join map_project_proposal p on p.id = e.proposal_id
          where e.state is not null and p.status in ${DECIDED} and p.decided_at < ${cutoff}))::text as bytes`)).rows;
  return { rows: Number(row?.rows ?? 0), stateBytes: Number(row?.bytes ?? 0) };
}

const takeWithin = (rows: readonly Candidate[]) => {
  const kept: string[] = [];
  let bytes = 0;
  for (const row of rows) {
    if (kept.length > 0 && bytes + row.size > CHUNK_STATE_BYTES) break;
    kept.push(row.key); bytes += row.size;
  }
  return kept;
};

/** Nästa omgång rader i projektet (nycklar: radens id, eller förslag:position). */
async function nextRows(db: DbExecutor, kind: ArchiveKind, projectId: string, cutoff: Date): Promise<string[]> {
  const rows = kind === "EDIT"
    ? (await db.execute<{ key: string; size: number }>(sql`select id::text as key, pg_column_size(state) as size from map_project_edit
      where project_id = ${projectId}::uuid and state is not null and received_at < ${cutoff} order by received_at, id limit ${CHUNK_ROWS}`)).rows
    : (await db.execute<{ key: string; size: number }>(sql`select e.proposal_id::text || ':' || e.position as key, pg_column_size(e.state) as size
      from map_project_proposal_edit e join map_project_proposal p on p.id = e.proposal_id
      where p.project_id = ${projectId}::uuid and e.state is not null and p.status in ${DECIDED} and p.decided_at < ${cutoff}
      order by p.decided_at, e.proposal_id, e.position limit ${CHUNK_ROWS}`)).rows;
  return takeWithin(rows.map(row => ({ key: row.key, size: Number(row.size) })));
}

/** Urvalet av raderna som SQL: radernas id, eller par av förslag och position. */
function selection(kind: ArchiveKind, keys: readonly string[]) {
  if (kind === "EDIT") return sql`id = any(${sql.param(keys)}::uuid[])`;
  const pairs = keys.map(key => key.split(":"));
  return sql`(proposal_id, position) in (select * from unnest(${sql.param(pairs.map(pair => pair[0]!))}::uuid[], ${sql.param(pairs.map(pair => Number(pair[1])))}::int[]))`;
}

async function pageOf(db: DbExecutor, kind: ArchiveKind, keys: readonly string[]): Promise<Page | undefined> {
  const [row] = kind === "EDIT"
    ? (await db.execute<{ page: string | null; n: string; seq_from: string | null; seq_to: string | null; from_at: Date; to_at: Date; bytes: string }>(sql`
      select jsonb_agg(jsonb_build_object('id', id, 'state', state) order by received_at, id)::text as page, count(*)::text as n,
        min(seq)::text as seq_from, max(seq)::text as seq_to, min(received_at) as from_at, max(received_at) as to_at,
        coalesce(sum(pg_column_size(state)), 0)::text as bytes
      from map_project_edit where ${selection(kind, keys)} and state is not null`)).rows
    : (await db.execute<{ page: string | null; n: string; seq_from: null; seq_to: null; from_at: Date; to_at: Date; bytes: string }>(sql`
      select jsonb_agg(jsonb_build_object('proposalId', e.proposal_id, 'position', e.position, 'state', e.state) order by e.proposal_id, e.position)::text as page,
        count(*)::text as n, null as seq_from, null as seq_to, min(p.decided_at) as from_at, max(p.decided_at) as to_at,
        coalesce(sum(pg_column_size(e.state)), 0)::text as bytes
      from map_project_proposal_edit e join map_project_proposal p on p.id = e.proposal_id
      where ${selection(kind, keys)} and e.state is not null and p.status in ${DECIDED}`)).rows;
  if (!row?.page || Number(row.n) === 0) return undefined;
  return { page: row.page, count: Number(row.n), seqFrom: row.seq_from === null ? null : Number(row.seq_from), seqTo: row.seq_to === null ? null : Number(row.seq_to),
    fromAt: new Date(row.from_at), toAt: new Date(row.to_at), stateBytes: Number(row.bytes) };
}

/** Förrådet svarade inte eller kopian stämde inte: varvet slutar och prövas nästa gång. */
export class StoreUnavailable extends Error {}

/** Uppladdningen med kontrollen; ett fel där blir `StoreUnavailable`. */
export async function uploadToArchive(db: DbExecutor, store: ArchiveStore, bytes: Buffer, now: Date) {
  try {
    return await uploadArchiveBlob(db, store, bytes, now);
  } catch (error) {
    throw new StoreUnavailable(`Förrådet: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Flyttar en bit: packa, ladda upp och kontrollera, sedan i en transaktion registrera biten och nolla `state`. */
async function moveChunk(db: Database, store: ArchiveStore, kind: ArchiveKind, projectId: string, keys: readonly string[], now: Date)
  : Promise<{ rows: number; stateBytes: number; uploadedBytes: number } | undefined> {
  const page = await pageOf(db, kind, keys);
  if (!page) return undefined;
  const bytes = await packArchive({ formatVersion: 1, kind, projectId, rows: page.count }, [page.page]);
  // Biten ska gå att läsa innan något nollas.
  const check = unpackArchive(bytes);
  if (check.header.rows !== page.count || (JSON.parse(check.pages[0]!) as unknown[]).length !== page.count) throw new Error("Biten går inte att läsa tillbaka");
  const blob = await uploadToArchive(db, store, bytes, now);
  await db.transaction(async tx => {
    if (!await registerArchiveBlob(tx, blob, now)) throw new Error("Reservationen i förrådet hann gå ut; biten flyttas nästa varv");
    const chunkId = randomUUID();
    await tx.execute(sql`insert into map_project_history_chunk (id, project_id, kind, content_sha256, row_count, byte_length, state_bytes,
      seq_from, seq_to, from_at, to_at, created_at) values (${chunkId}, ${projectId}::uuid, ${kind}, ${blob.sha256}, ${page.count}, ${blob.byteLength},
      ${page.stateBytes}, ${page.seqFrom}, ${page.seqTo}, ${page.fromAt}, ${page.toAt}, ${now})`);
    const updated = kind === "EDIT"
      ? await tx.execute(sql`update map_project_edit set state = null, state_chunk_id = ${chunkId}::uuid where ${selection(kind, keys)} and state is not null`)
      : await tx.execute(sql`update map_project_proposal_edit e set state = null, state_chunk_id = ${chunkId}::uuid where ${selection(kind, keys)}
        and e.state is not null and exists (select 1 from map_project_proposal p where p.id = e.proposal_id and p.status in ${DECIDED})`);
    // Raderna ändrades under tiden (ska inte kunna hända): ingenting nollas, objektet städas som släppt.
    if ((updated.rowCount ?? 0) !== page.count) throw new Error("Raderna ändrades medan biten packades; den flyttas nästa varv");
  });
  return { rows: page.count, stateBytes: page.stateBytes, uploadedBytes: blob.byteLength };
}

/**
 * Ett varv: högst `rowBudget` rader, en bit i taget. Ett fel i förrådet stoppar varvet (`storeDown`); ett annat fel räknas och
 * varvet går vidare med nästa projekt.
 */
export async function archiveHistoryRound(db: Database, store: ArchiveStore, cutoff: Date, now: Date, rowBudget: number): Promise<HistoryRoundResult> {
  const result: HistoryRoundResult = { chunks: 0, rows: 0, stateBytes: 0, uploadedBytes: 0, failed: 0, errors: [], storeDown: false };
  for (const kind of ["EDIT", "PROPOSAL_EDIT"] as const) {
    const projects = kind === "EDIT"
      ? (await db.execute<{ id: string }>(sql`select distinct project_id as id from map_project_edit where state is not null and received_at < ${cutoff}
        limit ${PROJECTS_PER_ROUND}`)).rows
      : (await db.execute<{ id: string }>(sql`select distinct p.project_id as id from map_project_proposal_edit e join map_project_proposal p on p.id = e.proposal_id
        where e.state is not null and p.status in ${DECIDED} and p.decided_at < ${cutoff} limit ${PROJECTS_PER_ROUND}`)).rows;
    for (const { id } of projects) {
      for (;;) {
        if (result.rows >= rowBudget) return result;
        const keys = await nextRows(db, kind, id, cutoff);
        if (keys.length === 0) break;
        try {
          const moved = await moveChunk(db, store, kind, id, keys, now);
          if (!moved) break;
          result.chunks += 1; result.rows += moved.rows; result.stateBytes += moved.stateBytes; result.uploadedBytes += moved.uploadedBytes;
        } catch (error) {
          result.failed += 1;
          const message = error instanceof Error ? error.message : String(error);
          if (result.errors.length < 5) result.errors.push(message);
          if (error instanceof StoreUnavailable) { result.storeDown = true; return result; }
          break;
        }
      }
    }
  }
  return result;
}

/** Bitar som lästs nyligen (innehållet ändras aldrig: samma sha256 ger samma rader). */
const CACHE_SIZE = 8;
const chunkCache = new Map<string, Map<string, unknown>>();

async function chunkStates(tx: DbExecutor, chunkId: string): Promise<Map<string, unknown>> {
  const [chunk] = (await tx.execute<{ sha: string; kind: ArchiveKind }>(sql`select content_sha256 as sha, kind from map_project_history_chunk
    where id = ${chunkId}::uuid`)).rows;
  if (!chunk) throw new Error("Historikens bit finns inte");
  const cached = chunkCache.get(chunk.sha);
  if (cached) { chunkCache.delete(chunk.sha); chunkCache.set(chunk.sha, cached); return cached; }
  const bytes = await readMapContent(tx, chunk.sha);
  if (!bytes) throw new Error("Historikens bit saknas i förrådet");
  const { header, pages } = unpackArchive(bytes);
  const states = new Map<string, unknown>();
  for (const page of pages) {
    for (const row of JSON.parse(page) as { id?: string; proposalId?: string; position?: number; state: unknown }[]) {
      states.set(header.kind === "EDIT" ? row.id! : `${row.proposalId}:${row.position}`, row.state);
    }
  }
  if (states.size !== header.rows) throw new Error("Historikens bit är ofullständig");
  chunkCache.set(chunk.sha, states);
  while (chunkCache.size > CACHE_SIZE) chunkCache.delete(chunkCache.keys().next().value!);
  return states;
}

/**
 * `state` för rader vars `state` flyttats: `wanted` är par av nyckel (radens id, eller förslag:position) och bitens id. Varje
 * bit läses en gång (ur mellanlagret, annars förrådet). Kastar om något saknas.
 */
export async function archivedStates(tx: DbExecutor, wanted: readonly { key: string; chunkId: string }[]): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  for (const chunkId of new Set(wanted.map(row => row.chunkId))) {
    const states = await chunkStates(tx, chunkId);
    for (const row of wanted) {
      if (row.chunkId !== chunkId) continue;
      if (!states.has(row.key)) throw new Error("Raden saknas i historikens bit");
      out.set(row.key, states.get(row.key));
    }
  }
  return out;
}

/** Ändringsloggens `state` för raderna `ids` (radens id) i projektet, ur databasen eller förrådet. */
export async function readMapProjectEditStates(tx: DbExecutor, projectId: string, ids: readonly string[]): Promise<Map<string, unknown>> {
  if (ids.length === 0) return new Map();
  const rows = (await tx.execute<{ id: string; state: unknown; chunk: string | null }>(sql`select id::text, state, state_chunk_id::text as chunk
    from map_project_edit where project_id = ${projectId}::uuid and id = any(${sql.param([...ids])}::uuid[])`)).rows;
  const out = new Map<string, unknown>();
  for (const row of rows) if (row.state !== null) out.set(row.id, row.state);
  const archived = await archivedStates(tx, rows.flatMap(row => row.state === null && row.chunk ? [{ key: row.id, chunkId: row.chunk }] : []));
  for (const [key, state] of archived) out.set(key, state);
  return out;
}

/** Förslagens ändringar med `state` ifyllt ur förrådet där det flyttats (förslagslistan). */
export async function withProposalEditStates<T extends { proposalId: string; position: number; state: unknown; stateChunkId: string | null }>(
  tx: DbExecutor, rows: readonly T[]): Promise<(T & { state: unknown })[]> {
  const archived = await archivedStates(tx, rows.flatMap(row => row.state === null && row.stateChunkId
    ? [{ key: `${row.proposalId}:${row.position}`, chunkId: row.stateChunkId }] : []));
  return rows.map(row => row.state === null && row.stateChunkId ? { ...row, state: archived.get(`${row.proposalId}:${row.position}`) } : row);
}
