import { randomUUID } from "node:crypto";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import {
  CLUB_ARCHIVE_COURSE_FILE_MAX_BYTES, CLUB_ARCHIVE_MAP_MAX_BYTES, CLUB_IMPORT_TOKEN_PATTERN, clubImportBatchRequestSchema, clubImportCheckRequestSchema,
  type ClubImportBatchResponse, type ClubImportCheckResponse, type ClubImportContentResponse, type ClubImportCourseFile, SHA256_HEX_PATTERN
} from "@o-tid/contracts";
import { courseSummaries, readPpen } from "@o-tid/course-setting";
import { schema, type ClubCourseFileSummary, type Database } from "@o-tid/database";
import { decodeIofXml, parseIofXml } from "@o-tid/iof-xml";
import { clubJournal, clubMembership, clubRoleAtLeast, requireClubRole, type ClubProof, type ClubTransaction } from "./club-access";
import { importTokenHash } from "./clubs";
import { clubArchiveQuotaProblem, discardStagedMapContent, lockClubQuota, mapStorageQuota, stageMapContent, storeMapContent, type MapQuotaExceeded,
  type MapStorageQuota } from "./map-content";
import { mapFileFormatOf } from "./race-map-source";
import { UUID_PATTERN, sha256Hex } from "./serialization";
import type { DbExecutor } from "./snapshot";
import { assertHeavyWrite } from "./heavy-writes";

/**
 * ADR-0194 beslut 6–7: importens anrop från ägarens dator. Nyckeln (inte en inloggning) i `Authorization: Bearer`; kontot som
 * skapade den måste fortfarande vara ägare eller administratör i klubben. ADR-0204: samma anrop från webbläsaren med
 * inloggningen (`session`, CSRF krävs) och samma roll. Kartfilerna strömmas till kartinnehållet (ADR-0189) och räknas mot
 * kontots kvot; träningarna och banfilerna tas emot som JSON. Allt är idempotent.
 */
export type ImportFailure = { status: "unauthorized" | "forbidden" | "invalid-request" | "not-found" };
type Importer = { status: "ok"; accountId: string; clubId: string; clubName: string };
/** Vem som importerar: importnyckeln (kommandot) eller inloggningen (webbläsaren). */
export type ImportCaller = { readonly token: string | null; readonly session?: undefined } | { readonly session: ClubProof; readonly token?: undefined };

/** Nyckeln ur `Authorization`, eller null. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return match && CLUB_IMPORT_TOKEN_PATTERN.test(match[1]!) ? match[1]! : null;
}

/**
 * Nyckeln är bunden till en klubb: `clubId` saknas = klubben ur nyckeln (importverktyget frågar först vilken klubb nyckeln
 * hör till, så att `--club` inte behövs). Med `clubId` måste den stämma.
 */
export async function authenticateImportToken(tx: DbExecutor, input: { token: string | null; clubId?: string | undefined }, now: Date)
  : Promise<ImportFailure | Importer> {
  if (!input.token || (input.clubId !== undefined && !UUID_PATTERN.test(input.clubId))) return { status: "unauthorized" };
  const [row] = await tx.select({ id: schema.clubImportTokens.id, clubId: schema.clubImportTokens.clubId, accountId: schema.clubImportTokens.accountId,
    clubName: schema.clubs.name }).from(schema.clubImportTokens).innerJoin(schema.clubs, eq(schema.clubs.id, schema.clubImportTokens.clubId))
    .where(and(eq(schema.clubImportTokens.tokenSha256, importTokenHash(input.token)), isNull(schema.clubImportTokens.revokedAt),
      gt(schema.clubImportTokens.expiresAt, now)));
  if (!row || (input.clubId !== undefined && row.clubId !== input.clubId)) return { status: "unauthorized" };
  const member = await clubMembership(tx, { accountId: row.accountId, clubId: row.clubId }, "share");
  if (!member || !clubRoleAtLeast(member.role, "ADMIN")) return { status: "unauthorized" };
  await tx.update(schema.clubImportTokens).set({ lastUsedAt: now }).where(eq(schema.clubImportTokens.id, row.id));
  return { status: "ok", accountId: row.accountId, clubId: row.clubId, clubName: row.clubName };
}

