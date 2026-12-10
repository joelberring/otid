import { boolean, check, doublePrecision, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { classes, entries, races } from "./core";
import { teams } from "./planning";

/**
 * Fel efter Stockholm by Night 2026-12-09 (migration 0163): Eventor fakturerar efter resultatfilens AssignedFee. Avgifterna
 * som källan satt på en anmälan eller ett lag, i källans ordning. Belopp i hela ören. Se migrationen för fälten.
 */
export const entryFees = pgTable("entry_fee", {
  id: uuid("id").primaryKey(),
  raceId: uuid("race_id").notNull().references(() => races.id),
  entryId: uuid("entry_id").references(() => entries.id),
  teamId: uuid("team_id").references(() => teams.id),
  source: text("source", { enum: ["IOF", "EVENTOR"] }).notNull(),
  position: integer("position").notNull(),
  kind: text("kind", { enum: ["FEE", "SERVICE"] }).notNull(),
  feeExternalId: text("fee_external_id"),
  name: text("name"),
  amountMinor: integer("amount_minor"),
  taxableAmountMinor: integer("taxable_amount_minor"),
  percentage: doublePrecision("percentage"),
  currency: text("currency"),
  late: boolean("late").notNull().default(false),
  validFrom: timestamp("valid_from", { withTimezone: true }),
  validTo: timestamp("valid_to", { withTimezone: true }),
  paidAmountMinor: integer("paid_amount_minor"),
  serviceIndex: integer("service_index"),
  serviceExternalId: text("service_external_id"),
  serviceName: text("service_name"),
  serviceType: text("service_type"),
  quantity: doublePrecision("quantity"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull()
}, (table) => [
  index("entry_fee_entry_idx").on(table.entryId, table.position),
  index("entry_fee_team_idx").on(table.teamId, table.position),
  index("entry_fee_race_idx").on(table.raceId),
  check("entry_fee_owner_check", sql`(${table.entryId} IS NULL) <> (${table.teamId} IS NULL)`),
  check("entry_fee_source_check", sql`${table.source} IN ('IOF', 'EVENTOR')`),
  check("entry_fee_kind_check", sql`(${table.kind} = 'FEE' AND ${table.name} IS NOT NULL AND ${table.serviceIndex} IS NULL) OR
    (${table.kind} = 'SERVICE' AND ${table.serviceIndex} IS NOT NULL AND ${table.serviceName} IS NOT NULL)`),
  check("entry_fee_name_check", sql`${table.name} IS NULL OR char_length(${table.name}) BETWEEN 1 AND 120`),
  check("entry_fee_amount_check", sql`${table.amountMinor} IS NULL OR ${table.percentage} IS NULL`)
]);

/** Migration 0163: klassens avgift för anmälningar i O-Tid (NULL = förvalet) och klassens Fee ur en inläst fil. */
export const classFees = pgTable("class_fee", {
  classId: uuid("class_id").primaryKey().references(() => classes.id),
  raceId: uuid("race_id").notNull().references(() => races.id),
  amountMinor: integer("amount_minor"),
  importedFeeExternalId: text("imported_fee_external_id"),
  importedName: text("imported_name"),
  importedAmountMinor: integer("imported_amount_minor"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull()
}, (table) => [
  index("class_fee_race_idx").on(table.raceId),
  check("class_fee_amount_check", sql`${table.amountMinor} IS NULL OR ${table.amountMinor} BETWEEN 0 AND 10000000`)
]);

/** Migration 0163: påslag för anmälningar i O-Tid och avgift per hyrbricka. Ingen rad = 0 kr och SEK. */
export const raceFeeSettings = pgTable("race_fee_setting", {
  raceId: uuid("race_id").primaryKey().references(() => races.id),
  lateSurchargeMinor: integer("late_surcharge_minor").notNull().default(0),
  rentalCardFeeMinor: integer("rental_card_fee_minor").notNull().default(0),
  currency: text("currency").notNull().default("SEK"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  updatedByAccountId: uuid("updated_by_account_id")
}, (table) => [
  check("race_fee_setting_amount_check", sql`${table.lateSurchargeMinor} BETWEEN 0 AND 10000000 AND
    ${table.rentalCardFeeMinor} BETWEEN 0 AND 10000000`),
  check("race_fee_setting_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`)
]);
