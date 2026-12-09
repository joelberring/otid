import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { importIofXmlAsAdmin } from "../../src/import-iof";
import { commitStartDrawAsAdmin } from "../../src/start-draw";
import { readMapBundlesAsAdmin, recordMapPrintAsAdmin, saveMapReserveAsAdmin } from "../../src/map-bundles";
import { readSelfRegistrationInfo, selfRegisterCard } from "../../src/self-registration";
import { saveRaceSettingsAsAdmin } from "../../src/race-settings";
import { listEntryTransfersAsAdmin } from "../../src/entry-transfer";
import { accountOnRace } from "./accounts";

/**
 * Ägaren 2026-12-06: "Direktanmälan bara så länge det finns kartor kvar". Kartor kvar per bana och variant = tryckta (ur den
 * registrerade utskriften) − löpare; två klasser på samma bana delar; den direktanmälda får en variant med en karta kvar; slut =
 * NO_MAPS_LEFT; listan "Direktanmälda" i Kartor till starten. Påhittade namn och bricknummer (testfixturerna).
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_direktkartor_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const fixture = (name: string) => readFileSync(new URL(`../../../../fixtures/iof/${name}`, import.meta.url));
const NOW = new Date("2026-12-09T18:00:00.000Z");

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
});
afterAll(async () => {
  await pool.end();
  if (!/^otid_direktkartor_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };

async function race(): Promise<Proof> {
  const suffix = randomUUID().slice(0, 8);
  const account = await registerUserAccount(db, { formatVersion: 1, email: `direkt.${suffix}@test.o-tid.se`, displayName: "Arrangör", password: "hemligt-lösen" });
  if (account.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  const accountProof = { sessionToken: account.sessionToken, csrfCookie: account.csrfToken, csrfHeader: account.csrfToken };
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "Nattcupen", raceName: "Natt", raceDate: "2026-12-09", timeZone: "Europe/Stockholm" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const entered = await accountOnRace(db, { ...accountProof, raceId: created.response.raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  // Testerna kör med fast klocka på tävlingsdagen 2026-12-09; sessionerna utfärdas med verklig tid och backdateras så att de gäller då.
  await pool.query(`begin; alter table user_account_session disable trigger user_account_session_immutable;
    update user_account_session set issued_at = '2026-11-20T00:00:00Z', expires_at = '2026-12-20T00:00:00Z';
    alter table user_account_session enable trigger user_account_session_immutable; commit;`);
  return { raceId: created.response.raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
}

async function importFile(proof: Proof, name: string) {
  const result = await importIofXmlAsAdmin(db, { ...proof, idempotencyKey: `iof-import:${randomUUID()}`, xmlBytes: fixture(name) });
  if (result.status !== "stored") throw new Error(`Importen misslyckades: ${result.status}`);
}

async function bundles(proof: Proof) {
  const result = await readMapBundlesAsAdmin(db, proof, NOW);
  if (result.status !== "ok") throw new Error(`Kartbuntarna saknas: ${result.status}`);
  return result.response;
}

let cards = 7_300_000;
function register(raceId: string, classId: string, givenName: string) {
  cards += 1;
  return selfRegisterCard(db, { raceId, clientKey: randomUUID(), request: { formatVersion: 1, cardNumber: String(cards), givenName,
    familyName: "Direkt", club: "OK Påhitt", classId } }, NOW);
}

async function saveSettings(proof: Proof, patch: Record<string, unknown>) {
  const requestId = randomUUID();
  const saved = await saveRaceSettingsAsAdmin(db, { ...proof, idempotencyKey: `race-settings:${requestId}`, request: { formatVersion: 1, requestId,
    eventName: "Nattcupen", raceName: "Natt", raceDate: "2026-12-09", raceType: "STANDARD", ...patch } }, NOW);
  expect(saved.status).toBe("saved");
}

/** Gafflade H21 (bana Lång, fyra varianter) med lottning och två lediga tider, en klass till på Lång och D21 på Kort. */
async function forkedRace() {
  const proof = await race();
  await importFile(proof, "course-data-forked.xml");
  await importFile(proof, "entry-list-forked.xml");
  await importFile(proof, "course-assignment-forked.xml");
  const classId = async (name: string) => (await pool.query<{ id: string }>("select id from class where race_id = $1 and name = $2",
    [proof.raceId, name])).rows[0]!.id;
  const h21 = await classId("H21");
  const requestId = randomUUID();
  const drawn = await commitStartDrawAsAdmin(db, { ...proof, idempotencyKey: `start-draw:${requestId}`, request: {
    formatVersion: 1, requestId, seed: 61, firstStartTime: "2026-12-09T17:00:00.000Z", clubSeparation: false, confirmChanges: false,
    classes: [{ classId: h21, method: "MINUTE", intervalMinutes: 1, vacancies: { kind: "COUNT", value: 2 } }] } });
  if (drawn.status !== "drawn") throw new Error(`Lottningen sparades inte: ${drawn.status}`);
  // En klass till på samma bana (delar banans kartor), utan löpare och utan lottning.
  await pool.query("insert into class (race_id, name, course_version_id) select race_id, 'H21 Kort tid', course_version_id from class where id = $1", [h21]);
  const h21b = await classId("H21 Kort tid");
  const d21 = await classId("D21");
  expect((await saveMapReserveAsAdmin(db, { ...proof, request: { formatVersion: 1, reserve: { kind: "COUNT", value: 1 } } }, NOW)).status).toBe("saved");
  await pool.query("update race set published_at = $2 where id = $1", [proof.raceId, NOW]);
  return { proof, h21, h21b, d21 };
}

