import { sql } from "drizzle-orm";
import type { SuperadminGeoJob, SuperadminGeoJobs } from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { geoRaceBlock } from "./geo-race-block";
import { GEO_JOB_COUNTS } from "./map-project-geo-jobs";
import { requireSuperadmin } from "./superadmin";
import type { UserAccountSessionProof } from "./user-account";

/**
 * Superadmin: laserkörningarna (ägaren 2026-12-01). Bara läsning, samma behörighet som översikten (`requireSuperadmin`).
 * Månadens rutor räknas med samma regel som kontots kvot (väntar eller har startat, `GEO_JOB_COUNTS`).
 */
const RECENT = 100;
const ACTIVE = 200;

type JobRow = {
  id: string; account_id: string | null; email: string | null; display_name: string | null; project_id: string; project_name: string;
  name: string | null; kind: "PULLAUTIN" | "DWG"; status: SuperadminGeoJob["status"]; tiles: number; worker: string | null; error: string | null;
  created_at: Date | string; started_at: Date | string | null; finished_at: Date | string | null;
};

const iso = (value: Date | string) => new Date(value).toISOString();
const isoOrNull = (value: Date | string | null) => value === null ? null : iso(value);
const clip = (value: string | null, max: number) => value === null ? null : value.length > max ? `${value.slice(0, max - 1)}…` : value;

function job(row: JobRow): SuperadminGeoJob {
  return { jobId: row.id, accountId: row.account_id, email: clip(row.email, 320), displayName: clip(row.display_name, 200),
    projectId: row.project_id, projectName: clip(row.project_name, 200) ?? "", name: clip(row.name, 200), kind: row.kind, status: row.status,
    tiles: Number(row.tiles), worker: clip(row.worker, 200), error: clip(row.error, 300), createdAt: iso(row.created_at),
    startedAt: isoOrNull(row.started_at), finishedAt: isoOrNull(row.finished_at) };
}

const jobColumns = sql`j.id, j.account_id, a.email, a.display_name, j.project_id, p.name as project_name, j.request->>'name' as name, j.kind,
  j.status, coalesce(jsonb_array_length(case when jsonb_typeof(j.request->'tiles') = 'array' then j.request->'tiles' end), 0)::int as tiles,
  j.worker, j.error, j.created_at, j.started_at, j.finished_at
  from map_project_geo_job j left join user_account a on a.id = j.account_id join map_project p on p.id = j.project_id`;

export async function readSuperadminGeoJobs(db: Database, proof: UserAccountSessionProof, now = new Date(),
  environment: Record<string, string | undefined> = process.env):
  Promise<{ status: "unauthorized" | "forbidden" } | { status: "ok"; response: SuperadminGeoJobs }> {
  return db.transaction(async tx => {
    const auth = await requireSuperadmin(tx, proof, now, "read");
    if (auth.status !== "authenticated") return auth;
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const active = (await tx.execute<JobRow>(sql`select ${jobColumns}
      where j.status in ('QUEUED', 'RUNNING') order by j.created_at asc limit ${ACTIVE}`)).rows;
    const recent = (await tx.execute<JobRow>(sql`select ${jobColumns}
      order by j.created_at desc limit ${RECENT}`)).rows;
    const months = (await tx.execute<{ account_id: string | null; email: string | null; display_name: string | null; jobs: number; failed: number;
      tiles: number; minutes: number; last_at: Date | string }>(sql`
      select map_project_geo_job.account_id, a.email, a.display_name, count(*)::int as jobs,
        count(*) filter (where map_project_geo_job.status = 'FAILED')::int as failed,
        coalesce(sum(case when (map_project_geo_job.status = 'QUEUED' or map_project_geo_job.started_at is not null) and ${GEO_JOB_COUNTS}
          then jsonb_array_length(case when jsonb_typeof(map_project_geo_job.request->'tiles') = 'array' then map_project_geo_job.request->'tiles' end) end), 0)::int as tiles,
        coalesce(round(sum(extract(epoch from (coalesce(map_project_geo_job.finished_at, ${now.toISOString()}::timestamptz) - map_project_geo_job.started_at)))
          filter (where map_project_geo_job.started_at is not null) / 60), 0)::int as minutes,
        max(map_project_geo_job.created_at) as last_at
      from map_project_geo_job left join user_account a on a.id = map_project_geo_job.account_id
      where map_project_geo_job.created_at >= ${month.toISOString()}::timestamptz
      group by map_project_geo_job.account_id, a.email, a.display_name
      order by tiles desc, jobs desc limit 500`)).rows;
    const servers = (await tx.execute<{ name: string; server_type: string; status: "STARTING" | "READY"; created_at: Date | string;
      last_job_at: Date | string | null }>(sql`select name, server_type, status, created_at, last_job_at from geo_server
      where status <> 'DELETED' order by created_at asc limit 50`)).rows;
    const raceBlock = await geoRaceBlock(tx, now, environment);
    return { status: "ok", response: {
      active: active.map(job), recent: recent.map(job),
      month: months.map(row => ({ accountId: row.account_id, email: clip(row.email, 320), displayName: clip(row.display_name, 200),
        jobs: Number(row.jobs), failed: Number(row.failed), tiles: Number(row.tiles), minutes: Math.max(0, Number(row.minutes)), lastAt: iso(row.last_at) })),
      servers: servers.map(row => ({ name: clip(row.name, 200) ?? "", serverType: clip(row.server_type, 100) ?? "", status: row.status,
        createdAt: iso(row.created_at), lastJobAt: isoOrNull(row.last_job_at) })),
      ...(raceBlock ? { raceBlock } : {}),
      generatedAt: now.toISOString()
    } } as const;
  });
}
