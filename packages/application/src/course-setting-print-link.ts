import { isGuestAccount } from "./guest-account";
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  printLinkCreatedSchema, printLinkCreateRequestSchema, printLinkJobRequestSchema, printLinkJobSchema,
  printLinkProfileRequestSchema, printLinkStateSchema, printLinkViewSchema, type PrintLinkColor, type PrintLinkSymbol,
  type PrintLinkCreated, type PrintLinkItem, type PrintLinkJob, type PrintLinkState, type PrintLinkView
} from "@o-tid/contracts";
import {
  applyPrinterChanges, fitPrintSymbolOverride, hasPrinterChanges, layoutScaleOf, livePrintBase, NO_PRINTER_CHANGES, paperSizesFor, printScaleOf,
  printerChangesAllowed, printerProfileOn, raceVariantDifferences, storedPrinterChanges, symbolCodeKey, validatePrintProfile, type CourseSettingDocument, type PrinterChanges, type PrintProfile, type PrintSymbolOverride
} from "@o-tid/course-setting";
import { schema, type Database } from "@o-tid/database";
import { SYMBOL_DIMENSION_FIELDS } from "@o-tid/map-file";
import { isMapLinkToken, localRaceDate, mapLinkExpiresAt, mapLinkOpenJournaled, mapLinkStatus, raceTitle } from "@o-tid/domain";
import { consumeAccountRequestAllowance } from "./account-throttle";
import { courseSettingRead, courseSettingWrite, loadRow, type Failure, type ReadProof, type Transaction } from "./course-setting";
import { printJobSheets, printProfileFor } from "./course-setting-print-render";
import { ownerProfiles, profileOwner } from "./course-setting-print-link-owner";
import { rowContent } from "./map-content";
import type { RaceSessionProof } from "./race-session";
import { sha256Hex } from "./serialization";
import { loadRaceCourseControls } from "./race-course-controls";

/**
 * ADR-0231: tryckarens länk (tryckläget, steg 1), byggd som kartritarens länk (ADR-0214). Arrangören (ADMIN i banläggningen,
 * inte en gäst) väljer klara tryckjobb och skickar länken; den som trycker öppnar den utan konto med nyckeln och koden.
 *
 * - Nyckeln är 32 slumpade byte (base64url) och koden sex siffror; bara deras sha256 sparas och båda lämnas ut en gång.
 * - En länk per tävling som inte är avstängd; en ny stänger den förra. Den gäller till och med en dag i tävlingens tidszon.
 * - Ogiltig, okänd, avstängd, utgången och låst länk ger samma svar ("invalid"). Fel kod räknas på länken; efter
 *   `PRINT_LINK_MAX_FAILED_CODES` fel är den låst (arrangören skapar en ny).
 * - Ögonblicksbilden (förfrågan och dokument ur arrangörens jobb, kartans färger och arrangörens profil) tas när länken skapas.
 *   Tillägg 2026-11-30 («levande bas»): färgprofilen följer tävlingen – basen är arrangörens profil i tävlingens banläggning nu
 *   (`liveBaseOf`), ögonblicksbilden bara om den inte går att räkna fram. Tryckaren skickar bara sina ändringar; de sparas som
 *   ändringar (`changes`) och servern bygger profilen på basen (`applyPrinterChanges`) och prövar den (`printerChangesAllowed`).
 *   Hans PDF = arrangörens förfrågan och dokument ur ögonblicksbilden med hans profil; han kan inte ändra något annat.
 * - Hans PDF:er räknas inte mot arrangörens tre aktiva jobb och syns inte i arrangörens lista (de syns i panelen).
 * - Journalen: skapad, avstängd, öppnad (högst en gång i timmen), låst, färger sparade (före och efter) och PDF skapad.
 */
export const PRINT_LINK_REQUESTS_PER_IP_HOUR = 600;
export const PRINT_LINK_REQUESTS_PER_TOKEN_HOUR = 1200;
export const PRINT_LINK_MAX_FAILED_CODES = 10;
/** Tryckarens PDF:er: en åt gången och högst så många per dygn. */
export const PRINT_LINK_JOBS_PER_DAY = 30;

export interface PrintLinkLimits { readonly perIp: number; readonly perToken: number }
const DEFAULT_LIMITS: PrintLinkLimits = { perIp: PRINT_LINK_REQUESTS_PER_IP_HOUR, perToken: PRINT_LINK_REQUESTS_PER_TOKEN_HOUR };

export type LinkRow = typeof schema.courseSettingPrintLinks.$inferSelect;
const links = schema.courseSettingPrintLinks;
const jobs = schema.courseSettingPrintJobs;
const uuidPattern = /^[0-9a-f-]{36}$/;
const DAY_MS = 24 * 3600_000;

/** Ögonblicksbilden av ett av arrangörens jobb. */
interface StoredItem { id: string; label: string; kind: PrintLinkItem["kind"]; documentVersion: number; request: Record<string, unknown>; document: Record<string, unknown> }

