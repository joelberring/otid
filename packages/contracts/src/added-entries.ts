import { z } from "zod";
import { uuidSchema as uuid } from "./ids";
import { raceNameSchema } from "./race-name";

/**
 * ADR-0170 tillägg 2026-12-01: avgifterna faktureras i Eventor, så de som lagts till i O-Tid (inte från Eventor eller en
 * inläst fil) måste faktureras efteråt. "Tillagda i O-Tid" listar dem för administratören med när, hur och av vem, och
 * "Betald på plats" (valfritt per tävling) med tid och konto. Bara administratören; aldrig publikt eller i avläsningen.
 */
const instant = z.iso.datetime({ offset: true });

/**
 * Hur deltagaren kom in. LATE_ENTRY: efteranmälan av administratören (Sekretariatet eller Deltagare); READOUT: direktanmälan
 * vid avläsningen (också köad utan nät); UNKNOWN_CARD: ny deltagare ur en okänd bricka; SELF: deltagaren anmälde sig själv;
 * MANUAL: annat (t.ex. ett stafettlag eller en deltagare från före journalerna), utan känt konto.
 */
export const addedEntrySourceSchema = z.enum(["LATE_ENTRY", "READOUT", "UNKNOWN_CARD", "SELF", "MANUAL"]);
export type AddedEntrySource = z.infer<typeof addedEntrySourceSchema>;

/** Vem som kryssade i "Betald på plats" och när. `byName` = kontots namn; null när kontot inte finns (borttaget, återställd kopia). */
export const paidOnSiteMarkSchema = z.object({ at: instant, byName: z.string().trim().min(1).max(120).nullable() }).strict();

export const addedEntrySchema = z.object({
  entryId: uuid,
  givenName: z.string().min(1).max(160),
  familyName: z.string().min(1).max(160),
  organisationName: z.string().min(1).max(240).nullable(),
  className: z.string().min(1).max(160),
  cardNumber: z.string().min(1).max(32).nullable(),
  addedAt: instant,
  source: addedEntrySourceSchema,
  /** Kontots namn; null när det inte går att veta (MANUAL, borttaget konto) och för SELF (deltagaren själv). */
  addedByName: z.string().trim().min(1).max(120).nullable(),
  struck: z.boolean(),
  didNotStart: z.boolean(),
  paidOnSite: paidOnSiteMarkSchema.nullable()
}).strict();

export const addedEntriesResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  eventName: z.string().trim().min(1).max(160),
  raceName: raceNameSchema,
  raceDate: z.iso.date(),
  timeZone: z.string().min(1).max(100),
  /** Tävlingen har en Eventor-tävling vald (Inställningar → Eventor). */
  eventorLinked: z.boolean(),
  /** Deltagare från Eventor eller en inläst fil (IOF XML), som inte står i listan. */
  importedCount: z.number().int().min(0).max(10_000),
  /** "Betalning på plats" är på för tävlingen. */
  paidOnSiteEnabled: z.boolean(),
  entries: z.array(addedEntrySchema).max(10_000)
}).strict();
export type AddedEntriesResponse = z.infer<typeof addedEntriesResponseSchema>;

/** Kryssa i eller ur "Betald på plats". Att kryssa i när rutan redan är ikryssad behåller första tiden och kontot. */
export const entryPaidOnSiteRequestSchema = z.object({ formatVersion: z.literal(1), paid: z.boolean() }).strict();

export const entryPaidOnSiteResponseSchema = z.object({
  formatVersion: z.literal(1),
  raceId: uuid,
  entryId: uuid,
  /** "Betalning på plats" är på för tävlingen; av = rutan visas inte och kan inte kryssas i (bara ur). */
  enabled: z.boolean(),
  paidOnSite: paidOnSiteMarkSchema.nullable()
}).strict();
export type EntryPaidOnSiteResponse = z.infer<typeof entryPaidOnSiteResponseSchema>;
