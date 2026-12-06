import { sql } from "drizzle-orm";
import { accountStorageSchema, type AccountStorage } from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { accountMapQuotaBytes, mapStorageUsage } from "./map-content";
import { accountRegenerable } from "./map-regenerable";
import { UUID_PATTERN } from "./serialization";
import type { DbExecutor } from "./snapshot";
import { requireSuperadmin } from "./superadmin";
import { authenticateUserAccountSessionForProtectedRead, type UserAccountSessionProof } from "./user-account";
import { mapProjectBytesPerProject } from "./map-project-bytes";

/**
 * PLAN.md steg L2 (ägaren 2026-11-13): vad kontots kartlagring består av. Kvoten räknar innehåll efter den som laddade upp det
 * (`map_content.uploaded_by`), och samma innehåll sparas en gång, så varje innehåll räknas här till ett enda ställe: först
 * laserkörningen det kom ur, sedan underlaget, resultatet och sist grundfilen (och det lägsta projekt-id:t om flera projekt
 * delar det). Det som inget kartprojekt pekar på är tävlingarnas och träningarnas kartor. Innehåll i ett klubbarkiv räknas mot
 * klubben (PLAN.md steg M7) och syns inte här, också när ett eget kartprojekt pekar på det.
 */
export async function accountStorage(tx: DbExecutor, accountId: string): Promise<AccountStorage> {
  const rows = (await tx.execute<{ project_id: string; name: string; geo: string; layer: string; output: string; base: string; prunable: number;
    last_opened_at: Date | string | null; own: string }>(sql`
    with mine as (select sha256, byte_length, regenerable from map_content where uploaded_by = ${accountId}::uuid and stored_in <> 'GONE'
      and not exists (select 1 from club_map_version v where v.content_sha256 = map_content.sha256)),
    refs as (
      select o.content_sha256 as sha, j.project_id as pid, 1 as pri from map_project_geo_output o join map_project_geo_job j on j.id = o.job_id
      union all select content_sha256, project_id, 2 from map_project_layer
      union all select content_sha256, project_id, 3 from map_project_output where content_sha256 is not null
      union all select base_sha256, id, 4 from map_project
    ),
    pick as (select distinct on (r.sha) r.sha, r.pid, r.pri, m.byte_length, m.regenerable from refs r join mine m on m.sha256 = r.sha order by r.sha, r.pri, r.pid),
    latest as (select distinct on (project_id) project_id, id, request->'split'->>'group' as split_group from map_project_geo_job
      where status = 'DONE' order by project_id, finished_at desc nulls last, id),
    prunable as (select j.project_id, count(*)::int as runs from map_project_geo_job j left join latest l on l.project_id = j.project_id
      where j.account_id = ${accountId}::uuid and j.status in ('DONE', 'FAILED', 'CANCELLED') and j.id is distinct from l.id
        and (l.split_group is null or j.request->'split'->>'group' is distinct from l.split_group) group by j.project_id)
    select p.id as project_id, p.name, p.last_opened_at,
      coalesce(sum(k.byte_length) filter (where k.pri = 1), 0)::text as geo, coalesce(sum(k.byte_length) filter (where k.pri = 2), 0)::text as layer,
      coalesce(sum(k.byte_length) filter (where k.pri = 3), 0)::text as output, coalesce(sum(k.byte_length) filter (where k.pri = 4), 0)::text as base,
      coalesce(max(r.runs), 0)::int as prunable, coalesce(sum(k.byte_length) filter (where not k.regenerable), 0)::text as own
    from map_project p left join pick k on k.pid = p.id left join prunable r on r.project_id = p.id
    where k.sha is not null or r.runs is not null
      or (p.created_by = ${accountId}::uuid and exists (select 1 from map_project_object o where o.project_id = p.id))
    group by p.id, p.name, p.last_opened_at order by coalesce(sum(k.byte_length), 0) desc, p.name limit 100`)).rows;
  // PLAN.md steg M4: tabellen visar allt som lagras; gränsen räknar bara det egna (återskapbart har sin egen gräns nedan).
  // ADR-0232: kartprojektens ritade objekt räknas in i det använda och visas per projekt (`drawnBytes`).
  const usage = await mapStorageUsage(tx, accountId);
  const drawn = await mapProjectBytesPerProject(tx, accountId);
  const ownInProjects = rows.reduce((sum, row) => sum + Number(row.own), 0);
  const projects = rows.map(row => {
    const [geoBytes, layerBytes, outputBytes, baseBytes] = [Number(row.geo), Number(row.layer), Number(row.output), Number(row.base)];
    const drawnBytes = drawn.get(row.project_id) ?? 0;
    return { projectId: row.project_id, name: row.name.slice(0, 200), geoBytes, layerBytes, outputBytes, baseBytes, drawnBytes,
      totalBytes: geoBytes + layerBytes + outputBytes + baseBytes + drawnBytes, prunableRuns: row.prunable,
      lastOpenedAt: row.last_opened_at === null ? null : new Date(row.last_opened_at).toISOString() };
  }).sort((a, b) => b.totalBytes - a.totalBytes || a.name.localeCompare(b.name, "sv"));
  return accountStorageSchema.parse({ formatVersion: 1, usedBytes: usage.accountBytes, mapProjectBytes: usage.mapProjectBytes,
    limitBytes: await accountMapQuotaBytes(tx, accountId), projects, otherBytes: Math.max(0, usage.accountFileBytes - ownInProjects),
    regenerable: await accountRegenerable(tx, accountId) });
}

type StorageResult = { status: "unauthorized" | "forbidden" | "not-found" } | { status: "ok"; response: AccountStorage };

/** Det egna kontots lagring (Mitt konto). */
export async function readOwnAccountStorage(db: Database, proof: UserAccountSessionProof, now = new Date()): Promise<StorageResult> {
  return db.transaction(async tx => {
    const auth = await authenticateUserAccountSessionForProtectedRead(tx, proof, now);
    if (auth.status !== "authenticated") return { status: auth.status === "forbidden" ? "forbidden" : "unauthorized" } as const;
    return { status: "ok", response: await accountStorage(tx, auth.principal.accountId) } as const;
  });
}

/** Ett annat kontos lagring, för superadmin (samma uppdelning som kontot själv ser). */
export async function readAccountStorageAsSuperadmin(db: Database, proof: UserAccountSessionProof, accountId: string, now = new Date()): Promise<StorageResult> {
  return db.transaction(async tx => {
    const auth = await requireSuperadmin(tx, proof, now, "read");
    if (auth.status !== "authenticated") return { status: auth.status === "forbidden" ? "forbidden" : "unauthorized" } as const;
    if (!UUID_PATTERN.test(accountId)) return { status: "not-found" } as const;
    const [account] = (await tx.execute<{ id: string }>(sql`select id from user_account where id = ${accountId}::uuid`)).rows;
    if (!account) return { status: "not-found" } as const;
    return { status: "ok", response: await accountStorage(tx, accountId) } as const;
  });
}
