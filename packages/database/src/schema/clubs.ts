import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { MapFingerprint } from "@o-tid/domain";
import { userAccounts } from "./accounts";
import { mapContents } from "./map-content";
import { bytea } from "./types";

/**
 * ADR-0194 (migration 0059–0061): klubben och klubbarkivet. Kartversionernas filer ligger i `map_content` (ADR-0189);
 * banfilerna (små) ligger i `club_archive_course_file.content`.
 */
/** Lagrade värden; i UI Ägare, Administratör, Ledare och Medlem (`READER`, förut "läsare"; docs/domain-rules.md, Ordlista). */
export type ClubRole = "OWNER" | "ADMIN" | "LEADER" | "READER";
export type ClubMapFormat = "OCD" | "OMAP";
export type ClubCourseFileKind = "PPEN" | "COURSE_DATA";
export type ClubMapResolution = "FOLDER" | "NAME" | "MANUAL" | "MISSING" | "NONE";
export type SourceDownloadPolicy = "ALLOWED" | "CUSTODIANS_ONLY";
export type MapUsageScope = "ANY" | "CLUB_ACTIVITIES_ONLY" | "ADMIN_ONLY";

export const clubs = pgTable("club", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull(),
  requestId: uuid("request_id").notNull(),
  /**
   * PLAN.md steg M7 (migration 0141): klubbens gräns för eget material i MB, satt av superadmin; null = förvalet (2 048 MB).
   * Innehåll som en version i klubbens arkiv pekar på räknas mot klubben och inte mot kontot som laddade upp det.
   */
  mapQuotaMb: integer("map_quota_mb")
}, (table) => [
  check("club_map_quota_mb_check", sql`${table.mapQuotaMb} IS NULL OR ${table.mapQuotaMb} BETWEEN 1 AND 1000000`)
]);

export const clubMembers = pgTable("club_member", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  accountId: uuid("account_id").notNull().references(() => userAccounts.id),
  role: text("role").$type<ClubRole>().notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull(),
  addedBy: uuid("added_by").notNull(),
  requestId: uuid("request_id").notNull()
});

export const clubInvitations = pgTable("club_invitation", {
  id: uuid("id").primaryKey(),
  requestId: uuid("request_id").notNull(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  email: text("email").notNull(),
  role: text("role").$type<ClubRole>().notNull(),
  actorAccountId: uuid("actor_account_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedAccountId: uuid("accepted_account_id").references(() => userAccounts.id),
  revokedAt: timestamp("revoked_at", { withTimezone: true })
});

export const clubImportTokens = pgTable("club_import_token", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  accountId: uuid("account_id").notNull().references(() => userAccounts.id),
  tokenSha256: text("token_sha256").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true })
});

export const clubJournal = pgTable("club_journal", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  action: text("action").notNull(),
  actorAccountId: uuid("actor_account_id"),
  details: jsonb("details").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

export const clubMaps = pgTable("club_map", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  name: text("name").notNull(),
  ownership: text("ownership").$type<"CLUB" | "EXTERNAL">().notNull(),
  ownerKind: text("owner_kind").$type<"CLUB" | "MUNICIPALITY" | "MAPPER" | "OTHER">(),
  ownerName: text("owner_name"),
  agreement: text("agreement"),
  validUntil: date("valid_until"),
  contact: text("contact"),
  trainingOnly: boolean("training_only").notNull(),
  feePerPrint: boolean("fee_per_print").notNull(),
  noPublicDisplay: boolean("no_public_display").notNull(),
  importKey: text("import_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  /** ADR-0210 (migration 0077): beskrivning och kartritare, satta en gång på kartan. */
  description: text("description"),
  maker: text("maker"),
  /** Etapp 3.1 (migration 0145): nedladdningsspärr för kartfilen och tillåtet användningsområde. */
  sourceDownloadPolicy: text("source_download_policy").$type<SourceDownloadPolicy>().notNull().default("ALLOWED"),
  usageScope: text("usage_scope").$type<MapUsageScope>().notNull().default("ANY")
}, (table) => [
  check("club_map_source_download_policy_check", sql`${table.sourceDownloadPolicy} IN ('ALLOWED', 'CUSTODIANS_ONLY')`),
  check("club_map_usage_scope_check", sql`${table.usageScope} IN ('ANY', 'CLUB_ACTIVITIES_ONLY', 'ADMIN_ONLY')`)
]);

export const clubMapVersions = pgTable("club_map_version", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  mapId: uuid("map_id").notNull().references(() => clubMaps.id),
  contentSha256: text("content_sha256").notNull(),
  fileName: text("file_name").notNull(),
  format: text("format").$type<ClubMapFormat>().notNull(),
  byteLength: integer("byte_length").notNull(),
  versionDate: date("version_date"),
  note: text("note"),
  uploadedBy: uuid("uploaded_by").notNull(),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull(),
  sourcePath: text("source_path"),
  /** ADR-0210: året som någon skrivit in (annars gissas det), och versionens kartritare. */
  versionYear: integer("version_year"),
  maker: text("maker"),
  /** Etapp 3.1 (migration 0145): geografisk utbredning, skala, norm och lågupplöst förhandsvisningsbild. */
  minLon: doublePrecision("min_lon"),
  maxLon: doublePrecision("max_lon"),
  minLat: doublePrecision("min_lat"),
  maxLat: doublePrecision("max_lat"),
  footprint: jsonb("footprint").$type<[number, number][]>(),
  scale: integer("scale"),
  norm: text("norm"),
  previewContentSha256: text("preview_content_sha256").references(() => mapContents.sha256, { onDelete: "set null" })
}, (table) => [
  index("club_map_version_preview_idx").on(table.previewContentSha256)
]);

