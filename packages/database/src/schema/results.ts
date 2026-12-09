import {
  boolean,
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Punch, ResultOutcome } from "@o-tid/domain";
import {
  auditActorKindEnum,
  cardAssignments,
  classes,
  courseVersions,
  entries,
  races,
  rawDeviceMessages,
  resultFinalizationScopeEnum,
  revisionCauseEnum
} from "./core";

export const deviceIngestOutcomes = pgTable("device_ingest_outcome", {
  rawMessageId: uuid("raw_message_id").primaryKey().references(() => rawDeviceMessages.id),
  serverResult: jsonb("server_result").$type<Record<string, unknown>>().notNull(),
  evaluationHash: text("evaluation_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const cardReadouts = pgTable("card_readout", {
  id: uuid("id").primaryKey().defaultRandom(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  rawMessageId: uuid("raw_message_id").notNull().references(() => rawDeviceMessages.id),
  cardNumber: text("card_number").notNull(),
  startPunchedAt: timestamp("start_punched_at", { withTimezone: true }),
  finishPunchedAt: timestamp("finish_punched_at", { withTimezone: true }),
  punches: jsonb("punches").$type<Punch[]>().notNull(),
  readAt: timestamp("read_at", { withTimezone: true }).notNull(),
  /** Brickans check- och clearstämpling (steg 31, migration 0009): gamla stämplingar före dem räknas inte. */
  checkPunchedAt: timestamp("check_punched_at", { withTimezone: true }),
  clearPunchedAt: timestamp("clear_punched_at", { withTimezone: true }),
  /** Migration 0104: vilken klocka tiderna löstes mot och stationens avvikelse från datorn (PLAN.md steg 22); bigint från 0105. */
  clockSource: text("clock_source").$type<"station" | "device">(),
  clockOffsetMs: bigint("clock_offset_ms", { mode: "number" }),
  /** Steg 44 (migration 0019): avläsningen kom från övningsstationen; festens köp räknar den inte. */
  simulated: boolean("simulated").notNull().default(false)
}, (table) => [
  uniqueIndex("card_readout_raw_uidx").on(table.rawMessageId),
  uniqueIndex("card_readout_resolution_scope_uidx").on(table.id, table.raceId, table.rawMessageId, table.cardNumber),
  /** Steg 45 (migration 0020): avläsningarna per tävling och lästid. */
  index("card_readout_race_read_at_idx").on(table.raceId, table.readAt)
]);

export const resultRevisions = pgTable("result_revision", {
  id: uuid("id").primaryKey().defaultRandom(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  entryId: uuid("entry_id").notNull().references(() => entries.id),
  readoutId: uuid("readout_id").references(() => cardReadouts.id),
  // Avpricknings-DNS och kortbaneöverflyttning har egna journaler; nycklarna dit är uppskjutna (baslinjen).
  startCheckinDnsDecisionId: uuid("start_checkin_dns_decision_id"),
  shortenedCourseClassTransferId: uuid("shortened_course_class_transfer_id"),
  revision: integer("revision").notNull(),
  cause: revisionCauseEnum("cause").notNull(),
  status: text("status").notNull(),
  reason: text("reason").notNull(),
  evaluation: jsonb("evaluation").$type<ResultOutcome>().notNull(),
  engineVersion: text("engine_version").notNull(),
  snapshotVersion: integer("snapshot_version").notNull(),
  courseVersionId: uuid("course_version_id").notNull().references(() => courseVersions.id),
  published: boolean("published").notNull().default(true),
  // ADR-0169 beslut 1: hash av löparens bedömningsunderlag när revisionen skapades (databasutlösaren).
  basisHash: text("basis_hash"),
  // ADR-0173 beslut 1: arrangörens beslut bär begärans-id (idempotens) och kontot som fattade det.
  requestId: uuid("request_id"),
  actorAccountId: uuid("actor_account_id"),
  /** Disk med orsak (migration 0004): arrangörens text, bara på MANUAL_DISQUALIFICATION. */
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("result_revision_entry_revision_uidx").on(table.entryId, table.revision),
  uniqueIndex("result_revision_request_uidx").on(table.requestId).where(sql`${table.requestId} IS NOT NULL`),
  uniqueIndex("result_revision_start_checkin_dns_decision_uidx").on(table.startCheckinDnsDecisionId),
  uniqueIndex("result_revision_exact_source_tuple_uidx")
    .on(table.id, table.raceId, table.entryId, table.revision),
  uniqueIndex("result_revision_private_route_context_scope_uidx")
    .on(table.id, table.raceId, table.entryId, table.revision, table.courseVersionId),
  uniqueIndex("result_revision_start_checkin_dns_source_tuple_uidx")
    .on(table.id, table.startCheckinDnsDecisionId, table.raceId, table.entryId, table.revision),
  uniqueIndex("result_revision_shortened_course_class_transfer_source_tuple_uidx")
    .on(table.id, table.shortenedCourseClassTransferId, table.raceId, table.entryId, table.revision),
  index("result_revision_public_idx").on(table.raceId, table.published),
  // Översynen 2026-11-02 (migration 0038, CONCURRENTLY).
  index("result_revision_readout_idx").on(table.readoutId).where(sql`${table.readoutId} IS NOT NULL`),
  // Etapp P5A (migration 0148, CONCURRENTLY).
  index("result_revision_race_published_created_idx").on(table.raceId, table.createdAt.desc()).where(sql`${table.published}`)
]);

/**
 * Bounded technical wake-up markers for public result SSE (ADR-0135).
 * They are not result history and intentionally contain no entry/revision data.
 */
export const publicResultUpdateEvents = pgTable("public_result_update_event", {
  eventSequence: bigint("event_sequence", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("public_result_update_event_race_sequence_idx").on(table.raceId, table.eventSequence)
]);

/**
 * Rättning för hela tävlingen (PLAN.md steg 31): tidsjustering för en station eller kontroll ur funktion. Raden kan
 * bara markeras borttagen (ångra); den står kvar som historik.
 */
export const raceStationCorrections = pgTable("race_station_correction", {
  id: uuid("id").primaryKey(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  kind: text("kind").$type<"TIME_ADJUSTMENT" | "CONTROL_OUT_OF_ORDER">().notNull(),
  station: text("station").$type<"START" | "FINISH" | "CONTROL" | "ALL">().notNull(),
  controlCode: integer("control_code"),
  offsetMs: integer("offset_ms"),
  reason: text("reason").notNull(),
  actorAccountId: uuid("actor_account_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  removedByAccountId: uuid("removed_by_account_id")
}, (table) => [
  index("race_station_correction_race_idx").on(table.raceId, table.createdAt)
]);

/** Immutable journal joining an original UNKNOWN_CARD observation to its later business resolution. */
export const unknownReadoutResolutions = pgTable("unknown_readout_resolution", {
  requestId: uuid("request_id").primaryKey(),
  raceId: uuid("race_id").notNull(),
  readoutId: uuid("readout_id").notNull(),
  rawMessageId: uuid("raw_message_id").notNull(),
  cardNumber: text("card_number").notNull(),
  actorAccountId: uuid("actor_account_id").notNull(),
  role: text("role").$type<"ADMIN" | "FUNCTIONARY">().notNull(),
  target: text("target").notNull(),
  entryId: uuid("entry_id").notNull(),
  classId: uuid("class_id").notNull(),
  assignmentId: uuid("assignment_id").notNull(),
  createdResultRevisionId: uuid("created_result_revision_id").notNull(),
  createdResultRevision: integer("created_result_revision").notNull(),
    snapshotVersionAfter: integer("snapshot_version_after").notNull(),
  request: jsonb("request").$type<Record<string, unknown>>().notNull(),
  response: jsonb("response").$type<Record<string, unknown>>().notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }).notNull()
}, (table) => [
  uniqueIndex("unknown_readout_resolution_readout_uidx").on(table.readoutId),
  uniqueIndex("unknown_readout_resolution_result_uidx").on(table.createdResultRevisionId),
  index("unknown_readout_resolution_race_time_idx").on(table.raceId, table.resolvedAt),
  check("unknown_readout_resolution_role_check",
    sql`${table.role} = 'ADMIN' OR (${table.role} = 'FUNCTIONARY' AND ${table.target} = 'NEW_ENTRY')`),
  check("unknown_readout_resolution_target_check", sql`${table.target} IN ('EXISTING_ENTRY', 'NEW_ENTRY')`),
  check("unknown_readout_resolution_snapshot_check", sql`${table.snapshotVersionAfter} > 1`),
  check("unknown_readout_resolution_revision_check", sql`${table.createdResultRevision} > 0`),
  check("unknown_readout_resolution_json_check", sql`jsonb_typeof(${table.request}) = 'object' AND jsonb_typeof(${table.response}) = 'object'`),
  foreignKey({ name: "unknown_readout_resolution_readout_scope_fk", columns: [table.readoutId, table.raceId, table.rawMessageId, table.cardNumber],
    foreignColumns: [cardReadouts.id, cardReadouts.raceId, cardReadouts.rawMessageId, cardReadouts.cardNumber] }),
  foreignKey({ name: "unknown_readout_resolution_entry_scope_fk", columns: [table.entryId, table.raceId],
    foreignColumns: [entries.id, entries.raceId] }),
  foreignKey({ name: "unknown_readout_resolution_class_scope_fk", columns: [table.classId, table.raceId],
    foreignColumns: [classes.id, classes.raceId] }),
  // Steg 50: kopplingen hör till tävlingen och brickan (en teamsprintsträcka har brickan på löparens första sträcka).
  foreignKey({ name: "unknown_readout_resolution_assignment_card_fkey", columns: [table.assignmentId, table.raceId, table.cardNumber],
    foreignColumns: [cardAssignments.id, cardAssignments.raceId, cardAssignments.cardNumber] }),
  foreignKey({ name: "unknown_readout_resolution_result_scope_fk", columns: [table.createdResultRevisionId, table.raceId, table.entryId, table.createdResultRevision],
    foreignColumns: [resultRevisions.id, resultRevisions.raceId, resultRevisions.entryId, resultRevisions.revision] }),
]);

/**
 * An immutable business decision, not a live result projection. The frozen
 * JSON deliberately includes all display and course facts needed to prove a
 * later final export even if those live rows subsequently change.
 */
export const resultFinalizations = pgTable("result_finalization", {
  id: uuid("id").primaryKey().defaultRandom(),
  requestId: uuid("request_id").notNull(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  scope: resultFinalizationScopeEnum("scope").notNull(),
  classId: uuid("class_id"),
  scopeRevision: integer("scope_revision").notNull(),
  sourceSnapshotVersion: integer("source_snapshot_version").notNull(),
  sourceHash: text("source_hash").notNull(),
  frozenProjection: jsonb("frozen_projection").$type<Record<string, unknown>>().notNull(),
  completeXml: text("complete_xml"),
  completeXmlHash: text("complete_xml_hash"),
  actorAccountId: uuid("actor_account_id").notNull(),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("result_finalization_request_uidx").on(table.requestId),
  uniqueIndex("result_finalization_race_scope_revision_uidx")
    .on(table.raceId, table.scopeRevision)
    .where(sql`${table.scope} = 'RACE'`),
  uniqueIndex("result_finalization_class_scope_revision_uidx")
    .on(table.classId, table.scopeRevision)
    .where(sql`${table.scope} = 'CLASS'`),
  index("result_finalization_race_finalized_idx").on(table.raceId, table.finalizedAt, table.id),
  check("result_finalization_scope_revision_check", sql`${table.scopeRevision} > 0`),
  check("result_finalization_source_snapshot_version_check", sql`${table.sourceSnapshotVersion} > 0`),
  check("result_finalization_source_hash_check", sql`${table.sourceHash} ~ '^[a-f0-9]{64}$'`),
  check("result_finalization_frozen_projection_object_check", sql`jsonb_typeof(${table.frozenProjection}) = 'object'`),
  check(
    "result_finalization_scope_payload_check",
    sql`(
      ${table.scope} = 'CLASS'
      AND ${table.classId} IS NOT NULL
      AND ${table.completeXml} IS NULL
      AND ${table.completeXmlHash} IS NULL
    ) OR (
      ${table.scope} = 'RACE'
      AND ${table.classId} IS NULL
      AND ${table.completeXml} IS NOT NULL
      AND length(${table.completeXml}) > 0
      AND ${table.completeXmlHash} IS NOT NULL
      AND ${table.completeXmlHash} ~ '^[a-f0-9]{64}$'
    )`
  ),
  foreignKey({
    columns: [table.classId, table.raceId],
    foreignColumns: [classes.id, classes.raceId],
    name: "result_finalization_class_race_fk"
  })
]);

export const auditEvents = pgTable("audit_event", {
  id: uuid("id").primaryKey().defaultRandom(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id").notNull(),
  action: text("action").notNull(),
  before: jsonb("before").$type<Record<string, unknown>>(),
  after: jsonb("after").$type<Record<string, unknown>>(),
  actorKind: auditActorKindEnum("actor_kind"),
  actorId: uuid("actor_id"),
  requestId: uuid("request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [index("audit_event_race_idx").on(table.raceId)]);

/**
 * Direktanmälan av okänd bricka på avläsningssidan (migration 0004, PLAN.md steg 25). En rad per begäran
 * (idempotens): ny deltagare (CREATED) eller brickan fanns redan anmäld (EXISTING). Append-only.
 */
export const readoutRegistrations = pgTable("readout_registration", {
  requestId: uuid("request_id").primaryKey(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  cardNumber: text("card_number").notNull(),
  classId: uuid("class_id").notNull().references(() => classes.id),
  givenName: text("given_name").notNull(),
  familyName: text("family_name").notNull(),
  organisationName: text("organisation_name"),
  /** LINKED (migration 0008, PLAN.md steg 29): brickan kopplades till en anmäld deltagare utan bricka eller avläsning. */
  outcome: text("outcome").$type<"CREATED" | "EXISTING" | "LINKED">().notNull(),
  entryId: uuid("entry_id").notNull().references(() => entries.id),
  actorAccountId: uuid("actor_account_id").notNull(),
  request: jsonb("request").$type<Record<string, unknown>>().notNull(),
  response: jsonb("response").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("readout_registration_race_idx").on(table.raceId, table.createdAt),
  check("readout_registration_outcome_check", sql`${table.outcome} IN ('CREATED', 'EXISTING', 'LINKED')`)
]);

/**
 * Ägaren efter Stockholm by Night 2026-12-09 (migration 0162): en okänd avläsning som inte är någon löpare (provstämpling,
 * samma bricka många gånger) avfärdas. Den visas inte bland okända brickor och räknas inte vid fastställandet. Ångra sätter
 * `undone_at`; en ny avfärdan blir en ny rad, så historiken står kvar. Kontona har ingen främmande nyckel (som
 * `card_change_wish`). Avläsningen själv ändras aldrig.
 */
export const unknownReadoutDismissals = pgTable("unknown_readout_dismissal", {
  id: uuid("id").primaryKey(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  readoutId: uuid("readout_id").notNull().references(() => cardReadouts.id),
  cardNumber: text("card_number").notNull(),
  dismissedAt: timestamp("dismissed_at", { withTimezone: true }).notNull(),
  dismissedByAccountId: uuid("dismissed_by_account_id").notNull(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  undoneByAccountId: uuid("undone_by_account_id")
}, (table) => [
  uniqueIndex("unknown_readout_dismissal_active_uidx").on(table.readoutId).where(sql`${table.undoneAt} IS NULL`),
  index("unknown_readout_dismissal_race_idx").on(table.raceId, table.dismissedAt),
  check("unknown_readout_dismissal_undone_check", sql`(${table.undoneAt} IS NULL) = (${table.undoneByAccountId} IS NULL)`)
]);
