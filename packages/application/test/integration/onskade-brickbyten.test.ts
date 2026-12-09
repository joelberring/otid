import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { createOrganizerEvent } from "../../src/organizer-events";
import { createManualCourseClassAsAdmin } from "../../src/manual-course-class";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { saveRaceSettingsAsAdmin } from "../../src/race-settings";
import { listEntryTransfersAsAdmin } from "../../src/entry-transfer";
import { purgeRows } from "../../src/purge";
import { anonymizeRace } from "../../src/retention";
import {
  CARD_CHANGE_WISHES_PER_IP, listCardChangeWishesAsAdmin, readCardChangeWishInfo, setCardChangeWishDoneAsAdmin, submitCardChangeWish
} from "../../src/card-change-wishes";
import { accountOnRace, grantRacePerson, registerTestAccount } from "./accounts";

/**
 * Ägaren 2026-12-06: «anmäl pinnbyte» på tävlingssidan. Önskningarna sparas utan inloggning när valet är på, tävlingen är
 * publicerad och till och med tävlingsdagen; administratören ser listan med matchande deltagare och bockar av. Inget ändras på
 * löparen. Testdata är påhittad.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_brickbyte_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
});
afterAll(async () => {
  await pool.end();
  if (!/^otid_brickbyte_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

/** Tävlingsdagen 2026-12-09 kl 18 i Stockholm, dagen före och dagen efter. */
const RACE_DAY = new Date("2026-12-09T17:00:00Z");
const DAY_BEFORE = new Date("2026-12-08T10:00:00Z");
const DAY_AFTER = new Date("2026-12-10T10:00:00Z");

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
  const register = async (givenName: string, familyName: string, cardNumber: string) => {
    const result = await registerEntryAsAdmin(db, { ...ownerRace, idempotencyKey: `entry-registration:${randomUUID()}`,
      request: { formatVersion: 1, classId, expectedCourseVersionId: courseVersionId, expectedStartRule: "PUNCH", givenName, familyName,
        organisationName: "OK Test", cardNumber, fixedStartTime: null } });
    if (result.status !== "registered") throw new Error(result.status);
    return result.response.entryId;
  };
  const settings = async (cardChangeWishes: boolean) => {
    const id = randomUUID();
    const saved = await saveRaceSettingsAsAdmin(db, { ...ownerRace, idempotencyKey: `race-settings:${id}`, request: { formatVersion: 1,
      requestId: id, eventName: `Nattcup ${suffix}`, raceName: "Etapp 1", raceDate: "2026-12-09", raceType: "STANDARD", cardChangeWishes } });
    expect(saved.status).toBe("saved");
  };
  const eventId = (await pool.query<{ event_id: string }>("select event_id from race where id = $1", [raceId])).rows[0]!.event_id;
  return { owner, raceId, eventId, classId, ownerRace, staffRace, register, settings };
}

const publish = (raceId: string) => pool.query("update race set published_at = now() where id = $1", [raceId]);
const wish = (raceId: string, body: Record<string, unknown>, options: { now?: Date; clientKey?: string } = {}) =>
  submitCardChangeWish(db, { raceId, clientKey: options.clientKey ?? randomUUID(),
    request: { formatVersion: 1, name: "Test Testsson", newCardNumber: "8100001", ...body } }, options.now ?? RACE_DAY);
const list = async (proof: Proof) => {
  const result = await listCardChangeWishesAsAdmin(db, proof, RACE_DAY);
  if (result.status !== "ok") throw new Error(result.status);
  return result.response;
};
const stored = async (raceId: string) => Number((await pool.query<{ n: string }>("select count(*) as n from card_change_wish where race_id = $1",
  [raceId])).rows[0]!.n);

