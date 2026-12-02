import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, migrate, schema } from "@o-tid/database";
import { applyPrinterChanges, BUILT_IN_PRINT_PROFILES, printableSymbols, readPpen, type PrintProfile } from "@o-tid/course-setting";
import { readMapFile } from "@o-tid/map-file";
import { FONT_FILE_NAMES, FONT_VARIANTS, type FontFiles } from "@o-tid/print-pdf";
import { createOrganizerEvent } from "../../src/organizer-events";
import { registerUserAccount } from "../../src/user-account";
import { importCourseSettingAsAdmin } from "../../src/course-setting";
import { claimPrintJob, createPrintJobAsAdmin, listPrintJobsAsAdmin, readPrintJobPdfAsAdmin, runPrintJob } from "../../src/course-setting-print";
import {
  createPrintLinkAsAdmin, createPrintLinkJob, PRINT_LINK_MAX_FAILED_CODES, readPrintLinkAsAdmin, readPrintLinkJobPdf, readPrintLinkMapFile,
  listPrintLinkJobs, readPrintLinkView, revokePrintLinkAsAdmin, savePrintLinkProfile
} from "../../src/course-setting-print-link";
import {
  deletePrintLinkSavedProfileAsAdmin, openPrintLinkSavedProfile, savePrintLinkSavedProfile
} from "../../src/course-setting-print-link-profiles";
import { accountOnRace, grantRacePerson, registerTestAccount } from "./accounts";

/**
 * ADR-0231: tryckarens länk. Bara admin skapar (inte den som får ändra banläggningen); nyckeln och koden lämnas ut en gång och
 * bara hasharna sparas; fel kod räknas och låser länken; ogiltig, avstängd, utgången och låst länk svarar likadant; tryckaren
 * ändrar bara färgerna (servern bygger profilen och nekar allt annat); hans PDF är arrangörens förfrågan och dokument med hans
 * färger, en åt gången, bara hans egna kan hämtas, och de syns inte i arrangörens lista. Journalen får posterna.
 */
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error("Testet kräver TEST_DATABASE_URL till en PostgreSQL-roll med CREATEDB");
const admin = createDatabase(base);
const databaseName = `otid_tryckarlank_${randomUUID().replaceAll("-", "")}`;
const url = new URL(base);
url.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(url.href);
const fixtures = new URL("../../../../fixtures/", import.meta.url);
const fontDir = new URL("../../../print-pdf/fonts/", import.meta.url);
let fonts: FontFiles;

beforeAll(async () => {
  await admin.pool.query(`CREATE DATABASE "${databaseName}"`);
  await migrate(db, { migrationsFolder: new URL("../../../database/migrations", import.meta.url).pathname });
  fonts = Object.fromEntries(await Promise.all(FONT_VARIANTS.map(async variant =>
    [variant, new Uint8Array(await readFile(new URL(FONT_FILE_NAMES[variant], fontDir)))]))) as unknown as FontFiles;
}, 60_000);
afterAll(async () => {
  await pool.end();
  if (!/^otid_tryckarlank_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Ogiltig testdatabas för rensning");
  await admin.pool.query(`DROP DATABASE "${databaseName}"`);
  await admin.pool.end();
});

type Proof = { raceId: string; sessionToken: string; csrfCookie: string; csrfHeader: string };
const COLORS = [
  { ocadId: 1, name: "Svart", cmyk: { c: 0, m: 0, y: 0, k: 100 } }, { ocadId: 2, name: "Blå", cmyk: { c: 100, m: 0, y: 0, k: 0 } },
  { ocadId: 3, name: "Brun", cmyk: { c: 0, m: 56, y: 100, k: 18 } }, { ocadId: 4, name: "Grön", cmyk: { c: 76, m: 0, y: 91, k: 0 } },
  { ocadId: 5, name: "Gul", cmyk: { c: 0, m: 27, y: 79, k: 0 } }
];

type AccountProof = { sessionToken: string; csrfCookie: string; csrfHeader: string };
async function organiser(): Promise<AccountProof> {
  const suffix = randomUUID().slice(0, 8);
  const account = await registerUserAccount(db, { formatVersion: 1, email: `tryckare.${suffix}@test.o-tid.se`, displayName: "Ada Arrangör",
    password: "hemligt-lösen" });
  if (account.status !== "authenticated") throw new Error("Kontot kunde inte skapas");
  return { sessionToken: account.sessionToken, csrfCookie: account.csrfToken, csrfHeader: account.csrfToken };
}

async function race(given?: AccountProof): Promise<Proof> {
  const accountProof = given ?? await organiser();
  const created = await createOrganizerEvent(db, { ...accountProof, idempotencyKey: `organizer-event-create:${randomUUID()}`,
    readBody: async () => ({ formatVersion: 1, eventName: "Stockholm by Night", raceName: "Etapp 1", raceDate: "2027-12-09", timeZone: "Europe/Stockholm" }) });
  if (created.status !== "created") throw new Error("Tävlingen kunde inte skapas");
  const raceId = created.response.raceId;
  const entered = await accountOnRace(db, { ...accountProof, raceId });
  if (entered.status !== "authenticated") throw new Error("Kom inte in i tävlingen");
  const proof = { raceId, sessionToken: entered.sessionToken, csrfCookie: entered.csrfToken, csrfHeader: entered.csrfToken };
  const ppen = await readFile(new URL("course-setting/kartfil.ppen", fixtures), "utf8");
  const imported = await importCourseSettingAsAdmin(db, { ...proof, request: { formatVersion: 1, expectedVersion: 0, document: readPpen(ppen).document,
    fileName: "kartfil.ppen", ppen } });
  if (imported.status !== "ok") throw new Error("Inläsningen misslyckades");
  const file = await readFile(new URL("maps/kartfil.ocd", fixtures));
  await db.insert(schema.raceMapSources).values({ raceId, fileName: "kartfil.ocd", format: "OCD", version: "OCAD 2018.0", file, sha256: "1".repeat(64),
    byteLength: file.byteLength, scale: 10000, bounds: { minX: -10, minY: -10, maxX: 110, maxY: 90 }, georeference: null,
    render: { originX: -10, originY: 90, pxPerMm: 1 }, summary: { objectCount: 11, warnings: [], simplifications: [] }, uploadedAt: new Date() });
  return proof;
}

/** Ett klart jobb hos arrangören (arbetaren kör det). */
async function doneJob(proof: Proof, profileId = "as-file", duplex = false, copies = 1): Promise<string> {
  const setting = (await pool.query<{ document: { courses: { id: string }[] } }>("select document from course_setting where race_id = $1", [proof.raceId])).rows[0]!;
  const created = await createPrintJobAsAdmin(db, { ...proof, request: { formatVersion: 1, requestId: randomUUID(), kind: "PRESS", profileId,
    layout: { kind: "PAGES", header: true }, perRunner: false, duplex, items: Array.from({ length: copies }, () => ({ course: setting.document.courses[0]!.id })), warningsConfirmed: true } });
  if (created.status !== "ok") throw new Error(`Jobbet skapades inte: ${JSON.stringify(created)}`);
  const outcome = await work();
  if (outcome !== "DONE") throw new Error(`Jobbet blev ${outcome}`);
  return created.job.id;
}
async function work(): Promise<string> {
  const job = await claimPrintJob(db, "test");
  if (!job) throw new Error("Inget jobb i kön");
  return runPrintJob(db, job, { fonts, worker: "test" });
}
/** PDF:ens innehåll med strömmarna uppackade. */
function pdfText(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf);
  const parts = [raw.toString("latin1")];
  let at = 0;
  for (;;) {
    const start = raw.indexOf("stream", at);
    if (start < 0) break;
    const from = start + (raw[start + 6] === 0x0d ? 8 : 7);
    const end = raw.indexOf("endstream", from);
    if (end < 0) break;
    try { parts.push(inflateSync(raw.subarray(from, end)).toString("latin1")); } catch { /* inte komprimerad */ }
    at = end + 9;
  }
  return parts.join("\n");
}