const codeHash = (linkId: string, code: string) => sha256Hex(`print-link:${linkId}:${code}`);

/** En ny nyckel, en ny kod och nyckelns hash (bara hasharna sparas). */
export function newPrintLinkSecrets(): { token: string; tokenHash: string; code: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: sha256Hex(token), code: String(randomInt(0, 1_000_000)).padStart(6, "0") };
}

type Actor = { kind: "USER_ACCOUNT" | "COURSE_SETTING_PRINT_LINK"; id: string };
async function audit(tx: Transaction, raceId: string, linkId: string, action: string, actor: Actor, after: Record<string, unknown>, now: Date) {
  await tx.insert(schema.auditEvents).values({ raceId, entityType: "course_setting_print_link", entityId: linkId, action, actorKind: actor.kind,
    actorId: actor.id, after, createdAt: now });
}

function linkStatus(link: LinkRow, now: Date): "ACTIVE" | "EXPIRED" | "LOCKED" | "REVOKED" {
  const status = mapLinkStatus(link, now);
  return status === "ACTIVE" && link.failedCodes >= PRINT_LINK_MAX_FAILED_CODES ? "LOCKED" : status;
}

const itemsOf = (link: LinkRow) => link.items as unknown as StoredItem[];
const shownItems = (link: LinkRow): PrintLinkItem[] => itemsOf(link).map(item => {
  const scales = itemScales(item);
  return { id: item.id, label: item.label, kind: item.kind, printScale: scales.size === 1 ? [...scales][0]! : null,
    backs: realBacks(item), duplex: (item.request as { duplex?: unknown }).duplex === true, courseLineMm: courseLineMm(item, scales) };
});

/**
 * Har utskriften baksidor med något på (dubbelsidig med en banas del 2 eller löparens baksida)? Bara tomma baksidor (en bana
 * med ett ark i dubbelsidig utskrift) ger inget val av sidor. Antalet ark beror inte på kartans utbredning; vid fel: dubbelsidig.
 */
const backsMemo = new Map<string, boolean>();
function realBacks(item: StoredItem): boolean {
  if ((item.request as { duplex?: unknown }).duplex !== true) return false;
  const key = `${item.id}:${item.documentVersion}`;
  const known = backsMemo.get(key);
  if (known !== undefined) return known;
  let found = true;
  try {
    found = printJobSheets(item.document as unknown as CourseSettingDocument, item.request as never, undefined)
      .some(sheet => sheet.back === true && (sheet.frames.length > 0 || sheet.texts.length > 0 || sheet.images.length > 0
        || sheet.descriptions.length > 0 || sheet.boxes.length > 0 || (sheet.paperItems?.length ?? 0) > 0));
  } catch { found = true; }
  if (backsMemo.size > 500) backsMemo.clear();
  backsMemo.set(key, found);
  return found;
}

/** Utskriftens skalor (vald skala, layoutens, banans eller kartans); tom om dokumentet inte går att läsa. */
function itemScales(item: StoredItem): Set<number> {
  try {
    const document = item.document as unknown as CourseSettingDocument;
    const rows = (item.request as { items?: { course: string; printScale?: number; layout?: string }[] }).items ?? [];
    return new Set(rows.map(row => row.printScale ?? (row.layout ? layoutScaleOf(document, row.layout, row.course) : printScaleOf(document, row.course))));
  } catch { return new Set(); }
}
/** Steg 2b: banans linjebredd på papperet (mm, tre decimaler) med banläggningens utseende; null om skalorna skiljer. */
function courseLineMm(item: StoredItem, scales: ReadonlySet<number>): number | null {
  try {
    const widths = new Set([...scales].map(scale => Math.round(paperSizesFor(item.document as unknown as CourseSettingDocument, scale).line * 1000) / 1000));
    return widths.size === 1 && [...widths][0]! > 0 ? [...widths][0]! : null;
  } catch { return null; }
}
/**
 * Kartans skala som utskriften räknar med (banläggningens, `event.mapScale`): förstoringen i PDF:en är den skalan delad med
 * utskriftens, så raden «på papperet» måste räkna med samma tal (kartfilens skala kan skilja om .ppen-filen säger något annat).
 */
function mapScaleOf(link: LinkRow): number | null {
  const scale = (itemsOf(link)[0]?.document as { event?: { mapScale?: unknown } } | undefined)?.event?.mapScale;
  return typeof scale === "number" && scale > 0 ? scale : null;
}
/** Tryckarens ändringar: kolumnen `changes`, annars härledda ur gamla `profile` mot ögonblicksbilden (`storedPrinterChanges`). */
export const changesOf = (link: LinkRow): PrinterChanges => storedPrinterChanges(link);