export const clubArchiveEntries = pgTable("club_archive_entry", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  trainingDate: date("training_date"),
  year: integer("year"),
  place: text("place").notNull(),
  title: text("title").notNull(),
  leader: text("leader"),
  tags: text("tags").array().notNull(),
  notes: text("notes"),
  sourcePath: text("source_path"),
  /** ADR-0222 (migration 0110): momentens koder och nivåerna (GRON–SVART). */
  moments: text("moments").array().notNull().default([]),
  levels: text("levels").array().notNull().default([]),
  importKey: text("import_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
});

/** Ägaren 2026-11-12 (migration 0114): planens ansvarige och uppgifter när träningen lades i arkivet (inga adresser). */
export type ClubArchiveEntryPersonKind = "RESPONSIBLE" | "TASK";

export const clubArchiveEntryPersons = pgTable("club_archive_entry_person", {
  id: uuid("id").primaryKey(),
  entryId: uuid("entry_id").notNull().references(() => clubArchiveEntries.id),
  kind: text("kind").$type<ClubArchiveEntryPersonKind>().notNull(),
  title: text("title"),
  accountId: uuid("account_id").references(() => userAccounts.id, { onDelete: "set null" }),
  position: integer("position").notNull()
});

export const clubArchiveEntryMaps = pgTable("club_archive_entry_map", {
  entryId: uuid("entry_id").notNull().references(() => clubArchiveEntries.id),
  versionId: uuid("version_id").notNull().references(() => clubMapVersions.id)
}, (table) => [primaryKey({ columns: [table.entryId, table.versionId] })]);

/** Sammanfattningen av en banfil (räknad på servern när filen tas emot). */
export interface ClubCourseFileSummary {
  readonly courses: readonly { readonly name: string; readonly controls: number; readonly lengthM: number | null }[];
  readonly scale: number | null;
  readonly problem?: string | undefined;
}

export const clubArchiveCourseFiles = pgTable("club_archive_course_file", {
  id: uuid("id").primaryKey(),
  entryId: uuid("entry_id").notNull().references(() => clubArchiveEntries.id),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  kind: text("kind").$type<ClubCourseFileKind>().notNull(),
  fileName: text("file_name").notNull(),
  content: bytea("content").notNull(),
  sha256: text("sha256").notNull(),
  byteLength: integer("byte_length").notNull(),
  summary: jsonb("summary").$type<ClubCourseFileSummary>().notNull(),
  mapVersionId: uuid("map_version_id").references(() => clubMapVersions.id),
  mapReference: text("map_reference"),
  mapResolution: text("map_resolution").$type<ClubMapResolution>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
}, (table) => [
  index("club_archive_course_file_club_idx").on(table.clubId)
]);

/** ADR-0196 (migration 0062): kontrollen av en kartversion, ritad i webbläsaren. */
export type ClubMapCheckStatus = "OK" | "UNSUPPORTED_VERSION" | "NOT_A_MAP_FILE" | "TRUNCATED" | "INVALID" | "EMPTY" | "TOO_LARGE" | "FAILED";

