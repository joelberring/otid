import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate } from "@o-tid/database";
import { applyEdit, emptyDocument, writePpen, type CourseSettingDocument, type CourseSettingEdit } from "@o-tid/course-setting";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { applySyncAsAdmin } from "../../src/source-sync";
import { saveCourseSettingEditsAsAdmin } from "../../src/course-setting-collaboration";
import { importCourseSettingAsAdmin, previewCourseSettingTransferAsAdmin } from "../../src/course-setting";
import { listEntryRegistrationClassesAsAdmin, registerEntryAsAdmin } from "../../src/entry-registration";
import { changeEntryVariantAsAdmin, distributeClassVariantsAsAdmin, previewClassVariantRebalanceAsAdmin } from "../../src/course-variant-assignment";
import { createPrintJobAsAdmin } from "../../src/course-setting-print";
import { decideStartListPublicationAsAdmin, getStartListPublicationPreviewAsAdmin } from "../../src/start-list-publication";
import { accountOnRace } from "./accounts";

/**
 * Ägaren 2026-11-21: «en publicerad startlista låser nycklarna» – servern avvisar «Ordna nycklarna» och kräver en uttrycklig
 * bekräftelse för «Fördela om jämnt» medan startlistan är publicerad. Ägaren 2026-12-01: en karta för tävlingen skrivs inte
 * ut (PDF) när banläggningens variant har andra kontroller än tävlingens med samma kod.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_nyckellas_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
}, 120_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_nyckellas_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

async function race() {
  const suffix = randomUUID().slice(0, 8);
  const account = await registerUserAccount(db, { formatVersion: 1, email: `gren.${suffix}@test.o-tid.se`, displayName: "Banläggare",
    password: "hemligt-lösen" });
  if (account.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  const accountProof = { sessionToken: account.sessionToken, csrfCookie: account.csrfToken, csrfHeader: account.csrfToken };
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "Stockholm by Night", raceName: "Natt", raceDate: "2026-12-09",
      timeZone: "Europe/Stockholm", raceType: "STANDARD" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const entered = await accountOnRace(db, { ...accountProof, raceId: created.response.raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  return { raceId: created.response.raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
}
type Proof = Awaited<ReturnType<typeof race>>;

/** Banläggningen: Natt = S 31 [A:41 | B:42] 50 [C:61 | D:63 | E:64] 70 M för klassen "Natt lång". */
function nightDocument() {
  let document: CourseSettingDocument = emptyDocument({ title: "Stockholm by Night", mapScale: 10000 });
  const edit = (value: CourseSettingEdit) => { const result = applyEdit(document, value); document = result.document; return result.created ?? ""; };
  const control = (kind: "START" | "NORMAL" | "FINISH", x: number, y: number, code?: string) =>
    edit({ type: "ADD_CONTROL", kind, at: { x, y }, ...(code ? { code } : {}) });
  const start = control("START", 0, 0), finish = control("FINISH", 200, 0);
  const codes = Object.fromEntries(["31", "41", "42", "50", "61", "63", "64", "70"].map((code, index) => [code, control("NORMAL", 20 + index * 20, index % 2 * 10, code)]));
  const course = edit({ type: "ADD_COURSE", name: "Natt" });
  edit({ type: "UPDATE_COURSE", course, changes: { secondaryTitle: "Natt lång" } });
  edit({ type: "INSERT_COURSE_CONTROL", course, control: start });
  edit({ type: "INSERT_COURSE_CONTROL", course, control: finish });
  const at31 = edit({ type: "INSERT_COURSE_CONTROL", course, control: codes["31"]! });
  const at50 = edit({ type: "INSERT_COURSE_CONTROL", course, control: codes["50"]! });
  edit({ type: "INSERT_COURSE_CONTROL", course, control: codes["70"]! });
  edit({ type: "ADD_SPLIT", course, at: at31, kind: "FORK", branches: 2 });
  const first = document.courseControls[at31]!.split!.branches;
  edit({ type: "INSERT_COURSE_CONTROL", course, control: codes["41"]!, after: first[0]! });
  edit({ type: "INSERT_COURSE_CONTROL", course, control: codes["42"]!, after: first[1]! });
  edit({ type: "ADD_SPLIT", course, at: at50, kind: "FORK", branches: 3 });
  const second = document.courseControls[at50]!.split!.branches;
  for (const [index, code] of ["61", "63", "64"].entries()) edit({ type: "INSERT_COURSE_CONTROL", course, control: codes[code]!, after: second[index]! });
  return { document, course, second };
}