/**
 * «Levande bas» (tillägg 2026-11-30): arrangörens profil som den är i tävlingen nu, räknad som när länken skapades
 * (`printProfileFor` med tävlingens nuvarande banläggning och det första jobbets förfrågan). Ögonblicksbilden om banläggningen
 * eller profilen inte finns. `live` = basen kommer från tävlingen.
 */
export async function liveBaseOf(tx: Transaction, link: LinkRow): Promise<{ base: PrintProfile; live: boolean }> {
  const row = await loadRow(tx, link.raceId);
  const first = itemsOf(link)[0];
  return livePrintBase(() => row && first ? printProfileFor(row.document as unknown as CourseSettingDocument,
    first.request as unknown as Parameters<typeof printProfileFor>[1]) : undefined, link.baseProfile);
}

/** Tryckarens profil nu: hans ändringar på den levande basen (basen om han inte ändrat något); undefined om de inte går att lägga på. */
async function currentProfileOf(tx: Transaction, link: LinkRow): Promise<{ base: PrintProfile; profile: PrintProfile | undefined; live: boolean }> {
  const { base, live } = await liveBaseOf(tx, link);
  const changes = changesOf(link);
  return { base, live, profile: hasPrinterChanges(changes) ? printerProfileOn(base, changes) : base };
}

const jobColumns = { id: jobs.id, label: jobs.label, status: jobs.status, createdAt: jobs.createdAt, finishedAt: jobs.finishedAt,
  pages: jobs.pages, byteLength: jobs.byteLength, error: jobs.error };
async function linkJobs(tx: Transaction, linkId: string): Promise<PrintLinkJob[]> {
  const rows = await tx.select(jobColumns).from(jobs).where(eq(jobs.printLinkId, linkId)).orderBy(desc(jobs.createdAt)).limit(20);
  return rows.map(row => printLinkJobSchema.parse({ ...row, createdAt: row.createdAt.toISOString(), finishedAt: row.finishedAt?.toISOString() ?? null }));
}

async function raceDates(tx: Transaction, raceId: string, now: Date)
  : Promise<{ raceDate: string; today: string; timeZone: string; name: string } | undefined> {
  const [row] = await tx.select({ raceDate: schema.races.raceDate, timeZone: schema.events.timeZone, raceName: schema.races.name,
    eventName: schema.events.name }).from(schema.races).innerJoin(schema.events, eq(schema.events.id, schema.races.eventId))
    .where(eq(schema.races.id, raceId));
  return row && { raceDate: row.raceDate, today: localRaceDate(now, row.timeZone), timeZone: row.timeZone, name: raceTitle(row.eventName, row.raceName) };
}

async function openLink(tx: Transaction, raceId: string): Promise<LinkRow | undefined> {
  const [row] = await tx.select().from(links).where(and(eq(links.raceId, raceId), isNull(links.revokedAt))).orderBy(desc(links.createdAt)).limit(1);
  return row;
}

async function stateOf(tx: Transaction, raceId: string, actorId: string, now: Date): Promise<PrintLinkState | undefined> {
  const dates = await raceDates(tx, raceId, now);
  if (!dates) return undefined;
  const link = await openLink(tx, raceId);
  const status = link ? linkStatus(link, now) : undefined;
  const changes = link ? changesOf(link) : NO_PRINTER_CHANGES;
  return printLinkStateSchema.parse({ formatVersion: 1, raceId, raceDate: dates.raceDate, today: dates.today,
    link: link && status !== "REVOKED" ? { status, createdAt: link.createdAt.toISOString(), expiresAt: link.expiresAt.toISOString(),
      recipient: link.recipient, lastOpenedAt: link.lastOpenedAt?.toISOString() ?? null, items: shownItems(link),
      changedColors: changes.colors.length, courseChanged: changes.course !== null, profileUpdatedAt: link.profileUpdatedAt?.toISOString() ?? null,
      changedSymbols: changes.symbols?.length ?? 0, paperChanged: (changes.paper ?? null) !== null, courseLineChanged: (changes.courseLineScale ?? null) !== null,
      jobs: await linkJobs(tx, link.id), profile: hasPrinterChanges(changes) ? (await currentProfileOf(tx, link)).profile ?? null : null } : null,
    profiles: await ownerProfiles(tx, await profileOwner(tx, raceId, link?.createdBy ?? actorId)) });
}

/** Länkens läge för arrangören (ADMIN). */
export async function readPrintLinkAsAdmin(db: Database, input: ReadProof, now = new Date())
  : Promise<Failure | { status: "ok"; response: PrintLinkState }> {
  return courseSettingRead(db, input, now, async (tx, raceId, principal) => {
    const state = await stateOf(tx, raceId, principal.accountId, now);
    return state ? { status: "ok" as const, response: state } : { status: "not-found" as const };
  }, "ADMIN");
}

