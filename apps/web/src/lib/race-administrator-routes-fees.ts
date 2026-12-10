import { raceFeeApplyResponseSchema, raceFeeEventorProblemSchema, raceFeesResponseSchema } from "@o-tid/contracts";
import { decodeIofXml } from "@o-tid/application";
import {
  adminFailure as failure, hasNoRequestBody, importFailure, IofEncodingError, privateJson as json, readIofImportBody, readJsonBody
} from "./security-policy";
import { eventorRuntime } from "./eventor-runtime";
import { resultFailure, type RaceAdministratorRouteContext } from "./race-administrator-route-context";

/**
 * Avgifter till resultatfilen (fel efter Stockholm by Night 2026-12-09, migration 0163). Bara administratören (`race-roles.ts`).
 * GET `fees` = översikten, PUT = påslag, hyrbricka och klassernas avgift, POST = hämta avgifterna (sparade filer eller Eventor).
 * POST `fees/file` = en anmälningslista (IOF XML) där bara avgifterna läses. Ger undefined för andra åtgärder.
 */
export async function handleFeesRoute(context: RaceAdministratorRouteContext): Promise<Response | undefined> {
  const { db, request, raceId, action, dependencies, proof } = context;
  const input = { ...proof, raceId };
  if (action.kind === "fees-file") {
    let bytes: Uint8Array;
    try { ({ bytes } = await readIofImportBody(request, decodeIofXml)); } catch (error) {
      if (error instanceof IofEncodingError) return importFailure(422, "INVALID_IOF_XML", [error.message]);
      return failure(400, "INVALID_REQUEST");
    }
    const result = await dependencies.raceFeesFile(db, { ...input, xmlBytes: bytes });
    if (result.status === "invalid-iof-xml") return importFailure(422, "INVALID_IOF_XML", result.issues);
    if (result.status !== "ok") return resultFailure(result.status);
    return json(raceFeeApplyResponseSchema.parse(result.response));
  }
  if (action.kind !== "fees") return undefined;
  if (request.method === "GET") {
    if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.raceFees(db, input);
    if (result.status !== "ok") return resultFailure(result.status);
    return json(raceFeesResponseSchema.parse(result.response));
  }
  let body: unknown;
  try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
  if (request.method === "PUT") {
    const result = await dependencies.raceFeeSettings(db, { ...input, request: body });
    if (result.status !== "ok") return resultFailure(result.status);
    return json(raceFeesResponseSchema.parse(result.response));
  }
  const result = await dependencies.raceFeesFetch(db, { ...input, request: body }, eventorRuntime());
  if (result.status === "eventor") return json(raceFeeEventorProblemSchema.parse({ formatVersion: 1, raceId, problem: result.outcome }));
  if (result.status !== "ok") return resultFailure(result.status);
  return json(raceFeeApplyResponseSchema.parse(result.response));
}
