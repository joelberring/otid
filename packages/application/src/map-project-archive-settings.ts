import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { ArchiveStore } from "./map-archive-store";
import { registerStoredMapContent, reserveStoreUpload, storeMode, storeReservationHolds } from "./map-store";
import { sha256Of } from "./map-project-archive-format";
import type { DbExecutor } from "./snapshot";

/**
 * ADR-0233: inställningarna och de gemensamma stegen för kartprojektens arkiv i förrådet (historiken och vilande projekt).
 *
 * Miljön (tomt = förvalet):
 * - `OTID_MAP_PROJECT_ARCHIVE` = `on`, `log` (skriver bara vad som skulle ha flyttats) eller `off`. Förval `on` när förrådet är
 *   påslaget (`OTID_STORE_MODE=on`), annars `off`. `on` utan ett förråd i bruk gör ingenting (varning vid start).
 * - `OTID_MAP_PROJECT_HISTORY_HOURS` = ändringar äldre än så många timmar flyttas (förval 1).
 * - `OTID_MAP_PROJECT_SLEEP_DAYS` = projekt som ingen använt på så många dygn söver (förval 14).
 *
 * Installationens rader: `map_project_archive_lease` (ett varv i taget, också mellan webben och kommandot) och
 * `map_project_archive_last` (senaste varvet, för `map-store status`).
 */
type Env = Partial<Record<string, string | undefined>>;
export type MapProjectArchiveMode = "on" | "log" | "off";

export interface MapProjectArchiveSettings {
  readonly mode: MapProjectArchiveMode;
  readonly historyHours: number;
  readonly sleepDays: number;
}

const NUMBER = /^\d+(\.\d+)?$/;

export function mapProjectArchiveSettings(env: Env = process.env): MapProjectArchiveSettings {
  const value = env.OTID_MAP_PROJECT_ARCHIVE?.trim().toLowerCase();
  const mode: MapProjectArchiveMode = value === "on" || value === "log" || value === "off" ? value : storeMode(env) === "on" ? "on" : "off";
  const number = (name: string, fallback: number) => {
    const raw = env[name]?.trim();
    return raw && NUMBER.test(raw) && Number(raw) > 0 ? Number(raw) : fallback;
  };
  return { mode, historyHours: number("OTID_MAP_PROJECT_HISTORY_HOURS", 1), sleepDays: number("OTID_MAP_PROJECT_SLEEP_DAYS", 14) };
}

/** Fel inställningar, för loggen vid start. */
export function mapProjectArchiveSettingsProblems(env: Env): string[] {
  const problems: string[] = [];
  const mode = env.OTID_MAP_PROJECT_ARCHIVE?.trim().toLowerCase();
  if (mode && !["on", "log", "off"].includes(mode)) problems.push("OTID_MAP_PROJECT_ARCHIVE ska vara on, log eller off; förvalet används");
  for (const name of ["OTID_MAP_PROJECT_HISTORY_HOURS", "OTID_MAP_PROJECT_SLEEP_DAYS"]) {
    const raw = env[name]?.trim();
    if (raw && (!NUMBER.test(raw) || Number(raw) <= 0)) problems.push(`${name} ska vara ett positivt tal; förvalet används`);
  }
  return problems;
}

/** En bit som laddats upp, lästs tillbaka och kontrollerats, men ännu inte registrerats i databasen. */
export interface UploadedBlob { readonly sha256: string; readonly byteLength: number; readonly reservedAt: Date }

/**
 * Laddar upp en bit till förrådet utanför transaktionen: reservation (som `storeMapContent`, så att städningen tar bort ett
 * objekt som aldrig registreras), uppladdning och kontroll genom att läsa tillbaka hela objektet (längd och sha256). Kastar
 * när förrådet inte svarar eller kopian inte stämmer; då har inget i databasen ändrats.
 */
export async function uploadArchiveBlob(db: DbExecutor, store: ArchiveStore, bytes: Buffer, now: Date): Promise<UploadedBlob> {
  const sha256 = sha256Of(bytes);
  await reserveStoreUpload(db, sha256, bytes.byteLength, now);
  await store.put(sha256, bytes);
  const back = await store.digest(sha256);
  if (!back || back.byteLength !== bytes.byteLength || back.sha256 !== sha256) throw new Error("Kopian i förrådet stämmer inte med originalet");
  return { sha256, byteLength: bytes.byteLength, reservedAt: now };
}

/**
 * Registrerar biten som kartinnehåll i förrådet (anroparens transaktion), utan konto: den räknas inte mot något konto
 * (kvoten för kartprojekt räknar `map_project.archive_bytes`, ADR-0233). Falskt när reservationen gått ut (städningen kan ha
 * tagit bort objektet); då ska anroparen rulla tillbaka och försöka nästa varv.
 */