async function save(proof: Proof, document: CourseSettingDocument, expectedVersion: number) {
  const saved = await importCourseSettingAsAdmin(db, { ...proof, request: { formatVersion: 1, expectedVersion, document,
    fileName: "natt.ppen", ppen: writePpen(document) } });
  expect(saved.status).toBe("ok");
}

async function preview(proof: Proof, version: number) {
  const result = await previewCourseSettingTransferAsAdmin(db, { ...proof, request: { formatVersion: 1, version } });
  if (result.status !== "ok") throw new Error(`Förhandsvisningen saknas: ${result.status}`);
  return result.response;
}

async function apply(proof: Proof, snapshotId: string, confirmResultChanges: boolean) {
  const requestId = randomUUID();
  return applySyncAsAdmin(db, { ...proof, idempotencyKey: `source-sync:${requestId}`, request: { formatVersion: 1, requestId, snapshotId,
    excludedRowIds: [], confirmResultChanges } });
}

const setting = async (raceId: string) => (await pool.query<{ version: number; document: CourseSettingDocument }>(
  "select version, document from course_setting where race_id = $1", [raceId])).rows[0]!;

const entryCodes = async (raceId: string) => Object.fromEntries((await pool.query<{ given_name: string; course_variant_code: string | null }>(
  "select given_name, course_variant_code from entry where race_id = $1", [raceId])).rows.map(row => [row.given_name, row.course_variant_code]));

async function register(proof: Proof, given: string, code: string) {
  const classes = await listEntryRegistrationClassesAsAdmin(db, proof);
  if (classes.status !== "ok") throw new Error("Klasserna saknas");
  const nattLang = classes.response.classes.find(row => row.name === "Natt lång")!;
  const registered = await registerEntryAsAdmin(db, { ...proof, idempotencyKey: `entry-registration:${randomUUID()}`, request: { formatVersion: 1,
    classId: nattLang.id, expectedCourseVersionId: nattLang.courseVersionId, expectedStartRule: nattLang.startRule, givenName: given,
    familyName: "Natt", organisationName: "OK Natt", cardNumber: null, fixedStartTime: null } });
  if (registered.status !== "registered") throw new Error(`Anmälan misslyckades: ${registered.status}`);
  const current = (await pool.query<{ version: number; course_variant_code: string | null }>("select version, course_variant_code from entry where id = $1",
    [registered.response.entryId])).rows[0]!;
  if (current.course_variant_code === code) return;
  const requestId = randomUUID();
  const changed = await changeEntryVariantAsAdmin(db, { ...proof, idempotencyKey: `entry-variant:${requestId}`, request: { formatVersion: 1,
    requestId, expectedEntryVersion: current.version, entryId: registered.response.entryId, variantCode: code, confirmResultChanges: true } });
  expect(changed.status).toBe("changed");
}


async function decide(proof: Proof, action: "PUBLISH" | "WITHDRAW") {
  const preview = await getStartListPublicationPreviewAsAdmin(db, proof);
  if (preview.status !== "ok" || !preview.response.sourceHash) throw new Error("Startlistan saknas");
  const expectedRevision = preview.response.latestDecision?.revision ?? 0;
  const request = action === "PUBLISH" ? { formatVersion: 1, action, expectedRevision, expectedSourceHash: preview.response.sourceHash }
    : { formatVersion: 1, action, expectedRevision };
  const decided = await decideStartListPublicationAsAdmin(db, { ...proof, idempotencyKey: `start-list-publication:${randomUUID()}`, request });
  expect(decided.status).toBe("decided");
}

async function edits(proof: Proof, list: CourseSettingEdit[]) {
  const current = await setting(proof.raceId);
  const saved = await saveCourseSettingEditsAsAdmin(db, { ...proof, request: { formatVersion: 1, requestId: randomUUID(), baseVersion: current.version, edits: list } });
  if (saved.status !== "ok") throw new Error(`Sparandet misslyckades: ${saved.status}`);
  return saved.response;
}

