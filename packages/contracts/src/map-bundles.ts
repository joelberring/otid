import { z } from "zod";
import { courseVariantCodeSchema } from "./course-edit";
import { uuidSchema as uuid, sha256HexSchema } from "./ids";
import { raceNameSchema } from "./race-name";

/**
 * Kartor till starten (PLAN.md steg 61): tryckantal per variant, kartbuntslistan och baksidorna ur samma plan
 * (domänens `planMapBundles`), och vad som ändrats sedan en lista skrevs ut.
 */
const count = z.number().int().nonnegative().max(100_000);
const number = z.number().int().positive().max(100_000);
const instant = z.iso.datetime({ offset: true });
const name = z.string().min(1).max(400);
const variant = courseVariantCodeSchema.nullable();
/** Stafett (ADR-0213): laget och sträckan för kartan. */
const team = z.object({ number, name }).strict();
const leg = z.number().int().positive().max(100);
/** ADR-0217: banläggningens layout för klassen (saknas = huvudlayouten). */
const layout = z.object({ id: z.string().min(1).max(64), name: z.string().min(1).max(200) }).strict();

export const mapReserveSchema = z.object({ kind: z.enum(["PERCENT", "COUNT"]), value: z.number().int().min(0).max(1000) }).strict();
export const mapPrintListSchema = z.enum(["BUNDLE", "BACKS"]);
export const mapStartModeSchema = z.enum(["MINUTE", "MASS", "FREE"]);

const itemSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("RUNNER"), number, entryId: uuid, name, club: name.nullable(), className: name, startTime: instant.nullable(),
    team: team.optional(), leg: leg.optional(),
    /** ADR-0213 tillägg 2026-12-03: deltagarens egen bricka för {bricka}; saknas vid hyrbricka eller ingen bricka. */
    card: z.string().min(1).max(20).optional() }).strict(),
  z.object({ kind: z.literal("VACANT"), number, className: name, startTime: instant }).strict()
]);

export const mapBundleGroupSchema = z.object({
  courseName: name, variantCode: variant, items: z.array(itemSchema).max(20_000),
  runnerCount: count, vacancyCount: count, reserveCount: count, printCount: count, layout: layout.optional()
}).strict();

export const mapBundleRowSchema = z.object({
  number, entryId: uuid.nullable(), name: name.nullable(), club: name.nullable(), classId: uuid, className: name, courseName: name,
  variantCode: variant, startTime: instant.nullable(), startMode: mapStartModeSchema, team: team.optional(), leg: leg.optional()
}).strict();

export const mapPrintChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ADDED"), name, className: name, variantCode: variant }).strict(),
  z.object({ kind: z.literal("REMOVED"), name, className: name, variantCode: variant }).strict(),
  z.object({ kind: z.literal("VARIANT"), name, className: name, from: variant, to: variant }).strict(),
  z.object({ kind: z.literal("CLASS"), name, from: name, to: name, variantCode: variant }).strict(),
  z.object({ kind: z.literal("START_TIME"), name, className: name, from: instant.nullable(), to: instant.nullable() }).strict(),
  z.object({ kind: z.literal("COUNT"), courseName: name, variantCode: variant, from: count, to: count, layout: name.optional() }).strict(),
  z.object({ kind: z.literal("NUMBERS"), count }).strict()
]);

/** Läget som sparas när en lista skrivs ut (domänens `PrintedMapState`). */
export const printedMapStateSchema = z.object({
  rows: z.array(z.object({ entryId: uuid, number, name, className: name, courseName: name, variantCode: variant,
    startTime: instant.nullable() }).strict()).max(20_000),
  counts: z.array(z.object({ courseName: name, variantCode: variant, printCount: count, layout: name.optional() }).strict()).max(20_000)
}).strict();

const printSchema = z.object({ printedAt: instant, changes: z.array(mapPrintChangeSchema).max(40_000) }).strict();