export async function registerArchiveBlob(tx: DbExecutor, blob: UploadedBlob, now: Date): Promise<boolean> {
  if (!await storeReservationHolds(tx, blob.sha256, blob.reservedAt)) return false;
  await registerStoredMapContent(tx, { sha256: blob.sha256, contentId: randomUUID(), byteLength: blob.byteLength, accountId: null }, now);
  const [row] = (await tx.execute(sql`select 1 from map_content where sha256 = ${blob.sha256} and stored_in = 'STORE' for key share`)).rows;
  return row !== undefined;
}

/** Senaste varvet, som det sparas. */
export interface MapProjectArchiveSummary {
  readonly at: string;
  readonly trigger: "RUNNER" | "COMMAND";
  readonly mode: MapProjectArchiveMode;
  readonly stopped: "RACE_DAY" | "BUSY" | "NO_STORE" | null;
  /** Historik: bitar och rader som flyttats (med `log`: skulle ha flyttats), och ungefär hur mycket databasen slipper. */
  readonly chunks: number;
  readonly rows: number;
  readonly stateBytes: number;
  readonly uploadedBytes: number;
  /** Vilande projekt: sövda (med `log`: skulle ha sövts) och deras objekt. */
  readonly slept: number;
  readonly sleptObjects: number;
  readonly failed: number;
  readonly errors: readonly string[];
}

export async function saveArchiveSummary(tx: DbExecutor, summary: MapProjectArchiveSummary, now: Date): Promise<void> {
  const value = { ...summary, errors: summary.errors.slice(0, 3).map(error => error.slice(0, 200)) };
  await tx.execute(sql`insert into installation_setting (key, value, updated_at) values ('map_project_archive_last', ${JSON.stringify(value)}::jsonb, ${now})
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`);
}

export async function readArchiveSummary(tx: DbExecutor): Promise<MapProjectArchiveSummary | null> {
  const [row] = (await tx.execute<{ value: MapProjectArchiveSummary }>(sql`select value from installation_setting
    where key = 'map_project_archive_last'`)).rows;
  return row?.value && typeof row.value === "object" && typeof row.value.at === "string" ? row.value : null;
}

const LEASE_MS = 30 * 60_000;

/** Varvets lås (ett varv i taget); ett lås som inte släppts på 30 minuter räknas som övergivet. */
export async function takeArchiveLease(tx: DbExecutor, holder: string, now: Date): Promise<boolean> {
  const rows = (await tx.execute(sql`insert into installation_setting (key, value, updated_at)
    values ('map_project_archive_lease', ${JSON.stringify({ holder })}::jsonb, ${now})
    on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at
      where installation_setting.value->>'holder' = ${holder} or installation_setting.updated_at < ${new Date(now.getTime() - LEASE_MS)}
    returning 1`)).rows;
  return rows.length > 0;
}

export async function releaseArchiveLease(tx: DbExecutor, holder: string): Promise<void> {
  await tx.execute(sql`delete from installation_setting where key = 'map_project_archive_lease' and value->>'holder' = ${holder}`);
}

export interface MapProjectArchiveStatus {
  readonly chunks: number;
  readonly chunkRows: number;
  readonly chunkBytes: number;
  readonly stateBytes: number;
  /** Rader som fortfarande har `state` i databasen (ändringsloggen och avgjorda förslag). */
  readonly editRowsLeft: number;
  readonly sleeping: number;
  readonly sleepingObjects: number;
  readonly sleepingBytes: number;
  readonly last: MapProjectArchiveSummary | null;
}

/** Läget för `map-store status`. */
export async function mapProjectArchiveStatus(tx: DbExecutor): Promise<MapProjectArchiveStatus> {
  const [row] = (await tx.execute<Record<string, string>>(sql`select
      (select count(*) from map_project_history_chunk)::text as chunks,
      (select coalesce(sum(row_count), 0) from map_project_history_chunk)::text as chunk_rows,
      (select coalesce(sum(byte_length), 0) from map_project_history_chunk)::text as chunk_bytes,
      (select coalesce(sum(state_bytes), 0) from map_project_history_chunk)::text as state_bytes,
      (select count(*) from map_project_edit where state is not null)::text as edits_left,
      (select count(*) from map_project where archived_at is not null)::text as sleeping,
      (select coalesce(sum(archive_objects), 0) from map_project where archived_at is not null)::text as sleeping_objects,
      (select coalesce(sum(archive_bytes), 0) from map_project where archived_at is not null)::text as sleeping_bytes`)).rows;
  const n = (key: string) => Number(row?.[key] ?? 0);
  return { chunks: n("chunks"), chunkRows: n("chunk_rows"), chunkBytes: n("chunk_bytes"), stateBytes: n("state_bytes"), editRowsLeft: n("edits_left"),
    sleeping: n("sleeping"), sleepingObjects: n("sleeping_objects"), sleepingBytes: n("sleeping_bytes"), last: await readArchiveSummary(tx) };
}
