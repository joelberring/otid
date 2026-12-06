/**
 * `pnpm account:superadmin grant|revoke <e-post> [skäl]` – ger eller tar bort superadmin (ADR-0172 beslut 2).
 * Rollen sätts bara här, på servern, aldrig i appen. Åtgärden loggas som "Serverkommando" på superadminsidan.
 * `pnpm account:superadmin list` – alla superadmin (flera kan vara det samtidigt) och vilka som får serverns rapport och larm.
 * `pnpm account:superadmin verify <e-post>` – bekräftar kontots e-postadress (ADR-0186), t.ex. när servern saknar e-post.
 * `pnpm account:superadmin map-content status|move` – kartornas lagring (ADR-0189): hur mycket som lagras, och steg två av
 *   övergången: flyttar kartbilder och kartfiler ur de gamla kolumnerna till innehållslagret, en rad per transaktion (kan
 *   avbrytas och köras om). Kör `move` först när den nya versionen fungerar (docs/drift.md, Kartornas lagring).
 * `pnpm account:superadmin map-store status` – förrådets flytt (PLAN.md steg M3): kvar i databasen, i förrådet, väntar på frist,
 *   senaste varvet, `map_content_part`-tabellens storlek och om VACUUM FULL rekommenderas, och de största tabellerna.
 * `pnpm account:superadmin map-store migrate-now [--mb N]` – ett varv av flytten nu (inte på tävlingsdygnet, men utan att vänta på
 *   nattfönstret), högst N MB uppladdat (förval OTID_STORE_MIGRATE_RUN_MB, 2048). Skriver förloppet. Kräver OTID_STORE_MODE=on.
 * `pnpm account:superadmin map-store archive-now` – ett varv av kartprojektens arkiv nu (ADR-0233: historik och vilande projekt
 *   till förrådet; inte på tävlingsdygnet). `map-store status` visar också hur mycket historik som flyttats, hur många projekt som
 *   sover och senaste varvet.
 * `pnpm account:superadmin map-store protect` – förrådets skydd (ADR-0229 tillägg 2026-12-06): slår på bucketens versioner och
 *   livscykelregler som tar bort borttagna och överskrivna versioner efter OTID_STORE_KEEP_DELETED_DAYS dygn (förval 30); andra
 *   regler i bucketen behålls. Kräver OTID_ARCHIVE_*. `map-store status` visar läget och kopian utanför servern.
 * `pnpm account:superadmin clubs refresh [--force]` – klubblistan från Eventor (ADR-0209) med `OTID_EVENTOR_API_KEY` (eller en
 *   klubbnyckel som ett klubbarkiv har sparat), högst en gång per dygn (Eventors villkor; `--force` bara vid behov).
 *   `OTID_EVENTOR_BASE_URL` pekar på en annan Eventor (test). Nyckeln skrivs aldrig ut.
 * `pnpm account:superadmin clubs import <fil.xml|->` – samma lista ur en fil (eller stdin), t.ex. hämtad på en annan dator.
 * `pnpm account:superadmin clubs unlink <eventor-id>` – tar bort en klubbytas koppling till klubben (fel klubbyta kopplad).
 * `pnpm account:superadmin clubs sync` – klubbarnas medlemslistor från Eventor som är äldre än ett dygn (görs också i underhållet).
 * `pnpm account:superadmin server-report` – veckorapporten (ADR-0216) som den ser ut just nu, utan att skicka eller spara något:
 *   disken, databasen, säkerhetskopiorna, antal och larm. Läser /backups och /status som webben (OTID_BACKUP_DIR, OTID_STATUS_DIR).
 * `pnpm account:superadmin google move <googles-eller-källkontots-adress> <målkontots-adress> [--delete-source-if-empty]` –
 *   flyttar en Google-koppling till ett annat konto (ADR-0205 tillägg), t.ex. när inloggning med Google skapade en dubblett. Med
 *   `--delete-source-if-empty` tas källkontot bort om det inte används. Skriver bara antal och adresser.
 *
 * I drift finns kommandot paketerat i webbens avbildning:
 *   docker compose -f docker-compose.prod.yml exec web node superadmin.mjs grant anna@klubb.se
 * Läser DATABASE_URL ur miljön. Skriver aldrig lösenord eller annat hemligt.
 */
