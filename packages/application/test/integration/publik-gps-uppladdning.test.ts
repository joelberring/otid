import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import type { DeviceBatch, SportidentReadoutPayload } from "@o-tid/contracts";
import { contentHash } from "../../src/serialization";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { createManualCourseClassAsAdmin } from "../../src/manual-course-class";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { ingestReadoutsAsAdmin } from "../../src/readout-station";
import {
  georeferenceRaceMapAsAdmin, publicRouteIndexVersion, readPublicRouteIndex, readRaceMapStateAsAdmin, removeParticipantRouteAsAdmin,
  saveParticipantRouteAsAdmin, saveRaceMapAsAdmin
} from "../../src/race-map";
import { PUBLIC_ROUTE_UPLOAD_SOURCE, PUBLIC_ROUTE_UPLOADS_PER_IP, savePublicParticipantRoute } from "../../src/public-route-upload";
import { accountOnRace } from "./accounts";

/**
 * Ägaren 2026-12-06: GPS-spår (GPX) från löparens publika resultatsida, utan inloggning («fritt för alla»). Bara publicerad och
 * synlig tävling och löpare med publicerat resultat; ersätter aldrig ett befintligt spår; spärr per IP; auditpost utan IP.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_publik_gps_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const fixtures = new URL("../../../../fixtures/", import.meta.url);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
});
afterAll(async () => {
  await pool.end();
  if (!/^otid_publik_gps_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };
type Race = { proof: Proof; raceId: string; classId: string };

const snapshot = async (raceId: string) =>
  (await pool.query<{ snapshot_version: number }>("select snapshot_version from race where id = $1", [raceId])).rows[0]!.snapshot_version;
const courseVersionOf = async (classId: string) =>
  (await pool.query<{ course_version_id: string }>("select course_version_id from class where id = $1", [classId])).rows[0]!.course_version_id;
const publicIdOf = async (entryId: string) =>
  (await pool.query<{ public_result_id: string }>("select public_result_id from entry where id = $1", [entryId])).rows[0]!.public_result_id;
const publish = (raceId: string) => pool.query("update race set published_at = now() where id = $1", [raceId]);

async function race(): Promise<Race> {
  const suffix = randomUUID().slice(0, 8);
  const account = await registerUserAccount(db, { formatVersion: 1, email: `gps.${suffix}@test.o-tid.se`, displayName: "Arrangör", password: "hemligt-lösen" });
  if (account.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  const accountProof = { sessionToken: account.sessionToken, csrfCookie: account.csrfToken, csrfHeader: account.csrfToken };
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "GPS", raceName: "Torsdag", raceDate: "2026-10-08",
      timeZone: "Europe/Stockholm", raceType: "STANDARD" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const { raceId } = created.response;
  const entered = await accountOnRace(db, { ...accountProof, raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  const proof: Proof = { raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
  const requestId = randomUUID();
  const course = await createManualCourseClassAsAdmin(db, { ...proof, idempotencyKey: `manual-course-class-create:${requestId}`,
    request: { formatVersion: 1, requestId, courseName: "Lång", className: "H21", startRule: "PUNCH", controlCodes: [31, 32, 33] } });
  if (course.status !== "created") throw new Error(`Banan kunde inte skapas: ${course.status}`);
  return { proof, raceId, classId: course.response.classId! };
}

async function register(f: Race, givenName: string, cardNumber: string): Promise<string> {
  const registered = await registerEntryAsAdmin(db, { ...f.proof, idempotencyKey: `entry-registration:${randomUUID()}`, request: {
    formatVersion: 1, classId: f.classId, expectedCourseVersionId: await courseVersionOf(f.classId), expectedStartRule: "PUNCH",
    givenName, familyName: "Löpare", organisationName: "OK Test", cardNumber, fixedStartTime: null } });
  if (registered.status !== "registered") throw new Error(`Anmälan misslyckades: ${registered.status}`);
  return registered.response.entryId;
}

const START = Date.UTC(2026, 9, 8, 16, 0, 0);
const at = (seconds: number) => new Date(START + seconds * 1_000).toISOString();

async function readout(f: Race, cardNumber: string, punches: [number, number][], finish: number) {
  const payload: SportidentReadoutPayload = {
    cardNumber, cardType: "SI10", startPunchedAt: at(0), finishPunchedAt: at(finish),
    punches: punches.map(([code, seconds]) => ({ code, punchedAt: at(seconds) })),
    untimedPunchCodes: [], frames: ["02ef8300"], stationSerial: 999001, simulated: true
  };
  const batch: DeviceBatch = { deviceId: randomUUID(), sessionId: randomUUID(), packageVersion: await snapshot(f.raceId),
    firstSequence: 1, lastSequence: 1,
    events: [{ localSequence: 1, stationReceivedAt: at(finish + 60), transport: "sportident", payload, contentHash: contentHash(payload) }] };
  const ingested = await ingestReadoutsAsAdmin(db, { ...f.proof, batch });
  if (ingested.status !== "ok") throw new Error(`Avläsningen togs inte emot: ${ingested.status}`);
}

async function gpx(name: string, shiftMs = 0): Promise<Uint8Array> {
  const source = await readFile(new URL(`routes/${name}.gpx`, fixtures), "utf8");
  const offset = START - 300_000 - Date.UTC(2026, 0, 1) + shiftMs;
  return new TextEncoder().encode(source.replace(/<time>([^<]+)<\/time>/g, (_match, time: string) =>
    `<time>${new Date(Date.parse(time) + offset).toISOString()}</time>`));
}

const tiePoints = [
  { pixelX: 100, pixelY: 100, latitude: 59.31 - 0.01 / 6, longitude: 18.09 + 0.0035 },
  { pixelX: 700, pixelY: 100, latitude: 59.31 - 0.01 / 6, longitude: 18.09 + 0.0245 },
  { pixelX: 100, pixelY: 500, latitude: 59.31 - 0.05 / 6, longitude: 18.09 + 0.0035 }
];

/** Tävling med georefererad karta och tre löpare med avläsning; Dan är anmäld men har inget resultat. */
async function setup() {
  const f = await race();
  const anna = await register(f, "Anna", "7301");
  const bo = await register(f, "Bo", "7302");
  const cia = await register(f, "Cia", "7303");
  const dan = await register(f, "Dan", "7304");
  await readout(f, "7301", [[31, 450], [32, 900], [33, 1350]], 1800);
  await readout(f, "7302", [[31, 440], [32, 910], [33, 1360]], 1790);
  await readout(f, "7303", [[31, 460], [32, 905], [33, 1355]], 1795);
  const png = new Uint8Array(await readFile(new URL("maps/strackanalys.png", fixtures)));
  expect(await saveRaceMapAsAdmin(db, { ...f.proof, bytes: png, fileName: "karta.png" })).toEqual({ status: "ok" });
  expect(await georeferenceRaceMapAsAdmin(db, { ...f.proof, request: { formatVersion: 1, tiePoints } })).toEqual({ status: "ok" });
  return { f, anna, bo, cia, dan };
}