export const clubMapVersionChecks = pgTable("club_map_version_check", {
  versionId: uuid("version_id").primaryKey().references(() => clubMapVersions.id),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  readerVersion: integer("reader_version").notNull(),
  status: text("status").$type<ClubMapCheckStatus>().notNull(),
  detail: text("detail"),
  fileVersion: text("file_version"),
  thumbnail: bytea("thumbnail"),
  thumbnailWidth: integer("thumbnail_width"),
  thumbnailHeight: integer("thumbnail_height"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  /** ADR-0210: fingeravtrycket (ytan, skalan, symbolerna), räknat i webbläsaren vid kontrollen. */
  fingerprint: jsonb("fingerprint").$type<MapFingerprint>()
});

/** ADR-0196: träningens bild (längsta banan på kartversionen), eller varför kartan inte kunde ritas. */
export const clubArchiveEntryThumbnails = pgTable("club_archive_entry_thumbnail", {
  entryId: uuid("entry_id").primaryKey().references(() => clubArchiveEntries.id),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  readerVersion: integer("reader_version").notNull(),
  status: text("status").$type<"OK" | "MAP_FAILED">().notNull(),
  detail: text("detail"),
  mapVersionId: uuid("map_version_id").references(() => clubMapVersions.id),
  courseName: text("course_name"),
  image: bytea("image"),
  width: integer("width"),
  height: integer("height"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
});

/**
 * ADR-0210: "Inte samma karta" för ett par (map_a < map_b). Kartorna och `created_by` har medvetet inga främmande nycklar (se
 * `clubMapMerges`).
 */
export const clubMapDuplicateDismissals = pgTable("club_map_duplicate_dismissal", {
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  mapA: uuid("map_a").notNull(),
  mapB: uuid("map_b").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull()
}, (table) => [primaryKey({ columns: [table.clubId, table.mapA, table.mapB] })]);

/** En uppgången karta som den var före sammanslagningen, med versionerna och gruppernas kartor som flyttades. */
export interface ClubMapMergeAbsorbed {
  readonly map: Record<string, unknown>;
  readonly versionIds: readonly string[];
  readonly groupMapIds: readonly string[];
}

/**
 * ADR-0210: en sammanslagning, så att den går att ångra tills något annat ändrar kartan.
 *
 * Medvetet utan främmande nycklar på `target_map_id`, `created_by` och `undone_by` (prövat i städrundan 2026-11-07, C5):
 * - Målet kan självt gå upp i en senare sammanslagning och tas bort; när den ångras kommer det tillbaka med samma id och
 *   historiken (och ångra) ska gälla igen. En nyckel skulle stoppa den senare sammanslagningen, eller med ON DELETE CASCADE
 *   radera historiken.
 * - `purgeRows` följer nycklarna: en nyckel till `user_account` skulle låta borttagningen av ett konto radera klubbens
 *   sammanslagningar (samma fel som K4). Aktören läses inte; historiken visar inte vem.
 */
export const clubMapMerges = pgTable("club_map_merge", {
  id: uuid("id").primaryKey(),
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  targetMapId: uuid("target_map_id").notNull(),
  absorbed: jsonb("absorbed").$type<ClubMapMergeAbsorbed[]>().notNull(),
  targetVersionIds: jsonb("target_version_ids").$type<string[]>().notNull(),
  targetUpdatedAt: timestamp("target_updated_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  undoneBy: uuid("undone_by")
});

/** Ägaren 2026-11-08 (migration 0102): klubbens SPORTident-enheter, det senaste från en utläsning eller inställning. */
export const clubDevices = pgTable("club_device", {
  clubId: uuid("club_id").notNull().references(() => clubs.id),
  serialNumber: bigint("serial_number", { mode: "number" }).notNull(),
  model: text("model"),
  firmware: text("firmware"),
  code: integer("code"),
  mode: integer("mode"),
  batteryDate: date("battery_date"),
  batteryCapacityRaw: integer("battery_capacity_raw"),
  memoryKb: integer("memory_kb"),
  backupCount: integer("backup_count"),
  clockOffsetMs: integer("clock_offset_ms"),
  note: text("note").notNull().default(""),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull(),
  lastReadBy: uuid("last_read_by"),
  /** Migration 0157: I bruk, Reserv eller Trasig eller ska bytas (`CLUB_DEVICE_STATUSES`). */
  status: text("status").notNull().default("IN_USE"),
  /** Migration 0157: aktiv tid i minuter vid senaste kontrollen (systemvärdet 0x7E–0x7F). */
  activeMinutes: integer("active_minutes"),
  /** Migration 0159: batteriets förbrukning i mAs (systemvärdet 0x34–0x37) vid senaste kontrollen. */
  batteryUsedRaw: bigint("battery_used_raw", { mode: "number" })
}, table => [primaryKey({ columns: [table.clubId, table.serialNumber] })]);
