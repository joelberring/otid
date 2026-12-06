import { savePublicParticipantRoute } from "@o-tid/application";
import {
  PARTICIPANT_ROUTE_CONTENT_TYPE, PARTICIPANT_ROUTE_MAX_BYTES, publicRouteUploadErrorResponseSchema, publicRouteUploadResponseSchema,
  type PublicRouteUploadErrorCode
} from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import {
  RequestBodyError, SecurityConfigurationError, clientAddress, hasExpectedOrigin, privateHeaders, readBoundedBytes, securityPolicy
} from "./security-policy";
import { logServerError } from "./server-error-log";

/**
 * Ägaren 2026-12-06: «Ladda upp GPS-spår (GPX)» på löparens resultatsida, utan inloggning (fritt för alla). Som anmäl brickbyte:
 * exakt Origin, spärr per IP och tävling i tjänsten, svaren cachas aldrig. Bodyn är GPX-filen som för administratören (rå body,
 * `application/gpx+xml`, högst 8 MB), filnamnet URI-kodat i `x-otid-file-name`.
 */
type Environment = Partial<Pick<NodeJS.ProcessEnv, "NODE_ENV" | "O_TID_PUBLIC_ORIGIN">>;

function failure(status: 400 | 403 | 404 | 409 | 413 | 422 | 429 | 500, error: PublicRouteUploadErrorCode): Response {
  return Response.json(publicRouteUploadErrorResponseSchema.parse({ formatVersion: 1, error }), { status, headers: privateHeaders });
}

function headerFileName(request: Request): string {
  const raw = request.headers.get("x-otid-file-name") ?? "";
  try { return decodeURIComponent(raw).slice(0, 200); } catch { return ""; }
}

/** GPX-filen, "too-large" över gränsen, undefined vid fel typ eller tom body. */
async function gpxBody(request: Request): Promise<Uint8Array | "too-large" | undefined> {
  if (request.headers.get("content-type") !== PARTICIPANT_ROUTE_CONTENT_TYPE) return undefined;
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) < 1)) return undefined;
  if (declared !== null && Number(declared) > PARTICIPANT_ROUTE_MAX_BYTES) return "too-large";
  try { return await readBoundedBytes(request, PARTICIPANT_ROUTE_MAX_BYTES); }
  catch (error) { if (error instanceof RequestBodyError) return error.message === "Bodyn är för stor" ? "too-large" : undefined; throw error; }
}

export async function publicRouteUploadRoute(db: Database, request: Request, raceId: string, publicResultId: string,
  environment: Environment = process.env, now = new Date()): Promise<Response> {
  let policy;
  try { policy = securityPolicy(environment); }
  catch (error) { if (error instanceof SecurityConfigurationError) return failure(500, "INTERNAL_ERROR"); throw error; }
  if (!hasExpectedOrigin(request, policy)) return failure(403, "FORBIDDEN");
  const bytes = await gpxBody(request);
  if (bytes === "too-large") return failure(413, "TOO_LARGE");
  if (!bytes) return failure(400, "INVALID_REQUEST");
  try {
    const result = await savePublicParticipantRoute(db, { raceId, publicResultId, clientKey: clientAddress(request), bytes,
      fileName: headerFileName(request) }, now);
    switch (result.status) {
      case "ok": return Response.json(publicRouteUploadResponseSchema.parse(result.response), { status: 201, headers: privateHeaders });
      case "not-found": return failure(404, "NOT_FOUND");
      case "exists": return failure(409, "ROUTE_EXISTS");
      case "invalid-gpx": return failure(422, "INVALID_GPX");
      case "without-times": return failure(422, "ROUTE_WITHOUT_TIMES");
      case "rate-limited": return failure(429, "RATE_LIMITED");
    }
  } catch (error) { logServerError("public-route-upload", "publicRouteUploadRoute", error); return failure(500, "INTERNAL_ERROR"); }
}
