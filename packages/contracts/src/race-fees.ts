import { z } from "zod";
import { uuidSchema as uuid } from "./ids";

/**
 * Avgifter till resultatfilen (fel efter Stockholm by Night 2026-12-09, migration 0163): Eventor fakturerar klubbarna efter
 * resultatfilens AssignedFee. Översikten per klubb och totalt låter administratören kontrollera före uppladdningen.
 * Belopp i hela ören. Bara administratören.
 */
const minor = z.number().int().min(-100_000_000).max(100_000_000);
const settingMinor = z.number().int().min(0).max(10_000_000);
const name = z.string().min(1).max(240);

/** SOURCE = Eventor/IOF-filens avgifter, O_TID = klassens avgift för en anmälan i O-Tid, MISSING_SOURCE = från källan men utan avgifter. */
export const feeOriginSchema = z.enum(["SOURCE", "O_TID", "MISSING_SOURCE", "NONE"]);

export const feeLineSchema = z.object({
  name, amountMinor: minor, late: z.boolean(), feeId: z.string().min(1).max(64).nullable(),
  paidAmountMinor: minor.nullable(), service: z.boolean()
}).strict();

export const feeEntrySchema = z.object({
  /** Anmälans id, eller lagets id för ett lags egna avgifter. */
  id: uuid,
  kind: z.enum(["ENTRY", "TEAM"]),
  name,
  club: name.nullable(),
  className: name,
  origin: feeOriginSchema,
  /** Med i resultatfilen (inte struken och med ett aktivt resultat); bara de faktureras av Eventor. */
  inResultFile: z.boolean(),
  /** Återbud efter anmälningsstoppet (ska betala) som inte finns i resultatfilen. */
  lateWithdrawal: z.boolean(),
  rentalAdded: z.boolean(),
  totalMinor: minor,
  paidMinor: minor,
  lines: z.array(feeLineSchema).max(40)
}).strict();

export const feeClubSchema = z.object({
  club: name.nullable(), count: z.number().int().min(0), totalMinor: minor, paidMinor: minor
}).strict();

export const feeClassSchema = z.object({
  classId: uuid,
  className: name,
  base: z.object({ name, amountMinor: minor, feeId: z.string().min(1).max(64).nullable(), from: z.enum(["ENTRIES", "CLASS_FILE", "RACE"]) }).strict().nullable(),
  amountMinor: settingMinor.nullable(),
  effectiveMinor: minor
}).strict();

export const raceFeesResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  currency: z.string().regex(/^[A-Z]{3}$/),
  lateSurchargeMinor: settingMinor,
  rentalCardFeeMinor: settingMinor,
  classes: z.array(feeClassSchema).max(1_000),
  /** Per klubb, bara det som finns i resultatfilen. */
  clubs: z.array(feeClubSchema).max(10_000),
  totals: z.object({ count: z.number().int().min(0), totalMinor: minor, paidMinor: minor }).strict(),
  entries: z.array(feeEntrySchema).max(20_000),
  sources: z.object({
    /** Inlästa anmälningslistor (IOF XML) som är sparade i tävlingen. */
    storedEntryLists: z.number().int().min(0),
    /** Tävlingen har en Eventor-tävling vald, så avgifterna kan hämtas direkt från Eventor. */
    eventorLinked: z.boolean(),
    /** Senaste Eventor-uppdateringen fick ingen avgiftslista. */
    eventorFeesUnavailable: z.boolean()
  }).strict()
}).strict();
export type RaceFeesResponse = z.infer<typeof raceFeesResponseSchema>;
export type FeeEntry = z.infer<typeof feeEntrySchema>;

export const raceFeeSettingsRequestSchema = z.object({
  formatVersion: z.literal(1),
  lateSurchargeMinor: settingMinor,
  rentalCardFeeMinor: settingMinor,
  /** Klassernas belopp för anmälningar i O-Tid; null = förvalet. Klasser som inte står med ändras inte. */
  classes: z.array(z.object({ classId: uuid, amountMinor: settingMinor.nullable() }).strict()).max(1_000)
}).strict();

/** STORED = ur de sparade anmälningslistorna och Eventor-uppdateringen; EVENTOR = hämta direkt från Eventor. */
export const raceFeeFetchRequestSchema = z.object({ formatVersion: z.literal(1), source: z.enum(["STORED", "EVENTOR"]) }).strict();

export const raceFeeApplyResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  source: z.enum(["STORED", "EVENTOR", "FILE"]),
  /** STORED: källor med avgifter (0 = inga sparade filer har avgifter). */
  sourcesWithFees: z.number().int().min(0),
  matched: z.number().int().min(0),
  fees: z.number().int().min(0),
  unmatchedCount: z.number().int().min(0),
  unmatched: z.array(z.string().min(1).max(400)).max(50)
}).strict();
export type RaceFeeApplyResponse = z.infer<typeof raceFeeApplyResponseSchema>;

/** Eventor svarade inte (samma utfall som Eventor-uppdateringen). */
export const raceFeeEventorProblemSchema = z.object({
  formatVersion: z.literal(1), raceId: uuid,
  problem: z.enum(["NOT_CONFIGURED", "NO_KEY", "KEY_UNREADABLE", "NO_EVENT", "REJECTED", "UNAVAILABLE", "NOT_FOUND"])
}).strict();
