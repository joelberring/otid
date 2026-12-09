import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import type { EntryTransferRequest } from "@o-tid/contracts";
import {
  dismissUnknownReadoutsAsAdmin, listEntryTransfersAsAdmin, listResultFinalizationCandidatesAsAdmin,
  listUnknownReadoutResolutionCandidatesAsAdmin, previewEntryTransferAsAdmin, readResultsOfficialAsAdmin, resolveUnknownReadoutAsAdmin,
  setResultsOfficialAsAdmin, transferEntryAsAdmin
} from "../../src";
import { ingestDeviceBatch } from "../../src/ingest";
import { contentHash } from "../../src/serialization";
import { raceLogin } from "./accounts";

/**
 * Ägarens tre fel efter Stockholm by Night 2026-12-09 (namn och brickor är påhittade):
 * 1. Okända avläsningar (provstämplingar) kan avfärdas och ångras, och okända brickor stoppar inte att resultaten blir
 *    klara när arrangören uttryckligen fastställer ändå. En koppling efteråt gör resultaten preliminära igen.
 * 2. Byt klass efter avläsning i ett steg: varianten väljs ur stämplingarna och resultatet räknas om direkt.
 * 3. Starttiden följer nya klassens startsätt: klassens gemensamma start, löparens tilldelade tid eller startstämplingen.
 */
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL krävs för en uttryckligen isolerad testdatabas");
const { db, pool } = createDatabase(url);
const DAY = "2026-12-09";
const now = new Date(`${DAY}T22:00:00Z`);
beforeAll(async () => migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname }));
afterAll(async () => pool.end());

type Auth = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };
async function auth(raceId: string, role: "ADMIN" | "FUNCTIONARY" = "ADMIN"): Promise<Auth> {
  const login = await raceLogin(db, raceId, role, now);
  return { raceId, sessionToken: login.sessionToken, csrfCookie: login.csrfToken, csrfHeader: login.csrfToken };
}
const at = (clock: string) => `${DAY}T${clock}Z`;
function payload(cardNumber: string, start: string | null, finish: string, codes: readonly number[]) {
  const startMs = Date.parse(at(start ?? "17:00:00")), finishMs = Date.parse(at(finish));
  return { cardNumber, ...(start ? { startPunchedAt: at(start) } : {}), finishPunchedAt: at(finish),
    punches: codes.map((code, index) => ({ code, punchedAt: new Date(startMs + (finishMs - startMs) * (index + 1) / (codes.length + 1)).toISOString() })) };
}
async function ingest(raceId: string, payloads: ReturnType<typeof payload>[]) {
  const deviceId = randomUUID();
  const result = await ingestDeviceBatch(db, raceId, { deviceId, sessionId: deviceId, packageVersion: 1, firstSequence: 1,
    lastSequence: payloads.length, events: payloads.map((value, index) => ({ localSequence: index + 1,
      stationReceivedAt: new Date(Date.parse(value.finishPunchedAt) + 30_000 + index * 1_000).toISOString(),
      transport: "simulator" as const, payload: value, contentHash: contentHash(value) })) });
  expect(result.acknowledgements.every(row => row.status === "stored")).toBe(true);
}

