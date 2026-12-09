import { z } from "zod";
import { resultNotesSchema } from "./administrator-effective-result";
import { fixedStartTimeSchema } from "./entry-start-time-admin";
import { classMaxEntriesSchema } from "./class-capacity";
import { speakerBoardEffectiveResultSchema } from "./speaker-board";
import { courseVariantCodeSchema } from "./course-edit";
import { raceFirstStartTimeSchema, raceInfoSchema, raceTypeSchema } from "./race-settings";
import { racePublicationStateSchema } from "./race-publication";
import { courseSecrecyStateSchema } from "./course-secrecy";
import { decisionReviewSchema } from "./decision-review";
import { prefixedUuidPattern, uuidSchema as uuid } from "./ids";
import { raceNameSchema } from "./race-name";

const version = z.number().int().positive().max(2_147_483_647);
const startRule = z.enum(["FIXED", "PUNCH"]);
export const entryTransferResultFreshnessSchema = z.enum([
  "NO_PUBLISHED_RESULT",
  "NO_ACTIVE_RESULT",
  "CURRENT_SNAPSHOT",
  "OLDER_SNAPSHOT"
]);
const selectedResultRevisionSchema = z.object({ id: uuid, revision: version }).strict();
export const entryTransferEffectiveResultSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("NO_PUBLISHED_RESULT"), selectedRevision: z.null() }).strict(),
  z.object({ state: z.literal("NO_ACTIVE_RESULT"), selectedRevision: selectedResultRevisionSchema }).strict(),
  z.object({ state: z.literal("ACTIVE_RESULT"), selectedRevision: selectedResultRevisionSchema,
    resultSnapshotVersion: version, result: speakerBoardEffectiveResultSchema }).strict()
]).superRefine((value, context) => {
  if (value.state === "ACTIVE_RESULT" && value.result.revision > value.selectedRevision.revision) {
    context.addIssue({ code: "custom", path: ["result", "revision"], message: "Gällande revision är nyare än valt publicerat huvud" });
  }
});
export const entryTransferResultRevisionMarkerSchema = z.enum([
  "MANUAL_FINISH_TIME_CORRECTION",
  "MANUAL_FINISH_TIME_CORRECTION_WITHDRAWAL",
  "MANUAL_TIME"
]);
export const entryTransferRequestSchema = z.object({
  formatVersion: z.literal(1), expectedEntryVersion: version, expectedClassId: uuid,
  expectedFixedStartTime: fixedStartTimeSchema.nullable(),
  targetClassId: uuid, expectedTargetCourseVersionId: uuid, expectedTargetStartRule: startRule,
  fixedStartTime: fixedStartTimeSchema.nullable()
}).strict().refine(value => value.expectedClassId !== value.targetClassId &&
  // Ägaren 2026-12-09: vid fast start betyder null att servern härleder tiden ur nya klassens startsätt (`entry-transfer-plan`).
  (value.expectedTargetStartRule === "FIXED" || value.fixedStartTime === null));

/** Klassbyte i ett steg (ägaren 2026-12-09): det servern härleder – starttid, variant och resultatet före och efter. */
const evaluationStatus = z.enum(["OK", "OVERTIME", "MP", "UNKNOWN_CARD"]);
export const entryTransferPlanSchema = z.object({
  start: z.object({
    /** ENTERED = inskriven tid, CLASS_START = klassens gemensamma tid (masstart), KEPT = löparens tilldelade tid behålls,
     *  START_PUNCH = ingen fast tid, startstämplingen gäller. */
    source: z.enum(["ENTERED", "CLASS_START", "KEPT", "START_PUNCH"]),
    fixedStartTime: fixedStartTimeSchema.nullable()
  }).strict(),
  variant: z.object({
    /** NOT_FORKED = ogafflad bana, FITS = varianten som stämplingarna passar, NO_FIT = ingen variant passar (bedöms mot den
     *  som passar bäst), NO_READOUT = inte avläst ännu (varianten fördelas som vid efteranmälan). */
    fit: z.enum(["NOT_FORKED", "FITS", "NO_FIT", "NO_READOUT"]),
    code: courseVariantCodeSchema.nullable()
  }).strict(),
  result: z.object({
    before: z.object({ status: evaluationStatus, elapsedMs: z.number().int().nonnegative().optional() }).strict(),
    after: z.object({ status: evaluationStatus, reason: z.string().min(1).max(40),
      elapsedMs: z.number().int().nonnegative().optional() }).strict(),
    /** Ett manuellt beslut (godkänd, disk, manuell tid …) ligger kvar och följer med till omräkningen. */
    manualDecision: z.boolean()
  }).strict().nullable()
}).strict();
export type EntryTransferPlan = z.infer<typeof entryTransferPlanSchema>;
export const entryTransferPreviewResponseSchema = z.object({
  formatVersion: z.literal(1), raceId: uuid, entryId: uuid, targetClassId: uuid, snapshotVersion: version, plan: entryTransferPlanSchema
}).strict();
export type EntryTransferPreviewResponse = z.infer<typeof entryTransferPreviewResponseSchema>;