export const mapBundleResponseSchema = z.object({
  formatVersion: z.literal(1), raceId: uuid, snapshotVersion: z.number().int().positive(),
  eventName: name, raceName: raceNameSchema, raceDate: z.iso.date(), timeZone: z.string().min(1).max(100),
  reserve: mapReserveSchema,
  /** Hash av listans innehåll; utskriften sparas bara mot det innehåll som visades. */
  stateHash: sha256HexSchema,
  /** En rad per klass; stafett: en per sträcka (`leg`) med sträckans varianter. */
  classes: z.array(z.object({ classId: uuid, name, courseName: name, variantCodes: z.array(courseVariantCodeSchema).max(100),
    startMode: mapStartModeSchema, leg: leg.optional(), layout: layout.optional(),
    /** Ägaren 2026-11-30: gafflad individuell klass – reservkartornas varianter i den ordning de nästa efteranmälda får dem. */
    reserveVariants: z.array(courseVariantCodeSchema).max(1000).optional() }).strict()).max(1000),
  groups: z.array(mapBundleGroupSchema).max(20_000),
  rows: z.array(mapBundleRowSchema).max(20_000),
  missingVariant: z.array(z.object({ entryId: uuid, name, className: name, team: team.optional(), leg: leg.optional() }).strict()).max(20_000),
  prints: z.object({ BUNDLE: printSchema.optional(), BACKS: printSchema.optional() }).strict(),
  /**
   * Ägaren 2026-11-09: baksidan som den är inställd i banläggningen (ADR-0213, händelsens `runnerBack`): texterna uppifrån
   * med löparens variabler ({variant}, {startnummer}, {namn} …). Saknas = Kartor till startens egen baksida.
   */
  runnerBack: z.array(z.object({ text: z.string().max(2000), sizeMm: z.number().positive().max(100), bold: z.boolean(),
    align: z.enum(["left", "center", "right"]) }).strict()).max(40).optional(),
  /**
   * Ägaren 2026-12-01: tävlingens kontrollföljder per bana och variant (null = ogafflad), så att utskriften kan jämföra
   * banläggningens variant med den som avläsningen bedömer mot. Saknas = okänt (äldre server).
   */
  courseControls: z.array(z.object({ courseName: name, variantCode: variant,
    controlCodes: z.array(z.number().int().min(0).max(1_000_000)).max(1000) }).strict()).max(20_000).optional(),
  /**
   * Ägaren 2026-12-06: direktanmälan med kartor kvar. `enabled` = "Direktanmälan bara så länge det finns kartor kvar";
   * `stock` = kartor kvar per bana och variant (tryckta ur baksidornas eller kartbuntslistans utskrift, annars planen);
   * `entries` = de direktanmälda (självregistrerade, ej strukna) med kartan de har. Saknas = äldre server.
   */
  directEntries: z.object({
    enabled: z.boolean(),
    stock: z.object({ source: z.enum(["BACKS", "BUNDLE", "PLAN"]),
      rows: z.array(z.object({ courseName: name, variantCode: variant, printed: count, runners: count, left: count }).strict()).max(20_000) }).strict(),
    entries: z.array(z.object({ entryId: uuid, number, name, club: name.nullable(), className: name, courseName: name, variantCode: variant,
      startTime: instant.nullable(), card: z.string().min(1).max(20).nullable(), registeredAt: instant }).strict()).max(10_000)
  }).strict().optional()
}).strict();

export const mapPrintRequestSchema = z.object({ formatVersion: z.literal(1), list: mapPrintListSchema,
  stateHash: sha256HexSchema }).strict();
export const mapPrintResponseSchema = z.object({ formatVersion: z.literal(1), raceId: uuid, list: mapPrintListSchema, printedAt: instant }).strict();
export const mapReserveRequestSchema = z.object({ formatVersion: z.literal(1), reserve: mapReserveSchema }).strict();
export const mapReserveResponseSchema = z.object({ formatVersion: z.literal(1), raceId: uuid, reserve: mapReserveSchema }).strict();

export type MapReserveDto = z.infer<typeof mapReserveSchema>;
export type MapPrintList = z.infer<typeof mapPrintListSchema>;
export type MapBundleResponse = z.infer<typeof mapBundleResponseSchema>;
export type MapPrintChangeDto = z.infer<typeof mapPrintChangeSchema>;
export type MapBundleRowDto = z.infer<typeof mapBundleRowSchema>;