/**
 * Importören för ett anrop: nyckeln (bunden till en klubb) eller inloggningen med minst rollen administratör i `clubId`
 * (samma kontroll som arkivets andra skrivningar, `requireClubRole`).
 */
export async function authenticateImporter(tx: ClubTransaction, input: ImportCaller & { clubId: string }, now: Date): Promise<ImportFailure | Importer> {
  if (!input.session) return authenticateImportToken(tx, { token: input.token, clubId: input.clubId }, now);
  const member = await requireClubRole(tx, { ...input.session, clubId: input.clubId }, "ADMIN", now, true);
  if (member.status !== "ok") {
    return { status: member.status === "forbidden" || member.status === "not-found" || member.status === "invalid-request" ? member.status : "unauthorized" };
  }
  const [club] = await tx.select({ name: schema.clubs.name }).from(schema.clubs).where(eq(schema.clubs.id, member.clubId));
  if (!club) return { status: "not-found" };
  return { status: "ok", accountId: member.accountId, clubId: member.clubId, clubName: club.name };
}

/** Klubben som nyckeln hör till (id och namn), för importverktyget innan något skickas. */
export async function importTokenClub(db: Database, input: { token: string | null }, now = new Date())
  : Promise<ImportFailure | { status: "ok"; clubId: string; clubName: string }> {
  return db.transaction(async tx => {
    const importer = await authenticateImportToken(tx, { token: input.token }, now);
    return importer.status === "ok" ? { status: "ok", clubId: importer.clubId, clubName: importer.clubName } as const : importer;
  });
}

/**
 * Vilka kartfiler servern redan har för klubben (eller som kontot själv har laddat upp). Annat innehåll på servern nämns inte,
 * så att en nyckel inte kan användas för att fråga om andras kartor; en ny uppladdning av samma innehåll kostar ingenting.
 */
export async function importCheck(db: Database, input: ImportCaller & { clubId: string; request: unknown }, now = new Date())
  : Promise<ImportFailure | { status: "ok"; response: ClubImportCheckResponse }> {
  const parsed = clubImportCheckRequestSchema.safeParse(input.request);
  return db.transaction(async tx => {
    const importer = await authenticateImporter(tx, input, now);
    if (importer.status !== "ok") return importer;
    // Inloggningen och behörigheten prövas före kroppen (städrundan 2026-11-07): utloggad får 401, inte 400.
    if (!parsed.success) return { status: "invalid-request" } as const;
    const wanted = [...new Set(parsed.data.sha256)];
    const known = wanted.length === 0 ? [] : (await tx.execute<{ sha256: string }>(sql`select c.sha256 from map_content c
      where c.sha256 = any(${sql.param(wanted)}::text[]) and c.stored_in <> 'GONE' and (c.uploaded_by = ${importer.accountId}::uuid or exists (select 1 from club_map_version v
        where v.club_id = ${importer.clubId}::uuid and v.content_sha256 = c.sha256))`)).rows.map(row => row.sha256);
    const response: ClubImportCheckResponse = { formatVersion: 1, clubId: importer.clubId, clubName: importer.clubName, known };
    const keys = [...new Set(parsed.data.importKeys ?? [])];
    if (parsed.data.importKeys) {
      response.knownEntries = keys.length === 0 ? [] : (await tx.select({ key: schema.clubArchiveEntries.importKey }).from(schema.clubArchiveEntries)
        .where(and(eq(schema.clubArchiveEntries.clubId, importer.clubId), inArray(schema.clubArchiveEntries.importKey, keys))))
        .flatMap(row => row.key === null ? [] : [row.key]);
    }
    return { status: "ok", response } as const;
  });
}

export type ImportContentResult = ImportFailure | { status: "problem"; problem: "TOO_LARGE" | "HASH_MISMATCH" | "INVALID_MAP_FILE" | "EMPTY" }
  | { status: "quota"; quota: MapQuotaExceeded } | { status: "ok"; response: ClubImportContentResponse };