export const entryTransferCandidatesSchema = z.object({
  formatVersion: z.literal(2), raceId: uuid, eventName: z.string().trim().min(1).max(160),
  raceName: raceNameSchema, snapshotVersion: version, raceDate: z.iso.date(),
  /** ADR-0170: tävlingstypen styr vilka delar arbetsytan visar. */
  raceType: raceTypeSchema,
  /** ADR-0172 beslut 4: publicerad tävling och kort adress till tävlingssidan. */
  publication: racePublicationStateSchema,
  /** Steg 52 (ADR-0176): om banorna syns publikt och varför. */
  courseSecrecy: courseSecrecyStateSchema.optional(),
  /** Steg 33: Inställningar → bricka i den publika startlistan, kort info och första start (bara information). */
  publicStartListCardNumbers: z.boolean().optional(),
  info: raceInfoSchema.nullable().optional(),
  firstStartTime: raceFirstStartTimeSchema.nullable().optional(),
  /** "Uppdatera startlistan löpande": den publika startlistan visar läget just nu. */
  startListLive: z.boolean().optional(),
  /** Steg 41: "Tillåt självregistrering på tävlingsdagen". */
  selfRegistration: z.boolean().optional(),
  /** ADR-0170 tillägg 2026-12-01: "Betalning på plats". Bara tävlingens val; deltagarnas kryss står aldrig här. */
  paidOnSite: z.boolean().optional(),
  /** Ägaren 2026-12-06: "Löpare kan anmäla brickbyte på tävlingssidan". Saknas = oförändrad/av. */
  cardChangeWishes: z.boolean().optional(),
  /** Ägaren 2026-12-06: "Direktanmälan bara så länge det finns kartor kvar". */
  selfRegistrationMapsOnly: z.boolean().optional(),
  /** ADR-0170 tillägg 2026-12-05: "Ordinarie anmälningsstopp" som det är ifyllt (null = förvalet en vecka före). */
  entryDeadline: z.iso.datetime({ offset: true }).nullable().optional(),
  generatedAt: z.iso.datetime({ offset: true }),
  timeZone: z.string().min(1).max(100).refine(value => {
    try { new Intl.DateTimeFormat("sv-SE", { timeZone: value }); return true; } catch { return false; }
  }),
  classes: z.array(z.object({ id: uuid, name: z.string().min(1).max(160), courseVersionId: uuid,
    courseName: z.string().trim().min(1).max(160), courseVersion: version, startRule,
    maxEntries: classMaxEntriesSchema, capacityVersion: version, entryCount: z.number().int().min(0).max(10_000),
    /** Klassen har en gällande lottning: efteranmälda får en tid av appen (PLAN.md steg 9). */
    startDrawn: z.boolean(),
    /** Gafflad klass: banans varianter i visningsordning (ADR-0169 beslut 2). Tom = inte gafflad. */
    courseVariants: z.array(courseVariantCodeSchema).max(100),
    /** Stafettklass (ADR-0169 beslut 3): antal sträckor. Saknas för individuella klasser. */
    relayLegCount: z.number().int().min(2).max(30).optional(),
    /** Startlistorna (PLAN.md steg 13): första kontroll (startfålla), lottningens startsätt och vakanta tider. */
    firstControlCode: z.number().int().positive().max(2_147_483_647).nullable().optional(),
    drawMethod: z.enum(["MINUTE", "MASS"]).nullable().optional(),
    vacancies: z.array(z.iso.datetime({ offset: true })).max(10_000).optional(),
    /** Banans längd och stigning i meter (PLAN.md steg 25); maxtid i minuter (null = ingen). */
    courseLengthMeters: z.number().int().min(1).max(1_000_000).nullable().optional(),
    courseClimbMeters: z.number().int().min(0).max(100_000).nullable().optional(),
    maxTimeMinutes: z.number().int().min(1).max(1440).nullable().optional()
  }).strict()).max(1000),
  entries: z.array(z.object({ id: uuid, displayName: z.string().min(1).max(321),
    organisationName: z.string().min(1).max(240).nullable(), classId: uuid, version,
    resultFreshness: entryTransferResultFreshnessSchema,
    effectiveResult: entryTransferEffectiveResultSchema,
    resultRevisionMarker: entryTransferResultRevisionMarkerSchema.nullable(),
    /** Steg 38: felstämplad som arrangören har kontrollerat; räknas inte som att titta på. */
    mispunchConfirmed: z.literal(true).optional(),
    /** Steg 45: ett beslut gäller men en senare avläsning ger något annat ("Beslut att se över"). */
    decisionReview: decisionReviewSchema.optional(),
    /** Steg 41: löparen registrerade sig själv på tävlingssidan. */
    selfRegistered: z.literal(true).optional(),
    fixedStartTime: fixedStartTimeSchema.nullable(),
    /** Löparens variant; null = ingen tilldelad variant. */
    courseVariantCode: courseVariantCodeSchema.nullable(),
    /** Sträcklöpare i en stafettklass: laget och sträckan. */
    relay: z.object({ teamId: uuid, teamNumber: z.number().int().min(1).max(99_999), teamName: z.string().min(1).max(160),
      leg: z.number().int().min(1).max(30) }).strict().optional(),
    activeAssignment: z.object({ id: uuid, cardNumber: z.string().min(1).max(32), isRental: z.boolean(),
      rentalReturned: z.boolean() }).strict().nullable(),
    multipleActiveAssignments: z.boolean(),
    /** Den publika resultatlänkens id (för arbetsytans resultatlista). */
    publicResultId: uuid.optional(),
    /** PLAN.md steg 25: startstämplingens varning och diskens orsak, bara i arbetsytan. */
    notes: resultNotesSchema.optional()
  }).strict().refine(row => !row.multipleActiveAssignments || row.activeAssignment === null)).max(10_000)
}).strict().refine(value => {
  const classes = new Set(value.classes.map(row => row.id));
  return classes.size === value.classes.length && new Set(value.entries.map(row => row.id)).size === value.entries.length &&
    value.entries.every(row => classes.has(row.classId) && (
      row.effectiveResult.state === "NO_PUBLISHED_RESULT" ? row.resultFreshness === "NO_PUBLISHED_RESULT" :
      row.effectiveResult.state === "NO_ACTIVE_RESULT" ? row.resultFreshness === "NO_ACTIVE_RESULT" :
      // ADR-0169: aktualiteten avgörs av löparens eget underlag, inte av tävlingsversionen.
      row.effectiveResult.resultSnapshotVersion <= value.snapshotVersion &&
        (row.resultFreshness === "CURRENT_SNAPSHOT" || row.resultFreshness === "OLDER_SNAPSHOT")
    ));
});
export const entryTransferIdempotencyKeySchema = z.string().regex(
  prefixedUuidPattern("entry-transfer"));
export const entryTransferResponseSchema = z.object({
  formatVersion: z.literal(1), replayed: z.boolean(), requestId: uuid, raceId: uuid, entryId: uuid,
  request: entryTransferRequestSchema, entryVersionAfter: version, snapshotVersionAfter: version,
  changedAt: z.iso.datetime({ offset: true }),
  /** Ägaren 2026-12-09: det som härleddes och om resultatet räknades om (saknas i kvitton från före ändringen). */
  plan: entryTransferPlanSchema.optional()
}).strict().refine(value => value.entryVersionAfter === value.request.expectedEntryVersion + 1);
export type EntryTransferRequest = z.infer<typeof entryTransferRequestSchema>;
export type EntryTransferCandidates = z.infer<typeof entryTransferCandidatesSchema>;
