import { sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "./snapshot";

/**
 * ADR-0232 beslut 2: kartprojektens storlek, som räknas mot ägarkontots kvot (`OTID_MAP_QUOTA_ACCOUNT_MB`, samma som uppladdade
 * kartfiler). Ett projekt räknas mot kontot som skapade det (`map_project.created_by`, kontot som blev dess första ägare); det
 * är samma konto som projektets uppladdade grundfil räknas mot. Storleken är summan av objektens `state` och `ref` i
 * `map_project_object` som de lagras (`pg_column_size`, alltså komprimerat). Historiken (`map_project_edit`) och förslagen
 * räknas inte: de flyttas till förrådet (ADR-0233). Ett vilande projekt som packats till förrådet räknas med sin packade
 * storlek (`map_project.archive_bytes`, ADR-0233); ett vaket projekt har den tom.
 *
 * Allt räknas genom `PROJECT_BYTES`; utöka där.
 *
 * Uttrycket ger raderna `account_id` och `bytes` (numeric) för konton med något att räkna; `accounts` begränsar till vissa konton.
 */
/** Ett objekts storlek i `map_project_object o`. */
const OBJECT_BYTES = sql`pg_column_size(o.state) + coalesce(pg_column_size(o.ref), 0)`;
/** Projektets storlek i `map_project p`: objekten i databasen plus den packade filen i förrådet när projektet sover. */
const PROJECT_BYTES = sql`(coalesce((select sum(${OBJECT_BYTES}) from map_project_object o where o.project_id = p.id), 0)
  + coalesce(p.archive_bytes, 0))`;

export function mapProjectBytesQuery(accounts?: SQL): SQL {
  return sql`select account_id, sum(bytes)::numeric as bytes from (
      select p.created_by as account_id, ${PROJECT_BYTES} as bytes from map_project p
      ${accounts ? sql`where p.created_by in (${accounts})` : sql``}) projects
    where bytes > 0
    group by account_id`;
}

/** Kartprojektens storlek per konto (konton utan objekt och utan sovande projekt saknas i svaret). */
export async function mapProjectBytesByAccount(tx: DbExecutor, accountIds?: readonly string[]): Promise<Map<string, number>> {
  if (accountIds && accountIds.length === 0) return new Map();
  const filter = accountIds ? sql.join(accountIds.map(id => sql`${id}::uuid`), sql`, `) : undefined;
  const rows = (await tx.execute<{ account_id: string; bytes: string }>(mapProjectBytesQuery(filter))).rows;
  return new Map(rows.map(row => [row.account_id, Number(row.bytes)]));
}

/** Kontots kartprojekt tillsammans. */
export async function mapProjectBytes(tx: DbExecutor, accountId: string): Promise<number> {
  return (await mapProjectBytesByAccount(tx, [accountId])).get(accountId) ?? 0;
}

/** Varje projekts storlek för kontots egna projekt (för lagringsvyn). */
export async function mapProjectBytesPerProject(tx: DbExecutor, accountId: string): Promise<Map<string, number>> {
  const rows = (await tx.execute<{ project_id: string; bytes: string }>(sql`select p.id as project_id, ${PROJECT_BYTES}::text as bytes
    from map_project p where p.created_by = ${accountId}::uuid and ${PROJECT_BYTES} > 0`)).rows;
  return new Map(rows.map(row => [row.project_id, Number(row.bytes)]));
}

/** Kontot som projektet räknas mot (null när projektet inte finns). */
export async function mapProjectQuotaAccount(tx: DbExecutor, projectId: string): Promise<string | null> {
  const [row] = (await tx.execute<{ created_by: string }>(sql`select created_by from map_project where id = ${projectId}::uuid`)).rows;
  return row?.created_by ?? null;
}