describe("önskade brickbyten (ägaren 2026-12-06)", () => {
  it("är avstängt som förval och nekas när valet är av, tävlingen inte är publicerad eller tävlingsdagen har passerat", async () => {
    const f = await setup();
    // Opublicerad: syns inte publikt alls.
    expect(await readCardChangeWishInfo(db, f.raceId, RACE_DAY)).toBeUndefined();
    expect((await wish(f.raceId, {})).status).toBe("not-found");
    await publish(f.raceId);
    // Publicerad men valet av (förvalet).
    expect(await readCardChangeWishInfo(db, f.raceId, RACE_DAY)).toEqual({ open: false, classes: [] });
    expect((await wish(f.raceId, {})).status).toBe("closed");
    const transfers = await listEntryTransfersAsAdmin(db, f.ownerRace, RACE_DAY);
    if (transfers.status !== "ok") throw new Error(transfers.status);
    expect(transfers.response.cardChangeWishes).toBe(false);
    await f.settings(true);
    expect(await readCardChangeWishInfo(db, f.raceId, DAY_BEFORE)).toMatchObject({ open: true, classes: [{ id: f.classId, name: "H21" }] });
    expect((await readCardChangeWishInfo(db, f.raceId, DAY_AFTER))?.open).toBe(false);
    expect((await wish(f.raceId, {}, { now: DAY_AFTER })).status).toBe("closed");
    // Dold av superadmin: som opublicerad.
    await pool.query("update race set hidden_by_superadmin = true where id = $1", [f.raceId]);
    expect((await wish(f.raceId, {})).status).toBe("not-found");
    expect(await stored(f.raceId)).toBe(0);
  });

  it("sparar en giltig önskan utan att ändra löparen, avvisar ogiltiga brickor och listar med matchande deltagare", async () => {
    const f = await setup();
    await publish(f.raceId);
    await f.settings(true);
    const ada = await f.register("Ada", "Provsson", "8100100");
    const bo = await f.register("Bo", "Exempel", "8100200");
    const before = (await pool.query("select id, version from entry where race_id = $1 order by id", [f.raceId])).rows;

    for (const newCardNumber of ["0", "abc", "12345678", "", "-1"]) {
      const result = await wish(f.raceId, { newCardNumber });
      expect(result, newCardNumber).toMatchObject({ status: "invalid-request", fields: ["newCardNumber"] });
    }
    expect(await wish(f.raceId, { currentCardNumber: "0123" })).toMatchObject({ status: "invalid-request", fields: ["currentCardNumber"] });
    expect(await wish(f.raceId, { currentCardNumber: "8100001" })).toMatchObject({ status: "invalid-request", fields: ["newCardNumber"] });
    expect(await wish(f.raceId, { name: "  ", classId: randomUUID() })).toMatchObject({ status: "invalid-request", fields: ["name", "classId"] });
    expect(await wish(f.raceId, { message: "x".repeat(301) })).toMatchObject({ status: "invalid-request", fields: ["message"] });
    expect(await stored(f.raceId)).toBe(0);

    expect(await wish(f.raceId, { name: "Ada Provsson", club: "OK Test", classId: f.classId, currentCardNumber: "8100100",
      newCardNumber: " 8100101", message: "Glömde\nbrickan hemma" }, { now: new Date(RACE_DAY.getTime() - 60_000) }))
      .toEqual({ status: "ok", response: { formatVersion: 1, newCardNumber: "8100101" } });
    expect((await wish(f.raceId, { name: "exempel bo", newCardNumber: "8100201" }, { now: new Date(RACE_DAY.getTime() - 30_000) })).status).toBe("ok");
    expect((await wish(f.raceId, { name: "Okänd Löpare", newCardNumber: "8100301" })).status).toBe("ok");
    // Robotfällan: samma kvitto, inget sparas.
    expect((await wish(f.raceId, { newCardNumber: "8100401", website: "http://spam" })).status).toBe("ok");
    expect(await stored(f.raceId)).toBe(3);
    // Inget ändrat på löparna; ingen IP i tabellen.
    expect((await pool.query("select id, version from entry where race_id = $1 order by id", [f.raceId])).rows).toEqual(before);
    const columns = (await pool.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'card_change_wish'"))
      .rows.map(row => row.column_name);
    expect(columns.some(column => /ip|address|client/.test(column))).toBe(false);

    const listed = await list(f.ownerRace);
    expect(listed.enabled).toBe(true);
    expect(listed.wishes.map(row => [row.name, row.currentCardNumber, row.newCardNumber, row.matches.map(match => [match.entryId, match.by])]))
      .toEqual([
        ["Okänd Löpare", null, "8100301", []],
        ["exempel bo", null, "8100201", [[bo, "NAME"]]],
        ["Ada Provsson", "8100100", "8100101", [[ada, "CARD"]]]]);
    expect(listed.wishes[2]).toMatchObject({ club: "OK Test", className: "H21", message: "Glömde brickan hemma", done: null });
  });

  it("spärrar per IP utan att spara adressen", async () => {
    const f = await setup();
    await publish(f.raceId);
    await f.settings(true);
    for (let index = 0; index < CARD_CHANGE_WISHES_PER_IP; index++) {
      expect((await wish(f.raceId, { newCardNumber: String(8200000 + index) }, { clientKey: "203.0.113.9" })).status).toBe("ok");
    }
    expect((await wish(f.raceId, { newCardNumber: "8209999" }, { clientKey: "203.0.113.9" })).status).toBe("rate-limited");
    expect((await wish(f.raceId, { newCardNumber: "8209999" }, { clientKey: "203.0.113.10" })).status).toBe("ok");
    const keys = (await pool.query<{ key_hash: string }>("select key_hash from account_request_throttle where scope = 'CARD_CHANGE_WISH_IP'")).rows;
    expect(keys.length).toBeGreaterThan(0);
    expect(JSON.stringify(keys)).not.toContain("203.0.113");
  });

  it("Klar och Ångra sparar vem och när, bara för administratören, med auditpost; klara sist", async () => {
    const f = await setup();
    await publish(f.raceId);
    await f.settings(true);
    await wish(f.raceId, { name: "Första Önskan", newCardNumber: "8300001" }, { now: new Date(RACE_DAY.getTime() - 120_000) });
    await wish(f.raceId, { name: "Andra Önskan", newCardNumber: "8300002" }, { now: new Date(RACE_DAY.getTime() - 60_000) });
    const [second, first] = (await list(f.ownerRace)).wishes;
    expect([second!.name, first!.name]).toEqual(["Andra Önskan", "Första Önskan"]);

    // Funktionären får varken läsa eller bocka av; utan CSRF nekas administratören.
    expect((await listCardChangeWishesAsAdmin(db, f.staffRace, RACE_DAY)).status).toBe("forbidden");
    expect((await setCardChangeWishDoneAsAdmin(db, { ...f.staffRace, request: { formatVersion: 1, wishId: second!.id, done: true } }, RACE_DAY))
      .status).toBe("forbidden");
    expect((await setCardChangeWishDoneAsAdmin(db, { ...f.ownerRace, csrfHeader: null, request: { formatVersion: 1, wishId: second!.id,
      done: true } }, RACE_DAY)).status).not.toBe("saved");
    // En önskan i en annan tävling hittas inte.
    expect((await setCardChangeWishDoneAsAdmin(db, { ...f.ownerRace, request: { formatVersion: 1, wishId: randomUUID(), done: true } }, RACE_DAY))
      .status).toBe("not-found");

    const doneAt = new Date(RACE_DAY.getTime() + 60_000);
    const done = await setCardChangeWishDoneAsAdmin(db, { ...f.ownerRace, request: { formatVersion: 1, wishId: second!.id, done: true } }, doneAt);
    expect(done).toMatchObject({ status: "saved", response: { wishId: second!.id, done: { at: doneAt.toISOString(),
      byName: `Arrangör ${f.owner.email.split("@")[0]}` } } });
    // Samma värde igen ändrar inget (första tiden står kvar).
    const again = await setCardChangeWishDoneAsAdmin(db, { ...f.ownerRace, request: { formatVersion: 1, wishId: second!.id, done: true } },
      new Date(doneAt.getTime() + 60_000));
    expect(again).toMatchObject({ status: "saved", response: { done: { at: doneAt.toISOString() } } });
    const afterDone = await list(f.ownerRace);
    expect(afterDone.wishes.map(row => [row.name, row.done?.at ?? null])).toEqual([["Första Önskan", null], ["Andra Önskan", doneAt.toISOString()]]);

    const undone = await setCardChangeWishDoneAsAdmin(db, { ...f.ownerRace, request: { formatVersion: 1, wishId: second!.id, done: false } }, doneAt);
    expect(undone).toMatchObject({ status: "saved", response: { done: null } });
    expect((await pool.query("select done_at, done_by_account_id from card_change_wish where id = $1", [second!.id])).rows[0])
      .toEqual({ done_at: null, done_by_account_id: null });
    const audit = (await pool.query<{ action: string; after: unknown }>(`select action, after from audit_event where race_id = $1
      and entity_type = 'card_change_wish' order by created_at, action`, [f.raceId])).rows;
    expect(audit).toEqual([{ action: "CARD_CHANGE_WISH_DONE_BY_ADMIN", after: { done: true } },
      { action: "CARD_CHANGE_WISH_REOPENED_BY_ADMIN", after: { done: false } }]);
    expect(JSON.stringify(audit)).not.toContain("Önskan");
  });

  it("tas bort med tävlingen och vid gallringen; en borttagen klass lämnar önskan utan klass", async () => {
    const f = await setup();
    await publish(f.raceId);
    await f.settings(true);
    expect((await wish(f.raceId, { classId: f.classId })).status).toBe("ok");
    const other = await setup();
    await publish(other.raceId);
    await other.settings(true);
    expect((await wish(other.raceId, {})).status).toBe("ok");
    // Kontot som bockade av tas bort: önskan står kvar (ingen främmande nyckel till kontot).
    const helper = await registerTestAccount(db, `hjalp.${randomUUID().slice(0, 8)}`);
    const helperId = (await pool.query<{ id: string }>("select id from user_account where email = $1", [helper.email])).rows[0]!.id;
    await pool.query("update card_change_wish set done_at = now(), done_by_account_id = $2 where race_id = $1", [other.raceId, helperId]);
    await db.transaction(async tx => { await purgeRows(tx, "user_account", [helperId]); });
    expect(await stored(other.raceId)).toBe(1);
    await db.transaction(async tx => { await purgeRows(tx, "class", [other.classId!]); });
    expect((await pool.query("select class_id from card_change_wish where race_id = $1", [other.raceId])).rows).toEqual([{ class_id: null }]);

    await db.transaction(async tx => { await purgeRows(tx, "event", [f.eventId]); });
    expect(await stored(f.raceId)).toBe(0);
    expect(await stored(other.raceId)).toBe(1);

    await db.transaction(async tx => { await anonymizeRace(tx, other.raceId, DAY_AFTER); });
    expect(await stored(other.raceId)).toBe(0);
  });
});
