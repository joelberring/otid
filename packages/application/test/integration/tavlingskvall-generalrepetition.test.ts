import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import {
  addedEntriesResponseSchema, administratorForestWatchResponseSchema, entryClassAdminListResponseSchema,
  entryStatusResponseSchema, entryTransferCandidatesSchema, publicLiveResponseSchema, publicResultDetailResponseSchema,
  publicResultListResponseSchema, publicStartListResponseSchema, raceOverviewResponseSchema, readoutPackageSchema,
  resultFinalizationCandidateResponseSchema, speakerBoardResponseSchema, startListPublicationPreviewResponseSchema,
  unknownReadoutResolutionCandidateResponseSchema, type DeviceBatch, type SportidentReadoutPayload
} from "@o-tid/contracts";
import {
  changeEntryCardAsAdmin, dismissUnknownReadoutsAsAdmin, exportCurrentStartListXmlAsAdmin, exportIofResultListAsAdmin,
  exportPublicIofResultList, getEntryStatusAsAdmin, getPublicStartList, getRaceOverviewAsAdmin, getStartListPublicationPreviewAsAdmin,
  listAddedEntriesAsAdmin, listEntryClassesAsAdmin, listEntryTransfersAsAdmin,
  listResultFinalizationCandidatesAsAdmin, listUnknownReadoutResolutionCandidatesAsAdmin, listUninterpretedReadoutsAsAdmin,
  publicRaceSummary, publicRelayResults, publicResultDetail, publicResults, readPublicRaceHub, readPublicRadio, readPublicRouteIndex,
  readResultsOfficialAsAdmin, resolveUnknownReadoutAsAdmin, reuseReturnedRentalCardAsAdmin, savePublicParticipantRoute,
  setEntryStatus, setResultsOfficialAsAdmin, transferEntryAsAdmin, readLatestPublicFrozenRaceFinalization, readPublicFrozenRaceResults,
  exportFrozenIofResultListAsAdmin, changeEntryVariantAsAdmin, listClassResultRecalculationCandidatesAsAdmin,
  recalculateClassResultsAsAdmin
} from "../../src";
import { RESULT_ENGINE_VERSION } from "@o-tid/domain";
import { contentHash } from "../../src/serialization";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { importIofXmlAsAdmin } from "../../src/import-iof";
import { registerEntryAsAdmin } from "../../src/entry-registration";
import { ingestReadoutsAsAdmin, readReadoutPackageAsAdmin } from "../../src/readout-station";
import { removeEntryAsAdmin } from "../../src/race-removal";
import { registerAdministratorReturn } from "../../src/administrator-return";
import { listAdministratorForestWatch } from "../../src/start-checkin-roster";
import { readPublicLive } from "../../src/public-live";
import { listSpeakerBoardAsAdmin } from "../../src/speaker-board";
import { previewRemainingRunnersAsAdmin } from "../../src/remaining-runners";
import { loadRaceSnapshot } from "../../src/snapshot";
import { accountOnRace, raceAuth, setRacePublished } from "./accounts";

/**
 * Generalrepetition inför en tävlingskväll (efter felen under Stockholm by Night 2026-12-09). En gafflad tävling med rörig
 * men fullt möjlig data – strukna (med bricka, efter resultat, struken och återanmäld), brickbyte, samma bricka hos två
 * löpare över kvällen, återanvänd hyrbricka, klassbyte efter avläsning, gafflad löpare utan variant, löpare utan klubb och
 * utan bricka, specialtecken och långa namn, avläsningar utan start eller mål, dubbel avläsning, tom bricka, fler än 64
 * stämplingar, avfärdad okänd avläsning, en löpare över midnatt, Ej start och ett andra lopp i samma tävling med samma
 * brickor – och därefter varje läsväg som används under tävlingen. Ingen får kasta och strukna får inte synas.
 *
 * Tiden är relativ till den verkliga klockan (tävlingen var i förrgår kväll), så testet passerar aldrig ett fast datum.
 * Alla namn och brickor är påhittade.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_generalrep_${randomUUID().replaceAll("-", "")}`;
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
  if (!/^otid_generalrep_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

const ZONE = "Europe/Stockholm";
/** Kalenderdatum i Stockholm för ett ögonblick. */
const localDate = (at: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
/** Ögonblicket för `date` kl. `clock` i Stockholm (vinter- eller sommartid). */
function localInstant(date: string, clock: string): Date {
  for (const offset of ["+01:00", "+02:00"]) {
    const candidate = new Date(`${date}T${clock}:00${offset}`);
    const shown = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(candidate);
    if (localDate(candidate) === date && shown === clock) return candidate;
  }
  throw new Error(`Ingen lokal tid ${date} ${clock}`);
}
const DAY_MS = 86_400_000;
const RACE_DATE = localDate(new Date(Date.now() - 2 * DAY_MS));
const NEXT_DATE = localDate(new Date(localInstant(RACE_DATE, "12:00").getTime() + DAY_MS));

// Fjärilarna i course-data-forked.xml (som i adr-0169-forking.test.ts).
const loops = { A: [50, 41, 42], B: [50, 43, 44], C: [60, 61, 62], D: [60, 63, 64] } as const;
function variantCodes(code: "AC" | "AD" | "BC" | "BD"): number[] {
  const first = code[0] as "A" | "B", second = code[1] as "C" | "D";
  return [31, ...loops[first], ...loops[first === "A" ? "B" : "A"], 50, 32, ...loops[second], ...loops[second === "C" ? "D" : "C"], 60, 33];
}

type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };

