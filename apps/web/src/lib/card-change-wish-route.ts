import { submitCardChangeWish } from "@o-tid/application";
import { cardChangeWishErrorResponseSchema, type CardChangeWishErrorCode } from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import {
  SecurityConfigurationError, clientAddress, hasExpectedOrigin, privateHeaders, readJsonBody, securityPolicy
} from "./security-policy";
import { logServerError } from "./server-error-log";

/**
 * Ägaren 2026-12-06: «anmäl pinnbyte» på tävlingssidan, utan inloggning (som självregistreringen, steg 41). Skrivningen kräver
 * exakt Origin och en liten JSON-body och går genom spärren per IP och tävling i tjänsten. Svaren cachas aldrig.
 */
type Environment = Partial<Pick<NodeJS.ProcessEnv, "NODE_ENV" | "O_TID_PUBLIC_ORIGIN">>;

function failure(status: 400 | 403 | 404 | 429 | 500, error: CardChangeWishErrorCode, fields?: readonly string[]): Response {
  return Response.json(cardChangeWishErrorResponseSchema.parse({ formatVersion: 1, error, ...(fields?.length ? { fields } : {}) }),
    { status, headers: privateHeaders });
}

export async function cardChangeWishRoute(db: Database, request: Request, raceId: string, environment: Environment = process.env,
  now = new Date()): Promise<Response> {
  let policy;
  try { policy = securityPolicy(environment); }
  catch (error) { if (error instanceof SecurityConfigurationError) return failure(500, "INTERNAL_ERROR"); throw error; }
  if (!hasExpectedOrigin(request, policy)) return failure(403, "FORBIDDEN");
  let body: unknown;
  try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
  try {
    const result = await submitCardChangeWish(db, { raceId, clientKey: clientAddress(request), request: body }, now);
    switch (result.status) {
      case "ok": return Response.json(result.response, { status: 201, headers: privateHeaders });
      case "invalid-request": return failure(400, "INVALID_REQUEST", result.fields);
      case "not-found": return failure(404, "NOT_FOUND");
      case "closed": return failure(403, "CLOSED");
      case "rate-limited": return failure(429, "RATE_LIMITED");
    }
  } catch (error) { logServerError("card-change-wish", "cardChangeWishRoute", error); return failure(500, "INTERNAL_ERROR"); }
}
