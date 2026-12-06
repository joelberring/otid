import { z } from "zod";

/**
 * ADR-0232: svaret när något tungt nekas – nödbromsen på disken (`STORAGE_PAUSED`) eller kontots fulla kvot
 * (`ACCOUNT_STORAGE_FULL`, med använt och tak i hela MB). HTTP 507. `message` är beskedet på besökarens språk.
 */
export const STORAGE_PAUSE_ERRORS = ["STORAGE_PAUSED", "ACCOUNT_STORAGE_FULL"] as const;
export const storagePauseResponseSchema = z.object({
  formatVersion: z.literal(1),
  error: z.enum(STORAGE_PAUSE_ERRORS),
  message: z.string().min(1).max(500),
  quota: z.object({ usedMb: z.number().int().min(0), limitMb: z.number().int().min(0), mapProjectMb: z.number().int().min(0) }).strict().optional()
}).strict();
export type StoragePauseResponse = z.infer<typeof storagePauseResponseSchema>;

/** Ett förslag eller en inläggning med fler objekt än så räknas som tungt (synkens omgång är högst 200). */
export const HEAVY_WRITE_OBJECTS = 100;