describe("direktanmälan bara så länge det finns kartor kvar", () => {
  it("räknar ned per bana och variant ur utskriften, delar banan mellan klasser och stoppar när kartorna är slut", async () => {
    const { proof, h21, h21b, d21 } = await forkedRace();
    await saveSettings(proof, { selfRegistration: true });

    // Av som förval: inga antal publikt, och listan finns men räknar inte.
    let info = await readSelfRegistrationInfo(db, proof.raceId, NOW);
    expect(info?.classes.every(row => row.mapsLeft === undefined)).toBe(true);
    let plan = await bundles(proof);
    expect(plan.directEntries).toMatchObject({ enabled: false, entries: [], stock: { source: "PLAN" } });

    // Utskriften av baksidorna sparar tryckantalet: Lång 6 löpare + 2 lediga tider + en reserv per gafflad klass (två klasser),
    // Kort 1 löpare + 1 reserv.
    expect((await recordMapPrintAsAdmin(db, { ...proof, request: { formatVersion: 1, list: "BACKS", stateHash: plan.stateHash } }, NOW)).status).toBe("printed");
    await saveSettings(proof, { selfRegistrationMapsOnly: true });
    const transfers = await listEntryTransfersAsAdmin(db, proof, NOW);
    expect(transfers.status === "ok" && transfers.response.selfRegistrationMapsOnly).toBe(true);

    plan = await bundles(proof);
    const printedLong = plan.groups.filter(group => group.courseName === "Lång").reduce((sum, group) => sum + group.printCount, 0);
    expect(printedLong).toBe(10);
    expect(plan.directEntries?.stock.source).toBe("BACKS");
    info = await readSelfRegistrationInfo(db, proof.raceId, NOW);
    const left = (classId: string) => info?.classes.find(row => row.id === classId)?.mapsLeft;
    expect([left(h21), left(h21b), left(d21)]).toEqual([4, 4, 1]);

    // Två klasser på samma bana delar: en anmälan i H21 drar från båda.
    expect((await register(proof.raceId, h21, "Ada")).status).toBe("ok");
    info = await readSelfRegistrationInfo(db, proof.raceId, NOW);
    expect([left(h21), left(h21b)]).toEqual([3, 3]);
    expect((await register(proof.raceId, h21b, "Bea")).status).toBe("ok");
    expect((await register(proof.raceId, h21, "Cia")).status).toBe("ok");
    expect((await register(proof.raceId, h21b, "Dan")).status).toBe("ok");
    expect(await register(proof.raceId, h21, "Eva")).toEqual({ status: "no-maps-left" });
    expect(await register(proof.raceId, h21b, "Fia")).toEqual({ status: "no-maps-left" });
    info = await readSelfRegistrationInfo(db, proof.raceId, NOW);
    expect([left(h21), left(h21b)]).toEqual([0, 0]);

    // Ogafflad bana: en karta kvar på Kort.
    expect((await register(proof.raceId, d21, "Gun")).status).toBe("ok");
    expect(await register(proof.raceId, d21, "Hans")).toEqual({ status: "no-maps-left" });
    // Inget sparades för de avvisade.
    expect((await pool.query("select count(*)::int as n from entry where race_id = $1 and family_name = 'Direkt' and given_name in ('Eva', 'Fia', 'Hans')",
      [proof.raceId])).rows[0]).toEqual({ n: 0 });

    // Varje direktanmäld har en variant som det fanns en tryckt karta av; ingen variant har fler löpare än tryckta kartor.
    plan = await bundles(proof);
    const direct = plan.directEntries!;
    expect(direct.enabled).toBe(true);
    expect(direct.entries.map(row => row.name).sort()).toEqual(["Ada Direkt", "Bea Direkt", "Cia Direkt", "Dan Direkt", "Gun Direkt"]);
    for (const row of direct.entries) {
      expect(row.courseName === "Kort" ? row.variantCode === null : ["AC", "AD", "BC", "BD"].includes(row.variantCode ?? "")).toBe(true);
      expect(row.card).toMatch(/^73000\d\d$/);
    }
    expect(direct.stock.rows.every(row => row.runners <= row.printed && row.left === row.printed - row.runners)).toBe(true);
    expect(direct.stock.rows.filter(row => row.courseName === "Lång").reduce((sum, row) => sum + row.left, 0)).toBe(0);

    // Av igen: som förut, ingen räkning (gafflad klass får minst använda varianten).
    await saveSettings(proof, { selfRegistrationMapsOnly: false });
    expect((await register(proof.raceId, h21, "Ivar")).status).toBe("ok");
    expect((await readSelfRegistrationInfo(db, proof.raceId, NOW))?.classes.every(row => row.mapsLeft === undefined)).toBe(true);
  });

  it("utan sparad utskrift räknas kartorna ur nuvarande plan", async () => {
    const { proof, h21 } = await forkedRace();
    await saveSettings(proof, { selfRegistration: true, selfRegistrationMapsOnly: true });
    const plan = await bundles(proof);
    expect(plan.directEntries?.stock.source).toBe("PLAN");
    // Planen: lediga tider (2) och reserverna för de två klasserna på Lång.
    const info = await readSelfRegistrationInfo(db, proof.raceId, NOW);
    expect(info?.classes.find(row => row.id === h21)?.mapsLeft).toBe(4);
    expect((await register(proof.raceId, h21, "Jan")).status).toBe("ok");
  });
});
