import { z } from "zod";
import { uuidSchema as uuid } from "./ids";
import { paidOnSiteMarkSchema } from "./added-entries";

/**
 * ADR-0170 tillägg 2026-12-05: avanmälda löpare. "Avanmälda före tävlingen" är löpare som står som ej start sedan före
 * tävlingsdagen (från Eventor eller för hand) och som arrangören ännu inte tagit ställning till: stryk, återbud eller låt stå.
 * "Återbud (ska betala)" är löpare som avanmält sig efter anmälningsstoppet: dolda i alla listor men kvar här, eftersom
 * avgiften faktureras i Eventor. Bara administratören; aldrig publikt eller i avläsningen.
 */
const instant = z.iso.datetime({ offset: true });
const deadline = z.object({ at: instant, source: z.enum(["SETTING", "DEFAULT"]) }).strict();
const source = z.enum(["EVENTOR", "MANUAL"]);

export const withdrawnBeforeRaceEntrySchema = z.object({
  entryId: uuid,
  version: z.number().int().min(1).max(2_147_483_647),
  givenName: z.string().min(1).max(160),
  familyName: z.string().min(1).max(160),
  organisationName: z.string().min(1).max(240).nullable(),
  className: z.string().min(1).max(160),
  /** När ej start sattes, och om det kom från Eventor-uppdateringen eller sattes för hand. */
  decidedAt: instant,
  source,
  /** Förvalet efter anmälningsstoppet: STRIKE före stoppet, LATE (återbud) efter. */
  suggested: z.enum(["STRIKE", "LATE"])
}).strict();

export const withdrawnBeforeRaceResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  timeZone: z.string().min(1).max(100),
  entryDeadline: deadline.nullable(),
  entries: z.array(withdrawnBeforeRaceEntrySchema).max(10_000)
}).strict();
export type WithdrawnBeforeRaceResponse = z.infer<typeof withdrawnBeforeRaceResponseSchema>;

/** STRIKE = stryk, LATE = återbud, KEEP = låt stå som ej start (visas inte igen). */
export const withdrawnBeforeRaceDecisionRequestSchema = z.object({
  formatVersion: z.literal(1),
  requestId: uuid,
  entryId: uuid,
  expectedEntryVersion: z.number().int().min(1).max(2_147_483_647),
  decision: z.enum(["STRIKE", "LATE", "KEEP"])
}).strict();
export type WithdrawnBeforeRaceDecisionRequest = z.infer<typeof withdrawnBeforeRaceDecisionRequestSchema>;

export const withdrawnBeforeRaceDecisionResponseSchema = z.object({
  formatVersion: z.literal(1), replayed: z.boolean(), requestId: uuid, raceId: uuid, entryId: uuid,
  decision: z.enum(["STRIKE", "LATE", "KEEP"])
}).strict();

export const lateWithdrawalSchema = z.object({
  entryId: uuid,
  givenName: z.string().min(1).max(160),
  familyName: z.string().min(1).max(160),
  organisationName: z.string().min(1).max(240).nullable(),
  className: z.string().min(1).max(160),
  cardNumber: z.string().min(1).max(32).nullable(),
  /** När O-Tid såg avanmälan. */
  seenAt: instant,
  source,
  paidOnSite: paidOnSiteMarkSchema.nullable()
}).strict();

export const lateWithdrawalsResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  raceDate: z.iso.date(),
  timeZone: z.string().min(1).max(100),
  paidOnSiteEnabled: z.boolean(),
  entries: z.array(lateWithdrawalSchema).max(10_000)
}).strict();
export type LateWithdrawalsResponse = z.infer<typeof lateWithdrawalsResponseSchema>;