async function revokeOpen(tx: Transaction, raceId: string, actorId: string, now: Date, replaced: boolean): Promise<number> {
  const revoked = await tx.update(links).set({ revokedAt: now, revokedBy: actorId })
    .where(and(eq(links.raceId, raceId), isNull(links.revokedAt))).returning({ id: links.id });
  for (const row of revoked) await audit(tx, raceId, row.id, "PRINT_LINK_REVOKED", { kind: "USER_ACCOUNT", id: actorId }, { replaced }, now);
  return revoked.length;
}

/**
 * "Skicka till tryck": ny länk med ögonblicksbilden av de valda klara jobben (samma profil). Den förra länken stängs av.
 * Nyckeln och koden lämnas ut bara här. `conflict` = jobben har olika profiler.
 */
export async function createPrintLinkAsAdmin(db: Database, input: RaceSessionProof & { request: unknown }, now = new Date())
  : Promise<Failure | { status: "conflict" } | { status: "ok"; response: PrintLinkCreated }> {
  const parsed = printLinkCreateRequestSchema.safeParse(input.request);
  if (!parsed.success || new Set(parsed.data.jobIds).size !== parsed.data.jobIds.length
    || new Set(parsed.data.colors.map(color => color.ocadId)).size !== parsed.data.colors.length) return { status: "invalid-request" };
  const request = parsed.data;
  return courseSettingWrite(db, input, now, "ADMIN", async (tx, raceId, actorId) => {
    // Demoläget del 2: en gäst skickar inga länkar utåt.
    if (await isGuestAccount(tx, actorId)) return { status: "forbidden" as const };
    const dates = await raceDates(tx, raceId, now);
    if (!dates) return { status: "not-found" as const };
    const expiresAt = mapLinkExpiresAt(request.lastDay, dates.timeZone);
    if (!expiresAt || expiresAt.getTime() <= now.getTime()) return { status: "invalid-request" as const };
    const rows = await tx.select({ id: jobs.id, label: jobs.label, kind: jobs.kind, documentVersion: jobs.documentVersion, request: jobs.request,
      document: jobs.document }).from(jobs).where(and(eq(jobs.raceId, raceId), inArray(jobs.id, request.jobIds), eq(jobs.status, "DONE"),
      isNull(jobs.printLinkId)));
    if (rows.length !== request.jobIds.length) return { status: "not-found" as const };
    const ordered = request.jobIds.map(id => rows.find(row => row.id === id)!);
    let base: PrintProfile;
    try {
      const profiles = ordered.map(row => printProfileFor(row.document as unknown as CourseSettingDocument,
        row.request as unknown as Parameters<typeof printProfileFor>[1]));
      base = validatePrintProfile(profiles[0]);
      if (profiles.some(profile => JSON.stringify(profile) !== JSON.stringify(base))) return { status: "conflict" as const };
    } catch { return { status: "invalid-request" as const }; }
    const replaced = await revokeOpen(tx, raceId, actorId, now, true);
    const { token, tokenHash, code } = newPrintLinkSecrets();
    const id = randomUUID();
    const items: StoredItem[] = ordered.map(row => ({ id: row.id, label: row.label, kind: row.kind, documentVersion: row.documentVersion,
      request: row.request, document: row.document }));
    await tx.insert(links).values({ id, raceId, tokenHash, codeHash: codeHash(id, code), recipient: request.recipient, createdBy: actorId,
      createdAt: now, expiresAt, items: items as unknown as Record<string, unknown>[], colors: request.colors as unknown as Record<string, unknown>[],
      symbols: (request.symbols ?? []) as unknown as Record<string, unknown>[],
      baseProfile: base as unknown as Record<string, unknown> });
    await audit(tx, raceId, id, "PRINT_LINK_CREATED", { kind: "USER_ACCOUNT", id: actorId }, { expiresAt: expiresAt.toISOString(),
      jobs: request.jobIds, colors: request.colors.length, profile: base.id, replacedLinks: replaced }, now);
    const state = await stateOf(tx, raceId, actorId, now);
    return { status: "ok" as const, response: printLinkCreatedSchema.parse({ ...state, token, code }) };
  });
}

/** "Stäng av länken": gäller från nästa anrop. */
export async function revokePrintLinkAsAdmin(db: Database, input: RaceSessionProof, now = new Date())
  : Promise<Failure | { status: "ok"; response: PrintLinkState }> {
  return courseSettingWrite(db, input, now, "ADMIN", async (tx, raceId, actorId) => {
    await revokeOpen(tx, raceId, actorId, now, false);
    const state = await stateOf(tx, raceId, actorId, now);
    return state ? { status: "ok" as const, response: state } : { status: "not-found" as const };
  });
}

// --- Med länken (utan konto) ---

export interface PrintLinkInput {
  readonly token: string;
  readonly code: string;
  /** Klientens adress; sparas bara som HMAC i spärren. */
  readonly clientKey: string;
  readonly limits?: PrintLinkLimits;
}
export type PrintLinkFailure = { status: "invalid" } | { status: "rate-limited" } | { status: "code" };

