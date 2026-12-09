import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { createOrganizerEvent } from "../../src/organizer-events";
import { createManualCourseClassAsAdmin } from "../../src/manual-course-class";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { registerReadoutCard } from "../../src/readout-registration";
import { readReadoutPackageAsAdmin } from "../../src/readout-station";
import { listEntryTransfersAsAdmin } from "../../src/entry-transfer";
import { listSpeakerBoardAsAdmin } from "../../src/speaker-board";
import { getStartListPublicationPreviewAsAdmin } from "../../src/start-list-publication";
import { saveRaceSettingsAsAdmin } from "../../src/race-settings";
import { listAddedEntriesAsAdmin, readEntryPaidOnSiteAsAdmin, setEntryPaidOnSiteAsAdmin } from "../../src/added-entries";
import { accountOnRace, grantRacePerson, registerTestAccount } from "./accounts";

/**
 * ADR-0170 tillägg 2026-12-01: "Betald på plats" (valfritt per tävling) och "Tillagda i O-Tid" (underlag för fakturering av dem
 * som inte finns i Eventor). Bara administratören; kryssen syns aldrig i avläsningspaketet, för funktionären eller publikt.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_betald_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
});
afterAll(async () => {
  await pool.end();
  if (!/^otid_betald_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

type AccountProof = { sessionToken: string; csrfCookie: string; csrfHeader: string };
type Proof = AccountProof & { raceId: string };

async function enter(account: AccountProof, raceId: string): Promise<Proof> {
  const entered = await accountOnRace(db, { ...account, raceId });
  if (entered.status !== "authenticated") throw new Error(`Kom inte in i tävlingen: ${entered.status}`);
  // Testerna kör med fast klocka på tävlingsdagen 2026-12-09; sessionerna utfärdas med verklig tid och backdateras så att de gäller då.
  await pool.query(`begin; alter table user_account_session disable trigger user_account_session_immutable;
    update user_account_session set issued_at = '2026-11-20T00:00:00Z', expires_at = '2026-12-20T00:00:00Z';
    alter table user_account_session enable trigger user_account_session_immutable; commit;`);
  return { raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
}

async function setup() {
  const suffix = randomUUID().slice(0, 8);
  const owner = await registerTestAccount(db, `agare.${suffix}`);
  const staff = await registerTestAccount(db, `funk.${suffix}`);
  const created = await createOrganizerEvent(db, { ...owner.proof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: `Nattcup ${suffix}`, raceName: "Etapp 1", raceDate: "2026-12-09",
      timeZone: "Europe/Stockholm", raceType: "STANDARD" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const raceId = created.response.raceId;
  const ownerRace = await enter(owner.proof, raceId);
  const requestId = randomUUID();
  const course = await createManualCourseClassAsAdmin(db, { ...ownerRace, idempotencyKey: `manual-course-class-create:${requestId}`,
    request: { formatVersion: 1, requestId, courseName: "Lång", className: "H21", startRule: "PUNCH", controlCodes: [31, 32, 33] } });
  if (course.status !== "created") throw new Error("Banan kunde inte skapas");
  const classId = course.response.classId;
  const courseVersionId = (await pool.query<{ course_version_id: string }>("select course_version_id from class where id = $1", [classId]))
    .rows[0]!.course_version_id;
  expect((await grantRacePerson(db, owner.proof, raceId, staff.email, "FUNCTIONARY")).status).toBe("granted");
  const staffRace = await enter(staff.proof, raceId);
  const register = (givenName: string, cardNumber: string, paidOnSite?: true) => registerEntryAsAdmin(db, { ...ownerRace,
    idempotencyKey: `entry-registration:${randomUUID()}`, request: { formatVersion: 1, classId, expectedCourseVersionId: courseVersionId,
      expectedStartRule: "PUNCH", givenName, familyName: "Efteranmäld", organisationName: "OK Test", cardNumber, fixedStartTime: null,
      ...(paidOnSite ? { paidOnSite } : {}) } });
  const settings = (paidOnSite: boolean) => {
    const id = randomUUID();
    return saveRaceSettingsAsAdmin(db, { ...ownerRace, idempotencyKey: `race-settings:${id}`, request: { formatVersion: 1, requestId: id,
      eventName: `Nattcup ${suffix}`, raceName: "Etapp 1", raceDate: "2026-12-09", raceType: "STANDARD", paidOnSite } });
  };
  return { owner, staff, raceId, classId, ownerRace, staffRace, register, settings };
}

const list = async (proof: Proof) => {
  const result = await listAddedEntriesAsAdmin(db, proof);
  if (result.status !== "ok") throw new Error(result.status);
  return result.response;
};

describe("ADR-0170 tillägg 2026-12-01: betald på plats och tillagda i O-Tid", () => {
  it("listar efteranmälda och direktanmälda med hur och av vem, men inte deltagare från Eventor; kryss med tid och konto", async () => {
    const f = await setup();
    // Utan Eventor-koppling: alla är tillagda i O-Tid.
    expect((await list(f.ownerRace))).toMatchObject({ eventorLinked: false, importedCount: 0, paidOnSiteEnabled: false, entries: [] });

    // En deltagare från Eventor (som synkningen skriver den) och tävlingens Eventor-koppling.
    await pool.query(`insert into race_eventor_link (race_id, event_id, event_name, event_date, event_form, updated_at)
      values ($1, '9001', 'Nattcup', '2026-12-09', 'INDIVIDUAL', now())`, [f.raceId]);
    await pool.query(`insert into entry (race_id, class_id, given_name, family_name, organisation_name, external_source, external_id)
      values ($1, $2, 'Eva', 'Eventor', 'OK Test', 'eventor', '555')`, [f.raceId, f.classId]);

    const late = await f.register("Lena", "7301");
    if (late.status !== "registered") throw new Error(late.status);
    const requestId = randomUUID();
    const direct = await registerReadoutCard(db, { ...f.staffRace, idempotencyKey: `readout-registration:${requestId}`,
      request: { formatVersion: 1, requestId, cardNumber: "7302", classId: f.classId, givenName: "Dora", familyName: "Direkt",
        organisationName: null } });
    if (direct.status !== "registered") throw new Error(direct.status);

    const first = await list(f.ownerRace);
    expect(first).toMatchObject({ eventorLinked: true, importedCount: 1 });
    expect(first.entries.map(row => [row.givenName, row.source, row.addedByName, row.cardNumber, row.paidOnSite])).toEqual([
      ["Lena", "LATE_ENTRY", `Arrangör ${f.owner.email.split("@")[0]}`, "7301", null],
      ["Dora", "READOUT", `Arrangör ${f.staff.email.split("@")[0]}`, "7302", null]]);
    expect(first.entries.every(row => !row.struck && !row.didNotStart)).toBe(true);

    // Med valet av går det inte att kryssa i (servern vägrar), och efteranmälans kryss räknas inte.
    expect((await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: true } })).status).toBe("conflict");
    const ignored = await f.register("Ingrid", "7303", true);
    if (ignored.status !== "registered") throw new Error(ignored.status);
    expect((await list(f.ownerRace)).entries.find(row => row.givenName === "Ingrid")?.paidOnSite).toBeNull();

    // Valet på: kryssa i ger tid och konto; samma kryss igen behåller första tiden; kryssa ur tömmer.
    expect((await f.settings(true)).status).toBe("saved");
    const at = new Date("2026-12-09T17:10:00.000Z");
    const ticked = await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: true } }, at);
    expect(ticked).toMatchObject({ status: "ok", response: { enabled: true,
      paidOnSite: { at: at.toISOString(), byName: `Arrangör ${f.owner.email.split("@")[0]}` } } });
    const again = await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: true } }, new Date("2026-12-09T18:00:00.000Z"));
    expect(again.status === "ok" && again.response.paidOnSite?.at).toBe(at.toISOString());
    const read = await readEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId });
    expect(read.status === "ok" && read.response.paidOnSite?.at).toBe(at.toISOString());
    expect((await list(f.ownerRace)).entries.find(row => row.givenName === "Lena")?.paidOnSite).toMatchObject({ at: at.toISOString() });
    const audit = await pool.query<{ action: string; actor_id: string }>(
      "select action, actor_id from audit_event where entity_id = $1 and action like 'ENTRY_PAID_ON_SITE%'", [late.response.entryId]);
    expect(audit.rows).toEqual([{ action: "ENTRY_PAID_ON_SITE_SET_BY_ADMIN", actor_id: f.owner.accountId }]);

    // Efteranmälan med kryss när valet är på.
    const paidLate = await f.register("Petra", "7304", true);
    if (paidLate.status !== "registered") throw new Error(paidLate.status);
    expect((await list(f.ownerRace)).entries.find(row => row.givenName === "Petra")?.paidOnSite).not.toBeNull();

    // Kryssen syns aldrig i avläsningspaketet, funktionärens ögonblicksbild, speakern eller startlistan som publiceras.
    const leaks = [
      await readReadoutPackageAsAdmin(db, f.staffRace), await listEntryTransfersAsAdmin(db, f.staffRace),
      await listSpeakerBoardAsAdmin(db, f.staffRace), await getStartListPublicationPreviewAsAdmin(db, f.ownerRace)];
    for (const leak of leaks) {
      expect(leak.status).toBe("ok");
      const text = JSON.stringify(leak);
      expect(text).not.toContain(at.toISOString());
      expect(text).not.toMatch(/paidOnSite(At|By)|paid_on_site_/);
    }
    // Funktionären ser bara tävlingens val, inte vem som betalat.
    const snapshot = await listEntryTransfersAsAdmin(db, f.staffRace);
    expect(snapshot.status === "ok" && snapshot.response.entries.some(row => "paidOnSite" in row)).toBe(false);

    // Funktionären får varken kryssa, läsa krysset eller listan.
    expect((await setEntryPaidOnSiteAsAdmin(db, { ...f.staffRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: false } })).status).toBe("forbidden");
    expect((await readEntryPaidOnSiteAsAdmin(db, { ...f.staffRace, entryId: late.response.entryId })).status).toBe("forbidden");
    expect((await listAddedEntriesAsAdmin(db, f.staffRace)).status).toBe("forbidden");

    // Valet av igen: kryssa ur går (ett kryss kan tas bort), kryssa i gör det inte.
    expect((await f.settings(false)).status).toBe("saved");
    const cleared = await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: false } });
    expect(cleared).toMatchObject({ status: "ok", response: { enabled: false, paidOnSite: null } });
    expect((await pool.query("select paid_on_site_at, paid_on_site_by_account_id from entry where id = $1", [late.response.entryId])).rows)
      .toEqual([{ paid_on_site_at: null, paid_on_site_by_account_id: null }]);
    expect((await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: true } })).status).toBe("conflict");
    expect((await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: randomUUID(),
      request: { formatVersion: 1, paid: false } })).status).toBe("not-found");
    expect((await setEntryPaidOnSiteAsAdmin(db, { ...f.ownerRace, entryId: late.response.entryId,
      request: { formatVersion: 1, paid: "ja" } })).status).toBe("invalid-request");
  });

  it("struken och egen anmälan: struken står kvar i listan, egen anmälan som deltagaren själv", async () => {
    const f = await setup();
    const late = await f.register("Stina", "7401");
    if (late.status !== "registered") throw new Error(late.status);
    await pool.query("update entry set struck_at = now() where id = $1", [late.response.entryId]);
    await pool.query(`insert into entry (race_id, class_id, given_name, family_name, self_registered_at)
      values ($1, $2, 'Sara', 'Själv', now())`, [f.raceId, f.classId]);
    const added = await list(f.ownerRace);
    expect(added.eventorLinked).toBe(false);
    expect(added.entries.map(row => [row.givenName, row.source, row.addedByName, row.struck])).toEqual([
      ["Stina", "LATE_ENTRY", `Arrangör ${f.owner.email.split("@")[0]}`, true], ["Sara", "SELF", null, false]]);
  });
});