import { readFile } from "node:fs/promises";
import { createDatabase } from "../packages/database/src/index.ts";
import {
  importOrganisationsFromXml, refreshOrganisationsFromEventor, type OrganisationRefreshResult
} from "../packages/application/src/organisations.ts";
import { anyStoredClubEventorKey, syncDueClubEventorMembers, unlinkOrganisationByCommand } from "../packages/application/src/club-eventor.ts";
import { EventorAdapterError } from "../packages/eventor/src/index.ts";
import { setSuperadmin } from "../packages/application/src/superadmin.ts";
import { markEmailVerifiedByCommand } from "../packages/application/src/email-verification.ts";
import { moveGoogleLinkByCommand, type GoogleMoveCommandResult } from "../packages/application/src/google-link.ts";
import { serverWatchSettings, weeklyReport } from "../packages/application/src/server-report.ts";
import { collectServerSnapshot, hostPaths, readHistory, readHost } from "../packages/application/src/server-status.ts";
import {
  inlineMapContentRows, mapStorageQuota, mapStorageUsage, moveInlineMapContent, sweepMapContent
} from "../packages/application/src/map-content.ts";
import { activeMapStore, storeMode } from "../packages/application/src/map-store.ts";
import { archiveConnection } from "../packages/application/src/map-archive-store.ts";
import {
  protectStore, readStoreCopyStatus, readStoreProtection, storeKeepDeletedDays, storeProtectionLines, type StoreProtection
} from "../packages/application/src/map-store-protection.ts";
import { runMapMigration } from "../packages/application/src/map-store-migrate.ts";
import { largestTables, mapMigrationStatus, migrateSettings, partTableSize } from "../packages/application/src/map-store-migrate-settings.ts";
import { mapProjectArchiveSettings, mapProjectArchiveStatus } from "../packages/application/src/map-project-archive-settings.ts";
import { runMapProjectArchive } from "../packages/application/src/map-project-archive-run.ts";

const USAGE = "Användning: account:superadmin grant|revoke <e-postadress> [skäl] | list | verify <e-postadress> | map-content status|move" +
  " | map-store status | map-store migrate-now [--mb N] | map-store archive-now | map-store protect" +
  " | clubs refresh [--force] | clubs import <fil.xml|-> | clubs unlink <eventor-id> | clubs sync" +
  " | google move <googles-eller-källkontots-adress> <målkontots-adress> [--delete-source-if-empty] | server-report";

/** `google move`: argumenten (adresserna och flaggan i valfri ordning). */
export function parseGoogleMoveArguments(args: readonly string[]): { source: string; target: string; deleteSourceIfEmpty: boolean } {
  const flags = args.filter(arg => arg.startsWith("--"));
  const rest = args.filter(arg => !arg.startsWith("--"));
  if (args[0] !== "move" || rest.length !== 3 || flags.some(flag => flag !== "--delete-source-if-empty")) throw new Error(USAGE);
  return { source: rest[1]!, target: rest[2]!, deleteSourceIfEmpty: flags.includes("--delete-source-if-empty") };
}

