import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, type Pool } from "@o-tid/database";
import { ingest, run, seedRace } from "./steg-25-fixtures";

/**
 * PLAN.md steg 28: vanlig PostgreSQL (postgres:17) i stället för PostGIS. En ny databas skapas utan tillägget, och en
 * databas från före steg 28 (baslinjen med PostGIS, riktiga anmälningar) uppgraderas med `pnpm db:migrate` utan att
 * något går förlorat: redan körda migrationer körs inte om och 0007 tar bort tillägget.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Steg 28-testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const migrations = new URL("../../../database/migrations", import.meta.url).pathname;
/** Journalens tidpunkter i ordning: alla migrationer, även de efter steg 28, ska vara körda en gång. */
async function journalTimes(): Promise<string[]> {
  const journal = JSON.parse(await readFile(join(migrations, "meta/_journal.json"), "utf8")) as { entries: { when: number }[] };
  return journal.entries.map((entry) => String(entry.when));
}
const created: { name: string; pool: Pool }[] = [];

async function freshDatabase() {
  const name = `otid_steg28_${randomUUID().replaceAll("-", "")}`;
  await admin.pool.query(`CREATE DATABASE "${name}"`);
  const url = new URL(base!);
  url.pathname = `/${name}`;
  const database = createDatabase(url.href);
  created.push({ name, pool: database.pool });
  return database;
}