/** Minnesbegränsat bevis på att en klubb just laddade upp hela filen i `importMapContent` (för dubbletter mot annat konto). */
const MAX_IMPORTED_PROOFS = 10_000;
const importedByClub = new Set<string>();
const rememberClubImport = (clubId: string, sha256: string) => {
  if (importedByClub.size >= MAX_IMPORTED_PROOFS) importedByClub.clear();
  importedByClub.add(`${clubId}:${sha256}`);
};

/**
 * En kartfil som ström: delarna skrivs till databasen medan sha256 räknas (ADR-0189 beslut 2), och innehållet sparas först när
 * hashen stämmer med adressen och filen ser ut som OCAD eller Mapper. Nyckeln kontrolleras före och efter strömmen.
 */
export async function importMapContent(db: Database, input: ImportCaller & { clubId: string; sha256: string;
  body: AsyncIterable<Uint8Array>; quota?: MapStorageQuota }, now = new Date()): Promise<ImportContentResult> {
  if (!SHA256_HEX_PATTERN.test(input.sha256)) return { status: "invalid-request" };
  const first = await db.transaction(tx => authenticateImporter(tx, input, now));
  if (first.status !== "ok") return first;
  const staged = await stageMapContent(db, input.body, { maxBytes: CLUB_ARCHIVE_MAP_MAX_BYTES, now });
  if (staged.kind === "too-large") return { status: "problem", problem: "TOO_LARGE" };
  if (staged.kind === "empty") return { status: "problem", problem: "EMPTY" };
  try {
    if (staged.sha256 !== input.sha256) return { status: "problem", problem: "HASH_MISMATCH" };
    if (!mapFileFormatOf(staged.head)) return { status: "problem", problem: "INVALID_MAP_FILE" };
    return await db.transaction(async tx => {
      const importer = await authenticateImporter(tx, input, now);
      if (importer.status !== "ok") return importer;
      await lockClubQuota(tx, importer.clubId);
      const existed = (await tx.execute(sql`select 1 from map_content where sha256 = ${staged.sha256} and stored_in <> 'GONE'`)).rows.length > 0;
      if (!existed) {
        // Oknutet innehåll som kontot redan laddat upp i importen räknas med mot klubbens gräns, så att upprepade uppladdningar utan importBatch inte kan kringgå både klubb- och kontokvot.
        const [unattached] = (await tx.execute<{ bytes: string }>(sql`select coalesce(sum(c.byte_length), 0)::text as bytes from map_content c
          where c.uploaded_by = ${importer.accountId}::uuid and c.stored_in <> 'GONE'
            and not exists (select 1 from club_map_version where content_sha256 = c.sha256)
            and not exists (select 1 from race_map where content_sha256 = c.sha256)
            and not exists (select 1 from race_map_source where content_sha256 = c.sha256)
            and not exists (select 1 from training_group_map where content_sha256 = c.sha256)
            and not exists (select 1 from training_group_map_source where content_sha256 = c.sha256)
            and not exists (select 1 from map_project where base_sha256 = c.sha256)
            and not exists (select 1 from map_project_output where content_sha256 = c.sha256)
            and not exists (select 1 from map_project_layer where content_sha256 = c.sha256)
            and not exists (select 1 from map_project_geo_output where content_sha256 = c.sha256)`)).rows;
        const unattachedBytes = Number(unattached?.bytes ?? 0);
        if (unattachedBytes > 0) {
          const clubFull = await clubArchiveQuotaProblem(tx, importer.clubId, { newBytes: unattachedBytes + staged.byteLength });
          if (clubFull) return { status: "quota", quota: clubFull } as const;
        }
      }
      // PLAN.md steg M7: det som importeras till klubbarkivet räknas mot klubbens gräns.
      await assertHeavyWrite(tx, { accountId: null, diskOnly: true, now });
      const stored = await storeMapContent(tx, staged, importer.accountId, now, input.quota ?? mapStorageQuota(), { clubId: importer.clubId });
      if (stored.status === "quota") return { status: "quota", quota: stored.quota } as const;
      if (existed) {
        // Samma innehåll som klubben nyss laddade upp hela filen för: sätt `uploaded_by` så `importBatch` (också på en annan webbinstans) ser att uppladdningen tillhör anroparen.
        await tx.execute(sql`update map_content set uploaded_by = ${importer.accountId}::uuid where sha256 = ${stored.sha256}`);
      }
      rememberClubImport(importer.clubId, stored.sha256);
      return { status: "ok", response: { formatVersion: 1, sha256: stored.sha256, byteLength: staged.byteLength,
        stored: existed ? "existing" : "new" } } as const;
    });
  } finally {
    await discardStagedMapContent(db, staged.contentId);
  }
}