/** Beskedet efter `google move`: bara antal och adresser. */
export function googleMoveReport(result: GoogleMoveCommandResult, deleteSourceIfEmpty: boolean): string {
  if (result.status !== "moved") {
    throw new Error(result.status === "source-not-found" ? "Ingen Google-koppling hittades för källadressen (Googles adress eller kontots)."
      : result.status === "target-not-found" ? "Det finns inget konto med måladressen." : "Google-kontot är redan kopplat till målkontot.");
  }
  const google = result.googleEmail ? ` (${result.googleEmail})` : "";
  const lines = [`Klart: Google-kontot${google} är flyttat från ${result.sourceEmail} till ${result.targetEmail}.` +
    (result.replacedTargetLink ? " Målkontots tidigare Google-koppling ersattes." : "")];
  const usage = `${result.sourceUsage.rows} rader i ${result.sourceUsage.tables} tabeller pekar på källkontot`;
  if (result.sourceDeleted) lines.push(`Källkontot ${result.sourceEmail} var tomt och är borttaget (syns i loggen på /superadmin).`);
  else if (deleteSourceIfEmpty) lines.push(`Källkontot ${result.sourceEmail} används (${usage}) och står kvar utan Google-koppling.`);
  else lines.push(`Källkontot ${result.sourceEmail} står kvar utan Google-koppling (${usage}).`);
  return `${lines.join("\n")}\n`;
}

function refreshReport(result: OrganisationRefreshResult): string {
  if (result.status === "too-soon") return `Ingen hämtning: listan hämtades ${result.lastAt.toISOString()} och Eventor ber om högst en gång per dygn. ` +
    `Nästa tidigast ${result.nextAt.toISOString()} (eller --force).\n`;
  if (result.status === "empty") return "Ingen ändring: listan var tom.\n";
  const { organisations, added, changed, removed } = result.report;
  return `Klart: ${organisations} organisationer (${added} nya, ${changed} ändrade, ${removed} borttagna).\n`;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString("utf8");
}

async function clubsCommand(url: string, args: readonly string[]): Promise<void> {
  const { db, pool } = createDatabase(url);
  try {
    if (args[0] === "import" && args[1]) {
      const xml = args[1] === "-" ? await readStdin() : await readFile(args[1], "utf8");
      process.stdout.write(refreshReport(await importOrganisationsFromXml(db, xml)));
      return;
    }
    if (args[0] === "unlink" && args[1]) {
      process.stdout.write(await unlinkOrganisationByCommand(db, args[1]) === "unlinked"
        ? "Klart: klubben är inte längre kopplad till någon klubbyta. En klubbyta kan nu kopplas med klubbens nyckel.\n"
        : "Ingen ändring: ingen klubbyta är kopplad till klubben.\n");
      return;
    }
    if (args[0] === "sync") {
      const result = await syncDueClubEventorMembers(db);
      process.stdout.write(`Klart: ${result.synced} klubbars medlemslistor hämtade, ${result.failed} misslyckades.\n`);
      return;
    }
    if (args[0] !== "refresh") throw new Error(USAGE);
    const apiKey = process.env.OTID_EVENTOR_API_KEY?.trim() || await anyStoredClubEventorKey(db);
    if (!apiKey) throw new Error("Sätt OTID_EVENTOR_API_KEY (klubbens API-nyckel från Eventor), eller koppla ett klubbarkiv till Eventor först.");
    try {
      process.stdout.write(refreshReport(await refreshOrganisationsFromEventor(db, { apiKey, baseUrl: process.env.OTID_EVENTOR_BASE_URL?.trim() || undefined,
        force: args.includes("--force") })));
    } catch (error) {
      // Adapterns felkoder innehåller aldrig nyckeln eller Eventors svar.
      if (error instanceof EventorAdapterError) throw new Error(`Eventor svarade inte som väntat (${error.code}).`);
      throw error;
    }
  } finally { await pool.end(); }
}
const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** `map-store migrate-now`: `--mb N` (positivt heltal) eller inget. */
export function parseMigrateNowArguments(args: readonly string[]): { megabytes: number | null } {
  if (args.length === 0) return { megabytes: null };
  if (args.length === 2 && args[0] === "--mb" && /^\d+$/.test(args[1]!) && Number(args[1]) > 0) return { megabytes: Number(args[1]) };
  throw new Error(USAGE);
}