const printRequest = (course: string, variant: string) => ({ formatVersion: 1, requestId: randomUUID(), kind: "OFFICE", profileId: "office",
  layout: { kind: "PAGES", header: true }, perRunner: false, duplex: false, items: [{ course, variant }], warningsConfirmed: true });

async function rebalance(proof: Proof, classId: string, confirmed: boolean) {
  const preview = await previewClassVariantRebalanceAsAdmin(db, { ...proof, classId });
  if (preview.status !== "ok") throw new Error("Beskedet saknas");
  const requestId = randomUUID();
  return { preview: preview.response, result: await distributeClassVariantsAsAdmin(db, { ...proof, idempotencyKey: `variant-distribution:${requestId}`,
    request: { formatVersion: 1, requestId, classId, rebalance: { expectedSnapshotVersion: preview.response.snapshotVersion,
      ...(confirmed ? { startListConfirmed: true } : {}) } } }) };
}

describe("publicerad startlista låser nycklarna, utskriften jämförs med tävlingen", () => {
  it("«Ordna nycklarna» avvisas medan startlistan är publicerad, går igen efter tillbakadragning; utskriften stoppas när koderna glidit isär", async () => {
    const proof = await race();
    const { document, course, second } = nightDocument();
    await save(proof, document, 0);
    expect((await apply(proof, (await preview(proof, 1)).snapshotId, true)).status).toBe("saved");
    for (const given of ["Ada", "Bo", "Cia", "Dan"]) await register(proof, given, "AC");
    // Samma kontroller i banläggningen som i tävlingen: PDF:en går att skapa.
    expect((await createPrintJobAsAdmin(db, { ...proof, request: printRequest(course, "AE") })).status).toBe("ok");

    await decide(proof, "PUBLISH");
    // Grenen D (63) tas bort (låst: C och E står kvar) men «Ordna nycklarna» avvisas.
    const refused = await edits(proof, [{ type: "REMOVE_COURSE_CONTROL", course, courseControl: second[1]! }, { type: "RENUMBER_FORK_LETTERS", course }]);
    expect(refused.applied).toBe(1);
    expect(refused.rejected).toEqual([{ index: 1, code: "INVALID", message: expect.stringContaining("Startlistan är publicerad") as unknown }]);

    // "Fördela om jämnt" kräver bekräftelsen; utan den blir det en konflikt.
    const classId = (await pool.query<{ id: string }>("select id from class where race_id = $1 and name = 'Natt lång'", [proof.raceId])).rows[0]!.id;
    const first = await rebalance(proof, classId, false);
    expect(first.preview.startListPublished).toBe(true);
    expect(first.preview.changes.length).toBeGreaterThan(0);
    expect(first.result.status).toBe("conflict");
    expect(Object.values(await entryCodes(proof.raceId))).toEqual(["AC", "AC", "AC", "AC"]);
    expect((await rebalance(proof, classId, true)).result.status).toBe("distributed");

    // Tillbakadragen startlista: spärren hävs.
    await decide(proof, "WITHDRAW");
    const renumbered = await edits(proof, [{ type: "RENUMBER_FORK_LETTERS", course }]);
    expect(renumbered).toMatchObject({ applied: 1, rejected: [] });
    // AE heter nu AD i banläggningen men tävlingens AD har kvar 63: PDF:en stoppas tills «Överför».
    const blocked = await createPrintJobAsAdmin(db, { ...proof, request: printRequest(course, "AD") });
    expect(blocked).toMatchObject({ status: "problem", problem: { problem: "VARIANT_DIFFERS", message: expect.stringContaining("Natt variant AD") as unknown } });
    // En karta utan variant (hela banan) stoppas inte.
    expect((await createPrintJobAsAdmin(db, { ...proof, request: { ...printRequest(course, "AC"), items: [{ course }] } })).status).toBe("ok");
    expect((await apply(proof, (await preview(proof, (await setting(proof.raceId)).version)).snapshotId, true)).status).toBe("saved");
    expect((await createPrintJobAsAdmin(db, { ...proof, request: printRequest(course, "AD") })).status).toBe("ok");
  }, 180_000);
});