/** Banfilens sammanfattning (banorna, kontroller, längd, skala). Ett fel i filen ger en tom lista och felet som text. */
export function courseFileSummary(kind: "PPEN" | "COURSE_DATA", bytes: Uint8Array): ClubCourseFileSummary {
  try {
    if (kind === "PPEN") {
      const { document } = readPpen(new TextDecoder("utf-8").decode(bytes));
      return { scale: document.event.mapScale, courses: courseSummaries(document).map(course => ({ name: course.name.slice(0, 120),
        controls: course.controlCount, lengthM: Number.isFinite(course.lengthMeters) ? Math.round(course.lengthMeters) : null })) };
    }
    const decoded = decodeIofXml(bytes);
    if ("issue" in decoded) return { scale: null, courses: [], problem: decoded.issue };
    const parsed = parseIofXml(decoded.xml);
    if (parsed.kind !== "CourseData") return { scale: null, courses: [], problem: "Inte en CourseData-fil" };
    return { scale: parsed.mapScale ?? null, courses: parsed.courses.map(course => ({ name: course.name.slice(0, 120),
      controls: course.controlCodes.length > 0 ? course.controlCodes.length : Math.max(0, ...(course.variants ?? []).map(variant => variant.controlCodes.length)),
      lengthM: course.lengthMeters ?? null })) };
  } catch (error) {
    return { scale: null, courses: [], problem: (error instanceof Error ? error.message : "Filen kunde inte läsas").slice(0, 300) };
  }
}

/** CourseData: banornas kontroller på kartan (för förhandsvisningen). Tomt när filen saknar lägen på kartan. */
export function courseDataPoints(bytes: Uint8Array): { name: string; points: { label: string; kind: "START" | "CONTROL" | "FINISH"; x: number; y: number }[] }[] {
  try {
    const decoded = decodeIofXml(bytes);
    if ("issue" in decoded) return [];
    const parsed = parseIofXml(decoded.xml);
    if (parsed.kind !== "CourseData") return [];
    const at = new Map((parsed.controlMapPositions ?? []).map(position => [position.code, position]));
    return parsed.courses.slice(0, 60).map(course => ({
      name: course.name.slice(0, 120),
      points: [
        ...(course.startMapPosition ? [{ label: "S", kind: "START" as const, x: course.startMapPosition.x, y: course.startMapPosition.y }] : []),
        ...course.controlCodes.flatMap((code, index) => { const position = at.get(code);
          return position ? [{ label: String(index + 1), kind: "CONTROL" as const, x: position.x, y: position.y }] : []; }),
        ...(course.finishMapPosition ? [{ label: "M", kind: "FINISH" as const, x: course.finishMapPosition.x, y: course.finishMapPosition.y }] : [])
      ]
    }));
  } catch { return []; }
}

async function versionIdsBySha(tx: DbExecutor, clubId: string, shas: readonly string[]): Promise<Map<string, string>> {
  if (shas.length === 0) return new Map();
  const rows = await tx.select({ id: schema.clubMapVersions.id, sha: schema.clubMapVersions.contentSha256 }).from(schema.clubMapVersions)
    .where(and(eq(schema.clubMapVersions.clubId, clubId), inArray(schema.clubMapVersions.contentSha256, [...new Set(shas)])));
  return new Map(rows.map(row => [row.sha, row.id]));
}