async function race(name: string) {
  const eventId = randomUUID(), raceId = randomUUID();
  await pool.query("INSERT INTO event(id,name,starts_on,time_zone) VALUES($1,$2,$3,'Europe/Stockholm')", [eventId, name, DAY]);
  await pool.query("INSERT INTO race(id,event_id,name,race_date) VALUES($1,$2,$3,$4)", [raceId, eventId, name, DAY]);
  const controls = new Map<number, string>();
  for (const code of [31, 32, 33, 34]) {
    const id = randomUUID(); controls.set(code, id);
    await pool.query("INSERT INTO control(id,race_id,code) VALUES($1,$2,$3)", [id, raceId, code]);
  }
  return { raceId, controls };
}
async function course(raceId: string, controls: Map<number, string>, name: string, codes: number[], variants: Record<string, number[]> = {}) {
  const courseId = randomUUID(), versionId = randomUUID();
  await pool.query("INSERT INTO course(id,race_id,name) VALUES($1,$2,$3)", [courseId, raceId, name]);
  await pool.query("INSERT INTO course_version(id,course_id,version) VALUES($1,$2,1)", [versionId, courseId]);
  for (const [index, code] of codes.entries()) {
    await pool.query("INSERT INTO course_control(course_version_id,control_id,sequence) VALUES($1,$2,$3)", [versionId, controls.get(code), index + 1]);
  }
  for (const [sequence, [code, variantCodes]] of Object.entries(variants).entries()) {
    const variantId = randomUUID();
    await pool.query("INSERT INTO course_variant(id,course_version_id,code,sequence) VALUES($1,$2,$3,$4)", [variantId, versionId, code, sequence + 1]);
    for (const [index, control] of variantCodes.entries()) {
      await pool.query("INSERT INTO course_variant_control(course_variant_id,control_id,sequence) VALUES($1,$2,$3)",
        [variantId, controls.get(control), index + 1]);
    }
  }
  return versionId;
}
async function addClass(raceId: string, name: string, versionId: string, startRule: "FIXED" | "PUNCH") {
  const id = randomUUID();
  await pool.query("INSERT INTO class(id,race_id,name,course_version_id,start_rule) VALUES($1,$2,$3,$4,$5)", [id, raceId, name, versionId, startRule]);
  return id;
}
async function addEntry(raceId: string, classId: string, given: string, start: string | null, card?: string) {
  const id = randomUUID();
  await pool.query("INSERT INTO entry(id,race_id,class_id,given_name,family_name,fixed_start_time) VALUES($1,$2,$3,$4,'Fiktiv',$5)",
    [id, raceId, classId, given, start ? at(start) : null]);
  if (card) await pool.query("INSERT INTO card_assignment(race_id,entry_id,card_number) VALUES($1,$2,$3)", [raceId, id, card]);
  return id;
}
function markOfficial(admin: Auth, acceptUnknownReadouts = false) {
  const requestId = randomUUID();
  return setResultsOfficialAsAdmin(db, { ...admin, idempotencyKey: `results-official:${requestId}`,
    request: { formatVersion: 1, requestId, action: "OFFICIAL", ...(acceptUnknownReadouts ? { acceptUnknownReadouts: true } : {}) } }, now);
}
function dismiss(admin: Auth, readoutIds: string[], action: "DISMISS" | "UNDO" = "DISMISS", requestId = randomUUID()) {
  return dismissUnknownReadoutsAsAdmin(db, { ...admin, request: { formatVersion: 1, requestId, action, readoutIds } }, now);
}
async function unknownCount(admin: Auth) {
  const listed = await listResultFinalizationCandidatesAsAdmin(db, admin, now);
  if (listed.status !== "ok") throw new Error(listed.status);
  return listed.response.race.unresolvedUnknownCardReadoutCount;
}