const snapshotVersion = async (raceId: string) =>
  (await pool.query<{ snapshot_version: number }>("select snapshot_version from race where id = $1", [raceId])).rows[0]!.snapshot_version;

async function account() {
  const created = await registerUserAccount(db, { formatVersion: 1, email: `generalrep.${randomUUID().slice(0, 8)}@test.o-tid.se`,
    displayName: "Arrangör", password: "hemligt-lösen" });
  if (created.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  return { sessionToken: created.sessionToken, csrfCookie: created.csrfToken, csrfHeader: created.csrfToken };
}

async function race(accountProof: Awaited<ReturnType<typeof account>>, name: string): Promise<Proof> {
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: `Nattcupen ${name}`, raceName: name, raceDate: RACE_DATE, timeZone: ZONE }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const { raceId } = created.response;
  const entered = await accountOnRace(db, { ...accountProof, raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  const proof = { raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
  for (const file of ["course-data-forked.xml", "entry-list-forked.xml", "course-assignment-forked.xml"]) {
    // Fel efter SBN 2026-12-09: anmälningslistan har avgifter som i Eventors export (påhittat avgifts-id).
    const xmlBytes = file !== "entry-list-forked.xml" ? fixture(file) : Buffer.from(fixture(file).toString("utf8").replaceAll("</PersonEntry>",
      '<AssignedFee><Fee><Id>7001</Id><Name>Ordinarie</Name><Amount currency="SEK">110</Amount></Fee></AssignedFee></PersonEntry>'));
    const result = await importIofXmlAsAdmin(db, { ...proof, idempotencyKey: `iof-import:${randomUUID()}`, xmlBytes });
    if (result.status !== "stored") throw new Error(`Importen misslyckades: ${result.status}`);
  }
  return proof;
}

async function entryIds(raceId: string): Promise<Record<string, string>> {
  const rows = (await pool.query<{ id: string; given_name: string }>(
    "select id, given_name from entry where race_id = $1 and struck_at is null", [raceId])).rows;
  return Object.fromEntries(rows.map(row => [row.given_name, row.id]));
}

/** En avläsning från en riktig station (SI-payload) via funktionärens väg; `start`/`finish` null = stämpling saknas. */
async function readout(proof: Proof, cardNumber: string, codes: readonly number[], options: { start?: Date | null; finish?: Date | null;
  stepMs?: number; device?: string } = {}) {
  const start = options.start === undefined ? localInstant(RACE_DATE, "19:00") : options.start;
  const first = start ?? localInstant(RACE_DATE, "19:00");
  const stepMs = options.stepMs ?? 60_000;
  const finish = options.finish === undefined ? new Date(first.getTime() + (codes.length + 1) * stepMs) : options.finish;
  const payload: SportidentReadoutPayload = {
    cardNumber, cardType: codes.length > 64 ? "SIAC" : "SI10",
    ...(start ? { startPunchedAt: start.toISOString() } : {}), ...(finish ? { finishPunchedAt: finish.toISOString() } : {}),
    punches: codes.map((code, index) => ({ code, punchedAt: new Date(first.getTime() + (index + 1) * stepMs).toISOString() })),
    untimedPunchCodes: [], frames: ["02ef8300"], stationSerial: 999002, simulated: true
  };
  const received = finish ?? new Date(first.getTime() + (codes.length + 2) * stepMs);
  const deviceId = options.device ?? randomUUID();
  const batch: DeviceBatch = { deviceId, sessionId: randomUUID(), packageVersion: await snapshotVersion(proof.raceId),
    firstSequence: 1, lastSequence: 1,
    events: [{ localSequence: 1, stationReceivedAt: new Date(received.getTime() + 30_000).toISOString(), transport: "sportident",
      payload, contentHash: contentHash(payload) }] };
  const ingested = await ingestReadoutsAsAdmin(db, { ...proof, batch });
  if (ingested.status !== "ok") throw new Error(`Avläsningen togs inte emot: ${ingested.status}`);
  return ingested.response.acknowledgements[0]!;
}

async function strike(proof: Proof, entryId: string) {
  const [current] = (await pool.query<{ version: number }>("select version from entry where id = $1", [entryId])).rows;
  const requestId = randomUUID();
  const result = await removeEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-removal:${requestId}`,
    request: { formatVersion: 1, requestId, entryId, expectedEntryVersion: current!.version, mode: "STRIKE" } });
  expect(result).toMatchObject({ status: "saved", response: { result: { outcome: "STRUCK" } } });
}

async function classRow(raceId: string, name: string) {
  return (await pool.query<{ id: string; course_version_id: string; start_rule: "PUNCH" | "FIXED" }>(
    "select id, course_version_id, start_rule from class where race_id = $1 and name = $2", [raceId, name])).rows[0]!;
}

async function register(proof: Proof, className: string, givenName: string, familyName: string, organisationName: string | null,
  cardNumber: string | null) {
  const target = await classRow(proof.raceId, className);
  const result = await registerEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-registration:${randomUUID()}`, request: {
    formatVersion: 1, classId: target.id, expectedCourseVersionId: target.course_version_id, expectedStartRule: target.start_rule,
    givenName, familyName, organisationName, cardNumber, fixedStartTime: null } });
  if (result.status !== "registered") throw new Error(`Efteranmälan misslyckades: ${JSON.stringify(result)}`);
  return (await pool.query<{ id: string }>(
    "select id from entry where race_id = $1 and given_name = $2 and family_name = $3 and struck_at is null",
    [proof.raceId, givenName, familyName])).rows[0]!.id;
}

async function transferRoster(proof: Proof) {
  const listed = await listEntryTransfersAsAdmin(db, proof);
  if (listed.status !== "ok") throw new Error(`Deltagarlistan saknas: ${listed.status}`);
  return entryTransferCandidatesSchema.parse(listed.response);
}

async function changeCard(proof: Proof, entryId: string, cardNumber: string) {
  const roster = await transferRoster(proof);
  const entry = roster.entries.find(row => row.id === entryId)!;
  const changed = await changeEntryCardAsAdmin(db, { ...proof, entryId, idempotencyKey: `entry-card-change:${randomUUID()}`, request: {
    formatVersion: 1, expectedEntryVersion: entry.version, expectedClassId: entry.classId,
    expectedAssignment: entry.activeAssignment ? { id: entry.activeAssignment.id, cardNumber: entry.activeAssignment.cardNumber } : null,
    cardNumber } });
  expect(changed.status).toBe("changed");
}

/** Alla läsvägar som används under en tävlingskväll. Inget får kasta; `hidden` (strukna) får inte synas. */
async function everyReadPath(proof: Proof, functionary: Proof, hidden: readonly string[], hiddenNames: readonly string[]) {
  const absent = (label: string, value: unknown) => {
    const text = JSON.stringify(value);
    for (const id of hidden) expect(text, `${label} visar en struken (${id})`).not.toContain(id);
    for (const name of hiddenNames) expect(text, `${label} visar en struken (${name})`).not.toContain(name);
  };
  const ok = <T extends { status: string }>(label: string, value: T) => {
    expect(value.status, label).toBe("ok");
    return value as Extract<T, { status: "ok" }>;
  };

  // Avläsningen: paketet valideras med samma schema som webbens route och plattan (fel A).
  const pkg = ok("avläsningspaketet", await readReadoutPackageAsAdmin(db, functionary)).response;
  const reparsed = readoutPackageSchema.parse(JSON.parse(JSON.stringify(pkg)));
  absent("avläsningspaketets deltagare", reparsed.raceSnapshot.entries);
  absent("avläsningspaketets brickor", reparsed.raceSnapshot.cardAssignments);
  // Den avgränsade ögonblicksbilden (serverns bedömning av en enskild avläsning) för varje bricka i paketet.
  for (const card of new Set(reparsed.raceSnapshot.cardAssignments.map(row => row.cardNumber))) {
    await loadRaceSnapshot(db, proof.raceId, { cardNumber: card });
  }

  // Tävlingsläget: kvar i skogen (fel B), ej start-förslaget, okända brickor och speakern.
  const forest = ok("kvar i skogen", await listAdministratorForestWatch(db, functionary));
  absent("kvar i skogen", administratorForestWatchResponseSchema.parse(forest.response).entries);
  absent("ej start-förslaget", await previewRemainingRunnersAsAdmin(db, proof));
  const unknown = ok("okända brickor", await listUnknownReadoutResolutionCandidatesAsAdmin(db, functionary));
  absent("okända brickors deltagare", unknownReadoutResolutionCandidateResponseSchema.parse(unknown.response).entries);
  speakerBoardResponseSchema.parse(ok("speakern", await listSpeakerBoardAsAdmin(db, functionary)).response);
  absent("speakern", (await listSpeakerBoardAsAdmin(db, functionary)));
  raceOverviewResponseSchema.parse(ok("översikten", await getRaceOverviewAsAdmin(db, proof)).response);
  ok("ej tolkade avläsningar", await listUninterpretedReadoutsAsAdmin(db, proof));

  // Administratörens listor: deltagare (klassbyte, byt bricka), klasser, tillagda och varje deltagares status.
  absent("deltagarlistan", (await transferRoster(proof)).entries);
  const classes = ok("klassbyteslistan", await listEntryClassesAsAdmin(db, proof));
  absent("klassbyteslistan", entryClassAdminListResponseSchema.parse(classes.response));
  const added = ok("tillagda", await listAddedEntriesAsAdmin(db, proof));
  addedEntriesResponseSchema.parse(added.response);
  for (const entryId of Object.values(await entryIds(proof.raceId))) {
    const status = ok("deltagarens status", await getEntryStatusAsAdmin(db, { ...proof, entryId }));
    entryStatusResponseSchema.parse(status.response);
  }

  // Publikt: resultat, sträcktider per löpare, Live, startlista, tävlingssidan, stafett, radio och vägval.
  const results = publicResultListResponseSchema.parse(await publicResults(db, proof.raceId));
  absent("resultaten", results);
  absent("resultaten (personal)", publicResultListResponseSchema.parse(await publicResults(db, proof.raceId, { staff: true })));
  for (const row of results.results) {
    if (!("publicResultId" in row)) continue;
    const detail = await publicResultDetail(db, proof.raceId, row.publicResultId);
    expect(detail.status, `sträcktiderna för ${row.givenName}`).toBe("ok");
    if (detail.status === "ok") publicResultDetailResponseSchema.parse(detail.response);
  }
  absent("Live", publicLiveResponseSchema.parse(await readPublicLive(db, proof.raceId)));
  const startList = await getPublicStartList(db, proof.raceId);
  if (startList.status === "published") absent("startlistan", publicStartListResponseSchema.parse(startList.response));
  absent("tävlingssidan", await readPublicRaceHub(db, proof.raceId));
  await publicRaceSummary(db, proof.raceId);
  await publicRelayResults(db, proof.raceId);
  await readPublicRadio(db, proof.raceId);
  absent("vägvalen", await readPublicRouteIndex(db, proof.raceId));

  // Startlistan för arrangören, MeOS-filen och resultatexporten.
  const preview = ok("startlistans förhandsvisning", await getStartListPublicationPreviewAsAdmin(db, proof));
  absent("startlistans förhandsvisning", startListPublicationPreviewResponseSchema.parse(preview.response));
  const meos = await exportCurrentStartListXmlAsAdmin(db, { ...proof, meos: true });
  expect(meos.status, "MeOS-filen").toBe("exported");
  if (meos.status === "exported") absent("MeOS-filen", meos.xml);
  const iof = await exportIofResultListAsAdmin(db, { raceId: proof.raceId, sessionToken: proof.sessionToken });
  expect(iof.status, "resultatexporten").toBe("ok");
  if (iof.status === "ok") {
    const xml = new TextDecoder().decode(iof.bytes);
    absent("resultatexporten", xml);
    // Fel efter SBN 2026-12-09: Eventor fakturerar efter resultatfilen, så varje deltagare i filen (inga strukna) har en avgift,
    // också efteranmälda, direktanmälda och nya ur okända brickor (klassens avgift).
    const people = xml.split("<PersonResult>").slice(1);
    expect(people.length, "deltagare i resultatfilen").toBeGreaterThan(0);
    expect(people.filter(person => !/<AssignedFee>[\s\S]*<Amount currency="SEK">[1-9]/.test(person))
      .map(person => /<Given>([^<]*)<\/Given>/.exec(person)?.[1]), "deltagare utan avgift i resultatfilen").toEqual([]);
  }
  const publicIof = await exportPublicIofResultList(db, proof.raceId);
  if (publicIof.status === "ok") {
    absent("den publika resultatfilen", new TextDecoder().decode(publicIof.bytes));
    expect(new TextDecoder().decode(publicIof.bytes), "den publika resultatfilen har inga avgifter").not.toContain("AssignedFee");
  }

  // Fastställandet.
  const finalization = ok("fastställandeunderlaget", await listResultFinalizationCandidatesAsAdmin(db, proof));
  absent("fastställandeunderlaget", resultFinalizationCandidateResponseSchema.parse(finalization.response));
  ok("resultaten är klara", await readResultsOfficialAsAdmin(db, proof));
  return { pkg: reparsed, forest: forest.response, unknown: unknown.response, results };
}

describe("generalrepetition inför tävlingskvällen", () => {
  it("rörig men möjlig data fäller ingen läsväg och strukna syns inte", async () => {
    const owner = await account();
    const proof = await race(owner, "Kväll");
    // Ett andra lopp i samma tävlingsserie med samma brickor får inte blandas in.
    const other = await race(owner, "Dag 2");
    const functionary = await raceAuth(db, proof.raceId, "FUNCTIONARY");
    await setRacePublished(db, proof, proof.raceId);
    const ids = await entryIds(proof.raceId);
    const { Ada: ada, Bo: bo, Cia: cia, Dan: dan, Eva: eva, Fia: fia, Gun: gun } = ids;

    // Före start: Dan prickas av vid starten, Gun (D21) får Ej start och tas sedan tillbaka av avläsningen nedan.
    const returned = await registerAdministratorReturn(db, { ...proof, request: { formatVersion: 1, requestId: randomUUID(), entryId: dan!,
      packageVersion: await snapshotVersion(proof.raceId), expectedEntryVersion: 1, expectedRevision: 0,
      observedAt: localInstant(RACE_DATE, "18:55").toISOString(), expectedStartState: "UNMARKED" } });
    expect(returned.status).toBe("stored");

    // Efteranmälda: specialtecken, långt namn (gränsen 160 tecken), utan klubb och utan bricka, gafflad utan variant.
    const special = await register(proof, "H21", "Åsa-Lill “Lillan”", "Ö'Brien-Ståhl <&> Ñúñez", "IK Ärlan & Co", "9100001");
    const long = await register(proof, "D21", "L".repeat(160), "Långnamn", "K".repeat(200), "9100002");
    const noClub = await register(proof, "D21", "Utan", "Klubb", null, null);
    const noVariant = await register(proof, "H21", "Utan", "Variant", "OK Gaffel", "9100003");
    await pool.query("update entry set course_variant_code = null where id = $1", [noVariant]);

    // Avläsningar: Ada normal; Bo utan målstämpling och sedan dubbelavläst; Cia får resultat och stryks; Eva byter bricka
    // före start; Fia läser ut med hyrbricka som lämnas tillbaka och återanvänds av en efteranmäld samma kväll.
    expect(await readout(proof, "8101001", variantCodes("AC"))).toMatchObject({ status: "stored" });
    expect(await readout(proof, "8101002", variantCodes("AD"), { finish: null })).toMatchObject({ status: "stored" });
    expect(await readout(proof, "8101002", variantCodes("AD"))).toMatchObject({ status: "stored" });
    expect(await readout(proof, "8101002", variantCodes("AD"))).toMatchObject({ status: "stored" });
    expect(await readout(proof, "8101003", variantCodes("AD"))).toMatchObject({ status: "stored" });
    await changeCard(proof, eva!, "9100005");
    expect(await readout(proof, "9100005", variantCodes("AC"), { start: null })).toMatchObject({ status: "stored" });
    await pool.query("update card_assignment set is_rental = true where entry_id = $1 and active", [fia]);
    expect(await readout(proof, "8101006", variantCodes("BC"))).toMatchObject({ status: "stored" });
    await pool.query("update card_assignment set rental_returned = true where entry_id = $1 and active", [fia]);
    const kim = await register(proof, "H21", "Kim", "Hyr", "OK Gaffel", null);
    const roster = await transferRoster(proof);
    const fiaRow = roster.entries.find(row => row.id === fia)!, kimRow = roster.entries.find(row => row.id === kim)!;
    const reused = await reuseReturnedRentalCardAsAdmin(db, { ...proof, entryId: kim, idempotencyKey: `entry-card-rental-reuse:${randomUUID()}`,
      request: { formatVersion: 1, source: { entryId: fia!, classId: fiaRow.classId, entryVersion: fiaRow.version,
        assignment: fiaRow.activeAssignment! }, expectedTargetClassId: kimRow.classId, expectedTargetEntryVersion: kimRow.version } });
    expect(reused.status).toBe("changed");
    expect(await readout(proof, "8101006", variantCodes("BD"), { start: localInstant(RACE_DATE, "20:30") })).toMatchObject({ status: "stored" });

    // Evas gamla bricka till en efteranmäld (samma bricka hos två löpare över kvällen).
    const evasOld = await register(proof, "D21", "Ny", "Ägare", "OK Gaffel", "8101005");
    // Över midnatt: start 23:50, mål 00:35 dagen efter.
    expect(await readout(proof, "9100001", variantCodes("BD"), { start: localInstant(RACE_DATE, "23:50"),
      finish: localInstant(NEXT_DATE, "00:35"), stepMs: 150_000 })).toMatchObject({ status: "stored" });
    expect(await readout(proof, "9100002", [31, 32, 33], { start: localInstant(RACE_DATE, "21:00") })).toMatchObject({ status: "stored" });
    expect(await readout(proof, "9100003", variantCodes("BC"))).toMatchObject({ status: "stored" });

    // Gun (D21) läser ut och byter klass till den gafflade H21 efter avläsningen.
    expect(await readout(proof, "8101007", [31, 32, 33])).toMatchObject({ status: "stored" });
    const h21 = (await transferRoster(proof)).classes.find(row => row.name === "H21")!;
    const gunRow = (await transferRoster(proof)).entries.find(row => row.id === gun)!;
    const moved = await transferEntryAsAdmin(db, { ...proof, entryId: gun!, idempotencyKey: `entry-transfer:${randomUUID()}`, request: {
      formatVersion: 1, expectedEntryVersion: gunRow.version, expectedClassId: gunRow.classId, expectedFixedStartTime: gunRow.fixedStartTime,
      targetClassId: h21.id, expectedTargetCourseVersionId: h21.courseVersionId, expectedTargetStartRule: h21.startRule, fixedStartTime: null } });
    expect(moved.status).toBe("transferred");

    // Okända: tom bricka (provstämpling, avfärdas), en med 70 stämplingar och en tom bricka utan start och mål.
    expect(await readout(proof, "9200001", [], { finish: null, start: null })).toMatchObject({ status: "stored" });
    expect(await readout(proof, "9200002", Array.from({ length: 70 }, (_, index) => 31 + (index % 40)), { stepMs: 20_000 }))
      .toMatchObject({ status: "stored" });
    expect(await readout(proof, "9200003", [31], { start: null })).toMatchObject({ status: "stored" });
    const before = await listUnknownReadoutResolutionCandidatesAsAdmin(db, proof);
    if (before.status !== "ok") throw new Error(before.status);
    const empty = before.response.readouts.find(row => row.cardNumber === "9200001")!;
    expect((await dismissUnknownReadoutsAsAdmin(db, { ...proof, request: { formatVersion: 1, requestId: randomUUID(), action: "DISMISS",
      readoutIds: [empty.id] } })).status).toBe("saved");

    // Strykningar: Cia efter sitt resultat, Dan med avprickning och bricka (inget resultat).
    await strike(proof, cia!);
    await strike(proof, dan!);
    // Dan dyker ändå upp och springer: hans bricka blir okänd.
    expect(await readout(proof, "8101004", variantCodes("BC"))).toMatchObject({ status: "stored", serverResult: { status: "UNKNOWN_CARD" } });
    // Cia struken och återanmäld med samma bricka; brickan läses igen och går till den nya anmälan (som får en ny variant).
    const ciaAgain = await register(proof, "H21", "Cia", "Holm", "OK Gaffel", "8101003");
    const ciaVariant = (await pool.query<{ course_variant_code: "AC" | "AD" | "BC" | "BD" }>(
      "select course_variant_code from entry where id = $1", [ciaAgain])).rows[0]!.course_variant_code;
    expect(await readout(proof, "8101003", variantCodes(ciaVariant), { start: localInstant(RACE_DATE, "21:30") }))
      .toMatchObject({ status: "stored", serverResult: { status: "OK" } });

    // Ej start för en efteranmäld utan bricka.
    const dnsRequest = randomUUID();
    expect((await setEntryStatus(db, { ...proof, entryId: noClub, idempotencyKey: `entry-status:${dnsRequest}`,
      request: { formatVersion: 1, requestId: dnsRequest, expectedRevision: 0, decision: { kind: "DID_NOT_START" } } })).status).toBe("decided");

    // Samma brickor i det andra loppet.
    expect(await readout(other, "8101001", variantCodes("AC"))).toMatchObject({ status: "stored" });

    // Deltagargränsen sänks till antalet icke strukna (det som «Max antal» tillåter, `class-capacity.ts`): de strukna i
    // klassen får inte fälla «Okända brickor» («Klassen överskrider kapaciteten»).
    await pool.query("update class set max_entries = (select count(*) from entry where class_id = class.id and struck_at is null) " +
      "where race_id = $1 and name = 'H21'", [proof.raceId]);

    const hidden = [cia!, dan!];
    const first = await everyReadPath(proof, functionary, hidden, ["Berg"]);
    expect(first.pkg.raceSnapshot.entries.some(row => row.id === special && row.familyName.includes("<&>"))).toBe(true);
    expect(first.pkg.raceSnapshot.entries.some(row => row.id === long)).toBe(true);
    expect(first.pkg.raceSnapshot.cardAssignments.filter(row => row.cardNumber === "8101005" && row.active).map(row => row.entryId))
      .toEqual([evasOld]);
    expect(first.pkg.raceSnapshot.cardAssignments.filter(row => row.cardNumber === "8101006" && row.active).map(row => row.entryId))
      .toEqual([kim]);
    expect(first.pkg.raceSnapshot.cardAssignments.filter(row => row.cardNumber === "8101003").map(row => row.entryId)).toEqual([ciaAgain]);
    expect(first.pkg.raceSnapshot.entries.some(row => row.id === ada)).toBe(true);
    // Det andra loppets avläsning syns inte i det första.
    expect(first.pkg.raceSnapshot.race.id).toBe(proof.raceId);
    // Dans avläsning är okänd och hans (strukna) anmälan erbjuds inte att kopplas till.
    expect(first.unknown.readouts.map(row => row.cardNumber).sort()).toEqual(["8101004", "9200002", "9200003"]);
    expect(first.unknown.dismissed?.map(row => row.cardNumber)).toEqual(["9200001"]);
    expect(first.results.results.some(row => "givenName" in row && row.givenName === "Kim")).toBe(true);
    expect(first.forest.entries.find(row => row.entryId === bo)).toMatchObject({ readoutReturnRegistered: true });

    // Att koppla en avläsning till en struken deltagare nekas: hen syns inte i några listor (stryk tillbaka eller anmäl på nytt).
    const dansReadout = first.unknown.readouts.find(row => row.cardNumber === "8101004")!;
    const danRow = (await pool.query<{ version: number; class_id: string }>("select version, class_id from entry where id = $1", [dan])).rows[0]!;
    const linkId = randomUUID();
    expect((await resolveUnknownReadoutAsAdmin(db, { ...proof, idempotencyKey: `unknown-readout-resolution:${linkId}`, request: {
      formatVersion: 1, requestId: linkId, target: "EXISTING_ENTRY", readoutId: dansReadout.id, cardNumber: "8101004", entryId: dan!,
      expectedEntryVersion: danRow.version, expectedClassId: danRow.class_id, expectedAssignment: null,
      expectedLatestResultRevision: null, expectedEngineVersion: RESULT_ENGINE_VERSION } })).status).not.toBe("resolved");

    // Gafflade löpare utan variant (Ada och Bo saknar den i anmälningslistan, Utan Variant nollades): avläsningen gav dem
    // varianten som stämplingarna passar exakt, med orsaken i historiken (ägaren 2026-12-10).
    const variantOf = async (entryId: string) =>
      (await pool.query<{ course_variant_code: string | null }>("select course_variant_code from entry where id = $1", [entryId])).rows[0]!.course_variant_code;
    expect([await variantOf(ada!), await variantOf(bo!), await variantOf(noVariant)]).toEqual(["AC", "AD", "BC"]);
    const fromPunches = (await pool.query<{ entity_id: string; after: { courseVariantCode: string; reason: string; cause: string } }>(
      "select entity_id, after from audit_event where race_id = $1 and action = 'ENTRY_COURSE_VARIANT_FROM_PUNCHES'", [proof.raceId])).rows;
    expect(fromPunches.find(row => row.entity_id === noVariant)?.after).toMatchObject({ courseVariantCode: "BC",
      reason: "Variant vald ur stämplingarna", cause: "CARD_READOUT" });
    // Gun bytte klass utan passande variant och står kvar utan.
    expect(await variantOf(gun!)).toBeNull();

    // Löpare från tävlingen 2026-12-09 (före rättelsen) står utan variant med ett aktuellt resultat. Det efterliknas för Bo:
    // varianten nollas och resultatets underlag sätts som om det räknats utan variant (bara i testdatabasen).
    await pool.query("alter table result_revision disable trigger result_revision_immutable");
    await pool.query("update entry set course_variant_code = null where id = $1", [bo]);
    await pool.query("update result_revision set basis_hash = otid_result_basis_hash(entry_id) where entry_id = $1", [bo]);
    await pool.query("alter table result_revision enable trigger result_revision_immutable");

    // «Resultaten är klara» (okända kvar: fastställ ändå). Gafflade löpare utan variant får ett eget besked per löpare
    // («saknar variant»), och en anmäld utan resultat stoppar också.
    const official = async () => {
      const requestId = randomUUID();
      const saved = await setResultsOfficialAsAdmin(db, { ...proof, idempotencyKey: `results-official:${requestId}`,
        request: { formatVersion: 1, requestId, action: "OFFICIAL", acceptUnknownReadouts: true } });
      if (saved.status !== "saved") throw new Error(`Fastställandet misslyckades: ${saved.status}`);
      return saved.response.result;
    };
    const blocked = await official();
    expect(blocked.outcome).toBe("BLOCKED");
    if (blocked.outcome === "BLOCKED") {
      expect(blocked.classes.flatMap(row => (row.entries ?? []).map(entry => `${entry.displayName}:${entry.code}`)).sort()).toEqual([
        "Bo Lind:MISSING_COURSE_VARIANT", "Gun Ås:MISSING_COURSE_VARIANT", "Ny Ägare:MISSING_RESULT_REVISION"]);
    }
    await everyReadPath(proof, functionary, hidden, ["Berg"]);

    // Rättningen av de gamla: «Räkna om» klassen erbjuder Bo (stämplingarna passar exakt en variant) och sätter varianten.
    const h21Id = (await classRow(proof.raceId, "H21")).id;
    const candidates = await listClassResultRecalculationCandidatesAsAdmin(db, { ...proof, classId: h21Id });
    if (candidates.status !== "ok") throw new Error(candidates.status);
    const ready = candidates.response.entries.filter(row => row.readiness === "READY").map(row => row.id);
    expect(ready).toContain(bo);
    expect(ready).not.toContain(gun);
    const recalcId = randomUUID();
    const recalculated = await recalculateClassResultsAsAdmin(db, { ...proof, idempotencyKey: `class-result-recalculation:${recalcId}`,
      request: { formatVersion: 1, classId: h21Id, engineVersion: candidates.response.engineVersion,
        manifestHash: candidates.response.manifestHash, entryIds: [...ready].sort() } });
    expect(recalculated.status).toBe("recalculated");
    expect(await variantOf(bo!)).toBe("AD");
    const boAudit = (await pool.query<{ after: { cause: string; reason: string }; actor_id: string | null }>(
      "select after, actor_id from audit_event where entity_id = $1 and action = 'ENTRY_COURSE_VARIANT_FROM_PUNCHES' order by created_at desc limit 1",
      [bo])).rows[0];
    expect(boAudit?.after).toMatchObject({ cause: "EXPLICIT_RECALCULATION", reason: "Variant vald ur stämplingarna" });
    expect(boAudit?.actor_id).not.toBeNull();
    // Gun: stämplingarna passar ingen variant – varianten väljs för hand.
    {
      const [row] = (await pool.query<{ version: number }>("select version from entry where id = $1", [gun])).rows;
      const requestId = randomUUID();
      expect((await changeEntryVariantAsAdmin(db, { ...proof, idempotencyKey: `entry-variant:${requestId}`, request: { formatVersion: 1,
        requestId, expectedEntryVersion: row!.version, entryId: gun!, variantCode: "BC", confirmResultChanges: true } })).status).toBe("changed");
    }
    const dnsLate = randomUUID();
    expect((await setEntryStatus(db, { ...proof, entryId: evasOld, idempotencyKey: `entry-status:${dnsLate}`,
      request: { formatVersion: 1, requestId: dnsLate, expectedRevision: 0, decision: { kind: "DID_NOT_START" } } })).status).toBe("decided");
    expect(await official()).toMatchObject({ outcome: "OFFICIAL", unknownReadoutsAccepted: 3 });
    await everyReadPath(proof, functionary, hidden, ["Berg"]);
    // De fastställda (frysta) resultaten: publikt och som IOF XML.
    const latest = await readLatestPublicFrozenRaceFinalization(db, proof.raceId);
    if (latest.status !== "ok") throw new Error(`Fastställda resultat saknas: ${latest.status}`);
    const finalizationId = latest.finalizationId;
    const frozen = await readPublicFrozenRaceResults(db, proof.raceId, finalizationId);
    expect(frozen.status).toBe("ok");
    expect(JSON.stringify(frozen)).not.toContain(dan!);
    const frozenXml = await exportFrozenIofResultListAsAdmin(db, { raceId: proof.raceId, sessionToken: proof.sessionToken, finalizationId });
    expect(frozenXml.status).toBe("ok");

    // Publik GPS-uppladdning för en struken (hens publika id) ger ett besked, inget fel.
    const ciaPublic = (await pool.query<{ public_result_id: string }>("select public_result_id from entry where id = $1", [cia])).rows[0]!;
    const upload = await savePublicParticipantRoute(db, { raceId: proof.raceId, publicResultId: ciaPublic.public_result_id,
      clientKey: "198.51.100.7", bytes: new TextEncoder().encode("<gpx></gpx>"), fileName: "spår.gpx" });
    expect(upload.status).not.toBe("ok");
  }, 300_000);

  it("en anmälningslista (IOF XML) med för långa namn eller klubbnamn stoppas vid importen, inte i avläsningspaketet", async () => {
    const owner = await account();
    const proof = await race(owner, "Långa namn");
    const xml = fixture("entry-list-forked.xml").toString("utf8")
      .replace("<Given>Ada</Given>", `<Given>${"A".repeat(161)}</Given>`)
      .replace("<Name>OK Gaffel</Name>", `<Name>${"K".repeat(201)}</Name>`);
    const imported = await importIofXmlAsAdmin(db, { ...proof, idempotencyKey: `iof-import:${randomUUID()}`, xmlBytes: Buffer.from(xml) });
    const functionary = await raceAuth(db, proof.raceId, "FUNCTIONARY");
    const pkg = await readReadoutPackageAsAdmin(db, functionary);
    expect(pkg.status).toBe("ok");
    if (pkg.status === "ok") readoutPackageSchema.parse(JSON.parse(JSON.stringify(pkg.response)));
    expect(imported.status).not.toBe("stored");
  }, 120_000);
});