const lastDay = "2027-12-08";
let SYMBOLS: ReturnType<typeof printableSymbols> = [];
beforeAll(async () => {
  SYMBOLS = printableSymbols(readMapFile(new Uint8Array(await readFile(new URL("maps/kartfil.ocd", fixtures))), "kartfil.ocd"));
});
const ip = (n = 1) => `198.51.100.${n}`;

describe("ADR-0231: tryckarens länk", () => {
  it("skapas av admin med nyckel och kod en gång; bara hasharna sparas; den som får ändra och en främling får inte", async () => {
    const owner = await race();
    const job = await doneJob(owner);
    const editor = await registerTestAccount(db);
    expect((await grantRacePerson(db, owner, owner.raceId, editor.email, "COURSE_EDIT" as never)).status).toBe("granted");
    const request = { formatVersion: 1, jobIds: [job], recipient: "BL Idrottsservice", lastDay, colors: COLORS };
    expect((await createPrintLinkAsAdmin(db, { raceId: owner.raceId, ...editor.proof, request })).status).toBe("forbidden");
    const stranger = await registerTestAccount(db);
    expect((await createPrintLinkAsAdmin(db, { raceId: owner.raceId, ...stranger.proof, request })).status).toMatch(/forbidden|unauthorized/);
    expect((await createPrintLinkAsAdmin(db, { ...owner, request: { ...request, lastDay: "2020-01-01" } })).status).toBe("invalid-request");
    expect((await createPrintLinkAsAdmin(db, { ...owner, request: { ...request, jobIds: [randomUUID()] } })).status).toBe("not-found");
    expect((await createPrintLinkAsAdmin(db, { ...owner, request: { ...request, extra: 1 } })).status).toBe("invalid-request");

    const created = await createPrintLinkAsAdmin(db, { ...owner, request });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    expect(created.response.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.response.code).toMatch(/^\d{6}$/);
    expect(created.response.link).toMatchObject({ status: "ACTIVE", recipient: "BL Idrottsservice", changedColors: 0, profile: null });
    const read = await readPrintLinkAsAdmin(db, owner);
    expect(JSON.stringify(read)).not.toContain(created.response.token);
    expect(JSON.stringify(read)).not.toContain(`"${created.response.code}"`);
    const { rows: [row] } = await pool.query<{ token_hash: string; code_hash: string }>("select * from course_setting_print_link where race_id = $1", [owner.raceId]);
    expect(row!.token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(row)).not.toContain(created.response.token);
    const { rows: journal } = await pool.query<{ action: string }>("select action from audit_event where race_id = $1 and entity_type = 'course_setting_print_link'", [owner.raceId]);
    expect(journal.map(entry => entry.action)).toContain("PRINT_LINK_CREATED");
  });

  it("koden: fel kod räknas och låser länken; ogiltig, avstängd och låst länk svarar likadant", async () => {
    const owner = await race();
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [await doneJob(owner)], recipient: "", lastDay, colors: COLORS } });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    const { token, code } = created.response;
    const wrong = code === "000000" ? "111111" : "000000";
    expect(await readPrintLinkView(db, { token: "A".repeat(43), code, clientKey: ip(2) })).toEqual({ status: "invalid" });
    expect(await readPrintLinkView(db, { token: "kort", code, clientKey: ip(2) })).toEqual({ status: "invalid" });
    const view = await readPrintLinkView(db, { token, code, clientKey: ip(2) });
    if (view.status !== "ok") throw new Error("Vyn lästes inte");
    expect(view.response).toMatchObject({ raceName: "Stockholm by Night · Etapp 1", colors: COLORS, changes: { course: null, colors: [], symbols: [] }, map: { sha256: "1".repeat(64) } });
    expect(view.response.items).toHaveLength(1);
    expect(JSON.stringify(view.response)).not.toContain("courses");
    for (let attempt = 1; attempt < PRINT_LINK_MAX_FAILED_CODES; attempt += 1) {
      expect(await readPrintLinkView(db, { token, code: wrong, clientKey: ip(2) })).toEqual({ status: "code" });
    }
    expect(await readPrintLinkView(db, { token, code: "inte en kod", clientKey: ip(2) })).toEqual({ status: "invalid" });
    expect(await readPrintLinkView(db, { token, code, clientKey: ip(2) })).toEqual({ status: "invalid" });
    expect((await readPrintLinkAsAdmin(db, owner)).status === "ok" && (await readPrintLinkAsAdmin(db, owner) as { response: { link: { status: string } } }).response.link.status)
      .toBe("LOCKED");
    const { rows } = await pool.query<{ action: string }>("select action from audit_event where race_id = $1 and action like 'PRINT_LINK_%' order by created_at", [owner.raceId]);
    expect(rows.map(entry => entry.action)).toEqual(expect.arrayContaining(["PRINT_LINK_OPENED", "PRINT_LINK_LOCKED"]));

    // En ny länk stänger den förra; avstängd och utgången svarar som okänd.
    const again = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: (view.response.items.map(item => item.id)), recipient: "", lastDay, colors: COLORS } });
    if (again.status !== "ok") throw new Error("Ny länk skapades inte");
    expect((await readPrintLinkView(db, { ...again.response, clientKey: ip(3) })).status).toBe("ok");
    expect((await revokePrintLinkAsAdmin(db, owner)).status).toBe("ok");
    expect(await readPrintLinkView(db, { ...again.response, clientKey: ip(3) })).toEqual({ status: "invalid" });
    const third = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: view.response.items.map(item => item.id), recipient: "", lastDay, colors: COLORS } });
    if (third.status !== "ok") throw new Error("Tredje länken skapades inte");
    expect(await readPrintLinkView(db, { ...third.response, clientKey: ip(3) }, new Date("2027-12-09T00:00:01+01:00"))).toEqual({ status: "invalid" });
    // Spärren per IP.
    expect(await readPrintLinkView(db, { ...third.response, clientKey: ip(4), limits: { perIp: 1, perToken: 100 } })).toMatchObject({ status: "ok" });
    expect(await readPrintLinkView(db, { ...third.response, clientKey: ip(4), limits: { perIp: 1, perToken: 100 } })).toEqual({ status: "rate-limited" });
  });

  it("färgerna: bara CMYK och ljushet för kartans färger och banans färg; journalen får före och efter", async () => {
    const owner = await race();
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [await doneJob(owner)], recipient: "", lastDay, colors: COLORS } });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: created.response.token, code: created.response.code, clientKey: ip(5) };
    const green = { ocadId: 4, cmyk: { c: 12.3, m: 45.6, y: 78.9, k: 1.2 }, lighten: 0 };
    for (const request of [
      { formatVersion: 1, course: null, colors: [{ ...green, ocadId: 99 }] },
      { formatVersion: 1, course: null, colors: [green, green] },
      { formatVersion: 1, course: null, colors: [{ ...green, hidden: true }] },
      { formatVersion: 1, course: null, colors: [{ ...green, cmyk: { ...green.cmyk, c: 120 } }] },
      { formatVersion: 1, course: null, colors: [], profile: { processColors: true } },
      { formatVersion: 1, course: { c: 1, m: 2, y: 3, k: 4, spot: "x" }, colors: [] }
    ]) expect(await savePrintLinkProfile(db, { ...key, request }), JSON.stringify(request)).toEqual({ status: "invalid-request" });
    expect((await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: { c: 30, m: 100, y: 0, k: 0 }, colors: [green] } })).status).toBe("ok");
    const view = await readPrintLinkView(db, key);
    expect(view.status === "ok" && view.response.changes).toEqual({ course: { c: 30, m: 100, y: 0, k: 0 }, colors: [green], symbols: [] });
    const state = await readPrintLinkAsAdmin(db, owner);
    expect(state.status === "ok" && state.response.link).toMatchObject({ changedColors: 1, courseChanged: true });
    const { rows: [entry] } = await pool.query<{ after: { colors: Record<string, unknown> } }>(
      "select after from audit_event where race_id = $1 and action = 'PRINT_LINK_COLORS'", [owner.raceId]);
    expect(entry!.after.colors).toEqual({ 4: { before: null, after: "12.3/45.6/78.9/1.2" }, course: { before: null, after: "30/100/0/0" } });
    // Banans sida per färg (2026-12-02): bara kartans färger, en gång var, OVER eller UNDER; journalen får "<id> side".
    for (const courseSides of [[{ ocadId: 99, side: "UNDER" }], [{ ocadId: 4, side: "UNDER" }, { ocadId: 4, side: "OVER" }], [{ ocadId: 4, side: "BELOW" }]]) {
      expect(await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [], courseSides } })).toEqual({ status: "invalid-request" });
    }
    expect((await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: { c: 30, m: 100, y: 0, k: 0 }, colors: [green],
      courseSides: [{ ocadId: 4, side: "UNDER" }] } })).status).toBe("ok");
    const sided = await readPrintLinkView(db, key);
    expect(sided.status === "ok" && sided.response.changes.courseSides).toEqual([{ ocadId: 4, side: "UNDER" }]);
    const { rows: entries } = await pool.query<{ after: { colors: Record<string, unknown> } }>(
      "select after from audit_event where race_id = $1 and action = 'PRINT_LINK_COLORS' order by created_at", [owner.raceId]);
    expect(entries.at(-1)!.after.colors).toEqual({ "4 side": { before: null, after: "UNDER" } });
    // Alla ändringar borttagna = ingen egen profil.
    expect((await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [] } })).status).toBe("ok");
    expect(((await readPrintLinkAsAdmin(db, owner)) as { response: { link: { profile: unknown } } }).response.link.profile).toBeNull();
  });

  it("PDF:en: arrangörens förfrågan med tryckarens färger, en åt gången, bara egna, inte i arrangörens lista", { timeout: 120_000 }, async () => {
    const owner = await race();
    const job = await doneJob(owner);
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [job], recipient: "", lastDay, colors: COLORS } });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: created.response.token, code: created.response.code, clientKey: ip(6) };
    const map = await readPrintLinkMapFile(db, key);
    expect(map.status).toBe("ok");
    await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [{ ocadId: 4, cmyk: { c: 12.3, m: 45.6, y: 78.9, k: 1.2 }, lighten: 0 }] } });
    expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: randomUUID() } })).toEqual({ status: "not-found" });
    const requestId = randomUUID();
    const first = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId, item: job } });
    if (first.status !== "ok") throw new Error(`Inget jobb: ${JSON.stringify(first)}`);
    expect(first.job.label).toMatch(/^Tryckaren: /);
    expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId, item: job } })).toMatchObject({ status: "ok", created: false, job: { id: first.job.id } });
    expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: job } })).toEqual({ status: "busy" });
    // Arrangörens tre aktiva räknas utan tryckarens; hans jobb syns inte i arrangörens lista.
    const listed = await listPrintJobsAsAdmin(db, owner);
    expect(listed.status === "ok" && listed.response.jobs.map(row => row.id)).toEqual([job]);
    expect(await work()).toBe("DONE");
    const pdf = await readPrintLinkJobPdf(db, { ...key, jobId: first.job.id });
    if (pdf.status !== "ok") throw new Error("Ingen PDF");
    const changed = pdfText(pdf.pdf);
    expect(changed).toMatch(/0\.123 0\.456 0\.789 0\.012/);
    const original = await readPrintJobPdfAsAdmin(db, { ...owner, jobId: job });
    if (original.status !== "ok") throw new Error("Arrangörens PDF saknas");
    expect(pdfText(original.pdf)).not.toMatch(/0\.123 0\.456 0\.789 0\.012/);
    // Arrangören kan hämta tryckarens PDF; tryckaren kan inte hämta arrangörens.
    expect((await readPrintJobPdfAsAdmin(db, { ...owner, jobId: first.job.id })).status).toBe("ok");
    expect(await readPrintLinkJobPdf(db, { ...key, jobId: job })).toEqual({ status: "not-found" });
    const { rows } = await pool.query<{ request: { profile: { mapColors: unknown[] }; warningsConfirmed: boolean }; print_link_id: string }>(
      "select request, print_link_id from course_setting_print_job where id = $1", [first.job.id]);
    expect(rows[0]!.print_link_id).toBeTruthy();
    expect(rows[0]!.request.profile.mapColors[0]).toEqual({ match: { ocadIds: [4] }, cmyk: { c: 12.3, m: 45.6, y: 78.9, k: 1.2 }, lighten: 0 });
  });

  it("levande bas (tillägg 2026-11-30): FÖRE följer tävlingens profil, tryckarens rader ligger kvar ovanpå; gamla länkar och borttagen profil", { timeout: 120_000 }, async () => {
    const owner = await race();
    const asFile = BUILT_IN_PRINT_PROFILES.find(item => item.id === "as-file")!;
    const ours: PrintProfile = { ...asFile, id: "var", name: "Vår", basedOn: "as-file" };
    const setProfiles = (profiles: PrintProfile[]) => pool.query(
      "update course_setting set document = jsonb_set(document, '{event,printProfiles}', $2::jsonb) where race_id = $1", [owner.raceId, JSON.stringify(profiles)]);
    await setProfiles([ours]);
    const job = await doneJob(owner, "var");
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [job], recipient: "", lastDay, colors: COLORS } });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: created.response.token, code: created.response.code, clientKey: ip(40) };
    const mine = { ocadId: 4, cmyk: { c: 12.3, m: 45.6, y: 78.9, k: 1.2 }, lighten: 0 };
    expect(await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [mine], courseLineScale: 1.2 } }))
      .toMatchObject({ status: "ok" });
    const { rows: [stored] } = await pool.query<{ changes: { colors: unknown[] } }>("select changes from course_setting_print_link where race_id = $1", [owner.raceId]);
    expect(stored!.changes.colors).toEqual([mine]);

    // Arrangören ändrar profilen i tävlingen (banans färg, papperet, en kartfärg och banans linjebredd) utan ny länk.
    const course = { c: 0, m: 80, y: 0, k: 0 }, paper = { c: 0, m: 0, y: 4, k: 0 };
    const changed: PrintProfile = { ...ours, course: { ...ours.course, cmyk: course }, paper, courseLineScale: 0.9,
      mapColors: [{ match: { ocadIds: [2] }, cmyk: { c: 90, m: 10, y: 0, k: 0 }, lighten: 0 }, ...ours.mapColors] };
    await setProfiles([changed]);
    const view = await readPrintLinkView(db, key);
    if (view.status !== "ok") throw new Error("Vyn lästes inte");
    expect(view.response.baseProfile).toMatchObject({ course: { cmyk: course }, paper, courseLineScale: 0.9 });
    expect(view.response.changes).toMatchObject({ course: null, colors: [mine], courseLineScale: 1.2 });
    // Arrangörens «Använd tryckarens ändringar»: hans rader på tävlingens profil nu.
    const state = await readPrintLinkAsAdmin(db, owner);
    expect(state.status === "ok" && state.response.link?.profile).toMatchObject({ course: { cmyk: course }, paper, courseLineScale: 1.2,
      mapColors: [{ match: { ocadIds: [4] }, ...{ cmyk: mine.cmyk, lighten: 0 } }, changed.mapColors[0]] });
    // PDF-jobbet: tävlingens profil med hans rader ovanpå (hans linjebredd vinner, arrangörens nya färger följer med).
    const pdfJob = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: job } });
    if (pdfJob.status !== "ok") throw new Error(`Inget jobb: ${JSON.stringify(pdfJob)}`);
    const { rows: [queued] } = await pool.query<{ request: { profile: PrintProfile } }>("select request from course_setting_print_job where id = $1", [pdfJob.job.id]);
    expect(queued!.request.profile).toMatchObject({ id: "var", course: { cmyk: course }, paper, courseLineScale: 1.2 });
    expect(queued!.request.profile.mapColors.slice(0, 2)).toEqual([{ match: { ocadIds: [4] }, cmyk: mine.cmyk, lighten: 0 }, changed.mapColors[0]]);
    expect(await work()).toBe("DONE");

    // En länk från före kolumnen: bara hela profilen mot ögonblicksbilden; ändringarna härleds och läggs på den levande basen.
    const old = applyPrinterChanges(ours, { course: { c: 10, m: 90, y: 0, k: 0 }, colors: [mine] });
    await pool.query("update course_setting_print_link set changes = null, profile = $2::jsonb where race_id = $1", [owner.raceId, JSON.stringify(old)]);
    const legacy = await readPrintLinkView(db, key);
    expect(legacy.status === "ok" && legacy.response.changes).toMatchObject({ course: { c: 10, m: 90, y: 0, k: 0 }, colors: [mine] });
    expect(legacy.status === "ok" && legacy.response.baseProfile).toMatchObject({ paper, courseLineScale: 0.9 });

    // Profilen borttagen ur tävlingen: ögonblicksbilden gäller.
    await setProfiles([]);
    const fallback = await readPrintLinkView(db, key);
    expect(fallback.status === "ok" && fallback.response.baseProfile).toEqual(JSON.parse(JSON.stringify(ours)));
    expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: job } })).toMatchObject({ status: "ok" });
    expect(await work()).toBe("DONE");
  });

  it("utskrifter med olika profiler kan inte skickas tillsammans", { timeout: 60_000 }, async () => {
    const owner = await race();
    const one = await doneJob(owner, "as-file");
    const two = await doneJob(owner, "office");
    expect((await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [one, two], recipient: "", lastDay, colors: COLORS } })).status)
      .toBe("conflict");
  });

  it("sparade profiler: spara och öppna över två tävlingar hos samma ägare, matchning, annan ägare ser dem inte", { timeout: 120_000 }, async () => {
    const ada = await organiser();
    const first = await race(ada);
    const link = await createPrintLinkAsAdmin(db, { ...first, request: { formatVersion: 1, jobIds: [await doneJob(first)], recipient: "BL", lastDay, colors: COLORS } });
    if (link.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: link.response.token, code: link.response.code, clientKey: ip(7) };
    const changes = { course: { c: 30, m: 100, y: 0, k: 0 }, colors: [{ ocadId: 4, cmyk: { c: 70, m: 0, y: 90, k: 0 }, lighten: 0 },
      { ocadId: 5, cmyk: { c: 0, m: 20, y: 80, k: 0 }, lighten: 10 }] };
    expect((await savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, ...changes } })).status).toBe("ok");
    const saved = await savePrintLinkSavedProfile(db, { ...key, request: { formatVersion: 1, name: "BL skog 2027", overwrite: null } });
    if (saved.status !== "ok") throw new Error(`Sparades inte: ${JSON.stringify(saved)}`);
    expect(await savePrintLinkSavedProfile(db, { ...key, request: { formatVersion: 1, name: "bl SKOG 2027", overwrite: null } })).toEqual({ status: "name-taken" });
    expect((await savePrintLinkSavedProfile(db, { ...key, request: { formatVersion: 1, name: "BL skog 2027", overwrite: saved.saved.id } })).status).toBe("ok");
    expect(await savePrintLinkSavedProfile(db, { ...key, request: { formatVersion: 1, name: "X", overwrite: randomUUID() } })).toEqual({ status: "not-found" });
    expect((await savePrintLinkSavedProfile(db, { ...key, request: { formatVersion: 1, name: "X", overwrite: null, data: {} } })).status).toBe("invalid-request");

    // Samma ägare, ny tävling och ny länk: kartan har Gul som nummer 9 och saknar Grön; Svart finns.
    const second = await race(ada);
    const otherColors = [{ ocadId: 1, name: "Svart", cmyk: { c: 0, m: 0, y: 0, k: 100 } }, { ocadId: 9, name: "Gul", cmyk: { c: 0, m: 27, y: 79, k: 0 } }];
    const link2 = await createPrintLinkAsAdmin(db, { ...second, request: { formatVersion: 1, jobIds: [await doneJob(second)], recipient: "", lastDay, colors: otherColors } });
    if (link2.status !== "ok") throw new Error("Länk 2 skapades inte");
    expect(link2.response.profiles.map(row => row.name)).toEqual(["BL skog 2027"]);
    const key2 = { token: link2.response.token, code: link2.response.code, clientKey: ip(8) };
    const view2 = await readPrintLinkView(db, key2);
    expect(view2.status === "ok" && view2.response.profiles.map(row => row.id)).toEqual([saved.saved.id]);
    const opened = await openPrintLinkSavedProfile(db, { ...key2, profileId: saved.saved.id });
    expect(opened).toEqual({ status: "ok", response: { formatVersion: 1, skipped: ["Grön"], skippedSymbols: [],
      changes: { course: { c: 30, m: 100, y: 0, k: 0 }, colors: [{ ocadId: 9, cmyk: { c: 0, m: 20, y: 80, k: 0 }, lighten: 10 }], symbols: [] } } });
    const after = await readPrintLinkView(db, key2);
    expect(after.status === "ok" && after.response.changes.colors).toEqual([{ ocadId: 9, cmyk: { c: 0, m: 20, y: 80, k: 0 }, lighten: 10 }]);

    // En annan ägare ser dem inte och kan inte öppna dem.
    const stranger = await race();
    const link3 = await createPrintLinkAsAdmin(db, { ...stranger, request: { formatVersion: 1, jobIds: [await doneJob(stranger)], recipient: "", lastDay, colors: COLORS } });
    if (link3.status !== "ok") throw new Error("Länk 3 skapades inte");
    expect(link3.response.profiles).toEqual([]);
    const key3 = { token: link3.response.token, code: link3.response.code, clientKey: ip(9) };
    expect(await openPrintLinkSavedProfile(db, { ...key3, profileId: saved.saved.id })).toEqual({ status: "not-found" });
    expect(await deletePrintLinkSavedProfileAsAdmin(db, { ...stranger, profileId: saved.saved.id })).toEqual({ status: "not-found" });

    // Otillåtet innehåll i en sparad profil öppnas inte.
    await pool.query("update print_link_profile set data = jsonb_set(data, '{symbols}', '[{\"code\": \"101\"}]') where id = $1", [saved.saved.id]);
    expect(await openPrintLinkSavedProfile(db, { ...key2, profileId: saved.saved.id })).toEqual({ status: "invalid-request" });

    // Arrangören tar bort.
    expect(await deletePrintLinkSavedProfileAsAdmin(db, { ...second, profileId: saved.saved.id })).toEqual({ status: "ok" });
    const state = await readPrintLinkAsAdmin(db, first);
    expect(state.status === "ok" && state.response.profiles).toEqual([]);
  });

  it("sparade profiler: arrangemangets klubb äger dem, så att en annan arrangör i klubben ser dem", { timeout: 120_000 }, async () => {
    const clubId = randomUUID(), organisationId = randomUUID(), now = new Date();
    await pool.query("insert into organisation (id, eventor_id, name, type, search_text, updated_at) values ($1, $2, 'Tryckklubben', 'CLUB', 'tryckklubben', $3)",
      [organisationId, `e${randomUUID().slice(0, 8)}`, now]);
    await pool.query("insert into club (id, name, created_at, created_by, request_id) values ($1, 'Tryckklubben', $2, $3, $4)", [clubId, now, randomUUID(), randomUUID()]);
    await pool.query("insert into club_setting (club_id, organisation_id, eventor_key_id, eventor_key_iv, eventor_key_tag, eventor_key_ciphertext, updated_by, updated_at) "
      + "values ($1, $2, 'k', 'iv', 'tag', 'x', $3, $4)", [clubId, organisationId, randomUUID(), now]);
    const one = await race(), two = await race();
    for (const proof of [one, two]) {
      await pool.query("insert into race_organiser (race_id, organisation_id, set_by, set_at) values ($1, $2, $3, $4)", [proof.raceId, organisationId, randomUUID(), now]);
    }
    const link = await createPrintLinkAsAdmin(db, { ...one, request: { formatVersion: 1, jobIds: [await doneJob(one)], recipient: "", lastDay, colors: COLORS } });
    if (link.status !== "ok") throw new Error("Länken skapades inte");
    const saved = await savePrintLinkSavedProfile(db, { token: link.response.token, code: link.response.code, clientKey: ip(10),
      request: { formatVersion: 1, name: "Klubbens", overwrite: null } });
    expect(saved.status).toBe("ok");
    const { rows: [row] } = await pool.query<{ club_id: string; account_id: string | null }>("select club_id, account_id from print_link_profile where name = 'Klubbens'");
    expect(row).toEqual({ club_id: clubId, account_id: null });
    const other = await readPrintLinkAsAdmin(db, two);
    expect(other.status === "ok" && other.response.profiles.map(profile => profile.name)).toEqual(["Klubbens"]);
  });

  it("symbolernas mått: bara kartans symboler med sina ändringsbara mått inom gränserna; PDF-jobbet får dem; profilen tar med dem", { timeout: 120_000 }, async () => {
    const ada = await organiser();
    const owner = await race(ada);
    const job = await doneJob(owner);
    const marsh = SYMBOLS.find(symbol => symbol.name === "Sankmark")!;
    expect(marsh.dimensions).toMatchObject({ hatchWidth: 0.1, hatchSpacing: 0.3 });
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [job], recipient: "", lastDay, colors: COLORS, symbols: SYMBOLS } });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: created.response.token, code: created.response.code, clientKey: ip(11) };
    const view = await readPrintLinkView(db, key);
    expect(view.status === "ok" && view.response.symbols.map(symbol => symbol.code)).toEqual(SYMBOLS.map(symbol => symbol.code));
    // Skalan för «på papperet»: kartans ur banläggningen och utskriftens per utskrift.
    expect(view.status === "ok" && view.response.mapScale).toBe(10000);
    expect(view.status === "ok" && typeof view.response.items[0]!.printScale).toBe("number");
    const row = { code: marsh.code, name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 };
    const save = (symbols: unknown[]) => savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [], symbols } });
    for (const bad of [
      [{ ...row, code: "999.0" }], [{ ...row, name: "Myr" }], [{ ...row, lineWidth: 0.2 }], [{ code: marsh.code, name: "Sankmark", hatchWidth: 0.3 }],
      [{ ...row, hatchSpacing: 25 }], [{ ...row, hatchWidth: 0.0801 }], [{ code: marsh.code, name: "Sankmark" }], [row, row], [{ ...row, color: 1 }]
    ]) expect(await save(bad), JSON.stringify(bad)).toEqual({ status: "invalid-request" });
    expect((await save([row])).status).toBe("ok");
    const state = await readPrintLinkAsAdmin(db, owner);
    expect(state.status === "ok" && (state.response.link?.profile as { symbols?: unknown }).symbols).toEqual([row]);
    const { rows: [entry] } = await pool.query<{ after: { colors: Record<string, unknown> } }>(
      "select after from audit_event where race_id = $1 and action = 'PRINT_LINK_COLORS'", [owner.raceId]);
    expect(entry!.after.colors).toEqual({ [`${marsh.code} hatchWidth`]: { before: null, after: "0.08" }, [`${marsh.code} hatchSpacing`]: { before: null, after: "0.33" } });

    // PDF-jobbet får måtten i profilen, och PDF:en blir en annan än arrangörens.
    const pdfJob = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: job } });
    if (pdfJob.status !== "ok") throw new Error("Inget jobb");
    const { rows: [stored] } = await pool.query<{ request: { profile: { symbols: unknown } } }>("select request from course_setting_print_job where id = $1", [pdfJob.job.id]);
    expect(stored!.request.profile.symbols).toEqual([row]);
    expect(await work()).toBe("DONE");
    const mine = await readPrintLinkJobPdf(db, { ...key, jobId: pdfJob.job.id });
    const theirs = await readPrintJobPdfAsAdmin(db, { ...owner, jobId: job });
    if (mine.status !== "ok" || theirs.status !== "ok") throw new Error("PDF saknas");
    expect(pdfText(mine.pdf).replace(/\/CreationDate[^\n]*/g, "")).not.toEqual(pdfText(theirs.pdf).replace(/\/CreationDate[^\n]*/g, ""));

    // Sparad profil med måtten, öppnad i en annan tävling hos samma ägare (matchning på nummer och namn).
    const saved = await savePrintLinkSavedProfile(db, { ...key, request: { formatVersion: 1, name: "Sankraster 0,08/0,33", overwrite: null } });
    if (saved.status !== "ok") throw new Error("Sparades inte");
    const second = await race(ada);
    const other = SYMBOLS.filter(symbol => symbol.name !== "Höjdkurva");
    const link2 = await createPrintLinkAsAdmin(db, { ...second, request: { formatVersion: 1, jobIds: [await doneJob(second)], recipient: "", lastDay, colors: COLORS,
      symbols: other } });
    if (link2.status !== "ok") throw new Error("Länk 2");
    const opened = await openPrintLinkSavedProfile(db, { token: link2.response.token, code: link2.response.code, clientKey: ip(12), profileId: saved.saved.id });
    expect(opened.status === "ok" && opened.response).toMatchObject({ skippedSymbols: [], changes: { symbols: [row] } });
  });

  it("steg 2b: element, förstoring, streck, papper och banans linjebredd prövas och journalförs; bara fram- eller baksidor", { timeout: 180_000 }, async () => {
    const owner = await race();
    const job = await doneJob(owner);
    // Två ark av samma bana dubbelsidigt: det andra på baksidan. Ett ark dubbelsidigt har bara en tom baksida.
    const duplexJob = await doneJob(owner, "as-file", true, 2);
    const blankBacks = await doneJob(owner, "as-file", true);
    const stone = SYMBOLS.find(symbol => symbol.code === "206.0")!;
    const path = SYMBOLS.find(symbol => symbol.code === "505.0")!;
    expect(stone.dimensions).toMatchObject({ editable: ["scale"], elements: [{ kind: "dot", editable: ["diameter"] }] });
    expect(path.dimensions.editable).toEqual(expect.arrayContaining(["lineWidth", "dashLength", "dashGap"]));
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [job, duplexJob, blankBacks], recipient: "", lastDay, colors: COLORS, symbols: SYMBOLS } });
    if (created.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: created.response.token, code: created.response.code, clientKey: ip(21) };
    const view = await readPrintLinkView(db, key);
    if (view.status !== "ok") throw new Error("Vyn");
    // Bara verkliga baksidor ger valet; ett ark dubbelsidigt (bara en tom baksida) gör det inte.
    expect(view.response.items.map(item => item.backs)).toEqual([false, true, false]);
    expect(view.response.items[0]!.courseLineMm).toBeGreaterThan(0);
    const stoneRow = { code: "206.0", name: stone.name, scale: 120, elements: [{ index: 0, diameter: 0.5 }] };
    const pathRow = { code: "505.0", name: path.name, dashLength: 3, dashGap: 0.5 };
    const save = (extra: Record<string, unknown>) => savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [], ...extra } });
    for (const bad of [
      { symbols: [{ ...stoneRow, elements: [{ index: 3, diameter: 0.5 }] }] }, { symbols: [{ ...stoneRow, elements: [{ index: 0, lineWidth: 0.1 }] }] },
      { symbols: [{ ...stoneRow, dashLength: 2 }] }, { symbols: [{ ...stoneRow, scale: 500 }] }, { symbols: [{ ...pathRow, symbolSpacing: 1 }] },
      { paper: { c: 0, m: 0, y: 40, k: 0 } }, { paper: { c: 0, m: 0, y: 0.25, k: 0 } }, { courseLineScale: 3 }
    ]) expect(await save(bad), JSON.stringify(bad)).toEqual({ status: "invalid-request" });
    const paper = { c: 0, m: 0, y: -4, k: 0 };
    expect((await save({ symbols: [stoneRow, pathRow], paper, courseLineScale: 1.25 })).status).toBe("ok");
    const state = await readPrintLinkAsAdmin(db, owner);
    expect(state.status === "ok" && state.response.link).toMatchObject({ changedSymbols: 2, paperChanged: true, courseLineChanged: true,
      profile: { paper, courseLineScale: 1.25, symbols: [stoneRow, pathRow] } });
    const reread = await readPrintLinkView(db, key);
    expect(reread.status === "ok" && reread.response.changes).toEqual({ course: null, colors: [], symbols: [stoneRow, pathRow], paper, courseLineScale: 1.25 });
    const { rows: [entry] } = await pool.query<{ after: { colors: Record<string, unknown> } }>(
      "select after from audit_event where race_id = $1 and action = 'PRINT_LINK_COLORS'", [owner.raceId]);
    expect(entry!.after.colors).toEqual({ paper: { before: null, after: "0/0/-4/0" }, courseLineScale: { before: null, after: "1.25" },
      "206.0 scale": { before: null, after: "120" }, "206.0 element 1 diameter": { before: null, after: "0.5" },
      "505.0 dashLength": { before: null, after: "3" }, "505.0 dashGap": { before: null, after: "0.5" } });

    // Bara framsidorna: sidvalet följer bara med för en utskrift med baksidor; filnamnet säger vilket.
    const single = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: job, sides: "FRONT" } });
    if (single.status !== "ok") throw new Error("Inget jobb");
    const { rows: [plain] } = await pool.query<{ request: { sides?: string; profile: Record<string, unknown> } }>(
      "select request from course_setting_print_job where id = $1", [single.job.id]);
    expect(plain!.request.sides).toBeUndefined();
    expect(plain!.request.profile).toMatchObject({ paper, courseLineScale: 1.25 });
    expect(await work()).toBe("DONE");
    const fronts = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: duplexJob, sides: "FRONT" } });
    if (fronts.status !== "ok") throw new Error("Inget jobb");
    expect(fronts.job.label).toMatch(/\(framsidor\)$/);
    expect(await work()).toBe("DONE");
    const all = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: duplexJob } });
    if (all.status !== "ok") throw new Error("Inget jobb");
    expect(await work()).toBe("DONE");
    const jobs = await listPrintLinkJobs(db, key);
    const pages = (id: string) => jobs.status === "ok" ? jobs.jobs.find(row => row.id === id)?.pages : undefined;
    expect(pages(fronts.job.id)).toBeGreaterThan(0);
    expect(pages(fronts.job.id)!).toBeLessThan(pages(all.job.id)!);
    const file = await readPrintLinkJobPdf(db, { ...key, jobId: fronts.job.id });
    expect(file.status === "ok" && file.fileName).toMatch(/^tryck-\d{8}-\d{4}-framsidor\.pdf$/);
    // Bara tomma baksidor: sidvalet följer inte med (alla sidor, som utan val).
    const blank = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: blankBacks, sides: "BACK" } });
    if (blank.status !== "ok") throw new Error("Inget jobb");
    expect(blank.job.label).not.toMatch(/baksidor/);
    expect(await work()).toBe("DONE");
  });
  it("granskningen: tryckaren kan inte få in något annat än sina mått och färger, inte läsa annans och inte gå över gränserna", { timeout: 180_000 }, async () => {
    const owner = await race(), other = await race();
    const job = await doneJob(owner), otherJob = await doneJob(other);
    const marsh = SYMBOLS.find(symbol => symbol.code === "308.0")!;
    const created = await createPrintLinkAsAdmin(db, { ...owner, request: { formatVersion: 1, jobIds: [job], recipient: "", lastDay, colors: COLORS, symbols: SYMBOLS } });
    const otherLink = await createPrintLinkAsAdmin(db, { ...other, request: { formatVersion: 1, jobIds: [otherJob], recipient: "", lastDay, colors: COLORS, symbols: SYMBOLS } });
    if (created.status !== "ok" || otherLink.status !== "ok") throw new Error("Länken skapades inte");
    const key = { token: created.response.token, code: created.response.code, clientKey: ip(31) };
    const otherKey = { token: otherLink.response.token, code: otherLink.response.code, clientKey: ip(32) };
    const save = (extra: Record<string, unknown>) => savePrintLinkProfile(db, { ...key, request: { formatVersion: 1, course: null, colors: [], ...extra } });
    const row = (extra: Record<string, unknown>) => ({ symbols: [{ code: "308.0", name: marsh.name, ...extra }] });
    const many = (count: number) => Array.from({ length: count }, (_, index) => ({ code: `${900 + index}.0`, name: "x", lineWidth: 0.1 }));
    for (const bad of [
      // Annat än färger och mått: dölja, dekorfärg, layout, skala, egen profil.
      { colors: [{ ocadId: 4, cmyk: { c: 0, m: 0, y: 0, k: 0 }, lighten: 0, hidden: true }] },
      { colors: [{ ocadId: 4, cmyk: { c: 0, m: 0, y: 0, k: 0 }, lighten: 0, spot: { name: "X", overprint: true } }] },
      { layout: { kind: "PAGES", header: false } }, { printScale: 5000 }, { mapColors: [] }, { courseLayer: "TOP" }, { processColors: false },
      { course: { c: 0, m: 0, y: 0, k: 0 }, courseOverprint: false }, { course: { c: -1, m: 0, y: 0, k: 0 } },
      // Gränserna: bredd, avstånd, decimaler, raster mot kartans avstånd, okänd eller omdöpt symbol, ett mått symbolen inte har.
      row({ hatchWidth: 0.005 }), row({ hatchWidth: 5.5 }), row({ hatchSpacing: 25 }), row({ hatchWidth: 0.0805 }), row({ hatchWidth: 0.35 }),
      row({ hatchWidth: 0.2, hatchSpacing: 0.2 }), row({ lineWidth: 0.1 }), row({ elements: [{ index: 0, lineWidth: 0.1 }] }),
      { symbols: [{ code: "308.0", name: "Annat namn", hatchWidth: 0.08 }] }, { symbols: [{ code: "777.0", name: "Finns inte", lineWidth: 0.1 }] },
      { symbols: [{ code: "308.0", name: marsh.name, hatchWidth: 0.08 }, { code: "308", name: marsh.name, hatchSpacing: 0.33 }] },
      { courseLineScale: 0.4 }, { courseLineScale: 1.2345 }, { paper: { c: 0, m: 0, y: -31, k: 0 } }, { paper: { c: 0, m: 0, y: 0, k: 0, w: 1 } },
      // Enormt antal rader.
      { symbols: many(301) }, { colors: Array.from({ length: 501 }, () => ({ ocadId: 4, cmyk: { c: 0, m: 0, y: 0, k: 0 }, lighten: 0 })) },
      row({ elements: Array.from({ length: 101 }, (_, index) => ({ index, lineWidth: 0.1 })) })
    ]) expect(await save(bad), JSON.stringify(bad).slice(0, 200)).toEqual({ status: "invalid-request" });
    // Det tillåtna går igenom: «0,08/0,33» på sankmarken.
    expect((await save(row({ hatchWidth: 0.08, hatchSpacing: 0.33 }))).status).toBe("ok");
    // Jobbet: bara länkens utskrifter, inga andra fält i förfrågan, inte en annan tävlings jobb.
    for (const bad of [{ item: job, layout: { kind: "PAGES", header: false } }, { item: job, profile: {} }, { item: job, sides: "BOTH" }])
      expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), ...bad } })).toEqual({ status: "invalid-request" });
    expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: otherJob } })).toEqual({ status: "not-found" });
    const otherItem = (await readPrintLinkView(db, otherKey) as { response: { items: { id: string }[] } }).response.items[0]!.id;
    expect(await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: otherItem } })).toEqual({ status: "not-found" });
    const mine = await createPrintLinkJob(db, { ...key, request: { formatVersion: 1, requestId: randomUUID(), item: job } });
    if (mine.status !== "ok") throw new Error("Inget jobb");
    expect(await work()).toBe("DONE");
    // Den andra länken kan inte läsa den här länkens PDF, och ingen av dem arrangörernas.
    expect(await readPrintLinkJobPdf(db, { ...otherKey, jobId: mine.job.id })).toEqual({ status: "not-found" });
    expect(await readPrintLinkJobPdf(db, { ...otherKey, jobId: job })).toEqual({ status: "not-found" });
    expect(await readPrintLinkJobPdf(db, { ...key, jobId: otherJob })).toEqual({ status: "not-found" });
    // Fel kod och en annan länks kod nekas.
    expect((await readPrintLinkView(db, { ...key, code: otherKey.code === key.code ? "000000" : otherKey.code })).status).not.toBe("ok");
    // PDF:en har rastret 0,08/0,33 mm i 1:10 000 = 0,08 mm × 2,8346 pt/mm i kartans skala (kartfil.ocd är 1:10 000).
    const pdf = await readPrintLinkJobPdf(db, { ...key, jobId: mine.job.id });
    if (pdf.status !== "ok") throw new Error("Ingen PDF");
    expect(pdfText(pdf.pdf)).toMatch(/\b0\.227 w\b/);
  });
});