/**
 * Spärren (IP och länk), länken och koden. En länk som inte gäller svarar alltid "invalid". Fel kod räknas på länken (i
 * samma transaktion, som sparas) och ger "code"; den tionde låser länken. Raden låses, så att avstängningen väntar.
 */
export async function withLink<T>(db: Database, input: PrintLinkInput, now: Date, use: (tx: Transaction, link: LinkRow) => Promise<T>)
  : Promise<PrintLinkFailure | T> {
  const limits = input.limits ?? DEFAULT_LIMITS;
  return db.transaction(async tx => {
    if (!await consumeAccountRequestAllowance(tx, { scope: "PRINT_LINK_IP", key: input.clientKey, limit: limits.perIp }, now)) {
      return { status: "rate-limited" as const };
    }
    if (!isMapLinkToken(input.token)) return { status: "invalid" as const };
    const tokenHash = sha256Hex(input.token);
    if (!await consumeAccountRequestAllowance(tx, { scope: "PRINT_LINK_TOKEN", key: tokenHash, limit: limits.perToken }, now)) {
      return { status: "rate-limited" as const };
    }
    const [link] = await tx.select().from(links).where(eq(links.tokenHash, tokenHash)).for("update");
    if (!link || linkStatus(link, now) !== "ACTIVE") return { status: "invalid" as const };
    const given = Buffer.from(codeHash(link.id, /^\d{6}$/.test(input.code) ? input.code : "x"), "hex");
    if (!timingSafeEqual(given, Buffer.from(link.codeHash, "hex"))) {
      const failed = link.failedCodes + 1;
      await tx.update(links).set({ failedCodes: failed }).where(eq(links.id, link.id));
      if (failed >= PRINT_LINK_MAX_FAILED_CODES) {
        await audit(tx, link.raceId, link.id, "PRINT_LINK_LOCKED", { kind: "COURSE_SETTING_PRINT_LINK", id: link.id }, { failedCodes: failed }, now);
        return { status: "invalid" as const };
      }
      return { status: "code" as const };
    }
    return use(tx, link);
  });
}

async function mapOf(tx: Transaction, raceId: string): Promise<{ sha256: string } | null> {
  const [row] = await tx.select({ sha256: schema.raceMapSources.sha256, locked: schema.raceMapSources.sourceDownloadLocked })
    .from(schema.raceMapSources).where(eq(schema.raceMapSources.raceId, raceId));
  return row && !row.locked ? { sha256: row.sha256 } : null;
}

/** Tryckarens sida: utskrifterna, färgtabellen, hans ändringar, kartan och hans PDF:er. Räknas som att länken öppnades. */
export async function readPrintLinkView(db: Database, input: PrintLinkInput, now = new Date())
  : Promise<PrintLinkFailure | { status: "ok"; response: PrintLinkView }> {
  return withLink(db, input, now, async (tx, link) => {
    if (mapLinkOpenJournaled(link.lastOpenedAt, now)) {
      await audit(tx, link.raceId, link.id, "PRINT_LINK_OPENED", { kind: "COURSE_SETTING_PRINT_LINK", id: link.id }, {}, now);
    }
    await tx.update(links).set({ lastOpenedAt: now }).where(eq(links.id, link.id));
    const dates = await raceDates(tx, link.raceId, now);
    const { base } = await liveBaseOf(tx, link);
    return { status: "ok" as const, response: printLinkViewSchema.parse({ formatVersion: 1, raceName: dates?.name ?? "",
      expiresAt: link.expiresAt.toISOString(), items: shownItems(link), colors: link.colors as unknown as PrintLinkColor[],
      symbols: link.symbols as unknown as PrintLinkSymbol[], mapScale: mapScaleOf(link),
      baseProfile: base, changes: changesOf(link), profileUpdatedAt: link.profileUpdatedAt?.toISOString() ?? null,
      map: await mapOf(tx, link.raceId), jobs: await linkJobs(tx, link.id),
      profiles: (await ownerProfiles(tx, await profileOwner(tx, link.raceId, link.createdBy))).map(({ id, name, updatedAt }) => ({ id, name, updatedAt })) }) };
  });
}

/** Tryckarens PDF:er (läget medan de skapas). */
export async function listPrintLinkJobs(db: Database, input: PrintLinkInput, now = new Date())
  : Promise<PrintLinkFailure | { status: "ok"; jobs: PrintLinkJob[] }> {
  return withLink(db, input, now, async (tx, link) => ({ status: "ok" as const, jobs: await linkJobs(tx, link.id) }));
}