describe("efter Stockholm by Night: okända brickor", () => {
  it("avfärdar provstämplingar (en eller alla med samma bricka), ångrar och fastställer ändå med uttrycklig bekräftelse", async () => {
    const { raceId, controls } = await race("Natt efteråt 1");
    const version = await course(raceId, controls, "Kort", [31, 32]);
    const open = await addClass(raceId, "Öppen", version, "PUNCH");
    await addEntry(raceId, open, "Ada", null, "9100001");
    await ingest(raceId, [payload("9100001", "18:00:00", "18:30:00", [31, 32]),
      // Provanmälan: samma påhittade bricka tre gånger med en eller ingen stämpling, och en riktig löpning med en okänd bricka.
      payload("9200001", "17:01:00", "17:01:30", []), payload("9200001", "17:02:00", "17:02:30", [31]),
      payload("9200001", "17:03:00", "17:03:30", []), payload("9200002", "18:05:00", "18:41:00", [31, 32])]);
    const admin = await auth(raceId), functionary = await auth(raceId, "FUNCTIONARY");

    const listed = await listUnknownReadoutResolutionCandidatesAsAdmin(db, admin, now);
    if (listed.status !== "ok") throw new Error(listed.status);
    expect(listed.response.readouts).toHaveLength(4);
    expect(listed.response.readouts.filter(row => row.cardNumber === "9200001").map(row => row.punchCount).sort()).toEqual([0, 0, 1]);
    expect(listed.response.readouts.find(row => row.cardNumber === "9200002")?.punchCount).toBe(2);
    expect(await unknownCount(admin)).toBe(4);
    const trial = listed.response.readouts.filter(row => row.cardNumber === "9200001").map(row => row.id);

    // Funktionären avfärdar inte; en okänd id eller en tom lista är fel.
    expect((await dismiss(functionary, trial)).status).toBe("forbidden");
    expect((await dismiss(admin, [randomUUID()])).status).toBe("conflict");
    expect((await dismiss(admin, [])).status).toBe("invalid-request");

    const requestId = randomUUID();
    const dismissed = await dismiss(admin, trial, "DISMISS", requestId);
    expect(dismissed).toMatchObject({ status: "saved", response: { replayed: false, action: "DISMISS" } });
    expect(await dismiss(admin, trial, "DISMISS", requestId)).toMatchObject({ status: "saved", response: { replayed: true } });
    expect((await dismiss(admin, [trial[0]!])).status).toBe("conflict");
    expect(await unknownCount(admin)).toBe(1);
    const after = await listUnknownReadoutResolutionCandidatesAsAdmin(db, admin, now);
    if (after.status !== "ok") throw new Error(after.status);
    expect(after.response.readouts.map(row => row.cardNumber)).toEqual(["9200002"]);
    expect(after.response.dismissed?.map(row => row.id).sort()).toEqual([...trial].sort());
    expect(after.response.dismissed?.every(row => row.dismissedAt === now.toISOString())).toBe(true);
    const audit = await pool.query("SELECT entity_id FROM audit_event WHERE race_id=$1 AND action='UNKNOWN_READOUT_DISMISSED'", [raceId]);
    expect(audit.rowCount).toBe(3);

    // En avfärdad avläsning kopplas inte förrän avfärdandet ångras.
    const linkId = randomUUID();
    expect((await resolveUnknownReadoutAsAdmin(db, { ...admin, idempotencyKey: `unknown-readout-resolution:${linkId}`,
      request: { formatVersion: 1, requestId: linkId, target: "NEW_ENTRY", readoutId: trial[0]!, cardNumber: "9200001",
        expectedEngineVersion: listed.response.engineVersion, classId: open, expectedCourseVersionId: version,
        givenName: "Prov", familyName: "Fiktiv", organisationName: null } }, now)).status).toBe("conflict");
    expect(await dismiss(admin, [trial[0]!], "UNDO")).toMatchObject({ status: "saved", response: { action: "UNDO" } });
    expect(await unknownCount(admin)).toBe(2);
    expect((await dismiss(admin, [trial[0]!], "UNDO")).status).toBe("conflict");
    expect((await dismiss(admin, [trial[0]!])).status).toBe("saved");
    expect((await pool.query("SELECT 1 FROM unknown_readout_dismissal WHERE readout_id=$1", [trial[0]])).rowCount).toBe(2);
    expect(await unknownCount(admin)).toBe(1);

    // Den riktiga okända löpningen hindrar tills arrangören fastställer ändå.
    const blocked = await markOfficial(admin);
    expect(blocked).toMatchObject({ status: "saved", response: { result: { outcome: "BLOCKED",
      raceBlockers: ["UNKNOWN_CARD_UNRESOLVED"], unknownReadoutCount: 1, classes: [] } } });
    const official = await markOfficial(admin, true);
    expect(official).toMatchObject({ status: "saved", response: { result: { outcome: "OFFICIAL", unknownReadoutsAccepted: 1 } } });
    const marked = await pool.query<{ after: { unknownReadoutsAccepted?: number } }>(
      "SELECT after FROM audit_event WHERE race_id=$1 AND action='RESULTS_MARKED_OFFICIAL'", [raceId]);
    expect(marked.rows.map(row => row.after.unknownReadoutsAccepted)).toEqual([1]);
    expect(await readResultsOfficialAsAdmin(db, admin, now)).toMatchObject({ status: "ok", response: { official: { current: true } } });

    // En koppling efteråt ger ett nytt resultat: resultaten visas som ändrade (preliminära) tills de fastställs igen.
    const real = after.response.readouts[0]!;
    const lateId = randomUUID();
    expect((await resolveUnknownReadoutAsAdmin(db, { ...admin, idempotencyKey: `unknown-readout-resolution:${lateId}`,
      request: { formatVersion: 1, requestId: lateId, target: "NEW_ENTRY", readoutId: real.id, cardNumber: "9200002",
        expectedEngineVersion: listed.response.engineVersion, classId: open, expectedCourseVersionId: version,
        givenName: "Sen", familyName: "Fiktiv", organisationName: null } }, now)).status).toBe("resolved");
    expect(await readResultsOfficialAsAdmin(db, admin, now)).toMatchObject({ status: "ok", response: { official: { current: false } } });
    expect(await unknownCount(admin)).toBe(0);
    expect(await markOfficial(admin)).toMatchObject({ status: "saved", response: { result: { outcome: "OFFICIAL" } } });
    expect(await readResultsOfficialAsAdmin(db, admin, now)).toMatchObject({ status: "ok", response: { official: { current: true } } });
  });
});

