import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDatabase, migrate } from "@o-tid/database";
import { readMapFile, type MapObject } from "@o-tid/map-file";
import type { ObjectState } from "@o-tid/map-revision";
import { memoryArchiveStore, setMapArchiveStore, type ArchiveStore } from "../../src/map-archive-store";
import { setMapStoreMode } from "../../src/map-store";
import { setMapCacheDir } from "../../src/map-cache";
import { removeArchiveOrphans } from "../../src/map-archive";
import { createMapProjectFromUpload } from "../../src/map-projects";
import { syncMapProject } from "../../src/map-project-sync";
import { createMapProjectProposal, decideMapProjectProposal, listMapProjectProposals } from "../../src/map-project-proposals";
import { deleteMapProject } from "../../src/map-project-delete";
import { runMapProjectArchive } from "../../src/map-project-archive-run";
import { readMapProjectEditStates } from "../../src/map-project-history-archive";
import { ensureMapProjectAwake } from "../../src/map-project-sleep";
import { mapProjectArchiveStatus, type MapProjectArchiveSettings } from "../../src/map-project-archive-settings";
import { registerTestAccount } from "./accounts";
import { mapProjectBytes } from "../../src/map-project-bytes";

/**
 * ADR-0233: kartprojektens historik och vilande projekt i förrådet, mot PostgreSQL med ett förråd i minnet. Historiken
 * flyttas och läses tillbaka, avgjorda men inte öppna förslag flyttas, projekt söver och väcks med identiska rader och seq,
 * synken väcker, samtidiga väckningar är säkra, ett avbrott lämnar inget halvt och ett förråd som inte svarar tar inte bort något.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_adr0233_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const NOW = new Date("2026-12-06T12:00:00Z");
const EARLIER = new Date(NOW.getTime() - 2 * 60 * 60_000);
const SETTINGS: MapProjectArchiveSettings = { mode: "on", historyHours: 1, sleepDays: 14 };
const fixture = new Uint8Array(await readFile(new URL("../../../../fixtures/maps/kartfil.omap", import.meta.url)));
const parsed = readMapFile(fixture, "Skogen.omap", { sources: true });
const pointObject = parsed.objects.find(object => object.kind === "point") as Extract<MapObject, { kind: "point" }>;
let cacheDir = "";
let counter = 0;

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
  cacheDir = await mkdtemp(join(tmpdir(), "otid-kartarkiv-"));
}, 60_000);
afterEach(() => { setMapStoreMode(undefined); setMapArchiveStore(undefined); setMapCacheDir(undefined); });
afterAll(async () => {
  await pool.end();
  await rm(cacheDir, { recursive: true, force: true });
  if (!/^otid_adr0233_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

function storeOn<T extends ArchiveStore>(store: T): T {
  setMapArchiveStore(store);
  setMapStoreMode("on");
  setMapCacheDir(cacheDir);
  return store;
}

type Account = Awaited<ReturnType<typeof registerTestAccount>>;

async function project(owner: Account): Promise<string> {
  counter += 1;
  const bytes = new Uint8Array(fixture.length + counter);
  bytes.set(fixture); bytes.fill(10, fixture.length);
  const created = await createMapProjectFromUpload(db, { ...owner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name: `Arkiv ${counter}`,
    fileName: "Skogen.omap" }, file: bytes }, EARLIER);
  if (created.status !== "created") throw new Error(created.status);
  return created.projectId;
}

/** Ett nytt objekt (ADD) med en unik punkt och ett tal som JavaScript inte kan skriva exakt i ett vanligt tal. */
const newObject = (dx: number) => ({ editId: randomUUID(), key: `n:${randomUUID()}`, ref: null, base: null, kind: "ADD",
  state: { kind: "OBJECT", object: { ...pointObject, at: { x: pointObject.at.x + dx + 0.1, y: pointObject.at.y } } } as ObjectState,
  at: EARLIER.toISOString() });

async function sync(owner: Account, projectId: string, edits: unknown[], since = 0, now = EARLIER) {
  const result = await syncMapProject(db, { ...owner.proof, projectId, request: { formatVersion: 1, clientId: "dator-1", since, edits } }, now);
  if (result.status !== "ok") throw new Error(result.status);
  return result.response;
}