/** Kartfilen för förhandsvisningen (inte om den är nedladdningsspärrad). `ifNoneMatch` = hashen webbläsaren redan har. */
export async function readPrintLinkMapFile(db: Database, input: PrintLinkInput & { ifNoneMatch?: string | undefined }, now = new Date())
  : Promise<PrintLinkFailure | { status: "not-found" } | { status: "forbidden" } | { status: "not-modified"; sha256: string }
    | { status: "ok"; sha256: string; format: "OCD" | "OMAP"; file: Buffer }> {
  return withLink(db, input, now, async (tx, link) => {
    const [row] = await tx.select({ format: schema.raceMapSources.format, sha256: schema.raceMapSources.sha256, inline: schema.raceMapSources.file,
      contentSha256: schema.raceMapSources.contentSha256, sourceDownloadLocked: schema.raceMapSources.sourceDownloadLocked })
      .from(schema.raceMapSources).where(eq(schema.raceMapSources.raceId, link.raceId));
    if (!row) return { status: "not-found" as const };
    if (row.sourceDownloadLocked) return { status: "forbidden" as const };
    if (input.ifNoneMatch === row.sha256) return { status: "not-modified" as const, sha256: row.sha256 };
    const file = await rowContent(tx, row);
    return file ? { status: "ok" as const, sha256: row.sha256, format: row.format, file } : { status: "not-found" as const };
  });
}

const changedText = (cmyk: { c: number; m: number; y: number; k: number }, lighten?: number) =>
  `${cmyk.c}/${cmyk.m}/${cmyk.y}/${cmyk.k}${lighten ? ` ${lighten > 0 ? "+" : ""}${lighten}` : ""}`;

/**
 * Sparar tryckarens ändringar i länken: kartfärgerna måste finnas i länkens tabell; servern bygger profilen och prövar att inget
 * annat ändrats. Journalen får före och efter per färg. Används av «sparas automatiskt» och «Öppna profil…».
 */
export async function storePrinterChanges(tx: Transaction, link: LinkRow, changes: PrinterChanges, now: Date, via?: string)
  : Promise<"ok" | "invalid-request"> {
  const known = new Set((link.colors as unknown as PrintLinkColor[]).map(color => color.ocadId));
  const ids = changes.colors.map(color => color.ocadId);
  if (new Set(ids).size !== ids.length || ids.some(id => !known.has(id))) return "invalid-request";
  const sideIds = (changes.courseSides ?? []).map(row => row.ocadId);
  if (new Set(sideIds).size !== sideIds.length || sideIds.some(id => !known.has(id))) return "invalid-request";
  if (!symbolsFit(link.symbols as unknown as PrintLinkSymbol[], changes.symbols ?? [])) return "invalid-request";
  const { base } = await liveBaseOf(tx, link);
  const next = applyPrinterChanges(base, changes);
  if (!printerChangesAllowed(base, next)) return "invalid-request";
  try { validatePrintProfile(next); } catch { return "invalid-request"; }
  const before = changesOf(link);
  const diff: Record<string, { before: string | null; after: string | null }> = {};
  const text = (value: PrinterChanges, id: number) => { const row = value.colors.find(color => color.ocadId === id); return row ? changedText(row.cmyk, row.lighten) : null; };
  for (const id of new Set([...before.colors.map(color => color.ocadId), ...ids])) {
    if (text(before, id) !== text(changes, id)) diff[String(id)] = { before: text(before, id), after: text(changes, id) };
  }
  const courseBefore = before.course ? changedText(before.course) : null, courseAfter = changes.course ? changedText(changes.course) : null;
  if (courseBefore !== courseAfter) diff.course = { before: courseBefore, after: courseAfter };
  const paperText = (value: PrinterChanges) => value.paper ? changedText(value.paper) : null;
  if (paperText(before) !== paperText(changes)) diff.paper = { before: paperText(before), after: paperText(changes) };
  const lineText = (value: PrinterChanges) => value.courseLineScale != null ? String(value.courseLineScale) : null;
  if (lineText(before) !== lineText(changes)) diff.courseLineScale = { before: lineText(before), after: lineText(changes) };
  const outlineText = (value: PrinterChanges) => value.numberOutlineMm != null ? String(value.numberOutlineMm) : null;
  if (outlineText(before) !== outlineText(changes)) diff.numberOutlineMm = { before: outlineText(before), after: outlineText(changes) };
  // Banans sida per färg ("12 side"): OVER, UNDER eller null (arrangörens).
  const sideText = (value: PrinterChanges, id: number) => value.courseSides?.find(row => row.ocadId === id)?.side ?? null;
  for (const id of new Set([...(before.courseSides ?? []), ...(changes.courseSides ?? [])].map(row => row.ocadId))) {
    if (sideText(before, id) !== sideText(changes, id)) diff[`${id} side`] = { before: sideText(before, id), after: sideText(changes, id) };
  }
  // Symbolernas mått: före och efter per mått ("308.0 hatchWidth", "308.1 element 1 lineWidth").
  for (const [key, values] of symbolMeasures(before.symbols, changes.symbols)) if (values.before !== values.after) diff[key] = values;
  const empty = !hasPrinterChanges(changes);
  // `changes` är sanningen; `profile` (profilen på basen när han sparade) skrivs för den som läser den gamla kolumnen.
  await tx.update(links).set({ changes: changes as unknown as Record<string, unknown>, profile: empty ? null : next as unknown as Record<string, unknown>,
    profileUpdatedAt: now }).where(eq(links.id, link.id));
  if (Object.keys(diff).length > 0) {
    await audit(tx, link.raceId, link.id, "PRINT_LINK_COLORS", { kind: "COURSE_SETTING_PRINT_LINK", id: link.id },
      { colors: diff, ...(via ? { via } : {}) }, now);
  }
  return "ok";
}

