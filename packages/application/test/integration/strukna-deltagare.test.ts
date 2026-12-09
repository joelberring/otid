import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { readoutPackageSchema, type DeviceBatch, type SportidentReadoutPayload } from "@o-tid/contracts";
import { contentHash } from "../../src/serialization";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { importIofXmlAsAdmin } from "../../src/import-iof";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { ingestReadoutsAsAdmin, readReadoutPackageAsAdmin } from "../../src/readout-station";
import { removeEntryAsAdmin } from "../../src/race-removal";
import { registerAdministratorReturn } from "../../src/administrator-return";
import { listAdministratorForestWatch } from "../../src/start-checkin-roster";
import { publicResults } from "../../src/results";
import { readPublicLive } from "../../src/public-live";
import { listSpeakerBoardAsAdmin } from "../../src/speaker-board";
import { listEntryTransfersAsAdmin } from "../../src/entry-transfer";
import { getStartListPublicationPreviewAsAdmin } from "../../src/start-list-publication";
import { previewRemainingRunnersAsAdmin } from "../../src/remaining-runners";
import { loadRaceSnapshot } from "../../src/snapshot";
import { accountOnRace, raceAuth } from "./accounts";

/**
 * Fel under Stockholm by Night 2026-12-09: strukna deltagares (släppta) brickkopplingar följde med avläsningspaketet och
 * fällde det («Tävlingsdata: Saknas» på alla plattor), och Kvar i skogen kastade «Resultatkälla utanför rostern». En struken
 * deltagare – med eller utan bricka, avläsning, resultat eller avprickning – får aldrig fälla avläsningspaketet, Kvar i
 * skogen, listorna, Live eller speakern, och brickan är fri för någon annan.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_strukna_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const fixture = (name: string) => readFileSync(new URL(`../../../../fixtures/iof/${name}`, import.meta.url));

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 120_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_strukna_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

// Fjärilarna i course-data-forked.xml (som i adr-0169-forking.test.ts).
const loops = { A: [50, 41, 42], B: [50, 43, 44], C: [60, 61, 62], D: [60, 63, 64] } as const;
function variantCodes(code: "AC" | "AD" | "BC" | "BD"): number[] {
  const first = code[0] as "A" | "B", second = code[1] as "C" | "D";
  return [31, ...loops[first], ...loops[first === "A" ? "B" : "A"], 50, 32, ...loops[second], ...loops[second === "C" ? "D" : "C"], 60, 33];
}

type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };

const snapshotVersion = async (raceId: string) =>
  (await pool.query<{ snapshot_version: number }>("select snapshot_version from race where id = $1", [raceId])).rows[0]!.snapshot_version;

async function race(): Promise<Proof> {
  const suffix = randomUUID().slice(0, 8);
  const account = await registerUserAccount(db, { formatVersion: 1, email: `struken.${suffix}@test.o-tid.se`, displayName: "Arrangör",
    password: "hemligt-lösen" });
  if (account.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  const accountProof = { sessionToken: account.sessionToken, csrfCookie: account.csrfToken, csrfHeader: account.csrfToken };
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "Nattävling", raceName: "Natt", raceDate: "2026-10-08", timeZone: "Europe/Stockholm" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const { raceId } = created.response;
  const entered = await accountOnRace(db, { ...accountProof, raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  const proof = { raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
  for (const name of ["course-data-forked.xml", "entry-list-forked.xml", "course-assignment-forked.xml"]) {
    const result = await importIofXmlAsAdmin(db, { ...proof, idempotencyKey: `iof-import:${randomUUID()}`, xmlBytes: fixture(name) });
    if (result.status !== "stored") throw new Error(`Importen misslyckades: ${result.status}`);
  }
  return proof;
}

async function entries(raceId: string): Promise<Record<string, { id: string; version: number }>> {
  const rows = (await pool.query<{ id: string; given_name: string; version: number }>(
    "select id, given_name, version from entry where race_id = $1", [raceId])).rows;
  return Object.fromEntries(rows.map(row => [row.given_name, { id: row.id, version: row.version }]));
}

async function readout(proof: Proof, cardNumber: string, codes: readonly number[]) {
  const payload: SportidentReadoutPayload = {
    cardNumber, cardType: "SI10", startPunchedAt: "2026-10-08T16:00:00.000Z", finishPunchedAt: "2026-10-08T17:00:00.000Z",
    punches: codes.map((code, index) => ({ code, punchedAt: new Date(Date.parse("2026-10-08T16:01:00.000Z") + index * 60_000).toISOString() })),
    untimedPunchCodes: [], frames: ["02ef8300"], stationSerial: 999001, simulated: true
  };
  const batch: DeviceBatch = { deviceId: randomUUID(), sessionId: randomUUID(), packageVersion: await snapshotVersion(proof.raceId),
    firstSequence: 1, lastSequence: 1,
    events: [{ localSequence: 1, stationReceivedAt: "2026-10-08T17:01:00.000Z", transport: "sportident", payload, contentHash: contentHash(payload) }] };
  const ingested = await ingestReadoutsAsAdmin(db, { ...proof, batch });
  if (ingested.status !== "ok") throw new Error(`Avläsningen togs inte emot: ${ingested.status}`);
  return ingested.response.acknowledgements[0]!;
}

async function strike(proof: Proof, entry: { id: string }) {
  const [current] = (await pool.query<{ version: number }>("select version from entry where id = $1", [entry.id])).rows;
  const requestId = randomUUID();
  const result = await removeEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-removal:${requestId}`,
    request: { formatVersion: 1, requestId, entryId: entry.id, expectedEntryVersion: current!.version, mode: "STRIKE" } });
  expect(result).toMatchObject({ status: "saved", response: { result: { outcome: "STRUCK" } } });
}

const activeCards = async (entryId: string) => (await pool.query<{ card_number: string }>(
  "select card_number from card_assignment where entry_id = $1 and active", [entryId])).rows.map(row => row.card_number);

/** Allt som en struken deltagare fällde eller kunde fälla. `hidden` är de strukna, som inte får synas någonstans. */
async function everythingWorks(proof: Proof, functionary: Proof, hidden: readonly string[]) {
  const absent = (value: unknown) => { for (const id of hidden) expect(JSON.stringify(value)).not.toContain(id); };
  const pkg = await readReadoutPackageAsAdmin(db, functionary);
  if (pkg.status !== "ok") throw new Error(`Avläsningspaketet saknas: ${pkg.status}`);
  // Webbens route och avläsningsplattan validerar paketet med samma schema (fel under SBN: ZodError på cardAssignments).
  expect(() => readoutPackageSchema.parse(JSON.parse(JSON.stringify(pkg.response)))).not.toThrow();
  absent(pkg.response.raceSnapshot.entries);
  absent(pkg.response.raceSnapshot.cardAssignments);
  const forest = await listAdministratorForestWatch(db, functionary);
  if (forest.status !== "ok") throw new Error(`Kvar i skogen saknas: ${forest.status}`);
  expect(forest.response.entries.length).toBeGreaterThan(0);
  absent(forest.response.entries);
  const speaker = await listSpeakerBoardAsAdmin(db, functionary);
  expect(speaker.status).toBe("ok");
  const roster = await listEntryTransfersAsAdmin(db, proof);
  if (roster.status !== "ok") throw new Error(`Deltagarlistan saknas: ${roster.status}`);
  absent(roster.response.entries);
  absent(await publicResults(db, proof.raceId));
  absent(await readPublicLive(db, proof.raceId));
  const startList = await getStartListPublicationPreviewAsAdmin(db, proof);
  expect(startList.status).toBe("ok");
  absent(startList);
  absent(await previewRemainingRunnersAsAdmin(db, proof));
  return { pkg: pkg.response, forest: forest.response };
}

