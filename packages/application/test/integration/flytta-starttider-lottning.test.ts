import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { applyRaceCorrectionAsAdmin, previewRaceCorrectionAsAdmin } from "../../src/race-corrections";
import { commitStartDrawAsAdmin, previewStartDrawAsAdmin } from "../../src/start-draw";
import { assignLateStartTime, directEntryStartTime, fillMassStartTimes, loadMassStarts, loadStartListFacts } from "../../src/start-draw-basis";
import { ingest, NOW, RACE_DATE, run, seedRace } from "./steg-25-fixtures";

/**
 * Fel 2026-12-01: "Flytta starttider" flyttade löparnas tider men inte klassens lottning, så att efteranmälda, nya från
 * Eventor och direktanmälda i en klass med masstart fick masstartens gamla tid. Lottningen flyttas nu med.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL krävs för vald isolerad testdatabas");
const { db, pool } = createDatabase(url);
beforeAll(async () => migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname }));
afterAll(async () => pool.end());

type Seeded = Awaited<ReturnType<typeof seedRace>>;
const at = (clock: string) => `${RACE_DATE}T${clock}:00.000Z`;
const BEFORE_START = new Date(at("08:00"));

async function draw({ ids, admin }: Seeded, method: "MINUTE" | "MASS", vacancies: number) {
  const settings = { firstStartTime: at("10:00"), clubSeparation: false,
    classes: [{ classId: ids.fixed, method, intervalMinutes: 2, vacancies: { kind: "COUNT" as const, value: vacancies } }] };
  const shown = await previewStartDrawAsAdmin(db, { ...admin, request: { formatVersion: 1, ...settings } }, NOW);
  if (shown.status !== "ok") throw new Error(`Förhandsvisningen saknas: ${shown.status}`);
  const requestId = randomUUID();
  const drawn = await commitStartDrawAsAdmin(db, { ...admin, idempotencyKey: `start-draw:${requestId}`, request: { formatVersion: 1,
    requestId, seed: shown.response.seed, ...settings, confirmChanges: shown.response.requiresConfirmation } }, NOW);
  if (drawn.status !== "drawn") throw new Error(`Lottningen sparades inte: ${drawn.status}`);
}

async function shift({ ids, admin }: Seeded, offsetSeconds: number) {
  const correction = { action: "SHIFT_START_TIMES" as const, classId: ids.fixed, offsetSeconds, reason: "Starten försenad" };
  const preview = await previewRaceCorrectionAsAdmin(db, { ...admin, request: { formatVersion: 1, correction } }, NOW);
  if (preview.status !== "ok") throw new Error(`Förhandsvisningen misslyckades: ${preview.status}`);
  const applied = await applyRaceCorrectionAsAdmin(db, { ...admin, request: { formatVersion: 1, requestId: randomUUID(),
    expectedPreviewHash: preview.response.previewHash, correction } }, NOW);
  if (applied.status !== "applied") throw new Error(`Sparandet misslyckades: ${applied.status}`);
  return applied.response;
}

async function startDrawId(classId: string) {
  return (await pool.query<{ id: string }>("SELECT start_draw_id AS id FROM class WHERE id = $1", [classId])).rows[0]!.id;
}

async function latestElapsed(raceId: string, entryId: string) {
  const { rows } = await pool.query<{ evaluation: { elapsedMs?: number } }>(
    "SELECT evaluation FROM result_revision WHERE race_id = $1 AND entry_id = $2 ORDER BY revision DESC LIMIT 1", [raceId, entryId]);
  return rows[0]!.evaluation.elapsedMs;
}

describe("Flytta starttider flyttar klassens lottning", () => {
  it("masstart: efteranmäld, direktanmäld, avläsningspaketet och nya utan tid får den nya tiden; flytta tillbaka", async () => {
    const seeded = await seedRace(db, pool);
    const { ids, cards } = seeded;
    await draw(seeded, "MASS", 0);
    const original = await startDrawId(ids.fixed);
    // Ada startar i själva verket 10:15 och springer 30 min; före flytten räknas 45 min från masstarten 10:00.
    await ingest(db, ids.race, [run(cards.ada, "10:15:00", 30)]);
    expect(await latestElapsed(ids.race, ids.ada)).toBe(45 * 60_000);

    const applied = await shift(seeded, 900);
    expect(applied.recalculatedCount).toBe(1);
    expect(await latestElapsed(ids.race, ids.ada)).toBe(30 * 60_000);
    const moved = await startDrawId(ids.fixed);
    expect(moved).not.toBe(original);

    await db.transaction(async (tx) => {
      expect((await assignLateStartTime(tx, ids.race, ids.fixed, BEFORE_START))?.toISOString()).toBe(at("10:15"));
    });
    expect((await directEntryStartTime(db, ids.race, ids.fixed))?.toISOString()).toBe(at("10:15"));
    expect(await loadMassStarts(db, ids.race)).toEqual([{ classId: ids.fixed, startTime: at("10:15") }]);
    // En ny löpare utan tid (som efter en Eventor-uppdatering) får masstartens nya tid.
    const ny = randomUUID();
    await pool.query("INSERT INTO entry(id,race_id,class_id,given_name,family_name) VALUES($1,$2,$3,'Ny','Ek')", [ny, ids.race, ids.fixed]);
    expect(await db.transaction(async (tx) => fillMassStartTimes(tx, ids.race))).toBe(1);
    const filled = await pool.query<{ time: Date }>("SELECT fixed_start_time AS time FROM entry WHERE id = $1", [ny]);
    expect(filled.rows[0]!.time.toISOString()).toBe(at("10:15"));

    // Den gamla lottningen står kvar orörd som historik.
    const old = await pool.query<{ time: Date }>("SELECT first_start_time AS time FROM start_draw_class WHERE draw_id = $1", [original]);
    expect(old.rows[0]!.time.toISOString()).toBe(at("10:00"));
    const record = await pool.query<{ request: { kind: string; movedFromDrawId: string } }>(
      "SELECT request FROM start_draw_request WHERE id = $1", [moved]);
    expect(record.rows[0]!.request).toMatchObject({ kind: "START_TIME_SHIFT", movedFromDrawId: original });

    // Ångra = flytta tillbaka: lottningen och Adas tid följer med.
    await shift(seeded, -900);
    expect(await loadMassStarts(db, ids.race)).toEqual([{ classId: ids.fixed, startTime: at("10:00") }]);
    expect(await latestElapsed(ids.race, ids.ada)).toBe(45 * 60_000);
  });

  it("minutstart: vakanserna flyttas och en efteranmäld får en vakant tid i den flyttade lottningen", async () => {
    const seeded = await seedRace(db, pool);
    const { ids } = seeded;
    await draw(seeded, "MINUTE", 2);
    const vacant = async () => (await loadStartListFacts(db, ids.race)).get(ids.fixed)!.vacancies;
    const before = await vacant();
    expect(before).toHaveLength(2);
    await shift(seeded, 600);
    const after = await vacant();
    expect(after).toEqual(before.map(time => new Date(Date.parse(time) + 600_000).toISOString()));
    const late = await db.transaction(async (tx) => assignLateStartTime(tx, ids.race, ids.fixed, BEFORE_START));
    expect(after).toContain(late?.toISOString());
  });
});
