import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { rankClassesByCourseFit, type RaceSnapshot } from "@o-tid/domain";
import { registerReadoutCard } from "../../src/readout-registration";
import { readReadoutPackageAsAdmin } from "../../src/readout-station";
import { editCourseAsAdmin } from "../../src/course-edit";
import { auth, ingest, NOW, run, seedRace } from "./steg-25-fixtures";

/**
 * «Ny bana från stämplingarna» (PLAN.md steg 29 punkt 5, ägaren 2026-12-06): en okänd bricka blir en ny bana och klass med
 * avläsningssidans id:n, i samma köade begäran som direktanmälan. Bara admin; samma id = samma bana; en senare redigering av
 * banan räknar om de avlästa.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL krävs");
const { db, pool } = createDatabase(url);
beforeAll(async () => migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname }));
afterAll(async () => pool.end());

/** En bricka som stämplat 41, 42, 42 (dubbelstämpling) och 43. */
function card(cardNumber: string, start: string) {
  const value = run(cardNumber, start, 40);
  const at = (minute: number) => new Date(Date.parse(value.startPunchedAt) + minute * 60_000).toISOString();
  return { ...value, punches: [{ code: 41, punchedAt: at(10) }, { code: 42, punchedAt: at(20) }, { code: 42, punchedAt: at(20.2) },
    { code: 43, punchedAt: at(30) }] };
}

function request(classId: string, cardNumber: string, givenName: string, newCourse?: Record<string, unknown>) {
  const requestId = randomUUID();
  return { idempotencyKey: `readout-registration:${requestId}`, request: { formatVersion: 1 as const, requestId, cardNumber, classId,
    givenName, familyName: "Ny", organisationName: null, ...(newCourse ? { newCourse } : {}) } };
}

const revisions = async (entryId: string) => (await pool.query<{ cause: string; status: string }>(
  "SELECT cause,status FROM result_revision WHERE entry_id=$1 ORDER BY revision", [entryId])).rows;

