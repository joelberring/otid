import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { superadminGeoJobsSchema } from "@o-tid/contracts";
import { createDatabase, migrate } from "@o-tid/database";
import { createMapProjectFromUpload } from "../../src/map-projects";
import { setSuperadmin } from "../../src/superadmin";
import { readSuperadminGeoJobs } from "../../src/superadmin-geo-jobs";
import { loginUserAccount } from "../../src/user-account";
import { registerTestAccount } from "./accounts";

/**
 * Ägaren 2026-12-01: superadmin ser laserkörningarna – vilka som kör just nu, varje kontos månad (rutorna med kvotens regel)
 * och de senaste körningarna. Andra konton nekas.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_sagj_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const NOW = new Date("2026-12-01T08:00:00Z");

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 60_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_sagj_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

const mapBytes = new Uint8Array(await readFile(new URL("../../../../fixtures/maps/kartfil.omap", import.meta.url)));
const tiles = (count: number) => Array.from({ length: count }, (_, index) => ({ name: `t${index}` }));

async function job(projectId: string, accountId: string, values: { status: string; tiles: number; created: string; started?: string; finished?: string;
  name?: string; error?: string; fault?: string }) {
  await db.execute(sql`insert into map_project_geo_job (id, project_id, account_id, kind, status, request, result, error, worker, created_at, started_at,
    finished_at, request_id) values (${randomUUID()}::uuid, ${projectId}::uuid, ${accountId}::uuid, 'PULLAUTIN', ${values.status},
    ${JSON.stringify({ name: values.name ?? "Körning", tiles: tiles(values.tiles) })}::jsonb,
    ${values.fault ? JSON.stringify({ fault: values.fault }) : null}::jsonb, ${values.error ?? null}, 'geo-1',
    ${values.created}::timestamptz, ${values.started ?? null}::timestamptz, ${values.finished ?? null}::timestamptz, ${randomUUID()}::uuid)`);
}

describe("superadmin: laserkörningar", () => {
  it("visar pågående med konto och kartprojekt, månaden per konto och de senaste; andra nekas", async () => {
    const runner = await registerTestAccount(db, `kartritare.${randomUUID().slice(0, 6)}`, NOW);
    const created = await createMapProjectFromUpload(db, { ...runner.proof, metadata: { formatVersion: 1, requestId: randomUUID(), name: "Älvsjöskogen",
      fileName: "Alvsjo.omap" }, file: mapBytes }, NOW);
    if (created.status !== "created") throw new Error(created.status);
    const projectId = created.projectId;
    await job(projectId, runner.accountId, { status: "DONE", tiles: 4, created: "2026-12-01T06:00:00Z", started: "2026-12-01T06:01:00Z",
      finished: "2026-12-01T06:13:00Z", name: "Norra delen" });
    await job(projectId, runner.accountId, { status: "RUNNING", tiles: 2, created: "2026-12-01T07:50:00Z", started: "2026-12-01T07:52:00Z", name: "Södra delen" });
    // Serverns fel räknas inte mot kvoten, men syns i listan; förra månadens körning räknas inte i månaden.
    await job(projectId, runner.accountId, { status: "FAILED", tiles: 9, created: "2026-12-01T05:00:00Z", started: "2026-12-01T05:01:00Z",
      finished: "2026-12-01T05:02:00Z", error: "Minnet inte räckte", fault: "SERVER" });
    await job(projectId, runner.accountId, { status: "DONE", tiles: 7, created: "2026-11-29T12:00:00Z", started: "2026-11-29T12:00:00Z",
      finished: "2026-11-29T12:30:00Z" });

    expect(await readSuperadminGeoJobs(db, runner.proof, NOW)).toEqual({ status: "forbidden" });

    const boss = await registerTestAccount(db, `super.${randomUUID().slice(0, 6)}`, NOW);
    await setSuperadmin(db, { email: boss.email, superadmin: true });
    const login = await loginUserAccount(db, { formatVersion: 1, email: boss.email, password: boss.password }, { now: NOW });
    if (login.status !== "authenticated") throw new Error(login.status);
    const result = await readSuperadminGeoJobs(db, { sessionToken: login.sessionToken, csrfCookie: login.csrfToken, csrfHeader: login.csrfToken }, NOW);
    if (result.status !== "ok") throw new Error(result.status);
    const response = superadminGeoJobsSchema.parse(result.response);

    expect(response.active).toHaveLength(1);
    expect(response.active[0]).toMatchObject({ email: runner.email, projectName: "Älvsjöskogen", name: "Södra delen", status: "RUNNING", tiles: 2 });
    expect(response.month).toHaveLength(1);
    // 4 + 2 rutor (serverns fel räknas inte); körtid 12 + 1 + 8 (pågående till nu) = 21 min.
    expect(response.month[0]).toMatchObject({ email: runner.email, jobs: 3, failed: 1, tiles: 6, minutes: 21 });
    expect(response.recent.map(row => row.status)).toEqual(["RUNNING", "DONE", "FAILED", "DONE"]);
    expect(response.recent[2]).toMatchObject({ error: "Minnet inte räckte", tiles: 9 });
    expect(response.servers).toEqual([]);
  });
});