const objectsText = async (projectId: string) => (await db.execute<{ row: string }>(sql`select to_jsonb(o)::text as row from map_project_object o
  where project_id = ${projectId}::uuid order by object_key`)).rows.map(row => row.row);
const projectRow = async (projectId: string) => (await db.execute<{ seq: string; archived_at: Date | null; archive_sha256: string | null;
  archive_bytes: string | null; archive_objects: number | null }>(sql`select seq::text, archived_at, archive_sha256, archive_bytes::text, archive_objects
  from map_project where id = ${projectId}::uuid`)).rows[0]!;

/** Projektet orört i 30 dygn (som om ingen öppnat det sedan dess). */
async function makeIdle(projectId: string) {
  const old = new Date(NOW.getTime() - 30 * 24 * 60 * 60_000);
  await db.execute(sql`update map_project set last_used_at = ${old}, last_opened_at = ${old}, created_at = ${old} where id = ${projectId}::uuid`);
  await db.execute(sql`update map_project_member set last_seen_at = ${old} where project_id = ${projectId}::uuid`);
}

describe("ADR-0233: historiken till förrådet", () => {
  it("flyttar state äldre än en timme, behåller den smala raden och läser tillbaka det; synken känner igen gjorda ändringar", async () => {
    const store = storeOn(memoryArchiveStore());
    const owner = await registerTestAccount(db, undefined, EARLIER);
    const projectId = await project(owner);
    const edits = [newObject(1), newObject(2), newObject(3)];
    await sync(owner, projectId, edits);
    const before = (await db.execute<{ id: string; edit_id: string; state: unknown; seq: string; status: string }>(sql`select id, edit_id, state, seq::text, status
      from map_project_edit where project_id = ${projectId}::uuid order by seq`)).rows;
    expect(before).toHaveLength(3);
    // En ny ändring inom timmen flyttas inte.
    const fresh = newObject(4);
    await sync(owner, projectId, [fresh], 0, new Date(NOW.getTime() - 10 * 60_000));

    const result = await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW });
    expect(result).toMatchObject({ rows: 3, chunks: 1, failed: 0, stopped: null });
    const after = (await db.execute<{ id: string; state: unknown; chunk: string | null; seq: string; status: string; edit_id: string }>(sql`select id, state,
      state_chunk_id as chunk, seq::text, status, edit_id from map_project_edit where project_id = ${projectId}::uuid order by seq`)).rows;
    expect(after.slice(0, 3).every(row => row.state === null && row.chunk !== null)).toBe(true);
    expect(after.slice(0, 3).map(row => [row.edit_id, row.seq, row.status])).toEqual(before.map(row => [row.edit_id, row.seq, row.status]));
    expect(after[3]).toMatchObject({ edit_id: fresh.editId, chunk: null });
    expect(after[3]!.state).not.toBeNull();
    // Biten ligger i förrådet och är kartinnehåll i förrådet (inga delar i databasen).
    const [chunk] = (await db.execute<{ sha: string; stored_in: string }>(sql`select c.content_sha256 as sha, m.stored_in from map_project_history_chunk c
      join map_content m on m.sha256 = c.content_sha256 where c.project_id = ${projectId}::uuid`)).rows;
    expect(chunk?.stored_in).toBe("STORE");
    expect(store.objects.has(chunk!.sha)).toBe(true);

    setMapCacheDir(await mkdtemp(join(tmpdir(), "otid-kartarkiv-tom-")));
    const states = await readMapProjectEditStates(db, projectId, before.map(row => row.id));
    expect(before.map(row => states.get(row.id))).toEqual(before.map(row => row.state));
    // Synken med samma ändring igen: redan gjord (idempotensen bygger på den smala raden).
    const replay = await sync(owner, projectId, [edits[0]], 0, NOW);
    expect(replay.results).toEqual([expect.objectContaining({ editId: edits[0]!.editId, status: "DUPLICATE" })]);
    // Ett nytt varv flyttar inget mer av samma rader, och statusen räknar biten.
    expect((await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW }))?.rows).toBe(0);
    expect((await mapProjectArchiveStatus(db)).chunkRows).toBeGreaterThanOrEqual(3);
  });

  it("flyttar avgjorda förslag men inte öppna, och förslagslistan visar samma state", async () => {
    const store = storeOn(memoryArchiveStore());
    const owner = await registerTestAccount(db, undefined, EARLIER);
    const projectId = await project(owner);
    const propose = async () => {
      const created = await createMapProjectProposal(db, { ...owner.proof, projectId, request: { formatVersion: 1, requestId: randomUUID(),
        edits: [newObject(5), newObject(6)] } }, EARLIER);
      if (created.status !== "created") throw new Error(created.status);
      return created.proposal.proposalId;
    };
    const rejected = await propose(), withdrawn = await propose(), accepted = await propose(), open = await propose();
    for (const [proposalId, action] of [[rejected, "REJECT"], [withdrawn, "WITHDRAW"], [accepted, "ACCEPT"]] as const) {
      expect((await decideMapProjectProposal(db, { ...owner.proof, projectId, proposalId, request: { formatVersion: 1, action } }, EARLIER)).status).toBe("ok");
    }
    const listBefore = await listMapProjectProposals(db, { ...owner.proof, projectId }, NOW);
    if (listBefore.status !== "ok") throw new Error(listBefore.status);

    const result = await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW });
    expect(result?.failed).toBe(0);
    const left = (await db.execute<{ proposal_id: string; state: unknown }>(sql`select e.proposal_id, e.state from map_project_proposal_edit e
      join map_project_proposal p on p.id = e.proposal_id where p.project_id = ${projectId}::uuid`)).rows;
    for (const row of left) expect(row.state === null).toBe(row.proposal_id !== open);
    // Den godkända ändringen står också i ändringsloggen, som flyttats.
    expect((await db.execute(sql`select 1 from map_project_edit where project_id = ${projectId}::uuid and state is not null`)).rows).toHaveLength(0);

    const listAfter = await listMapProjectProposals(db, { ...owner.proof, projectId }, NOW);
    if (listAfter.status !== "ok") throw new Error(listAfter.status);
    expect(listAfter.list).toEqual(listBefore.list);
  });
});