/** Symbolernas mått som text per nyckel ("309.0 symbolSpacing", "308.1 element 1 lineWidth"), före och efter. */
function symbolMeasures(before: readonly PrintSymbolOverride[] | undefined, after: readonly PrintSymbolOverride[] | undefined)
  : Map<string, { before: string | null; after: string | null }> {
  const out = new Map<string, { before: string | null; after: string | null }>();
  const add = (rows: readonly PrintSymbolOverride[] | undefined, side: "before" | "after") => {
    for (const row of rows ?? []) {
      const put = (key: string, value: number) => {
        const entry = out.get(key) ?? { before: null, after: null };
        entry[side] = String(value); out.set(key, entry);
      };
      const code = symbolCodeKey(row.code);
      for (const field of SYMBOL_DIMENSION_FIELDS) if (row[field] !== undefined) put(`${code} ${field}`, row[field]);
      for (const item of row.elements ?? []) {
        if (item.lineWidth !== undefined) put(`${code} element ${item.index + 1} lineWidth`, item.lineWidth);
        if (item.diameter !== undefined) put(`${code} element ${item.index + 1} diameter`, item.diameter);
      }
    }
  };
  add(before, "before"); add(after, "after");
  return out;
}

/**
 * Symbolernas mått passar länkens karta: symbolen finns med samma namn, en gång, och raden har bara symbolens ändringsbara mått
 * och element (`fitPrintSymbolOverride`, som också prövar rastret och strecken mot kartans värden). Gränserna prövas av
 * `printerChangesAllowed`.
 */
function symbolsFit(symbols: readonly PrintLinkSymbol[], rows: readonly PrintSymbolOverride[]): boolean {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = symbolCodeKey(row.code);
    const symbol = symbols.find(item => symbolCodeKey(item.code) === key);
    if (!symbol || symbol.name !== row.name || seen.has(key)) return false;
    seen.add(key);
    const fitted = fitPrintSymbolOverride(row, symbol);
    if (!fitted.row || fitted.dropped.length > 0) return false;
  }
  return true;
}

/** Tryckarens färger (sparas automatiskt). Bara ändringarna läses: CMYK och ljushet per kartfärg och banans CMYK. */
export async function savePrintLinkProfile(db: Database, input: PrintLinkInput & { request: unknown }, now = new Date())
  : Promise<PrintLinkFailure | { status: "invalid-request" } | { status: "ok"; profileUpdatedAt: string }> {
  const parsed = printLinkProfileRequestSchema.safeParse(input.request);
  if (!parsed.success) return { status: "invalid-request" };
  const changes: PrinterChanges = { course: parsed.data.course, colors: parsed.data.colors, symbols: parsed.data.symbols ?? [],
    ...(parsed.data.paper ? { paper: parsed.data.paper } : {}), ...(parsed.data.courseLineScale != null ? { courseLineScale: parsed.data.courseLineScale } : {}),
    ...(parsed.data.numberOutlineMm != null ? { numberOutlineMm: parsed.data.numberOutlineMm } : {}),
    ...((parsed.data.courseSides?.length ?? 0) > 0 ? { courseSides: parsed.data.courseSides } : {}) };
  return withLink(db, input, now, async (tx, link) => await storePrinterChanges(tx, link, changes, now) === "ok"
    ? { status: "ok" as const, profileUpdatedAt: now.toISOString() } : { status: "invalid-request" as const });
}

/**
 * "Skapa PDF" för en utskrift i länken: arrangörens förfrågan och dokument ur ögonblicksbilden med tryckarens profil, i samma
 * kö som arrangörens. En åt gången och högst `PRINT_LINK_JOBS_PER_DAY` per dygn; samma `requestId` igen ger samma jobb.
 */