const upload = (raceId: string, publicResultId: string, bytes: Uint8Array, clientKey = `ip-${randomUUID()}`, fileName = "spår.gpx") =>
  savePublicParticipantRoute(db, { raceId, publicResultId, clientKey, bytes, fileName });

describe("publik uppladdning av GPS-spår", () => {
  it("nekas för opublicerad och dold tävling och för okänd löpare eller löpare utan resultat", async () => {
    const { f, anna, dan } = await setup();
    const annaId = await publicIdOf(anna);
    const bytes = await gpx("anna");
    expect(await upload(f.raceId, annaId, bytes)).toEqual({ status: "not-found" });
    await publish(f.raceId);
    await pool.query("update race set hidden_by_superadmin = true where id = $1", [f.raceId]);
    expect(await upload(f.raceId, annaId, bytes)).toEqual({ status: "not-found" });
    await pool.query("update race set hidden_by_superadmin = false where id = $1", [f.raceId]);
    expect(await upload(f.raceId, randomUUID(), bytes)).toEqual({ status: "not-found" });
    expect(await upload(f.raceId, await publicIdOf(dan), bytes)).toEqual({ status: "not-found" });
    expect(await upload(f.raceId, "inte-ett-id", bytes)).toEqual({ status: "not-found" });
    // Löparen i en annan tävling går inte att nå via den här.
    const other = await setup();
    await publish(other.f.raceId);
    expect(await upload(f.raceId, await publicIdOf(other.anna), bytes)).toEqual({ status: "not-found" });
    expect((await pool.query("select 1 from participant_route where race_id = $1", [f.raceId])).rowCount).toBe(0);
  });

  it("sparar spåret, ger täckningen och syns i vägvalen; ersätter aldrig ett befintligt spår", async () => {
    const { f, anna, bo, cia } = await setup();
    await publish(f.raceId);
    const annaId = await publicIdOf(anna);
    const before = await publicRouteIndexVersion(db, f.raceId);
    const saved = await upload(f.raceId, annaId, await gpx("anna"), "ip-anna", "klocka.gpx");
    expect(saved).toMatchObject({ status: "ok", response: { coveredLegs: 4, legs: 4, timeZone: "Europe/Stockholm",
      runStartsAt: new Date(START).toISOString() } });
    // Vägvalen och cacheversionen tar med det nya spåret direkt.
    expect((await readPublicRouteIndex(db, f.raceId)).legs[annaId]).toHaveLength(4);
    expect(await publicRouteIndexVersion(db, f.raceId)).not.toBe(before);
    // Administratören ser spåret i arbetsytan.
    const state = await readRaceMapStateAsAdmin(db, f.proof);
    if (state.status !== "ok") throw new Error("Tillståndet saknas");
    expect(state.response.routes).toMatchObject([{ entryId: anna, fileName: "klocka.gpx", coveredLegs: 4 }]);

    // En ny publik uppladdning ersätter inte spåret, oavsett vem som laddade upp det.
    const row = async (entryId: string) => (await pool.query<{ sha256: string; file_name: string }>(
      "select sha256, file_name from participant_route where entry_id = $1", [entryId])).rows[0];
    const first = await row(anna);
    expect(await upload(f.raceId, annaId, await gpx("bo"))).toEqual({ status: "exists" });
    expect(await row(anna)).toEqual(first);
    expect(await saveParticipantRouteAsAdmin(db, { ...f.proof, entryId: bo, bytes: await gpx("bo"), fileName: "admin.gpx" }))
      .toMatchObject({ status: "ok" });
    expect(await upload(f.raceId, await publicIdOf(bo), await gpx("anna"))).toEqual({ status: "exists" });
    expect((await row(bo))?.file_name).toBe("admin.gpx");
    // Administratören ersätter och tar bort som förut; efter borttagningen går det att ladda upp igen.
    expect(await saveParticipantRouteAsAdmin(db, { ...f.proof, entryId: anna, bytes: await gpx("bo"), fileName: "rätt.gpx" }))
      .toMatchObject({ status: "ok" });
    expect((await row(anna))?.file_name).toBe("rätt.gpx");
    expect(await removeParticipantRouteAsAdmin(db, { ...f.proof, entryId: anna })).toEqual({ status: "ok" });
    expect(await upload(f.raceId, annaId, await gpx("anna"))).toMatchObject({ status: "ok" });

    // Fel dag: sparas, men täcker ingen sträcka och svaret har tiderna för förklaringen.
    const wrongDay = await upload(f.raceId, await publicIdOf(cia), await gpx("anna", 86_400_000));
    expect(wrongDay).toMatchObject({ status: "ok", response: { coveredLegs: 0, legs: 4 } });
    if (wrongDay.status !== "ok") throw new Error("Spåret sparades inte");
    expect(Date.parse(wrongDay.response.routeStartsAt) - Date.parse(wrongDay.response.runStartsAt!)).toBe(86_400_000 - 300_000);

    // Auditposten har källan publik och ingen IP-adress eller aktör.
    const audits = (await pool.query<{ actor_kind: string | null; actor_id: string | null; after: Record<string, unknown> }>(
      "select actor_kind, actor_id, after from audit_event where race_id = $1 and action = 'PARTICIPANT_ROUTE_SAVED' and entity_id = $2 " +
      "and after->>'source' = $3", [f.raceId, cia, PUBLIC_ROUTE_UPLOAD_SOURCE])).rows;
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actor_kind: null, actor_id: null, after: { source: PUBLIC_ROUTE_UPLOAD_SOURCE, fileName: "spår.gpx" } });
    expect(JSON.stringify(audits[0]!.after)).not.toMatch(/ip-/);
  });

  it("avvisar ogiltig GPX och spår utan tider, och spärrar per IP utan att spara adressen", async () => {
    const { f, anna } = await setup();
    await publish(f.raceId);
    const annaId = await publicIdOf(anna);
    expect(await upload(f.raceId, annaId, new TextEncoder().encode("<gpx"))).toEqual({ status: "invalid-gpx" });
    const untimed = new TextEncoder().encode('<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">' +
      '<trk><trkseg><trkpt lat="59.30" lon="18.10"/><trkpt lat="59.31" lon="18.11"/></trkseg></trk></gpx>');
    expect(await upload(f.raceId, annaId, untimed)).toEqual({ status: "without-times" });
    expect((await pool.query("select 1 from participant_route where race_id = $1", [f.raceId])).rowCount).toBe(0);

    const clientKey = "198.51.100.7";
    for (let attempt = 0; attempt < PUBLIC_ROUTE_UPLOADS_PER_IP; attempt += 1) {
      expect((await upload(f.raceId, annaId, new TextEncoder().encode("<gpx"), clientKey)).status).toBe("invalid-gpx");
    }
    expect(await upload(f.raceId, annaId, await gpx("anna"), clientKey)).toEqual({ status: "rate-limited" });
    expect((await pool.query("select 1 from participant_route where race_id = $1", [f.raceId])).rowCount).toBe(0);
    // En annan adress går fortfarande.
    expect(await upload(f.raceId, annaId, await gpx("anna"))).toMatchObject({ status: "ok" });
    const keys = (await pool.query<{ key_hash: string }>("select key_hash from account_request_throttle where scope = 'PUBLIC_ROUTE_UPLOAD_IP'")).rows;
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every(row => /^[a-f0-9]{64}$/.test(row.key_hash) && !row.key_hash.includes(clientKey))).toBe(true);
    const dump = JSON.stringify((await pool.query("select * from audit_event where race_id = $1", [f.raceId])).rows);
    expect(dump).not.toContain(clientKey);
  });
});
