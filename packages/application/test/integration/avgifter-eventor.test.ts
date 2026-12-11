import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import type { RaceFeesResponse } from "@o-tid/contracts";
import { RELATIVE_RACE_DATE as DAY } from "./relative-race-day";
import { createOrganizerEvent } from "../../src/organizer-events";
import { importIofXmlAsAdmin } from "../../src/import-iof";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { setEntryStatus } from "../../src/entry-status";
import { exportIofResultListAsAdmin, exportPublicIofResultList } from "../../src/result-list-export";
import { eventorConfigurationFromEnvironment } from "../../src/eventor-secret";
import { chooseEventorEventAsAdmin, saveEventorKeyAsAdmin, type EventorRuntime } from "../../src/eventor-link";
import { applySyncAsAdmin, previewEventorSyncAsAdmin } from "../../src/source-sync";
import { fetchRaceFeesAsAdmin, getRaceFeesAsAdmin, importRaceFeesFromEntryListAsAdmin, saveRaceFeeSettingsAsAdmin } from "../../src/race-fees-admin";
import { accountOnRace, registerTestAccount } from "./accounts";

/**
 * Fel efter Stockholm by Night 2026-12-09 (migration 0163): Eventor fakturerar efter resultatfilens AssignedFee, och O-Tid
 * sparade inga avgifter. Avgifterna sparas nu vid import och Eventor-uppdatering, anmälningar i O-Tid får klassens avgift,
 * hyrbricka och betald på plats följer med, översikten visar per klubb och avgifterna kan hämtas i efterhand. Fiktiva namn.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_avgifter_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
});
afterAll(async () => {
  await pool.end();
  if (!/^otid_avgifter_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

const fixture = (path: string) => readFileSync(new URL(`../../../../fixtures/${path}`, import.meta.url), "utf8");
type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };

async function race(): Promise<Proof> {
  const suffix = randomUUID().slice(0, 8);
  const owner = await registerTestAccount(db, `avgift.${suffix}`);
  const created = await createOrganizerEvent(db, { ...owner.proof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: `Avgiftscupen ${suffix}`, raceName: "Etapp 1", raceDate: DAY,
      timeZone: "Europe/Stockholm", raceType: "STANDARD" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const entered = await accountOnRace(db, { ...owner.proof, raceId: created.response.raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  return { raceId: created.response.raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
}

async function importFile(proof: Proof, xml: string) {
  const result = await importIofXmlAsAdmin(db, { ...proof, idempotencyKey: `iof-import:${randomUUID()}`, xmlBytes: Buffer.from(xml, "utf8") });
  if (result.status !== "stored") throw new Error(`Importen misslyckades: ${JSON.stringify(result)}`);
  return result.response;
}

/** Tävling med banfilens klasser H21 och D21 och den påhittade anmälningslistan med avgifter. */
async function importedRace(): Promise<Proof> {
  const proof = await race();
  await importFile(proof, fixture("iof/course-data.xml"));
  await importFile(proof, fixture("iof/entry-list-fees.xml"));
  return proof;
}

async function fees(proof: Proof): Promise<RaceFeesResponse> {
  const result = await getRaceFeesAsAdmin(db, proof);
  if (result.status !== "ok") throw new Error(result.status);
  return result.response;
}

const entryId = async (raceId: string, familyName: string) => (await pool.query<{ id: string }>(
  "select id from entry where race_id = $1 and family_name = $2", [raceId, familyName])).rows[0]!.id;

async function didNotStart(proof: Proof, familyName: string) {
  const requestId = randomUUID();
  const decided = await setEntryStatus(db, { ...proof, entryId: await entryId(proof.raceId, familyName), idempotencyKey: `entry-status:${requestId}`,
    request: { formatVersion: 1, requestId, expectedRevision: 0, decision: { kind: "DID_NOT_START" } } });
  if (decided.status !== "decided") throw new Error(`Ej start: ${decided.status}`);
}

