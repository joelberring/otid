import { z } from "zod";

/**
 * Ägaren 2026-12-06 (inför Stockholm by Night): «under resultat i oinloggat läge gå att ladda upp gps-spår och koppla till en
 * löpare». Fritt för alla (ingen kontroll av vem som laddar upp), men en publik uppladdning ersätter aldrig ett spår som redan
 * finns; administratören ersätter och tar bort i arbetsytan som förut. Bodyn är GPX-filen (`PARTICIPANT_ROUTE_CONTENT_TYPE`,
 * högst `PARTICIPANT_ROUTE_MAX_BYTES`), filnamnet i `x-otid-file-name` som för administratören.
 */
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const count = z.number().int().nonnegative().max(1_000_000);

/** Kvittot: hur många av löparens sträckor spåret täcker, och tiderna så att webben kan förklara 0 sträckor. */
export const publicRouteUploadResponseSchema = z.object({
  formatVersion: z.literal(1),
  coveredLegs: count, legs: count,
  timeZone: z.string().min(1).max(64),
  routeStartsAt: instant, routeEndsAt: instant, runStartsAt: instant.optional(), runEndsAt: instant.optional()
}).strict();
export type PublicRouteUploadResponse = z.infer<typeof publicRouteUploadResponseSchema>;

export const publicRouteUploadErrorCodes = ["INVALID_REQUEST", "NOT_FOUND", "FORBIDDEN", "ROUTE_EXISTS", "INVALID_GPX",
  "ROUTE_WITHOUT_TIMES", "TOO_LARGE", "RATE_LIMITED", "INTERNAL_ERROR"] as const;
export type PublicRouteUploadErrorCode = (typeof publicRouteUploadErrorCodes)[number];
export const publicRouteUploadErrorResponseSchema = z.object({
  formatVersion: z.literal(1),
  error: z.enum(publicRouteUploadErrorCodes)
}).strict();
