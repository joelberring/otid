import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import type { DeviceBatch, SportidentReadoutPayload, SyncPreviewResponse } from "@o-tid/contracts";
import { lateWithdrawalsCsv } from "@o-tid/domain";
import { contentHash } from "../../src/serialization";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { ingestReadoutsAsAdmin } from "../../src/readout-station";
import { eventorConfigurationFromEnvironment } from "../../src/eventor-secret";
import { chooseEventorEventAsAdmin, saveEventorKeyAsAdmin, type EventorRuntime } from "../../src/eventor-link";
import { applySyncAsAdmin, previewEventorSyncAsAdmin } from "../../src/source-sync";
import { applyEntryDecision, setEntryStatus } from "../../src/entry-status";
import { removeEntryAsAdmin } from "../../src/race-removal";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { publicResults } from "../../src/results";
import { loadRaceSnapshot } from "../../src/snapshot";
import { listEntryTransfersAsAdmin } from "../../src/entry-transfer";
import { readPublicLive } from "../../src/public-live";
import { readMapBundlesAsAdmin } from "../../src/map-bundles";
import { previewRemainingRunnersAsAdmin } from "../../src/remaining-runners";
import { getStartListPublicationPreviewAsAdmin } from "../../src/start-list-publication";
import { decideWithdrawnBeforeRaceAsAdmin, listLateWithdrawalsAsAdmin, listWithdrawnBeforeRaceAsAdmin } from "../../src/withdrawn-entries";
import { accountOnRace, raceAuth } from "./accounts";

