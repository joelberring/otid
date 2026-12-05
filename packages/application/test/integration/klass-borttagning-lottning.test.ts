import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { removeClassAsAdmin, removeEntryAsAdmin } from "../../src/race-removal";
import { purgeRows } from "../../src/purge";
import { forkedRace } from "./anvandartest-block1-fixtures";

/**
 * En klass med masstart eller lottning pekar på sin gällande lottning, och lottningens rad pekar på klassen. Borttagningen
 * såg det som en cykel och svarade med ett serverfel (ägaren 2026-12-05: «Kunde inte nå servern» när en tom testklass togs bort).
 */
const base = process.env.TEST_DATABASE_URL!;
const admin = createDatabase(base);
const databaseName = `otid_klassbort_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base); url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
beforeAll(async () => { await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname }); });
afterAll(async () => { await pool.end(); await admin.pool.query(`DROP DATABASE "${databaseName}"`); await admin.pool.end(); });
describe("ta bort en klass som har en lottning", () => {
  it("en tom klass med masstart och en tom klass med minutstart kan tas bort", async () => {
    const { proof, classes } = await forkedRace(db, pool);
    for (const name of ["H21", "D21"] as const) {
      const rows = (await pool.query<{ id: string; version: number }>("select id, version from entry where class_id = $1", [classes[name]])).rows;
      for (const row of rows) {
        const requestId = randomUUID();
        const r = await removeEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-removal:${requestId}`,
          request: { formatVersion: 1, requestId, entryId: row.id, expectedEntryVersion: row.version, mode: "DELETE" } });
        expect(r.status).toBe("saved");
      }
      const requestId = randomUUID();
      const result = await removeClassAsAdmin(db, { ...proof, idempotencyKey: `class-removal:${requestId}`,
        request: { formatVersion: 1, requestId, classId: classes[name] } });
      if (result.status !== "saved") throw new Error(result.status);
      expect(result.response.result).toEqual({ outcome: "DELETED" });
      expect((await pool.query("select 1 from class where id = $1", [classes[name]])).rowCount).toBe(0);
    }
  });

  it("hela tävlingen med lottade klasser kan tas bort", async () => {
    const { proof } = await forkedRace(db, pool);
    const eventId = (await pool.query<{ event_id: string }>("select event_id from race where id = $1", [proof.raceId])).rows[0]!.event_id;
    await db.transaction(async (tx) => { await purgeRows(tx, "event", [eventId]); });
    expect((await pool.query("select 1 from race where id = $1", [proof.raceId])).rowCount).toBe(0);
  });
});