describe("strukna deltagare (fel under SBN 2026-12-09)", () => {
  it("struken med bricka, avläsning, resultat och avprickning fäller inget, och brickan är fri för en ny deltagare", async () => {
    const proof = await race();
    const functionary = await raceAuth(db, proof.raceId, "FUNCTIONARY");
    const ids = await entries(proof.raceId);
    const [cia, dan, eva, gun] = [ids.Cia!, ids.Dan!, ids.Eva!, ids.Gun!];

    // Cia (gafflad AD) läser ut och får ett resultat; Eva (AC) läser ut sin bana. Dan återkomstregistreras (avprickning).
    expect(await readout(proof, "8101003", variantCodes("AD"))).toMatchObject({ status: "stored", serverResult: { status: "OK" } });
    expect(await readout(proof, "8101005", variantCodes("AC"))).toMatchObject({ status: "stored", serverResult: { status: "OK" } });
    const returned = await registerAdministratorReturn(db, { ...proof, request: { formatVersion: 1, requestId: randomUUID(), entryId: dan.id,
      packageVersion: await snapshotVersion(proof.raceId), expectedEntryVersion: dan.version, expectedRevision: 0,
      observedAt: new Date().toISOString(), expectedStartState: "UNMARKED" } });
    expect(returned.status).toBe("stored");
    await everythingWorks(proof, functionary, []);

    // Dan stryks (bricka och avprickning, inget resultat) och Cia stryks efter sitt resultat.
    await strike(proof, dan);
    await strike(proof, cia);
    expect(await activeCards(dan.id)).toEqual([]);
    expect(await activeCards(cia.id)).toEqual([]);
    // Kopplingarna står kvar i databasen (triggern förbjuder borttagning) men följer inte med paketet.
    expect((await pool.query("select 1 from card_assignment where entry_id = any($1)", [[dan.id, cia.id]])).rowCount).toBe(2);
    const { pkg, forest } = await everythingWorks(proof, functionary, [dan.id, cia.id]);
    expect(pkg.raceSnapshot.cardAssignments.some(row => row.cardNumber === "8101005" && row.entryId === eva.id)).toBe(true);
    expect(pkg.raceSnapshot.entries.find(entry => entry.id === eva.id)?.courseVariantCode).toBe("AC");
    expect(forest.entries.find(row => row.entryId === eva.id)).toMatchObject({ cardNumber: "8101005", readoutReturnRegistered: true });

    // Avläsning av en struken deltagares bricka blir en okänd bricka, i paketet och på servern.
    expect(pkg.raceSnapshot.cardAssignments.some(row => row.cardNumber === "8101004")).toBe(false);
    expect(await readout(proof, "8101004", variantCodes("BC"))).toMatchObject({ status: "stored", serverResult: { status: "UNKNOWN_CARD" } });
    expect(await readout(proof, "8101003", variantCodes("AD"))).toMatchObject({ status: "stored" });
    await everythingWorks(proof, functionary, [dan.id, cia.id]);

    // Dans bricka är fri: en efteranmäld får den.
    const classRow = (await pool.query<{ id: string; course_version_id: string; start_rule: "PUNCH" | "FIXED" | "MASS_START" }>(
      "select id, course_version_id, start_rule from class where race_id = $1 and name = 'H21'", [proof.raceId])).rows[0]!;
    const late = await registerEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-registration:${randomUUID()}`, request: {
      formatVersion: 1, classId: classRow.id, expectedCourseVersionId: classRow.course_version_id, expectedStartRule: classRow.start_rule,
      givenName: "Ny", familyName: "Löpare", organisationName: null, cardNumber: "8101004", fixedStartTime: null } });
    expect(late.status).toBe("registered");
    const newcomer = (await entries(proof.raceId)).Ny!;
    expect(await activeCards(newcomer.id)).toEqual(["8101004"]);
    const after = await everythingWorks(proof, functionary, [dan.id, cia.id]);
    expect(after.pkg.raceSnapshot.cardAssignments.filter(row => row.cardNumber === "8101004").map(row => row.entryId)).toEqual([newcomer.id]);
    expect(after.forest.entries.find(row => row.entryId === newcomer.id)?.cardNumber).toBe("8101004");
    // Avläsningen av brickan går nu till den nya deltagaren.
    const ack = await readout(proof, "8101004", variantCodes("BC"));
    expect(ack).toMatchObject({ status: "stored", serverResult: { status: "OK" } });
    const revisionId = ack.status === "stored" && ack.serverResult && "resultRevisionId" in ack.serverResult ? ack.serverResult.resultRevisionId : null;
    expect((await pool.query<{ entry_id: string }>("select entry_id from result_revision where id = $1", [revisionId])).rows)
      .toEqual([{ entry_id: newcomer.id }]);
    await everythingWorks(proof, functionary, [dan.id, cia.id]);

    // Äldre data: en struken deltagare vars koppling fortfarande är aktiv (före strykningen släppte brickan) fäller inget heller.
    await strike(proof, gun);
    await pool.query("update card_assignment set active = true where entry_id = $1", [gun.id]);
    await everythingWorks(proof, functionary, [dan.id, cia.id, gun.id]);
    const scoped = await loadRaceSnapshot(db, proof.raceId, { cardNumber: "8101007" });
    expect(scoped.cardAssignments).toEqual([]);
  }, 180_000);
});