/**
 * ADR-0170 tillägg 2026-12-05: avanmälda före anmälningsstoppet stryks, efter stoppet blir de återbud (dolda, kvar i listan
 * «Återbud»), från tävlingsdagen ej start. Löpare som anmäler sig igen syns i granskningen och kan återställas. Panelen
 * «Avanmälda före tävlingen» för dem som redan står som ej start.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_avanmalda_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
});
afterAll(async () => {
  await pool.end();
  if (!/^otid_avanmalda_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

const fixture = (path: string) => readFileSync(new URL(`../../../../fixtures/${path}`, import.meta.url), "utf8");
const API_KEY = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
const ENTRIES = fixture("eventor/entries-1.xml");
const without = (xml: string, ...ids: string[]) =>
  ids.reduce((text, id) => text.replace(new RegExp(`<Entry>\\s*<EntryId>${id}</EntryId>[\\s\\S]*?</Entry>\\s*`), ""), xml);

function fakeEventor() {
  const state = { entries: ENTRIES };
  const fetch = (async (input: string, init?: RequestInit) => {
    const target = new URL(input);
    if ((init?.headers as Record<string, string>).ApiKey !== API_KEY) return new Response("", { status: 401 });
    const body = target.pathname === "/api/organisation/apiKey" ? fixture("eventor/organisation.xml")
      : target.pathname === "/api/events" ? fixture("eventor/events.xml")
        : target.pathname === "/api/event/47110" ? fixture("eventor/event.xml")
          : target.pathname === "/api/eventclasses" ? fixture("eventor/classes.xml")
            : target.pathname === "/api/entries" ? state.entries : undefined;
    return body === undefined ? new Response("", { status: 404 }) : new Response(body, { headers: { "content-type": "text/xml; charset=utf-8" } });
  }) as typeof globalThis.fetch;
  const runtime: EventorRuntime = { configuration: eventorConfigurationFromEnvironment({
    OTID_EVENTOR_MASTER_KEY: Buffer.alloc(32, 3).toString("base64"), OTID_EVENTOR_BASE_URL: "http://eventor.test" }), fetch };
  return { state, runtime };
}

type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };

/** Ett datum i tävlingens tidszon så många dagar från i dag. */
function dateFromToday(days: number): string {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
  const [year, month, day] = today.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

async function setup() {
  const suffix = randomUUID().slice(0, 8);
  const account = await registerUserAccount(db, { formatVersion: 1, email: `avanmald.${suffix}@test.o-tid.se`, displayName: "Arrangör", password: "hemligt-lösen" });
  if (account.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  const accountProof = { sessionToken: account.sessionToken, csrfCookie: account.csrfToken, csrfHeader: account.csrfToken };
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "Stockholm by Night", raceName: "Natt", raceDate: dateFromToday(30),
      timeZone: "Europe/Stockholm", raceType: "STANDARD" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const entered = await accountOnRace(db, { ...accountProof, raceId: created.response.raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  const proof: Proof = { raceId: created.response.raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
  const eventor = fakeEventor();
  await saveEventorKeyAsAdmin(db, { ...proof, request: { formatVersion: 1, apiKey: API_KEY } }, eventor.runtime);
  await chooseEventorEventAsAdmin(db, { ...proof, request: { formatVersion: 1, eventId: "47110" } }, eventor.runtime);
  // Valet av Eventor-tävling kan ha satt datumet: tävlingen ligger om 30 dagar.
  await pool.query("update race set race_date = $2 where id = $1", [proof.raceId, dateFromToday(30)]);
  const first = await preview(proof, eventor.runtime);
  expect((await apply(proof, first)).result).toMatchObject({ status: "saved" });
  return { proof, ...eventor };
}

async function preview(proof: Proof, runtime: EventorRuntime): Promise<SyncPreviewResponse> {
  const result = await previewEventorSyncAsAdmin(db, proof, runtime);
  if (result.status !== "ok") throw new Error(`Eventor kunde inte läsas: ${JSON.stringify(result)}`);
  return result.response;
}

async function apply(proof: Proof, value: SyncPreviewResponse, options: { excluded?: string[]; choices?: { rowId: string; choice: "STRIKE" | "LATE" }[] } = {}) {
  const requestId = randomUUID();
  const request = { formatVersion: 1, requestId, snapshotId: value.snapshotId, excludedRowIds: options.excluded ?? [], confirmResultChanges: true,
    ...(options.choices ? { withdrawalChoices: options.choices } : {}) };
  return { request, result: await applySyncAsAdmin(db, { ...proof, idempotencyKey: `source-sync:${requestId}`, request }) };
}

async function entry(raceId: string, externalId: string) {
  return (await pool.query<{ id: string; version: number; struck_at: Date | null; withdrawal_kind: string | null; withdrawal_source: string | null;
    withdrawal_seen_at: Date | null; dns_kept_at: Date | null; family_name: string }>(
    `select id, version, struck_at, withdrawal_kind, withdrawal_source, withdrawal_seen_at, dns_kept_at, family_name from entry
     where race_id = $1 and external_id = $2`, [raceId, externalId])).rows;
}
const one = async (raceId: string, externalId: string) => (await entry(raceId, externalId))[0]!;

async function activeCard(entryId: string) {
  return (await pool.query<{ card_number: string }>("select card_number from card_assignment where entry_id = $1 and active", [entryId])).rows
    .map(row => row.card_number);
}
async function revisions(entryId: string) {
  return (await pool.query<{ status: string; cause: string }>("select status, cause from result_revision where entry_id = $1 order by revision",
    [entryId])).rows;
}
async function audit(entryId: string) {
  return (await pool.query<{ action: string }>("select action from audit_event where entity_id = $1 order by created_at", [entryId])).rows
    .map(row => row.action);
}

async function readout(proof: Proof, cardNumber: string) {
  const payload: SportidentReadoutPayload = { cardNumber, cardType: "SI10", startPunchedAt: "2026-10-18T08:00:00.000Z",
    finishPunchedAt: "2026-10-18T08:20:00.000Z", punches: [{ code: 31, punchedAt: "2026-10-18T08:05:00.000Z" }],
    untimedPunchCodes: [], frames: ["02ef8300"], stationSerial: 999001, simulated: true };
  const version = (await pool.query<{ snapshot_version: number }>("select snapshot_version from race where id = $1", [proof.raceId])).rows[0]!;
  const batch: DeviceBatch = { deviceId: randomUUID(), sessionId: randomUUID(), packageVersion: version.snapshot_version,
    firstSequence: 1, lastSequence: 1,
    events: [{ localSequence: 1, stationReceivedAt: "2026-10-18T08:21:00.000Z", transport: "sportident", payload, contentHash: contentHash(payload) }] };
  const ingested = await ingestReadoutsAsAdmin(db, { ...proof, batch });
  if (ingested.status !== "ok") throw new Error(`Avläsningen togs inte emot: ${ingested.status}`);
  return ingested.response.acknowledgements[0]!;
}

async function manualDidNotStart(proof: Proof, entryId: string) {
  const requestId = randomUUID();
  const result = await setEntryStatus(db, { ...proof, entryId, idempotencyKey: `entry-status:${requestId}`,
    request: { formatVersion: 1, requestId, expectedRevision: 0, decision: { kind: "DID_NOT_START" } } });
  expect(result.status).toBe("decided");
}

const withdrawnRows = (value: SyncPreviewResponse) => value.rows.filter(row => row.kind === "WITHDRAWN")
  .map(row => ({ label: row.label, suggested: row.withdrawal?.suggested ?? null }))
  // Radernas ordning följer databasens kollationering (olika på olika maskiner); testet jämför efter efternamn.
  .sort((a, b) => a.label.split(" ").at(-1)!.localeCompare(b.label.split(" ").at(-1)!, "sv"));

describe("avanmälda i Eventor före tävlingen (ADR-0170 tillägg 2026-12-05)", () => {
  it("före stoppet stryks, efter blir återbud, val per rad, avläst blir konflikt och tävlingsdagen ger ej start", async () => {
    const { proof, state, runtime } = await setup();
    const raceId = proof.raceId;
    // Förvalet: en vecka före tävlingsdagen kl 23.59, alltså långt fram.
    state.entries = without(ENTRIES, "800002", "800005");
    const early = await preview(proof, runtime);
    expect(early.entryDeadline?.source).toBe("DEFAULT");
    expect(withdrawnRows(early)).toEqual([{ label: "Eva Ström", suggested: "STRIKE" }, { label: "Björn Öberg", suggested: "STRIKE" }]);
    // Eva väljs som återbud i stället för förvalet; ett val för en rad utan val är en ogiltig begäran.
    const eva = early.rows.find(row => row.label === "Eva Ström")!;
    const notChoosable = early.rows.find(row => row.kind !== "WITHDRAWN");
    if (notChoosable) expect((await apply(proof, early, { choices: [{ rowId: notChoosable.id, choice: "LATE" }] })).result)
      .toEqual({ status: "invalid-request" });
    expect((await apply(proof, early, { choices: [{ rowId: eva.id, choice: "LATE" }] })).result).toMatchObject({ status: "saved" });

    const bjorn = await one(raceId, "800002");
    expect(bjorn).toMatchObject({ withdrawal_kind: "STRUCK", withdrawal_source: "EVENTOR", dns_kept_at: null });
    expect(bjorn.struck_at).not.toBeNull();
    expect(await activeCard(bjorn.id)).toEqual([]);
    expect(await revisions(bjorn.id)).toEqual([]);
    expect(await audit(bjorn.id)).toEqual(["ENTRY_STRUCK_BY_EVENTOR_SYNC"]);
    const evaRow = await one(raceId, "800005");
    expect(evaRow).toMatchObject({ withdrawal_kind: "LATE", withdrawal_source: "EVENTOR" });
    expect(await activeCard(evaRow.id)).toEqual([]);
    // Samma Eventor-lista igen: inga nya rader för de strukna.
    expect((await preview(proof, runtime)).rows).toEqual([]);

    // Återbud syns i listan (och CSV), aldrig publikt.
    const late = await listLateWithdrawalsAsAdmin(db, proof);
    if (late.status !== "ok") throw new Error(late.status);
    expect(late.response.entries.map(row => [row.familyName, row.source, row.cardNumber])).toEqual([["Ström", "EVENTOR", "2101005"]]);
    expect(lateWithdrawalsCsv(late.response.entries, late.response.timeZone)).toContain("Eva;Ström;");
    const functionary = await raceAuth(db, raceId, "FUNCTIONARY");
    expect((await listLateWithdrawalsAsAdmin(db, functionary)).status).toBe("forbidden");

    // Ifyllt stopp som redan passerat: förvalet blir återbud.
    await pool.query("update race set entry_deadline = now() - interval '1 day' where id = $1", [raceId]);
    state.entries = without(ENTRIES, "800002", "800005", "800004");
    const afterDeadline = await preview(proof, runtime);
    expect(afterDeadline.entryDeadline?.source).toBe("SETTING");
    expect(withdrawnRows(afterDeadline)).toEqual([{ label: "David Lund", suggested: "LATE" }]);
    expect((await apply(proof, afterDeadline)).result).toMatchObject({ status: "saved" });
    expect(await one(raceId, "800004")).toMatchObject({ withdrawal_kind: "LATE" });

    // En avläst löpare stryks aldrig av uppdateringen.
    await readout(proof, "2101001");
    state.entries = without(ENTRIES, "800002", "800005", "800004", "800001");
    const conflict = await preview(proof, runtime);
    expect(conflict.rows.map(row => [row.kind, row.label, row.note, row.withdrawal ?? null]))
      .toEqual([["CONFLICT", "Anna Åkesson", "WITHDRAWN_READ_OUT", null]]);

    // Tävlingsdagen: ej start som förut, utan val.
    await pool.query("update race set race_date = $2 where id = $1", [raceId, dateFromToday(0)]);
    state.entries = without(ENTRIES, "800002", "800005", "800004", "800001", "800006");
    const raceDay = await preview(proof, runtime);
    expect(withdrawnRows(raceDay)).toEqual([{ label: "Fredrik Johan Nyström", suggested: null }]);
    expect((await apply(proof, raceDay)).result).toMatchObject({ status: "saved" });
    const fredrik = await one(raceId, "800006");
    expect(fredrik.struck_at).toBeNull();
    expect(await revisions(fredrik.id)).toEqual([{ status: "DNS", cause: "MANUAL_DID_NOT_START" }]);
  });

  it("struken och återbud syns inte i listor, avläsningen eller kartbuntarna, och brickan blir en okänd bricka", async () => {
    const { proof, state, runtime } = await setup();
    const raceId = proof.raceId;
    const eva = await one(raceId, "800005");
    await manualDidNotStart(proof, eva.id);
    state.entries = without(ENTRIES, "800002", "800003");
    const value = await preview(proof, runtime);
    const cecilia = value.rows.find(row => row.label === "Cecilia Ärlig")!;
    expect((await apply(proof, value, { choices: [{ rowId: cecilia.id, choice: "LATE" }] })).result).toMatchObject({ status: "saved" });
    const hidden = ["Öberg", "Ärlig"];
    const absent = (value: unknown) => { for (const name of hidden) expect(JSON.stringify(value)).not.toContain(name); };
    // Eva (ej start) står kvar i resultatlistan; de strukna gör det inte.
    const results = await publicResults(db, raceId);
    expect(JSON.stringify(results)).toContain("Ström");
    absent(results);
    const roster = await listEntryTransfersAsAdmin(db, proof);
    if (roster.status !== "ok") throw new Error(roster.status);
    expect(JSON.stringify(roster.response.entries)).toContain("Lund");
    absent(roster.response.entries);
    const snapshot = await loadRaceSnapshot(db, raceId);
    expect(snapshot.entries.length).toBeGreaterThan(0);
    absent(snapshot.entries);
    absent(await readPublicLive(db, raceId));
    absent(await getStartListPublicationPreviewAsAdmin(db, proof));
    const bundles = await readMapBundlesAsAdmin(db, proof);
    expect(bundles.status).toBe("ok");
    if (bundles.status === "ok") {
      absent(bundles.response.rows);
      expect(bundles.response.groups.reduce((sum, group) => sum + group.runnerCount, 0)).toBe(roster.response.entries.length);
    }
    absent(await previewRemainingRunnersAsAdmin(db, proof));
    // Brickan släpptes: en avläsning med den är en okänd bricka.
    const ack = await readout(proof, "2101002");
    expect(ack.status === "stored" && ack.serverResult?.status).toBe("UNKNOWN_CARD");
  });

  it("anmäld igen i Eventor: återställ struken och återbud, ta bort ej start; struken för hand blir bara besked", async () => {
    const { proof, state, runtime } = await setup();
    const raceId = proof.raceId;
    // Lund struken för hand (ingen avanmälan) men kvar i Eventor.
    const lund = await one(raceId, "800004");
    const requestId = randomUUID();
    await removeEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-removal:${requestId}`,
      request: { formatVersion: 1, requestId, entryId: lund.id, expectedEntryVersion: lund.version, mode: "STRIKE" } });
    expect((await one(raceId, "800004")).struck_at).not.toBeNull();
    state.entries = without(ENTRIES, "800002", "800005");
    const out = await preview(proof, runtime);
    expect(out.rows.map(row => [row.kind, row.label, row.note])).toContainEqual(["CONFLICT", "David Lund", "STRUCK_IN_OTID"]);
    const eva = out.rows.find(row => row.label === "Eva Ström")!;
    expect((await apply(proof, out, { choices: [{ rowId: eva.id, choice: "LATE" }] })).result).toMatchObject({ status: "saved" });
    // Fredrik blir ej start på tävlingsdagen, sedan tillbaka till före.
    await pool.query("update race set race_date = $2 where id = $1", [raceId, dateFromToday(0)]);
    state.entries = without(ENTRIES, "800002", "800005", "800006");
    expect((await apply(proof, await preview(proof, runtime))).result).toMatchObject({ status: "saved" });
    const fredrik = await one(raceId, "800006");
    expect(await revisions(fredrik.id)).toEqual([{ status: "DNS", cause: "MANUAL_DID_NOT_START" }]);

    // Alla anmäler sig igen.
    state.entries = ENTRIES;
    const back = await preview(proof, runtime);
    const reentered = back.rows.filter(row => row.note?.startsWith("REENTERED") || row.note === "STRUCK_IN_OTID")
      .map(row => [row.kind, row.label, row.note, row.restore ?? null]);
    expect(reentered).toEqual([
      ["CHANGED", "Björn Öberg", "REENTERED_STRUCK", { card: "REACTIVATED", variant: "NONE", clearsDidNotStart: false }],
      ["CONFLICT", "David Lund", "STRUCK_IN_OTID", null],
      ["CHANGED", "Eva Ström", "REENTERED_LATE", { card: "REACTIVATED", variant: "NONE", clearsDidNotStart: false }],
      ["CHANGED", "Fredrik Johan Nyström", "REENTERED_DID_NOT_START", { card: "NONE", variant: "NONE", clearsDidNotStart: true }]]);
    expect(back.rows.filter(row => row.kind === "NEW")).toEqual([]);
    // Brickan som Öberg hade har tagits av en direktanmäld: han återställs utan bricka (beskedet räknas om vid godkännandet).
    await pool.query(`with local as (insert into entry(race_id, class_id, given_name, family_name) select race_id, class_id, 'Hanna', 'Lokal'
      from entry where race_id = $1 and external_id = '800002' returning id, race_id)
      insert into card_assignment(race_id, entry_id, card_number) select race_id, id, '2101002' from local`, [raceId]);
    const taken = await preview(proof, runtime);
    expect(taken.rows.find(row => row.label === "Björn Öberg")?.restore?.card).toBe("TAKEN");
    expect((await apply(proof, taken)).result).toMatchObject({ status: "saved" });
    const bjorn = await one(raceId, "800002");
    expect(bjorn).toMatchObject({ struck_at: null, withdrawal_kind: null, withdrawal_source: null });
    expect(await activeCard(bjorn.id)).toEqual([]);
    const evaAfter = await one(raceId, "800005");
    expect(evaAfter).toMatchObject({ struck_at: null, withdrawal_kind: null });
    expect(await activeCard(evaAfter.id)).toEqual(["2101005"]);
    expect(await audit(evaAfter.id)).toEqual(["ENTRY_LATE_WITHDRAWAL_BY_EVENTOR_SYNC", "ENTRY_RESTORED_BY_EVENTOR_SYNC"]);
    expect(await revisions(fredrik.id)).toEqual([{ status: "DNS", cause: "MANUAL_DID_NOT_START" },
      { status: expect.any(String) as unknown as string, cause: "MANUAL_DID_NOT_START_WITHDRAWAL" }]);
    expect((await one(raceId, "800004")).struck_at).not.toBeNull();
    for (const id of ["800002", "800004", "800005", "800006"]) expect(await entry(raceId, id)).toHaveLength(1);
    // Kvar: Öbergs bricka i Eventor används av den direktanmälda (som förut) och Lund (struken för hand) som besked.
    expect((await preview(proof, runtime)).rows.map(row => [row.label, row.note]))
      .toEqual([["Björn Öberg", "CARD_IN_USE"], ["David Lund", "STRUCK_IN_OTID"]]);
    // Fredrik kan avanmäla sig igen på tävlingsdagen och blir ej start på nytt.
    state.entries = without(ENTRIES, "800006");
    const again = await preview(proof, runtime);
    expect(again.rows.map(row => [row.kind, row.label, row.note])).toContainEqual(["WITHDRAWN", "Fredrik Johan Nyström", null]);
    expect((await apply(proof, again)).result).toMatchObject({ status: "saved" });
    expect((await revisions(fredrik.id)).at(-1)).toEqual({ status: "DNS", cause: "MANUAL_DID_NOT_START" });
  });
});

describe("strukna och klassens Max antal (ägaren 2026-12-10)", () => {
  it("en struken räknas inte och ger plats; anmäld igen i en full klass blir besked tills det finns plats", async () => {
    const { proof, state, runtime } = await setup();
    const raceId = proof.raceId;
    state.entries = without(ENTRIES, "800002");
    expect((await apply(proof, await preview(proof, runtime))).result).toMatchObject({ status: "saved" });
    const bjorn = await one(raceId, "800002");
    expect(bjorn.struck_at).not.toBeNull();
    const raceClass = (await pool.query<{ id: string; course_version_id: string; start_rule: "FIXED" | "PUNCH" }>(
      "select c.id, c.course_version_id, c.start_rule from class c join entry e on e.class_id = c.id where e.id = $1", [bjorn.id])).rows[0]!;
    const active = async () => Number((await pool.query<{ count: string }>(
      "select count(*) from entry where class_id = $1 and struck_at is null", [raceClass.id])).rows[0]!.count);
    // Gränsen ger en plats till utöver de icke strukna: den strukna tar den inte, så en efteranmäld får den.
    await pool.query("update class set max_entries = $2 where id = $1", [raceClass.id, await active() + 1]);
    const register = (givenName: string) => registerEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-registration:${randomUUID()}`,
      request: { formatVersion: 1, classId: raceClass.id, expectedCourseVersionId: raceClass.course_version_id,
        expectedStartRule: raceClass.start_rule, givenName, familyName: "Platsdotter", organisationName: null, cardNumber: null,
        fixedStartTime: null } });
    expect((await register("Lisa")).status).toBe("registered");
    expect((await register("Mia")).status).toBe("conflict");

    // Björn anmäler sig igen i Eventor men klassen är full: besked, strykningen ligger kvar.
    state.entries = ENTRIES;
    const full = await preview(proof, runtime);
    expect(full.rows.filter(row => row.label === "Björn Öberg").map(row => [row.kind, row.note]))
      .toEqual([["CONFLICT", "REENTERED_CLASS_FULL"]]);
    expect((await apply(proof, full)).result).toMatchObject({ status: "saved" });
    expect((await one(raceId, "800002")).struck_at).not.toBeNull();
    // Med en plats till återställs han.
    await pool.query("update class set max_entries = max_entries + 1 where id = $1", [raceClass.id]);
    const room = await preview(proof, runtime);
    expect(room.rows.filter(row => row.label === "Björn Öberg").map(row => [row.kind, row.note]))
      .toEqual([["CHANGED", "REENTERED_STRUCK"]]);
    expect((await apply(proof, room)).result).toMatchObject({ status: "saved" });
    expect((await one(raceId, "800002")).struck_at).toBeNull();
    expect(await active()).toBe((await pool.query<{ max_entries: number }>("select max_entries from class where id = $1", [raceClass.id]))
      .rows[0]!.max_entries);
  });
});

describe("panelen Avanmälda före tävlingen", () => {
  it("visar ej start från före tävlingsdagen; stryk, återbud och låt stå per löpare; bara administratören", async () => {
    const { proof } = await setup();
    const raceId = proof.raceId;
    const ids = Object.fromEntries(await Promise.all(["800002", "800003", "800004", "800005", "800006"]
      .map(async id => [id, (await one(raceId, id)).id] as const)));
    // Fyra löpare som ej start: en som Eventor-uppdateringen gjorde till ej start före tillägget (utan konto) och tre för hand.
    await db.transaction(async tx => {
      const applied = await applyEntryDecision(tx, { raceId, entryId: ids["800002"]!, decision: { kind: "DID_NOT_START" }, expectedRevision: 0,
        requestId: randomUUID(), actorAccountId: null, decidedAt: new Date() });
      expect(applied?.ok).toBe(true);
    });
    for (const id of ["800003", "800004", "800005"]) await manualDidNotStart(proof, ids[id]!);

    const functionary = await raceAuth(db, raceId, "FUNCTIONARY");
    expect((await listWithdrawnBeforeRaceAsAdmin(db, functionary)).status).toBe("forbidden");
    const listed = await listWithdrawnBeforeRaceAsAdmin(db, proof);
    if (listed.status !== "ok") throw new Error(listed.status);
    expect(listed.response.entries.map(row => [row.familyName, row.source, row.suggested])).toEqual([
      ["Lund", "MANUAL", "STRIKE"], ["Ström", "MANUAL", "STRIKE"], ["Ärlig", "MANUAL", "STRIKE"], ["Öberg", "EVENTOR", "STRIKE"]]);
    const byName = new Map(listed.response.entries.map(row => [row.familyName, row]));
    const decide = (who: Proof, name: string, decision: "STRIKE" | "LATE" | "KEEP", requestId = randomUUID()) =>
      decideWithdrawnBeforeRaceAsAdmin(db, { ...who, request: { formatVersion: 1, requestId, entryId: byName.get(name)!.entryId,
        expectedEntryVersion: byName.get(name)!.version, decision } });
    expect((await decide(functionary, "Öberg", "STRIKE")).status).toBe("forbidden");
    const requestId = randomUUID();
    expect(await decide(proof, "Öberg", "STRIKE", requestId)).toMatchObject({ status: "saved", response: { replayed: false } });
    expect(await decide(proof, "Öberg", "STRIKE", requestId)).toMatchObject({ status: "saved", response: { replayed: true } });
    expect(await decide(proof, "Ström", "LATE")).toMatchObject({ status: "saved" });
    expect(await decide(proof, "Lund", "KEEP")).toMatchObject({ status: "saved" });
    // En gammal version (panelen läst före en ändring) är en konflikt.
    await pool.query("update entry set version = version + 1 where id = $1", [byName.get("Ärlig")!.entryId]);
    expect((await decide(proof, "Ärlig", "STRIKE")).status).toBe("conflict");

    expect(await one(raceId, "800002")).toMatchObject({ withdrawal_kind: "STRUCK", withdrawal_source: "EVENTOR" });
    expect(await one(raceId, "800005")).toMatchObject({ withdrawal_kind: "LATE", withdrawal_source: "MANUAL" });
    expect((await one(raceId, "800004")).dns_kept_at).not.toBeNull();
    expect((await one(raceId, "800004")).struck_at).toBeNull();
    // Ej start-revisionerna står kvar.
    for (const id of ["800002", "800005"]) expect(await revisions(ids[id]!)).toEqual([{ status: "DNS", cause: "MANUAL_DID_NOT_START" }]);
    const after = await listWithdrawnBeforeRaceAsAdmin(db, proof);
    expect(after.status === "ok" && after.response.entries.map(row => row.familyName)).toEqual(["Ärlig"]);
    const late = await listLateWithdrawalsAsAdmin(db, proof);
    expect(late.status === "ok" && late.response.entries.map(row => [row.familyName, row.source])).toEqual([["Ström", "MANUAL"]]);
    expect(JSON.stringify(await publicResults(db, raceId))).not.toContain("Öberg");

    // Ifyllt stopp som passerat: ej start satt i dag föreslås som återbud.
    await pool.query("update race set entry_deadline = now() - interval '2 days' where id = $1", [raceId]);
    const suggested = await listWithdrawnBeforeRaceAsAdmin(db, proof);
    expect(suggested.status === "ok" && suggested.response.entries.map(row => [row.familyName, row.suggested])).toEqual([["Ärlig", "LATE"]]);
    // Från tävlingsdagen visas panelen inte och inget kan avgöras där.
    await pool.query("update race set race_date = $2 where id = $1", [raceId, dateFromToday(0)]);
    const raceDay = await listWithdrawnBeforeRaceAsAdmin(db, proof);
    expect(raceDay.status === "ok" && raceDay.response.entries).toEqual([]);
  });
});
