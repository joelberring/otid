import { sql, type SQL } from "drizzle-orm";
import type { DbExecutor } from "./snapshot";

/**
 * ADR-0232 beslut 2: kartprojektens storlek, som räknas mot ägarkontots kvot (`OTID_MAP_QUOTA_ACCOUNT_MB`, samma som uppladdade
 * kartfiler). Ett projekt räknas mot kontot som skapade det (`map_project.created_by`, kontot som blev dess första ägare); det
 * är samma konto som projektets uppladdade grundfil räknas mot. Storleken är summan av objektens `state` och `ref` i
 * `map_project_object` som de lagras (`pg_column_size`, alltså komprimerat). Historiken (`map_project_edit`) och förslagen
 * räknas inte: de flyttas till förrådet (grenen kartarkiv). Ett vilande projekt som packats till förrådet ska räknas med sin
 * packade storlek (`map_project.archive_bytes`); det läggs till HÄR och bara här när den kolumnen finns.
 *
 * Allt räknas genom `mapProjectBytesQuery`/`OBJECT_BYTES`; utöka där.
 *
 * Uttrycket ger raderna `account_id` och `bytes` (numeric) för konton med minst ett objekt; `accounts` begränsar till vissa konton.
 */
/** Ett objekts storlek i `map_project_object o`. */
const OBJECT_BYTES = sql`pg_column_size(o.state) + coalesce(pg_column_size(o.ref), 0)`;

export function mapProjectBytesQuery(accounts?: SQL): SQL {
  return sql`select p.created_by as account_id,
      coalesce(sum(${OBJECT_BYTES}), 0)::numeric as bytes
    from map_project p join map_project_object o on o.project_id = p.id
    ${accounts ? sql`where p.created_by in (${accounts})` : sql``}
    group by p.created_by`;
}

/** Kartprojektens storlek per konto (konton utan objekt saknas i svaret). */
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
  const rows = (await tx.execute<{ project_id: string; bytes: string }>(sql`select p.id as project_id,
      coalesce(sum(${OBJECT_BYTES}), 0)::text as bytes
    from map_project p join map_project_object o on o.project_id = p.id
    where p.created_by = ${accountId}::uuid group by p.id`)).rows;
  return new Map(rows.map(row => [row.project_id, Number(row.bytes)]));
}

/** Kontot som projektet räknas mot (null när projektet inte finns). */
export async function mapProjectQuotaAccount(tx: DbExecutor, projectId: string): Promise<string | null> {
  const [row] = (await tx.execute<{ created_by: string }>(sql`select created_by from map_project where id = ${projectId}::uuid`)).rows;
  return row?.created_by ?? null;
}