async function lateEntry(proof: Proof, className: string, givenName: string, familyName: string, club: string, cardNumber: string) {
  const [row] = (await pool.query<{ id: string; course_version_id: string; start_rule: "FIXED" | "PUNCH" }>(
    "select id, course_version_id, start_rule from class where race_id = $1 and name = $2", [proof.raceId, className])).rows;
  const registered = await registerEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-registration:${randomUUID()}`, request: {
    formatVersion: 1, classId: row!.id, expectedCourseVersionId: row!.course_version_id, expectedStartRule: row!.start_rule, givenName, familyName,
    organisationName: club, cardNumber, fixedStartTime: null } });
  if (registered.status !== "registered") throw new Error(`Efteranmälan: ${registered.status}`);
  return registered.response.entryId;
}

async function exportXml(proof: Proof): Promise<string> {
  const exported = await exportIofResultListAsAdmin(db, proof);
  if (exported.status !== "ok") throw new Error(`Exporten: ${exported.status}`);
  return new TextDecoder().decode(exported.bytes);
}

const person = (xml: string, familyName: string) => {
  const start = xml.lastIndexOf("<PersonResult>", xml.indexOf(`<Family>${familyName}</Family>`));
  return xml.slice(start, xml.indexOf("</PersonResult>", start));
};

/** IOF.xsd vendlas inte (packages/iof-xml/README.md); med IOF_XSD valideras filen med xmllint. */
function validateAgainstXsd(xml: string) {
  const xsd = process.env.IOF_XSD;
  if (!xsd || !existsSync(xsd)) return;
  const file = join(mkdtempSync(join(tmpdir(), "otid-avgifter-")), "result.xml");
  writeFileSync(file, xml);
  expect(() => execFileSync("xmllint", ["--noout", "--schema", xsd, file], { stdio: "pipe" })).not.toThrow();
}

const settings = (proof: Proof, request: { lateSurchargeMinor: number; rentalCardFeeMinor: number; classes: { classId: string; amountMinor: number | null }[] }) =>
  saveRaceFeeSettingsAsAdmin(db, { ...proof, request: { formatVersion: 1, ...request } });

describe("avgifter till Eventor (fel efter SBN 2026-12-09)", () => {
  it("sparar anmälningslistans avgifter och skriver dem med Eventors id i resultatfilen; översikt per klubb", async () => {
    const proof = await importedRace();
    const stored = (await pool.query<{ source: string }>("select source from entry_fee where race_id = $1", [proof.raceId])).rows;
    expect(stored).toHaveLength(5);
    expect(stored.every(row => row.source === "IOF")).toBe(true);

    const before = await fees(proof);
    const byName = new Map(before.entries.map(row => [row.name, row]));
    expect(byName.get("Ada Avgiftsson")).toMatchObject({ origin: "SOURCE", totalMinor: 12_000, paidMinor: 0, inResultFile: false });
    expect(byName.get("Bo Kassör")).toMatchObject({ origin: "SOURCE", totalMinor: 21_000 });
    expect(byName.get("Cea Faktura")).toMatchObject({ totalMinor: 7_050, paidMinor: 7_050 });
    expect(before.classes.find(row => row.className === "H21")).toMatchObject({ base: { feeId: "9001", amountMinor: 12_000, from: "ENTRIES" },
      amountMinor: null, effectiveMinor: 18_000 });
    // Utan resultat kommer ingen med i resultatfilen, så inget faktureras ännu.
    expect(before.totals).toEqual({ count: 0, totalMinor: 0, paidMinor: 0 });

    for (const name of ["Avgiftsson", "Kassör", "Faktura"]) await didNotStart(proof, name);
    const after = await fees(proof);
    expect(after.clubs).toEqual([{ club: "IK Exempel", count: 1, totalMinor: 7_050, paidMinor: 7_050 },
      { club: "OK Påhittet", count: 2, totalMinor: 33_000, paidMinor: 0 }]);
    expect(after.totals).toEqual({ count: 3, totalMinor: 40_050, paidMinor: 7_050 });

    const xml = await exportXml(proof);
    const ada = person(xml, "Avgiftsson");
    expect(ada).toContain("<Id>9001</Id>");
    expect(ada).toContain('<Amount currency="SEK">120</Amount>');
    expect(ada.indexOf("<AssignedFee>")).toBeGreaterThan(ada.indexOf("<Status>DidNotStart</Status>"));
    const bo = person(xml, "Kassör");
    expect(bo).toContain('<Fee type="Late">');
    expect(bo).toContain("<ServiceRequest>");
    expect(person(xml, "Faktura")).toContain('<PaidAmount currency="SEK">70.50</PaidAmount>');
    validateAgainstXsd(xml);
    // Den publika resultatfilen har inga avgifter.
    const publicExport = await exportPublicIofResultList(db, proof.raceId);
    if (publicExport.status !== "ok") throw new Error(publicExport.status);
    expect(new TextDecoder().decode(publicExport.bytes)).not.toContain("AssignedFee");
  });

  it("anmälan i O-Tid får klassens avgift, påslag, eget belopp, hyrbricka och betald på plats", async () => {
    const proof = await importedRace();
    const late = await lateEntry(proof, "H21", "Olle", "Efter", "IK Exempel", "812010");
    const h21 = (await fees(proof)).classes.find(row => row.className === "H21")!;
    const olle = async () => (await fees(proof)).entries.find(row => row.id === late)!;
    // Förvalet (ägaren 2026-12-11): klassens förhöjda avgift för efteranmälda i Eventor (Bo: ordinarie + efteranmälan), med
    // Eventors id:n.
    expect(await olle()).toMatchObject({ origin: "O_TID", totalMinor: 18_000, lines: [{ feeId: "9001", amountMinor: 12_000, late: false },
      { feeId: "9002", amountMinor: 6_000, late: true }] });

    expect(await settings(proof, { lateSurchargeMinor: 5_000, rentalCardFeeMinor: 4_000, classes: [] })).toMatchObject({ status: "ok" });
    // Påslaget gäller bara klasser utan efteranmälda i Eventor; här är den förhöjda avgiften redan känd.
    expect(await olle()).toMatchObject({ totalMinor: 18_000 });
    const d21 = (await fees(proof)).classes.find(row => row.className !== "H21" && row.base?.from !== "ENTRIES");
    if (d21) expect(d21.effectiveMinor).toBe((d21.base?.amountMinor ?? 0) + 5_000);

    // Hyrbricka som O-Tid vet om läggs till; Bo har redan hyrbricka från Eventor och får ingen till.
    await pool.query("update card_assignment set is_rental = true where entry_id = $1", [late]);
    await pool.query("insert into card_assignment (race_id, entry_id, card_number, is_rental) values ($1, $2, '812099', true)",
      [proof.raceId, await entryId(proof.raceId, "Kassör")]);
    expect(await olle()).toMatchObject({ totalMinor: 22_000, rentalAdded: true });
    expect((await fees(proof)).entries.find(row => row.name === "Bo Kassör")).toMatchObject({ totalMinor: 21_000, rentalAdded: false });

    // Eget belopp för klassen ersätter förvalet och påslaget.
    expect(await settings(proof, { lateSurchargeMinor: 5_000, rentalCardFeeMinor: 4_000, classes: [{ classId: h21.classId, amountMinor: 20_000 }] }))
      .toMatchObject({ status: "ok" });
    expect(await olle()).toMatchObject({ totalMinor: 24_000, paidMinor: 0, lines: [{ name: "Efteranmälan i O-Tid", amountMinor: 20_000, feeId: null },
      { name: "Hyrbricka", amountMinor: 4_000, service: true }] });

    // Betald på plats: allt räknas som betalt och skrivs som PaidAmount.
    await pool.query("update entry set paid_on_site_at = now(), paid_on_site_by_account_id = gen_random_uuid() where id = $1", [late]);
    expect(await olle()).toMatchObject({ totalMinor: 24_000, paidMinor: 24_000 });
    await didNotStart(proof, "Efter");
    const olleXml = person(await exportXml(proof), "Efter");
    expect(olleXml).toContain('<Amount currency="SEK">200</Amount>');
    expect(olleXml).toContain('<PaidAmount currency="SEK">200</PaidAmount>');
    expect(olleXml).toContain('<PaidAmount currency="SEK">40</PaidAmount>');
    expect((await fees(proof)).clubs.find(row => row.club === "IK Exempel")).toEqual({ club: "IK Exempel", count: 1, totalMinor: 24_000, paidMinor: 24_000 });
  });

  it("återskapar avgifterna ur de sparade filerna och ur en ny fil, utan att ändra deltagarna, och lika igen", async () => {
    const proof = await importedRace();
    // Som Stockholm by Night: tävlingen lästes in innan avgifterna sparades.
    await pool.query("delete from entry_fee where race_id = $1", [proof.raceId]);
    await pool.query("delete from class_fee where race_id = $1", [proof.raceId]);
    const versions = async (): Promise<unknown[]> => (await pool.query<Record<string, unknown>>("select id, version, given_name, class_id from entry where race_id = $1 order by id", [proof.raceId])).rows;
    const entriesBefore = await versions();
    const missing = await fees(proof);
    expect(missing.entries.map(row => row.origin)).toEqual(["NONE", "NONE", "NONE"]);
    expect(missing.sources).toEqual({ storedEntryLists: 1, eventorLinked: false, eventorFeesUnavailable: false });

    const first = await fetchRaceFeesAsAdmin(db, { ...proof, request: { formatVersion: 1, source: "STORED" } }, { configuration: { status: "missing" } } as EventorRuntime);
    expect(first).toMatchObject({ status: "ok", response: { source: "STORED", sourcesWithFees: 1, matched: 3, fees: 5, unmatchedCount: 0 } });
    const rows = async (): Promise<unknown[]> => (await pool.query<Record<string, unknown>>("select entry_id, fee_external_id, amount_minor, position from entry_fee where race_id = $1 order by entry_id, position",
      [proof.raceId])).rows;
    const restored = await rows();
    expect(restored).toHaveLength(5);
    const again = await fetchRaceFeesAsAdmin(db, { ...proof, request: { formatVersion: 1, source: "STORED" } }, { configuration: { status: "missing" } } as EventorRuntime);
    expect(again).toMatchObject({ status: "ok", response: { matched: 3, fees: 5 } });
    expect(await rows()).toEqual(restored);
    expect((await fees(proof)).entries.map(row => [row.name, row.origin, row.totalMinor])).toEqual([
      ["Cea Faktura", "SOURCE", 7_050], ["Ada Avgiftsson", "SOURCE", 12_000], ["Bo Kassör", "SOURCE", 21_000]]);

    // En ny anmälningslista: bara avgifterna läses; en löpare som inte finns ändrar inget och nämns.
    await pool.query("delete from entry_fee where race_id = $1", [proof.raceId]);
    const file = fixture("iof/entry-list-fees.xml").replace("<Id>fee-cea</Id>", "<Id>annat-id</Id>")
      .replace("</EntryList>", `<PersonEntry><Id>okand</Id><Person><Name><Family>Saknas</Family><Given>Sara</Given></Name></Person>
        <Class><Id>class-d21</Id><Name>D21</Name></Class><AssignedFee><Fee><Name>Ordinarie</Name><Amount>70</Amount></Fee></AssignedFee></PersonEntry></EntryList>`);
    const fromFile = await importRaceFeesFromEntryListAsAdmin(db, { ...proof, xmlBytes: Buffer.from(file, "utf8") });
    expect(fromFile).toMatchObject({ status: "ok", response: { source: "FILE", matched: 3, fees: 5, unmatchedCount: 1, unmatched: ["Sara Saknas (D21)"] } });
    expect(await rows()).toHaveLength(5);
    expect(await versions()).toEqual(entriesBefore);
    expect(await importRaceFeesFromEntryListAsAdmin(db, { ...proof, xmlBytes: Buffer.from(fixture("iof/course-data.xml"), "utf8") }))
      .toMatchObject({ status: "invalid-iof-xml" });
  });

  it("Eventor-uppdateringen och «Hämta avgifter från Eventor» sparar Eventors avgifter", async () => {
    const API_KEY = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
    const fetch = (async (input: string, init?: RequestInit) => {
      const target = new URL(input);
      if ((init?.headers as Record<string, string>).ApiKey !== API_KEY) return new Response("", { status: 401 });
      const name = { "/api/organisation/apiKey": "organisation", "/api/events": "events", "/api/event/47110": "event",
        "/api/eventclasses": "classes", "/api/entries": "entries-1", "/api/entryfees/events/47110": "entryfees" }[target.pathname];
      return name ? new Response(fixture(`eventor/${name}.xml`), { headers: { "content-type": "text/xml; charset=utf-8" } }) : new Response("", { status: 404 });
    }) as typeof globalThis.fetch;
    const runtime: EventorRuntime = { configuration: eventorConfigurationFromEnvironment({
      OTID_EVENTOR_MASTER_KEY: Buffer.alloc(32, 3).toString("base64"), OTID_EVENTOR_BASE_URL: "http://eventor.test" }), fetch };
    const proof = await race();
    await saveEventorKeyAsAdmin(db, { ...proof, request: { formatVersion: 1, apiKey: API_KEY } }, runtime);
    await chooseEventorEventAsAdmin(db, { ...proof, request: { formatVersion: 1, eventId: "47110" } }, runtime);
    const preview = await previewEventorSyncAsAdmin(db, proof, runtime);
    if (preview.status !== "ok") throw new Error(preview.status);
    const requestId = randomUUID();
    expect(await applySyncAsAdmin(db, { ...proof, idempotencyKey: `source-sync:${requestId}`, request: { formatVersion: 1, requestId,
      snapshotId: preview.response.snapshotId, excludedRowIds: [], confirmResultChanges: false } })).toMatchObject({ status: "saved" });
    const stored = (await pool.query("select distinct source, fee_external_id, name, amount_minor from entry_fee where race_id = $1", [proof.raceId])).rows;
    expect(stored).toEqual([{ source: "EVENTOR", fee_external_id: "12001", name: "Ordinarie avgift", amount_minor: 13_000 }]);
    const overview = await fees(proof);
    expect(overview.entries.every(row => row.origin === "SOURCE" && row.totalMinor === 13_000)).toBe(true);
    expect(overview.sources).toMatchObject({ eventorLinked: true, eventorFeesUnavailable: false });

    await pool.query("delete from entry_fee where race_id = $1", [proof.raceId]);
    const fetched = await fetchRaceFeesAsAdmin(db, { ...proof, request: { formatVersion: 1, source: "EVENTOR" } }, runtime);
    expect(fetched).toMatchObject({ status: "ok", response: { source: "EVENTOR", matched: overview.entries.length, unmatchedCount: 0 } });
    expect((await fees(proof)).entries.map(row => row.totalMinor)).toEqual(overview.entries.map(row => row.totalMinor));
  });
});