/** Migrationerna som fanns före steg 28 (0000–0006), i en egen katalog. */
async function migrationsBeforeStep28() {
  const folder = await mkdtemp(join(tmpdir(), "otid-steg28-"));
  await cp(migrations, folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.filter((entry) => entry.tag < "0007");
  await writeFile(journalPath, JSON.stringify(journal));
  return folder;
}

const scalar = async (pool: Pool, query: string) => (await pool.query<{ value: string | null }>(query)).rows[0]!.value;
const extensionTypedColumns = (pool: Pool) => scalar(pool, `SELECT count(*)::text AS value FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid JOIN pg_depend d ON d.classid = 'pg_type'::regclass AND d.objid = a.atttypid AND d.deptype = 'e'
  WHERE c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped`);
const fingerprint = (pool: Pool) => scalar(pool, `SELECT concat_ws('|',
  (SELECT count(*) FROM entry), (SELECT count(*) FROM card_readout), (SELECT count(*) FROM result_revision),
  -- Steg 48 (0022) lägger till sträckans ordning och teamsprintens brickägare (NULL för alla befintliga anmälda).
  (SELECT md5(string_agg((to_jsonb(e) - 'relay_leg_order' - 'relay_card_entry_id')::text, ',' ORDER BY e.id)) FROM entry e),
  (SELECT md5(string_agg(r::text, ',' ORDER BY r.id)) FROM card_readout r),
  -- Steg 31 (0009) tar bort den oanvända kolumnen control_neutralization_id; övriga värden ska vara oförändrade.
  (SELECT md5(string_agg((to_jsonb(r) - 'control_neutralization_id')::text, ',' ORDER BY r.id)) FROM result_revision r)) AS value`);

afterAll(async () => {
  for (const { name, pool } of created) {
    await pool.end();
    if (!/^otid_steg28_[a-f0-9]{32}$/.test(name)) throw new Error("Ogiltig testdatabas för rensning");
    await admin.pool.query(`DROP DATABASE "${name}"`);
  }
  await admin.pool.end();
});

describe("steg 28: PostgreSQL utan PostGIS", () => {
  it("skapar en ny databas utan PostGIS och utan kolumner av tilläggstyper", async () => {
    const { db, pool } = await freshDatabase();
    await migrate(db, { migrationsFolder: migrations });
    expect(await scalar(pool, "SELECT string_agg(extname, ',' ORDER BY extname) AS value FROM pg_extension")).toBe("plpgsql");
    expect(await extensionTypedColumns(pool)).toBe("0");
    expect(await scalar(pool, `SELECT count(*)::text AS value FROM drizzle.__drizzle_migrations`)).toBe(String((await journalTimes()).length));
  });

  it("uppgraderar en databas från före steg 28 med PostGIS och anmälda utan att något försvinner", async () => {
    const { db, pool } = await freshDatabase();
    // Den gamla baslinjen skapade PostGIS. Finns tillägget på servern (lokalt) skapas det här likadant; på postgres:17
    // (CI) finns det inte, och då provas resten: redan körda migrationer körs inte om och 0007 körs.
    const postgisAvailable = await scalar(pool, "SELECT count(*)::text AS value FROM pg_available_extensions WHERE name = 'postgis'");
    if (postgisAvailable === "1") await pool.query("CREATE EXTENSION postgis WITH SCHEMA public");
    const before28 = await migrationsBeforeStep28();
    try {
      await migrate(db, { migrationsFolder: before28 });
    } finally {
      await rm(before28, { recursive: true, force: true });
    }
    // Dagens avläsningskod läser tävlingens rättningar (steg 31, 0009); en tom tabell räcker för den gamla databasen.
    await pool.query(`CREATE TABLE race_station_correction (id uuid, race_id uuid, kind text, station text, control_code integer,
      offset_ms integer, reason text, actor_account_id uuid, created_at timestamptz, removed_at timestamptz, removed_by_account_id uuid)`);
    // …och avläsningens check och clear (0009 lägger till kolumnerna om de saknas).
    await pool.query("ALTER TABLE card_readout ADD COLUMN check_punched_at timestamptz, ADD COLUMN clear_punched_at timestamptz");
    // …och övningsstationens märkning (steg 44, 0019 lägger till kolumnen om den saknas).
    await pool.query("ALTER TABLE card_readout ADD COLUMN simulated boolean NOT NULL DEFAULT false");
    // …och tävlingsinfon, bricka i den publika startlistan och löpande startlista (steg 33, 0011/0012 lägger till kolumnerna om de saknas).
    await pool.query(`ALTER TABLE race ADD COLUMN public_start_list_card_numbers boolean NOT NULL DEFAULT true,
      ADD COLUMN info text, ADD COLUMN first_start_time text, ADD COLUMN start_list_live boolean NOT NULL DEFAULT false`);
    // …och självregistreringen (steg 41, 0018 lägger till kolumnerna om de saknas).
    await pool.query("ALTER TABLE race ADD COLUMN self_registration boolean NOT NULL DEFAULT false");
    await pool.query("ALTER TABLE entry ADD COLUMN self_registered_at timestamptz");
    // …och gafflingsstrukturen (steg 49, 0023 lägger till kolumnerna om de saknas).
    await pool.query("ALTER TABLE course ADD COLUMN forking_mode text NOT NULL DEFAULT 'BALANCED'");
    await pool.query("ALTER TABLE course_version ADD COLUMN forking jsonb");
    await pool.query("ALTER TABLE course_variant ADD COLUMN length_meters integer");
    await pool.query("ALTER TABLE control ADD COLUMN latitude double precision, ADD COLUMN longitude double precision");
    await pool.query("ALTER TABLE course ADD COLUMN start_position jsonb, ADD COLUMN finish_position jsonb");
    // …och banhemligheten och kartlägena (steg 52, 0026 lägger till kolumnerna om de saknas).
    await pool.query("ALTER TABLE race ADD COLUMN courses_public_at timestamptz, ADD COLUMN course_map_scale integer");
    await pool.query("ALTER TABLE control ADD COLUMN map_x double precision, ADD COLUMN map_y double precision");
    await pool.query("ALTER TABLE course ADD COLUMN start_map_position jsonb, ADD COLUMN finish_map_position jsonb");
    // …och reserven för kartorna (steg 61, 0029 lägger till kolumnen om den saknas).
    await pool.query("ALTER TABLE race ADD COLUMN map_reserve jsonb");
    // …och träningsgruppen (steg 68, 0035 lägger till kolumnerna om de saknas och nycklarna efteråt).
    await pool.query("ALTER TABLE event ADD COLUMN training_group_id uuid, ADD COLUMN training_group_series_id uuid");
    // …och ADR-0186 (0040 lägger till kolumnerna om de saknas): valen före start och bekräftad e-post.
    await pool.query("ALTER TABLE race ADD COLUMN public_variant_timing text NOT NULL DEFAULT 'AFTER_START', ADD COLUMN public_map_timing text NOT NULL DEFAULT 'AFTER_START'");
    await pool.query("ALTER TABLE user_account ADD COLUMN email_verified_at timestamptz");
    // …och ADR-0187 (0041 lägger till kolumnen om den saknas): när säkerhetskopian senast laddades ner.
    await pool.query("ALTER TABLE race ADD COLUMN last_backup_at timestamptz");
    // …och ADR-0189 (0045 lägger till kolumnerna om de saknas): anonymiseringen och gallringen.
    await pool.query("ALTER TABLE race ADD COLUMN personal_data_removed_at timestamptz");
    await pool.query("ALTER TABLE entry ADD COLUMN anonymized_at timestamptz");
    // …och ADR-0198 (0064 lägger till kolumnen om den saknas): bortvalda varianter per banversion.
    await pool.query("ALTER TABLE course_version ADD COLUMN excluded_variants jsonb");
    // …och demoläget del 2 (0108 lägger till kolumnen om den saknas): gästkontot.
    await pool.query("ALTER TABLE user_account ADD COLUMN guest_expires_at timestamptz");
    // Kontots egna gränser (migration 0118): kolumnerna behövs för att lägga in kontot med dagens schema.
    await pool.query("ALTER TABLE user_account ADD COLUMN map_quota_mb integer, ADD COLUMN geo_tiles_per_month integer");
    // …och gränsen för återskapbart (migration 0133, ADR-0229).
    await pool.query("ALTER TABLE user_account ADD COLUMN regenerable_quota_mb integer");
    // …och betald på plats (migration 0156 lägger till kolumnerna om de saknas, ADR-0170 tillägg 2026-12-01).
    await pool.query("ALTER TABLE race ADD COLUMN paid_on_site boolean NOT NULL DEFAULT false");
    await pool.query("ALTER TABLE race ADD COLUMN self_registration_maps_only boolean NOT NULL DEFAULT false");
    await pool.query("ALTER TABLE entry ADD COLUMN paid_on_site_at timestamptz, ADD COLUMN paid_on_site_by_account_id uuid");
    // …och avanmälda och återbud (migration 0158 lägger till kolumnerna om de saknas, ADR-0170 tillägg 2026-12-05).
    await pool.query("ALTER TABLE race ADD COLUMN entry_deadline timestamptz");
    await pool.query(`ALTER TABLE entry ADD COLUMN withdrawal_kind text, ADD COLUMN withdrawal_seen_at timestamptz,
      ADD COLUMN withdrawal_source text, ADD COLUMN dns_kept_at timestamptz`);
    // …och önskade brickbyten (migration 0160 lägger till kolumnen om den saknas).
    await pool.query("ALTER TABLE race ADD COLUMN card_change_wishes boolean NOT NULL DEFAULT false");
    const { ids, cards } = await seedRace(db, pool);
    await ingest(db, ids.race, [run(cards.ada, "10:02:00", 30), run(cards.bo, "10:05:00", 41)]);
    await pool.query("DROP TABLE race_station_correction");
    const data = await fingerprint(pool);
    expect(data).toMatch(/^5\|2\|[1-9]\d*\|/);

    // Databasen skapades med en äldre glibc (postgis/postgis:17-3.5 = Debian bullseye): 0007 bygger om och uppdaterar.
    const superuser = await scalar(pool, "SELECT rolsuper::text AS value FROM pg_roles WHERE rolname = current_user");
    const actual = await scalar(pool, "SELECT pg_database_collation_actual_version(oid) AS value FROM pg_database WHERE datname = current_database()");
    const simulateOldGlibc = superuser === "true" && actual !== null;
    if (simulateOldGlibc) await pool.query("UPDATE pg_database SET datcollversion = '2.31' WHERE datname = current_database()");

    await migrate(db, { migrationsFolder: migrations });
    expect(await fingerprint(pool)).toBe(data);
    expect(await scalar(pool, "SELECT count(*)::text AS value FROM pg_extension WHERE extname = 'postgis'")).toBe("0");
    expect(await scalar(pool, "SELECT to_regclass('public.spatial_ref_sys')::text AS value")).toBeNull();
    expect(await scalar(pool, `SELECT string_agg(created_at::text, ',' ORDER BY id) AS value FROM drizzle.__drizzle_migrations`))
      .toBe((await journalTimes()).join(","));
    if (simulateOldGlibc) {
      expect(await scalar(pool, "SELECT datcollversion AS value FROM pg_database WHERE datname = current_database()")).toBe(actual);
    }

    // En andra körning gör ingenting.
    await migrate(db, { migrationsFolder: migrations });
    expect(await scalar(pool, `SELECT count(*)::text AS value FROM drizzle.__drizzle_migrations`)).toBe(String((await journalTimes()).length));
    expect(await fingerprint(pool)).toBe(data);
  });
});