describe("efter Stockholm by Night: byt klass efter avläsning", () => {
  async function transferRace() {
    const { raceId, controls } = await race("Natt efteråt 2");
    const short = await course(raceId, controls, "Kort", [31, 32]);
    const forked = await course(raceId, controls, "Gaffel", [31, 33], { A: [31, 33], B: [31, 34] });
    const open = await addClass(raceId, "Öppen", short, "PUNCH");
    const fixedOwn = await addClass(raceId, "D21", short, "FIXED");
    const gaffel = await addClass(raceId, "H21 gaffel", forked, "FIXED");
    const minute = await addClass(raceId, "H21 minut", short, "FIXED");
    // Gaffelklassen har gemensam start 18:00 (alla har samma tid); minutklassen har olika tider.
    await addEntry(raceId, gaffel, "Gemensam1", "18:00:00"); await addEntry(raceId, gaffel, "Gemensam2", "18:00:00");
    await addEntry(raceId, minute, "Minut1", "18:01:00"); await addEntry(raceId, minute, "Minut2", "18:02:00");
    const fia = await addEntry(raceId, open, "Fia", null, "9300001");
    const gus = await addEntry(raceId, open, "Gus", null, "9300002");
    const hed = await addEntry(raceId, fixedOwn, "Hed", "18:07:00", "9300003");
    await ingest(raceId, [payload("9300001", "18:00:40", "18:40:00", [31, 34]), payload("9300002", "18:03:00", "18:33:00", [31, 32]),
      payload("9300003", null, "18:47:00", [31, 32])]);
    return { raceId, open, fixedOwn, gaffel, minute, short, forked, fia, gus, hed, admin: await auth(raceId) };
  }
  async function request(f: Awaited<ReturnType<typeof transferRace>>, entryId: string, targetClassId: string,
    fixedStartTime: string | null = null): Promise<EntryTransferRequest> {
    const listed = await listEntryTransfersAsAdmin(db, f.admin, now);
    if (listed.status !== "ok") throw new Error(listed.status);
    const entry = listed.response.entries.find(row => row.id === entryId)!;
    const target = listed.response.classes.find(row => row.id === targetClassId)!;
    return { formatVersion: 1, expectedEntryVersion: entry.version, expectedClassId: entry.classId,
      expectedFixedStartTime: entry.fixedStartTime, targetClassId, expectedTargetCourseVersionId: target.courseVersionId,
      expectedTargetStartRule: target.startRule, fixedStartTime };
  }
  async function revisions(entryId: string) {
    return (await pool.query<{ cause: string; status: string; evaluation: { classId: string; startTime: string; elapsedMs: number } }>(
      "SELECT cause,status,evaluation FROM result_revision WHERE entry_id=$1 ORDER BY revision", [entryId])).rows;
  }
  async function entry(entryId: string) {
    return (await pool.query<{ class_id: string; fixed_start_time: Date | null; course_variant_code: string | null }>(
      "SELECT class_id,fixed_start_time,course_variant_code FROM entry WHERE id=$1", [entryId])).rows[0]!;
  }

  it("väljer varianten ur stämplingarna, ger klassens gemensamma start och räknar om resultatet i samma steg", async () => {
    const f = await transferRace();
    expect((await revisions(f.fia)).map(row => row.status)).toEqual(["MP"]);
    const body = await request(f, f.fia, f.gaffel);
    const preview = await previewEntryTransferAsAdmin(db, { ...f.admin, entryId: f.fia, request: body }, now);
    expect(preview).toMatchObject({ status: "ok", response: { plan: {
      start: { source: "CLASS_START", fixedStartTime: "2026-12-09T18:00:00.000Z" },
      variant: { fit: "FITS", code: "B" },
      result: { before: { status: "MP" }, after: { status: "OK", reason: "COMPLETE", elapsedMs: 40 * 60_000 }, manualDecision: false } } } });
    // Förhandsvisningen ändrar inget.
    expect(await entry(f.fia)).toMatchObject({ class_id: f.open, fixed_start_time: null });
    const key = `entry-transfer:${randomUUID()}`;
    const moved = await transferEntryAsAdmin(db, { ...f.admin, entryId: f.fia, idempotencyKey: key, request: body }, now);
    if (moved.status !== "transferred") throw new Error(moved.status);
    expect(moved.response.plan).toEqual(preview.status === "ok" ? preview.response.plan : undefined);
    expect(await entry(f.fia)).toMatchObject({ class_id: f.gaffel, course_variant_code: "B" });
    expect((await entry(f.fia)).fixed_start_time?.toISOString()).toBe("2026-12-09T18:00:00.000Z");
    const rows = await revisions(f.fia);
    expect(rows.map(row => [row.cause, row.status])).toEqual([["CARD_READOUT", "MP"], ["CLASS_CHANGE_RECALCULATION", "OK"]]);
    expect(rows[1]!.evaluation).toMatchObject({ classId: f.gaffel, startTime: "2026-12-09T18:00:00.000Z", elapsedMs: 40 * 60_000 });
    // Samma begäran igen ger samma kvitto med samma besked.
    expect(await transferEntryAsAdmin(db, { ...f.admin, entryId: f.fia, idempotencyKey: key, request: body }, now))
      .toEqual({ status: "transferred", response: { ...moved.response, replayed: true } });
  });

  it("minutstart behåller löparens tid, fri start använder startstämplingen och en inskriven tid går före", async () => {
    const f = await transferRace();
    const kept = await transferEntryAsAdmin(db, { ...f.admin, entryId: f.hed, idempotencyKey: `entry-transfer:${randomUUID()}`,
      request: await request(f, f.hed, f.minute) }, now);
    expect(kept).toMatchObject({ status: "transferred", response: { plan: { start: { source: "KEPT",
      fixedStartTime: "2026-12-09T18:07:00.000Z" }, variant: { fit: "NOT_FORKED", code: null }, result: { after: { status: "OK",
        elapsedMs: 40 * 60_000 } } } } });
    // Ingen startstämpling och ingen tid i en fri start: resultatet saknar start (och förhandsvisningen säger det).
    const free = await transferEntryAsAdmin(db, { ...f.admin, entryId: f.hed, idempotencyKey: `entry-transfer:${randomUUID()}`,
      request: await request(f, f.hed, f.open) }, now);
    expect(free).toMatchObject({ status: "transferred", response: { plan: { start: { source: "START_PUNCH", fixedStartTime: null },
      result: { after: { status: "MP", reason: "MISSING_START" } } } } });
    expect((await entry(f.hed)).fixed_start_time).toBeNull();
    // Gus har startstämpling: i den fria klassen gäller den; till minutklassen med inskriven tid gäller tiden.
    const entered = await transferEntryAsAdmin(db, { ...f.admin, entryId: f.gus, idempotencyKey: `entry-transfer:${randomUUID()}`,
      request: await request(f, f.gus, f.minute, "2026-12-09T18:04:00.000Z") }, now);
    expect(entered).toMatchObject({ status: "transferred", response: { plan: { start: { source: "ENTERED",
      fixedStartTime: "2026-12-09T18:04:00.000Z" }, result: { before: { status: "OK" }, after: { status: "OK", elapsedMs: 29 * 60_000 } } } } });
    // Utan inskriven tid i minutklassen och utan egen tid: startstämplingen gäller (ingen tid att skriva in).
    const gusBack = await transferEntryAsAdmin(db, { ...f.admin, entryId: f.gus, idempotencyKey: `entry-transfer:${randomUUID()}`,
      request: await request(f, f.gus, f.open) }, now);
    expect(gusBack).toMatchObject({ status: "transferred", response: { plan: { start: { source: "START_PUNCH" },
      result: { after: { status: "OK", elapsedMs: 30 * 60_000 } } } } });
  });

  it("säger tydligt när stämplingarna inte passar någon variant och byter ändå (felstämplad, ingen variant)", async () => {
    const f = await transferRace();
    const moved = await transferEntryAsAdmin(db, { ...f.admin, entryId: f.gus, idempotencyKey: `entry-transfer:${randomUUID()}`,
      request: await request(f, f.gus, f.gaffel) }, now);
    expect(moved).toMatchObject({ status: "transferred", response: { plan: { variant: { fit: "NO_FIT", code: null },
      start: { source: "CLASS_START" }, result: { before: { status: "OK" }, after: { status: "MP" } } } } });
    expect(await entry(f.gus)).toMatchObject({ class_id: f.gaffel, course_variant_code: null });
    expect((await revisions(f.gus)).map(row => row.cause)).toEqual(["CARD_READOUT", "CLASS_CHANGE_RECALCULATION"]);
  });
});