/** `map-store status` och `protect`: versionerna, livscykeln och kopian utanför servern. */
async function printStoreProtection(protect: boolean): Promise<void> {
  const connection = archiveConnection();
  const copy = await readStoreCopyStatus(hostPaths().backupDir);
  if (!connection) {
    if (protect) throw new Error("OTID_ARCHIVE_ENDPOINT, _BUCKET, _ACCESS_KEY och _SECRET_KEY krävs (docs/drift.md, Arkivet).");
    process.stdout.write("Förrådets skydd: OTID_ARCHIVE_* saknas, inget att visa.\n");
    return;
  }
  let protection: StoreProtection | null = null;
  let error: string | null = null;
  try {
    if (protect) {
      const days = storeKeepDeletedDays();
      process.stdout.write(`Slår på versionerna och livscykeln (borttaget och överskrivet sparas ${days} dygn) …\n`);
      protection = await protectStore(connection, days);
      process.stdout.write("Klart. Hetzner: en ändring av bucketens inställningar kan gälla ojämnt i upp till 15 minuter.\n");
    } else protection = await readStoreProtection(connection);
  } catch (caught) {
    if (protect) throw caught;
    error = caught instanceof Error ? caught.message : String(caught);
  }
  process.stdout.write(`Förrådets skydd (förrådet ${storeMode() === "on" ? "på" : "av"}):\n`);
  for (const line of storeProtectionLines({ versioning: protection?.versioning ?? null, keepDeletedDays: protection?.keepDeletedDays ?? null,
    error, copy })) process.stdout.write(`${line}\n`);
  if (protection && protection.riskyRules.length > 0) {
    process.stdout.write(`  VARNING: livscykelregler som tar bort aktuella objekt utanför raw-laser/: ${protection.riskyRules.join(", ")}. ` +
      "Kartinnehållet ska inte ha någon sådan regel (docs/drift.md, Skydd för förrådet).\n");
  }
}