describe("ny bana från stämplingarna", () => {
  it("skapar bana, klass och deltagare ur avläsningen; samma begäran igen ändrar inget; nästa bricka hittar banan", async () => {
    const { ids, admin } = await seedRace(db, pool);
    const [ack] = await ingest(db, ids.race, [card("7900201", "11:00:00")]);
    expect(ack).toMatchObject({ serverResult: { status: "UNKNOWN_CARD" } });
    const course = { courseId: randomUUID(), courseVersionId: randomUUID(), courseName: "Bana 2", className: "Öppen", controlCodes: [41, 42, 43] };
    const classId = randomUUID();
    const first = request(classId, "7900201", "Nora", course);
    const created = await registerReadoutCard(db, { ...admin, ...first }, NOW);
    if (created.status !== "registered") throw new Error(created.status);
    // «Öppen» fanns redan (med en annan bana): klassen får nästa lediga namn.
    expect(created.response).toMatchObject({ outcome: "CREATED", className: "Öppen 2", linkedResult: { status: "OK" },
      createdCourse: { courseId: course.courseId, courseName: "Bana 2", classId, className: "Öppen 2", created: true } });
    expect((await pool.query<{ code: number }>("SELECT c.code FROM course_control cc JOIN control c ON c.id=cc.control_id WHERE cc.course_version_id=$1 ORDER BY cc.sequence",
      [course.courseVersionId])).rows.map((row) => row.code)).toEqual([41, 42, 43]);
    expect((await pool.query("SELECT start_rule FROM class WHERE id=$1", [classId])).rows).toEqual([{ start_rule: "PUNCH" }]);

    // Kön skickar om efter ett tappat svar: samma kvitto, ingen ny bana, klass eller deltagare.
    const replay = await registerReadoutCard(db, { ...admin, ...first }, NOW);
    expect(replay).toEqual({ status: "registered", response: { ...created.response, replayed: true } });
    expect((await pool.query("SELECT 1 FROM course WHERE race_id=$1", [ids.race])).rowCount).toBe(2);
    expect((await pool.query("SELECT 1 FROM class WHERE race_id=$1", [ids.race])).rowCount).toBe(3);
    expect((await pool.query("SELECT 1 FROM entry WHERE race_id=$1 AND given_name='Nora'", [ids.race])).rowCount).toBe(1);

    // Paketet: nästa bricka med samma stämplingar passar den nya klassen först, och admin ser knappen.
    const pkg = await readReadoutPackageAsAdmin(db, admin, NOW);
    if (pkg.status !== "ok") throw new Error(pkg.status);
    expect(pkg.response.viewerRole).toBe("ADMIN");
    const next = card("7900202", "11:05:00");
    expect(rankClassesByCourseFit(next.punches, pkg.response.raceSnapshot as RaceSnapshot)[0]).toMatchObject({ classId, ok: true });

    // En begäran från en annan dator utan nät med samma id:n (samma bana) skapar inget nytt.
    const again = await registerReadoutCard(db, { ...admin, ...request(classId, "7900202", "Olle", { ...course, courseName: "Bana 3" }) }, NOW);
    if (again.status !== "registered") throw new Error(again.status);
    expect(again.response.createdCourse).toEqual({ courseId: course.courseId, courseName: "Bana 2", classId, className: "Öppen 2", created: false });
    expect((await pool.query("SELECT 1 FROM course WHERE race_id=$1", [ids.race])).rowCount).toBe(2);
    const [nextAck] = await ingest(db, ids.race, [next]);
    expect(nextAck).toMatchObject({ serverResult: { status: "OK" } });
  });

  it("funktionären nekas på servern och inget skapas; funktionären ser inte knappen", async () => {
    const { ids } = await seedRace(db, pool);
    const functionary = await auth(db, ids.race, "FUNCTIONARY");
    const course = { courseId: randomUUID(), courseVersionId: randomUUID(), courseName: "Bana 2", className: "Öppen", controlCodes: [41, 42, 43] };
    const denied = await registerReadoutCard(db, { ...functionary, ...request(randomUUID(), "7900211", "Pia", course) }, NOW);
    expect(denied).toEqual({ status: "forbidden" });
    expect((await pool.query("SELECT 1 FROM course WHERE id=$1", [course.courseId])).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM entry WHERE race_id=$1 AND given_name='Pia'", [ids.race])).rowCount).toBe(0);
    const pkg = await readReadoutPackageAsAdmin(db, functionary, NOW);
    expect(pkg.status === "ok" && pkg.response.viewerRole).toBe("FUNCTIONARY");
    // Direktanmälan utan ny bana går som förut.
    expect((await registerReadoutCard(db, { ...functionary, ...request(ids.free, "7900211", "Pia") }, NOW)).status).toBe("registered");
  });

  it("ett id från ett annat lopp är en konflikt", async () => {
    const first = await seedRace(db, pool);
    const second = await seedRace(db, pool);
    const course = { courseId: first.ids.course, courseVersionId: randomUUID(), courseName: "Bana 2", className: "Öppen", controlCodes: [41] };
    expect((await registerReadoutCard(db, { ...second.admin, ...request(randomUUID(), "7900221", "Kim", course) }, NOW)).status).toBe("conflict");
  });

  it("en senare redigering av banan räknar om löparens resultat", async () => {
    const { ids, admin } = await seedRace(db, pool);
    await ingest(db, ids.race, [card("7900231", "11:00:00")]);
    const course = { courseId: randomUUID(), courseVersionId: randomUUID(), courseName: "Bana 2", className: "Kvällen", controlCodes: [41, 42, 43] };
    const created = await registerReadoutCard(db, { ...admin, ...request(randomUUID(), "7900231", "Rut", course) }, NOW);
    if (created.status !== "registered") throw new Error(created.status);
    const entryId = created.response.entryId;
    expect(await revisions(entryId)).toEqual([{ cause: "UNKNOWN_READOUT_RESOLUTION", status: "OK" }]);
    const requestId = randomUUID();
    const edited = await editCourseAsAdmin(db, { ...admin, idempotencyKey: `course-edit:${requestId}`,
      request: { formatVersion: 1, requestId, courseId: course.courseId, controlCodes: [41, 42, 44], confirmResultChanges: true } }, NOW);
    expect(edited.status).toBe("edited");
    expect(await revisions(entryId)).toEqual([{ cause: "UNKNOWN_READOUT_RESOLUTION", status: "OK" },
      { cause: "EXPLICIT_RECALCULATION", status: "MP" }]);
  });
});
