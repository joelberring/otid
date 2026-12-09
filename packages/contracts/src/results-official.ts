import { z } from "zod";
import { uuidSchema as uuid } from "./ids";
import { raceResultFinalizationMetadataSchema, resultFinalizationBlockerCodeSchema } from "./result-finalization-admin";

/**
 * "Resultaten är klara" (PLAN.md steg 27): en knapp som fastställer hela loppet (varje klass och sedan loppet, i en
 * transaktion), gör listorna till "Officiella resultat" och ger IOF-filen för Eventor. "Gör resultaten preliminära igen"
 * ångrar; fastställandena själva ändras aldrig. Ett hinder (resultat som saknas, okänd bricka …) är ett vanligt svar.
 */
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

export const resultsOfficialRequestSchema = z.object({
  formatVersion: z.literal(1), requestId: uuid, action: z.enum(["OFFICIAL", "PRELIMINARY"]),
  /** Ägaren 2026-12-09: «Fastställ ändå» – okända avläsningar som inte är kopplade kommer inte med i resultatet. */
  acceptUnknownReadouts: z.literal(true).optional()
}).strict();

const blockers = z.array(resultFinalizationBlockerCodeSchema).max(32);
export const resultsOfficialOutcomeSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("OFFICIAL"), finalization: raceResultFinalizationMetadataSchema,
    /** Okända avläsningar som godtogs med «Fastställ ändå» och inte kom med i resultatet. */
    unknownReadoutsAccepted: z.number().int().min(1).max(1_000_000).optional() }).strict(),
  z.object({ outcome: z.literal("PRELIMINARY") }).strict(),
  z.object({ outcome: z.literal("BLOCKED"), raceBlockers: blockers,
    /** Antalet okända avläsningar som inte är kopplade eller avfärdade (hindret UNKNOWN_CARD_UNRESOLVED). */
    unknownReadoutCount: z.number().int().min(0).max(1_000_000).optional(),
    classes: z.array(z.object({ classId: uuid, className: z.string().min(1).max(160), blockerCodes: blockers.min(1),
      /** Steg 38: löparna som hindret gäller, så att deltagarkortet kan öppnas direkt. */
      entries: z.array(z.object({ entryId: uuid, displayName: z.string().min(1).max(321), code: resultFinalizationBlockerCodeSchema })
        .strict()).max(1_000).optional() }).strict()).max(1_000)
  }).strict()
]);

export const resultsOfficialResponseSchema = z.object({
  formatVersion: z.literal(1), replayed: z.boolean(), requestId: uuid, raceId: uuid, savedAt: instant,
  request: resultsOfficialRequestSchema, result: resultsOfficialOutcomeSchema
}).strict();

/** Läget för knappen: aldrig klara, klara och oförändrade, eller klara men ändrade efteråt (visas som preliminära). */
export const resultsOfficialStateSchema = z.object({
  formatVersion: z.literal(1), raceId: uuid,
  official: z.object({ finalizationId: uuid, finalizedAt: instant, current: z.boolean() }).strict().nullable()
}).strict();

export type ResultsOfficialRequest = z.infer<typeof resultsOfficialRequestSchema>;
export type ResultsOfficialOutcome = z.infer<typeof resultsOfficialOutcomeSchema>;
export type ResultsOfficialResponse = z.infer<typeof resultsOfficialResponseSchema>;
export type ResultsOfficialState = z.infer<typeof resultsOfficialStateSchema>;