async function mapStoreCommand(url: string, args: readonly string[]): Promise<void> {
  if (args[0] === "protect" && args.length === 1) { await printStoreProtection(true); return; }
  if (args[0] !== "status" && args[0] !== "migrate-now" && args[0] !== "archive-now") throw new Error(USAGE);
  if (args[0] === "archive-now" && args.length !== 1) throw new Error(USAGE);
  const options = args[0] === "migrate-now" ? parseMigrateNowArguments(args.slice(1)) : null;
  const { db, pool } = createDatabase(url);
  try {
    if (args[0] === "archive-now") {
      const settings = mapProjectArchiveSettings();
      if (settings.mode === "off") throw new Error("Kartprojektens arkiv är av (OTID_MAP_PROJECT_ARCHIVE, förval på med förrådet).");
      const result = await runMapProjectArchive(db, activeMapStore(), settings, { trigger: "COMMAND" });
      if (result) {
        process.stdout.write(`Klart (${result.mode}): ${result.rows} rader historik i ${result.chunks} bitar (${mb(result.stateBytes)}), ` +
          `${result.slept} projekt sövda (${result.sleptObjects} objekt), ${result.failed} fel` +
          `${result.stopped === "RACE_DAY" ? ". Tävlingsdygn: ingenting flyttades" : result.stopped === "BUSY" ? ". Ett annat varv pågår"
            : result.stopped === "NO_STORE" ? ". Förrådet är inte i bruk här" : ""}.\n`);
        for (const error of result.errors) process.stdout.write(`  Fel: ${error}\n`);
      }
    }
    if (options) {
      const store = activeMapStore();
      if (!store) throw new Error("Förrådet är inte i bruk här (OTID_STORE_MODE=on, OTID_ARCHIVE_* och ett skrivbart mellanlager krävs).");
      const settings = migrateSettings();
      if (!settings.enabled) throw new Error("Flytten är avstängd (OTID_STORE_MIGRATE=off).");
      const result = await runMapMigration(db, store, settings, { trigger: "COMMAND",
        ...(options.megabytes ? { runBytes: options.megabytes * 1024 * 1024 } : {}), onProgress: line => process.stdout.write(`${line}\n`) });
      process.stdout.write(`Klart: ${result.moved} innehåll flyttade (${mb(result.movedBytes)}, ${mb(result.uploadedBytes)} uppladdat), ` +
        `delarna borttagna för ${result.freed} (${mb(result.freedBytes)}), ${result.reconciled} återkopplade, ${result.failed} fel.` +
        `${result.stopped === "RACE_DAY" ? " Tävlingsdygn: ingenting flyttades." : result.stopped === "BUDGET" ? " Mängden per varv nådd; kör igen för mer." : ""}\n`);
      for (const error of result.errors) process.stdout.write(`  Fel: ${error}\n`);
    }
    const status = await mapMigrationStatus(db);
    const table = await partTableSize(db, status);
    process.stdout.write(`Kvar i databasen: ${status.dbCount} innehåll (${mb(status.dbBytes)}). I förrådet: ${status.storeCount} (${mb(status.storeBytes)}). ` +
      `Väntar på frist: ${status.pendingCount} (${mb(status.pendingBytes)}).\n`);
    if (status.last) {
      process.stdout.write(`Senaste varvet ${status.last.at} (${status.last.trigger}): ${status.last.moved} flyttade, ${status.last.freed} frigjorda, ` +
        `${status.last.failed} fel${status.last.stopped ? `, stopp: ${status.last.stopped}` : ""}.\n`);
    }
    process.stdout.write(`map_content_part: ${mb(table.totalBytes)} på disken, ${mb(table.liveBytes)} används. ` +
      (table.vacuumRecommended ? "VACUUM FULL rekommenderas (docs/drift.md, Efter flytten: frigör databasens utrymme).\n"
        : status.dbCount > 0 || status.pendingCount > 0 ? "VACUUM FULL först när inget är kvar och fristen gått ut.\n" : "Ingen VACUUM FULL behövs.\n"));
    const archive = await mapProjectArchiveStatus(db);
    process.stdout.write(`Kartprojektens historik i förrådet: ${archive.chunkRows} rader i ${archive.chunks} bitar (${mb(archive.chunkBytes)} i förrådet, ` +
      `${mb(archive.stateBytes)} ur databasen); rader med state kvar i ändringsloggen: ${archive.editRowsLeft}. ` +
      `Sovande projekt: ${archive.sleeping} (${archive.sleepingObjects} objekt, ${mb(archive.sleepingBytes)}).\n`);
    if (archive.last) {
      process.stdout.write(`Arkivets senaste varv ${archive.last.at} (${archive.last.mode}): ${archive.last.rows} rader, ${archive.last.slept} projekt sövda, ` +
        `${archive.last.failed} fel${archive.last.stopped ? `, stopp: ${archive.last.stopped}` : ""}.\n`);
    }
    process.stdout.write("Största tabellerna:\n");
    for (const row of await largestTables(db)) process.stdout.write(`  ${row.table.padEnd(36)} ${mb(row.totalBytes).padStart(9)}  ~${row.rows} rader\n`);
    await printStoreProtection(false);
  } finally { await pool.end(); }
}