describe("ADR-0233: vilande projekt", () => {
  it("söver efter 14 dygn och väcks av synken med identiska rader och seq", async () => {
    const store = storeOn(memoryArchiveStore());
    const owner = await registerTestAccount(db, undefined, EARLIER);
    const projectId = await project(owner);
    const pulled = await sync(owner, projectId, [newObject(7), newObject(8), newObject(9)]);
    const rows = await objectsText(projectId);
    const { seq } = await projectRow(projectId);
    // Använt nyligen: söver inte.
    expect((await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW }))?.slept).toBe(0);
    await makeIdle(projectId);

    const result = await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW });
    expect(result?.slept).toBe(1);
    const asleep = await projectRow(projectId);
    expect(asleep).toMatchObject({ seq, archive_objects: 3 });
    expect(asleep.archived_at).not.toBeNull();
    expect(store.objects.get(asleep.archive_sha256!)?.byteLength).toBe(Number(asleep.archive_bytes));
    expect(await objectsText(projectId)).toEqual([]);
    // ADR-0232: det sovande projektet räknas i kontots kvot med sin packade storlek.
    expect(await mapProjectBytes(db, owner.accountId)).toBe(Number(asleep.archive_bytes));

    // Två samtidiga synkar: båda svarar, projektet väcks en gång.
    const [a, b] = await Promise.all([sync(owner, projectId, [], 0, NOW), sync(owner, projectId, [], pulled.seq, NOW)]);
    expect(a.objects).toHaveLength(3);
    expect(b.objects).toHaveLength(0);
    expect(await objectsText(projectId)).toEqual(rows);
    expect(await projectRow(projectId)).toMatchObject({ seq, archived_at: null, archive_sha256: null, archive_bytes: null, archive_objects: null });
    // Filen släpps och städas efter förrådets frist.
    await removeArchiveOrphans(db, store, 30, NOW);
    expect(store.objects.has(asleep.archive_sha256!)).toBe(true);
    await removeArchiveOrphans(db, store, 30, new Date(NOW.getTime() + 31 * 24 * 60 * 60_000));
    expect(store.objects.has(asleep.archive_sha256!)).toBe(false);
  });

  it("ett avbrott mitt i lämnar inget halvt, och nästa varv lyckas", async () => {
    const store = storeOn(memoryArchiveStore());
    const owner = await registerTestAccount(db, undefined, EARLIER);
    const projectId = await project(owner);
    await sync(owner, projectId, [newObject(10), newObject(11)]);
    const rows = await objectsText(projectId);
    await makeIdle(projectId);
    // Transaktionen som söver och den som registrerar historikens bit avbryts.
    await db.execute(sql`create or replace function otid_test_avbrott() returns trigger language plpgsql as $$
      begin raise exception 'avbrott'; end $$`);
    await db.execute(sql`create trigger otid_test_avbrott_projekt before update of archived_at on map_project for each row execute function otid_test_avbrott()`);
    await db.execute(sql`create trigger otid_test_avbrott_bit before insert on map_project_history_chunk for each row execute function otid_test_avbrott()`);
    try {
      const result = await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW });
      expect(result?.failed).toBeGreaterThan(0);
    } finally {
      await db.execute(sql`drop trigger otid_test_avbrott_projekt on map_project`);
      await db.execute(sql`drop trigger otid_test_avbrott_bit on map_project_history_chunk`);
    }
    expect(await objectsText(projectId)).toEqual(rows);
    expect((await projectRow(projectId)).archived_at).toBeNull();
    expect((await db.execute(sql`select 1 from map_project_edit where project_id = ${projectId}::uuid and state is null`)).rows).toHaveLength(0);
    // Objekten som laddades upp är släppta (städas efter fristen).
    expect((await db.execute(sql`select 1 from map_content_archive where orphaned_at is not null`)).rows.length).toBeGreaterThan(0);

    const again = await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW });
    expect(again).toMatchObject({ failed: 0 });
    expect((await projectRow(projectId)).archived_at).not.toBeNull();
    await db.transaction(tx => ensureMapProjectAwake(tx, projectId, NOW));
    expect(await objectsText(projectId)).toEqual(rows);
  });

  it("förrådet svarar inte: ingenting tas bort eller nollas", async () => {
    const memory = memoryArchiveStore();
    let failing = false;
    const down: ArchiveStore = { ...memory, async put(sha256, bytes) {
      if (failing) throw new Error("Arkivet: uppladdningen misslyckades (503)");
      return memory.put(sha256, bytes);
    } };
    storeOn(down);
    const owner = await registerTestAccount(db, undefined, EARLIER);
    const projectId = await project(owner);
    await sync(owner, projectId, [newObject(12)]);
    const rows = await objectsText(projectId);
    await makeIdle(projectId);
    failing = true;
    const stateLeft = async () => (await db.execute(sql`select 1 from map_project_edit where project_id = ${projectId}::uuid and state is not null`)).rows.length;
    const result = await runMapProjectArchive(db, down, SETTINGS, { now: () => NOW });
    expect(result?.failed).toBeGreaterThan(0);
    expect(await stateLeft()).toBe(1);
    expect(await objectsText(projectId)).toEqual(rows);
    expect((await projectRow(projectId)).archived_at).toBeNull();
    // Läget log ändrar inte heller något, men räknar.
    const logged = await runMapProjectArchive(db, down, { ...SETTINGS, mode: "log" }, { now: () => NOW });
    expect(logged?.rows).toBeGreaterThan(0);
    expect(await stateLeft()).toBe(1);
  });

  it("ett sovande projekt med historik i förrådet tas bort helt; bitarna släpps", async () => {
    const store = storeOn(memoryArchiveStore());
    const owner = await registerTestAccount(db, undefined, EARLIER);
    const projectId = await project(owner);
    await sync(owner, projectId, [newObject(13)]);
    await makeIdle(projectId);
    await runMapProjectArchive(db, store, SETTINGS, { now: () => NOW });
    const shas = (await db.execute<{ sha: string }>(sql`select content_sha256 as sha from map_project_history_chunk where project_id = ${projectId}::uuid
      union select archive_sha256 from map_project where id = ${projectId}::uuid`)).rows.map(row => row.sha);
    expect(shas).toHaveLength(2);
    expect((await deleteMapProject(db, { ...owner.proof, projectId }, NOW)).status).toBe("deleted");
    expect((await db.execute(sql`select 1 from map_content where sha256 = any(${sql.param(shas)}::text[])`)).rows).toHaveLength(0);
  });
});