async function insertCourseFile(tx: ClubTransaction, input: { clubId: string; entryId: string; file: ClubImportCourseFile; versions: Map<string, string>;
  now: Date }): Promise<boolean | "invalid"> {
  const bytes = Buffer.from(input.file.contentBase64, "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > CLUB_ARCHIVE_COURSE_FILE_MAX_BYTES || sha256Hex(bytes) !== input.file.sha256) return "invalid";
  // PLAN.md steg M7: banfilerna räknas också mot klubbens gräns.
  const full = await clubArchiveQuotaProblem(tx, input.clubId, { newBytes: bytes.byteLength });
  if (full) throw new QuotaBatch(full);
  const versionId = input.file.mapSha256 ? input.versions.get(input.file.mapSha256) ?? null : null;
  // En karta som klienten löste men som inte finns i klubben räknas som saknad.
  const resolution = versionId ? (input.file.resolution === "NAME" ? "NAME" : "FOLDER")
    : input.file.resolution === "NONE" ? "NONE" : "MISSING";
  const inserted = await tx.insert(schema.clubArchiveCourseFiles).values({ id: randomUUID(), entryId: input.entryId, clubId: input.clubId,
    kind: input.file.kind, fileName: input.file.fileName, content: bytes, sha256: input.file.sha256, byteLength: bytes.byteLength,
    summary: courseFileSummary(input.file.kind, bytes), mapVersionId: versionId, mapReference: input.file.mapReference, mapResolution: resolution,
    createdAt: input.now }).onConflictDoNothing().returning({ id: schema.clubArchiveCourseFiles.id });
  return inserted.length > 0;
}

class InvalidBatch extends Error {}
/** PLAN.md steg M7: klubbens gräns är nådd; omgången rullas tillbaka. */
class QuotaBatch extends Error {
  constructor(readonly quota: MapQuotaExceeded) { super("Klubbens lagring är full"); }
}

/**
 * Kartornas versioner och träningarna i en omgång, i en transaktion. En karta känns igen på importens nyckel (namnet utan datum
 * och version), en version på innehållet (finns den redan i klubben, kanske flyttad till en annan karta av ägaren, lämnas den),
 * en träning på källans sökväg (en befintlig träning ändras inte, men banfiler och kartor som saknas läggs till).
 */
export async function importBatch(db: Database, input: ImportCaller & { clubId: string; request: unknown }, now = new Date())
  : Promise<ImportFailure | { status: "quota"; quota: MapQuotaExceeded } | { status: "ok"; response: ClubImportBatchResponse }> {
  const parsed = clubImportBatchRequestSchema.safeParse(input.request);
  return db.transaction(async tx => {
    const importer = await authenticateImporter(tx, input, now);
    if (importer.status !== "ok") return importer;
    // Inloggningen och behörigheten prövas före kroppen (städrundan 2026-11-07): utloggad får 401, inte 400.
    if (!parsed.success) return { status: "invalid-request" } as const;
    const batch = parsed.data;
    const clubId = importer.clubId;
    // Importerna i en klubb körs en i taget (två körningar samtidigt ska inte göra två kartor av samma namn).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`club-import:${clubId}`}, 0))`);
    await lockClubQuota(tx, clubId);
    const response: ClubImportBatchResponse = { formatVersion: 1, maps: { created: 0, versionsAdded: 0 },
      entries: { created: 0, existing: 0, courseFilesAdded: 0 }, missingContent: [] };
    for (const map of batch.maps) {
      const existingVersions = await versionIdsBySha(tx, clubId, map.versions.map(version => version.sha256));
      const fresh = map.versions.filter(version => !existingVersions.has(version.sha256));
      if (fresh.length === 0) continue;
      const freshShas = fresh.map(version => version.sha256);
      const provenShas = freshShas.filter(sha => importedByClub.has(`${clubId}:${sha}`));
      const present = new Set((await tx.execute<{ sha: string }>(sql`select c.sha256 as sha from map_content c
        where c.sha256 = any(${sql.param(freshShas)}::text[]) and c.stored_in <> 'GONE'
          and (c.uploaded_by = ${importer.accountId}::uuid
            or c.sha256 = any(${sql.param(provenShas)}::text[])
            or exists (select 1 from club_map_version v where v.club_id = ${clubId}::uuid and v.content_sha256 = c.sha256))`)).rows.map(row => row.sha));
      const missing = fresh.filter(version => !present.has(version.sha256));
      response.missingContent.push(...missing.map(version => version.sha256));
      const toAdd = fresh.filter(version => present.has(version.sha256));
      if (toAdd.length === 0) continue;
      // PLAN.md steg M7: innehåll som ännu inte ligger i klubbens arkiv byter till klubben och ska rymmas i dess gräns.
      const full = await clubArchiveQuotaProblem(tx, clubId, { sha256s: toAdd.map(version => version.sha256) });
      if (full) throw new QuotaBatch(full);
      let [target] = await tx.select({ id: schema.clubMaps.id }).from(schema.clubMaps)
        .where(and(eq(schema.clubMaps.clubId, clubId), eq(schema.clubMaps.importKey, map.importKey))).limit(1);
      if (!target) {
        target = { id: randomUUID() };
        await tx.insert(schema.clubMaps).values({ id: target.id, clubId, name: map.name, ownership: "CLUB", ownerKind: "CLUB", trainingOnly: false,
          feePerPrint: false, noPublicDisplay: false, importKey: map.importKey, createdAt: now, createdBy: importer.accountId, updatedAt: now });
        response.maps.created++;
      }
      for (const version of toAdd) {
        const content = await tx.select({ byteLength: schema.mapContents.byteLength }).from(schema.mapContents).where(eq(schema.mapContents.sha256, version.sha256));
        const inserted = await tx.insert(schema.clubMapVersions).values({ id: randomUUID(), clubId, mapId: target.id, contentSha256: version.sha256,
          fileName: version.fileName, format: version.format, byteLength: content[0]!.byteLength, versionDate: version.versionDate, note: null,
          uploadedBy: importer.accountId, uploadedAt: now, sourcePath: version.sourcePath }).onConflictDoNothing().returning({ id: schema.clubMapVersions.id });
        response.maps.versionsAdded += inserted.length;
      }
    }
    for (const entry of batch.entries) {
      const shas = [...entry.mapSha256, ...entry.courseFiles.flatMap(file => file.mapSha256 ? [file.mapSha256] : [])];
      const versions = await versionIdsBySha(tx, clubId, shas);
      response.missingContent.push(...shas.filter(sha => !versions.has(sha)));
      let [row] = await tx.select({ id: schema.clubArchiveEntries.id }).from(schema.clubArchiveEntries)
        .where(and(eq(schema.clubArchiveEntries.clubId, clubId), eq(schema.clubArchiveEntries.importKey, entry.importKey)));
      if (row) response.entries.existing++;
      else {
        row = { id: randomUUID() };
        await tx.insert(schema.clubArchiveEntries).values({ id: row.id, clubId, trainingDate: entry.trainingDate, year: entry.year, place: entry.place,
          title: entry.title, leader: entry.leader, tags: [...new Set(entry.tags)], notes: null, sourcePath: entry.sourcePath, importKey: entry.importKey,
          createdAt: now, createdBy: importer.accountId, updatedAt: now });
        response.entries.created++;
      }
      for (const sha of entry.mapSha256) {
        const versionId = versions.get(sha);
        if (versionId) await tx.insert(schema.clubArchiveEntryMaps).values({ entryId: row.id, versionId }).onConflictDoNothing();
      }
      for (const file of entry.courseFiles) {
        const added = await insertCourseFile(tx, { clubId, entryId: row.id, file, versions, now });
        if (added === "invalid") throw new InvalidBatch();
        if (added) response.entries.courseFilesAdded++;
      }
    }
    response.missingContent = [...new Set(response.missingContent)];
    if (response.maps.versionsAdded + response.entries.created + response.entries.courseFilesAdded > 0) {
      await clubJournal(tx, { clubId, action: "CLUB_ARCHIVE_IMPORTED", actorAccountId: importer.accountId,
        details: { maps: response.maps, entries: response.entries }, now });
    }
    return { status: "ok", response } as const;
  }).catch((error: unknown) => {
    if (error instanceof InvalidBatch) return { status: "invalid-request" } as const;
    if (error instanceof QuotaBatch) return { status: "quota", quota: error.quota } as const;
    throw error;
  });
}