export function parseSuperadminArguments(args: readonly string[]): { superadmin: boolean; email: string; reason?: string } {
  const [command, email, ...reason] = args;
  if ((command !== "grant" && command !== "revoke") || !email) throw new Error(USAGE);
  return { superadmin: command === "grant", email, ...(reason.length > 0 ? { reason: reason.join(" ") } : {}) };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Sätt DATABASE_URL till databasen.");
  if (args[0] === "clubs") { await clubsCommand(url, args.slice(1)); return; }
  if (args[0] === "map-store") { await mapStoreCommand(url, args.slice(1)); return; }
  if (args[0] === "map-content") {
    if (args[1] !== "status" && args[1] !== "move") throw new Error(USAGE);
    const { db, pool } = createDatabase(url);
    try {
      if (args[1] === "move") {
        const moved = await moveInlineMapContent(db);
        await db.transaction(tx => sweepMapContent(tx, new Date()));
        process.stdout.write(`Klart: ${Object.entries(moved).map(([table, count]) => `${table} ${count}`).join(", ")} rader flyttade.\n`);
      }
      const usage = await mapStorageUsage(db, null);
      const left = await inlineMapContentRows(db);
      const quota = mapStorageQuota();
      process.stdout.write(`Kartor lagras: ${mb(usage.totalBytes)} (gräns ${quota.totalBytes === null ? "ingen" : mb(quota.totalBytes)}, ` +
        `per konto ${quota.accountBytes === null ? "ingen" : mb(quota.accountBytes)}). Rader kvar i de gamla kolumnerna: ${left}.\n`);
    } finally { await pool.end(); }
    return;
  }
  if (args[0] === "list") {
    // Alla konton med superadmin och vilka som får rapporten och larmen (spärrade får inget), M5.
    const { pool } = createDatabase(url);
    try {
      const rows = (await pool.query<{ email: string; blocked: boolean }>(
        "select email, blocked_at is not null as blocked from user_account where is_superadmin order by email")).rows;
      if (rows.length === 0) process.stdout.write("Ingen superadmin. Ge rollen med: node superadmin.mjs grant <e-post>\n");
      for (const row of rows) process.stdout.write(`${row.email}${row.blocked ? "  (spärrat konto: får inga mejl)" : "  (får veckorapporten och larmen)"}\n`);
    } finally { await pool.end(); }
    return;
  }
  if (args[0] === "server-report") {
    const { db, pool } = createDatabase(url);
    try {
      const now = new Date();
      const snapshot = await collectServerSnapshot(db, await readHost(hostPaths(), now), now);
      const origin = process.env.O_TID_PUBLIC_ORIGIN;
      const report = weeklyReport(snapshot, await readHistory(db, now), serverWatchSettings(), origin ? new URL(origin).host : "servern");
      process.stdout.write(`${report.subject}\n\n${report.text}\n`);
    } finally { await pool.end(); }
    return;
  }
  if (args[0] === "google") {
    const input = parseGoogleMoveArguments(args.slice(1));
    const { db, pool } = createDatabase(url);
    try { process.stdout.write(googleMoveReport(await moveGoogleLinkByCommand(db, input), input.deleteSourceIfEmpty)); }
    finally { await pool.end(); }
    return;
  }
  if (args[0] === "verify") {
    if (!args[1]) throw new Error(USAGE);
    const { db, pool } = createDatabase(url);
    try {
      const result = await markEmailVerifiedByCommand(db, args[1]);
      if (result.status === "not-found") throw new Error("Det finns inget konto med den e-postadressen.");
      process.stdout.write(result.status === "unchanged" ? "Ingen ändring: adressen är redan bekräftad.\n"
        : "Klart: adressen är bekräftad. Behörigheter som andra gett kontot gäller nu.\n");
    } finally { await pool.end(); }
    return;
  }
  const input = parseSuperadminArguments(args);
  const { db, pool } = createDatabase(url);
  try {
    const result = await setSuperadmin(db, input);
    if (result.status === "not-found") throw new Error("Det finns inget konto med den e-postadressen. Personen behöver skapa ett konto först.");
    process.stdout.write(result.status === "unchanged"
      ? `Ingen ändring: kontot ${input.superadmin ? "är redan" : "är inte"} superadmin.\n`
      : `Klart: kontot ${input.superadmin ? "är nu superadmin" : "är inte längre superadmin"}. Åtgärden syns i loggen på /superadmin.\n`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && /account-superadmin\.ts$|superadmin\.mjs$/.test(process.argv[1])) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