export async function createPrintLinkJob(db: Database, input: PrintLinkInput & { request: unknown }, now = new Date())
  : Promise<PrintLinkFailure | { status: "invalid-request" } | { status: "not-found" } | { status: "busy" } | { status: "conflict" }
    | { status: "variant-differs" } | { status: "ok"; job: PrintLinkJob; created: boolean }> {
  const parsed = printLinkJobRequestSchema.safeParse(input.request);
  if (!parsed.success) return { status: "invalid-request" };
  const request = parsed.data;
  return withLink(db, input, now, async (tx, link) => {
    const item = itemsOf(link).find(row => row.id === request.item);
    if (!item) return { status: "not-found" as const };
    const [existing] = await tx.select({ ...jobColumns, printLinkId: jobs.printLinkId }).from(jobs)
      .where(and(eq(jobs.raceId, link.raceId), eq(jobs.requestId, request.requestId)));
    if (existing) {
      const { printLinkId, ...shown } = existing;
      if (printLinkId !== link.id) return { status: "conflict" as const };
      return { status: "ok" as const, created: false, job: printLinkJobSchema.parse({ ...shown,
        createdAt: shown.createdAt.toISOString(), finishedAt: shown.finishedAt?.toISOString() ?? null }) };
    }
    const [active] = await tx.select({ n: sql<number>`count(*)::int` }).from(jobs)
      .where(and(eq(jobs.printLinkId, link.id), inArray(jobs.status, ["QUEUED", "RUNNING"])));
    const [today] = await tx.select({ n: sql<number>`count(*)::int` }).from(jobs)
      .where(and(eq(jobs.printLinkId, link.id), gte(jobs.createdAt, new Date(now.getTime() - DAY_MS))));
    if ((active?.n ?? 0) > 0 || (today?.n ?? 0) >= PRINT_LINK_JOBS_PER_DAY) return { status: "busy" as const };
    // Ägaren 2026-12-01: utskriften är en ögonblicksbild; har tävlingens banor ändrats sedan dess skrivs den inte ut.
    const stored = (item.request as { items?: { course: string; variant?: string; runner?: unknown; className?: string }[] }).items ?? [];
    const raceItems = stored.filter(row => row.variant || row.runner || row.className);
    if (raceItems.length > 0 && raceVariantDifferences(item.document as unknown as CourseSettingDocument,
      await loadRaceCourseControls(tx, link.raceId), raceItems).length > 0) return { status: "variant-differs" as const };
    // Arrangörens profil i tävlingen nu med tryckarens ändringar ovanpå, prövad igen (bara arrangörens profil eller en med hans ändringar).
    const { base, profile, live } = await currentProfileOf(tx, link);
    if (!profile || !printerChangesAllowed(base, profile)) return { status: "invalid-request" as const };
    const id = randomUUID();
    const sides = request.sides && realBacks(item) ? request.sides : undefined;
    const label = `Tryckaren: ${item.label}${sides === "FRONT" ? " (framsidor)" : sides === "BACK" ? " (baksidor)" : ""}`.slice(0, 500);
    const [created] = await tx.insert(jobs).values({ id, raceId: link.raceId, requestId: request.requestId, kind: item.kind, status: "QUEUED", label,
      request: { ...item.request, requestId: request.requestId, profile, warningsConfirmed: true, ...(sides ? { sides } : {}) }, document: item.document,
      documentVersion: item.documentVersion, createdAt: now, createdBy: link.createdBy, printLinkId: link.id }).returning(jobColumns);
    await audit(tx, link.raceId, link.id, "PRINT_LINK_JOB_CREATED", { kind: "COURSE_SETTING_PRINT_LINK", id: link.id },
      { job: id, item: item.id, changedColors: changesOf(link).colors.length, liveBase: live, ...(sides ? { sides } : {}) }, now);
    return { status: "ok" as const, created: true, job: printLinkJobSchema.parse({ ...created!, createdAt: created!.createdAt.toISOString(),
      finishedAt: created!.finishedAt?.toISOString() ?? null }) };
  });
}

/** Tryckarens PDF (bara länkens egna jobb). Länken prövas i en transaktion; PDF:en läses efteråt i en egen fråga. */
export async function readPrintLinkJobPdf(db: Database, input: PrintLinkInput & { jobId: string }, now = new Date())
  : Promise<PrintLinkFailure | { status: "not-found" } | { status: "ok"; pdf: Uint8Array; fileName: string }> {
  if (!uuidPattern.test(input.jobId)) return { status: "not-found" };
  const found = await withLink(db, input, now, async (tx, link) => {
    const [row] = await tx.select({ createdAt: jobs.createdAt, hasPdf: sql<boolean>`${jobs.pdf} is not null`, sides: sql<string | null>`${jobs.request}->>'sides'` })
      .from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.printLinkId, link.id), eq(jobs.status, "DONE")));
    return row?.hasPdf ? { status: "found" as const, linkId: link.id, createdAt: row.createdAt, sides: row.sides } : { status: "not-found" as const };
  });
  if (found.status !== "found") return found;
  const [row] = await db.select({ pdf: jobs.pdf }).from(jobs)
    .where(and(eq(jobs.id, input.jobId), eq(jobs.printLinkId, found.linkId), eq(jobs.status, "DONE")));
  if (!row?.pdf) return { status: "not-found" };
  const stamp = found.createdAt.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const side = found.sides === "FRONT" ? "-framsidor" : found.sides === "BACK" ? "-baksidor" : "";
  return { status: "ok", pdf: row.pdf as Uint8Array, fileName: `tryck-${stamp}${side}.pdf` };
}
