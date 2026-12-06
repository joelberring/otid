import { courseRevealRequestSchema, courseSecrecyResponseSchema, publicTimingResponseSchema, racePublicationResponseSchema } from "@o-tid/contracts";
import {
  adminFailure as failure,
  hasNoRequestBody,
  privateJson as json,
  readJsonBody
} from "./security-policy";
import { resultFailure, type RaceAdministratorRouteContext } from "./race-administrator-route-context";

/**
 * Publicera tävlingen (ADR-0172 beslut 4): PUT publicerar, DELETE slutar publicera. Båda kan upprepas utan
 * verkan. Bara administratörer når hit. Ger undefined för åtgärder som inte hör till gruppen.
 */
export async function handlePublicationRoute(context: RaceAdministratorRouteContext): Promise<Response | undefined> {
  const { db, request, raceId, action, dependencies, proof } = context;
  if (action.kind === "course-secrecy" && request.method === "PATCH") {
    // ADR-0186: före start – varianten (efter start/alltid) och kartan (efter start/direkt) publikt.
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const result = await dependencies.publicTiming(db, { ...proof, raceId, request: body });
    if (result.status !== "saved") return resultFailure(result.status);
    const response = publicTimingResponseSchema.parse(result.response);
    return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
  }
  if (action.kind === "course-secrecy") {
    // Steg 52 (ADR-0176): PUT = "Visa banorna publikt nu", PUT med { at } = publika från en tid, DELETE = ångra valet.
    let at: Date | undefined;
    if (request.method === "PUT" && request.headers.get("content-type") !== null) {
      let body: unknown;
      try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
      const parsed = courseRevealRequestSchema.safeParse(body);
      if (!parsed.success) return failure(400, "INVALID_REQUEST");
      at = new Date(parsed.data.at);
    } else if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.courseSecrecy(db, { ...proof, raceId, reveal: request.method === "PUT", ...(at ? { at } : {}) });
    if (result.status !== "saved") return resultFailure(result.status);
    const response = courseSecrecyResponseSchema.parse(result.response);
    return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
  }
  if (action.kind !== "race-publication") return undefined;
  if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
  const result = await dependencies.racePublication(db, { ...proof, raceId, published: request.method === "PUT" });
  if (result.status !== "saved") return resultFailure(result.status);
  const response = racePublicationResponseSchema.parse(result.response);
  return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
}
