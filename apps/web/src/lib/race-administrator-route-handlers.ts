import type { Database } from "@o-tid/database";
import { raceNavigationResponseSchema, raceSessionAbsentSchema, raceSessionResponseSchema, raceSettingsRequestSchema, raceSettingsResponseSchema } from "@o-tid/contracts";
import {
  clearSessionCookies,
  adminFailure as failure,
  hasExpectedOrigin,
  hasNoRequestBody,
  privateJson as json,
  privateHeaders,
  securityPolicy,
  sessionProof
} from "./security-policy";
import { raceAdministratorServices as services, resultFailure, type RaceAdministratorAction as Action,
  type RaceAdministratorRouteContext } from "./race-administrator-route-context";
import { handleRaceDayRoute } from "./race-administrator-routes-race-day";
import { handlePreparationRoute } from "./race-administrator-routes-preparation";
import { handleResultRoute } from "./race-administrator-routes-results";
import { handleEntryRoute } from "./race-administrator-routes-entries";
import { handleVariantRoute } from "./race-administrator-routes-variants";
import { handleRelayRoute, write as idempotentWrite } from "./race-administrator-routes-relay";
import { handleSourceRoute } from "./race-administrator-routes-sources";
import { handleMapRoute } from "./race-administrator-routes-maps";
import { handleRouteChoiceRoute } from "./race-administrator-routes-route-choice";
import { handleCourseSettingRoute } from "./race-administrator-routes-course-setting";
import { handlePeopleRoute } from "./race-administrator-routes-people";
import { handlePublicationRoute } from "./race-administrator-routes-publication";
import { handleRadioRoute } from "./race-administrator-routes-radio";
import { handleCompetitionRoute } from "./race-administrator-routes-competition";
import { handleRemovalRoute } from "./race-administrator-routes-removal";
import { handleCorrectionRoute } from "./race-administrator-routes-corrections";
import { bumpRaceChangeGeneration, RESULT_WRITES } from "./race-change-generation";
import { retryReadConflicts } from "./read-conflict";
import { logServerError } from "./server-error-log";
import { handlePartyRoute } from "./race-administrator-routes-party";
import { handleBingoRoute } from "./race-administrator-routes-bingo";
import { handleMastermindRoute } from "./race-administrator-routes-mastermind";
import { handleFeesRoute } from "./race-administrator-routes-fees";
import { courseSettingRequirementFor, principalAllows, raceRoleFor } from "./race-roles";
import { courseSettingAllows } from "@o-tid/application";
import { UUID_PATTERN as uuid } from "@o-tid/contracts";
import { guestMayUse } from "./guest-demo-limits";

type Environment = Partial<Pick<NodeJS.ProcessEnv, "NODE_ENV" | "O_TID_PUBLIC_ORIGIN">>;

/**
 * Tävlingens adminroutes. Kontrollerar adress, metod, origin och rollen (administratör eller funktionär,
 * `race-roles.ts`) innan åtgärden lämnas till sin grupp. Förfrågan bär kontots session (ADR-0173 beslut 4);
 * här finns läsning av rollen och utloggning.
 */
export async function raceAdministratorRoute(db: Database, request: Request, raceId: string, action: Action,
  overrides: Partial<typeof services> = services, environment: Environment = process.env): Promise<Response> {
  const dependencies = { ...services, ...overrides };
  const url = new URL(request.url);
  const before = url.searchParams.get("beforeVersion");
  const beforeVersion = before === null ? undefined : Number(before);
  const validHistoryQuery = action.kind === "changes" &&
    [...url.searchParams.keys()].every(key => key === "beforeVersion") &&
    url.searchParams.getAll("beforeVersion").length <= 1 &&
    (before === null || (/^[1-9]\d{0,9}$/.test(before) && Number.isSafeInteger(beforeVersion) && beforeVersion! <= 2_147_483_647));
  const cursor = url.searchParams.get("cursor");
  const validCheckinQuery = action.kind === "checkin-history" &&
    [...url.searchParams.keys()].every(key => key === "cursor") && url.searchParams.getAll("cursor").length <= 1 &&
    (cursor === null || /^[A-Za-z0-9_-]{1,1024}$/.test(cursor));
  // «Ladda ned för MeOS» (2026-12-06): start-list-export tar exakt ?format=meos.
  const validMeosQuery = action.kind === "start-list-export" && url.search === "?format=meos";
  if (!uuid.test(raceId) || ("entryId" in action && !uuid.test(action.entryId)) ||
    ("finalizationId" in action && !uuid.test(action.finalizationId)) ||
    ("classId" in action && !uuid.test(action.classId)) ||
    ("courseId" in action && !uuid.test(action.courseId)) ||
    ("noteId" in action && !uuid.test(action.noteId)) || ("suggestionId" in action && !uuid.test(action.suggestionId)) ||
    ("jobId" in action && !uuid.test(action.jobId)) || ("fileId" in action && !uuid.test(action.fileId)) || ("templateId" in action && !uuid.test(action.templateId)) ||
    ("sha256" in action && !/^[0-9a-f]{64}$/.test(action.sha256)) ||
    (url.search && !validHistoryQuery && !validCheckinQuery && !validMeosQuery)) {
    return failure(400, "INVALID_REQUEST");
  }
  const allowed = allowedMethods(action);
  if (!allowed.includes(request.method)) return new Response(null, { status: 405,
    headers: { ...privateHeaders, allow: allowed.join(", ") } });
  let policy;
  try { policy = securityPolicy(environment); } catch (error) {
    logServerError("race-administrator", "security-policy", error);
    return failure(500, "INTERNAL_ERROR");
  }
  const write = request.method !== "GET";
  if (write && !hasExpectedOrigin(request, policy)) return failure(403, "FORBIDDEN");
  const proof = sessionProof(request, policy, write);
  try {
    if (action.kind === "session" && request.method === "DELETE") {
      if (!await hasNoRequestBody(request).catch(() => false)) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.logout(db, proof);
      if (result.status === "unauthorized") return clearSessionCookies(resultFailure(result.status), policy);
      if (result.status !== "logged-out" && result.status !== "already-logged-out") return resultFailure(result.status);
      return clearSessionCookies(new Response(null, { status: 204, headers: privateHeaders }), policy);
    }
    // Steg 66: banläggningens åtgärder prövas med banläggningens behörighet (race-roles.ts), inte rollen på tävlingen.
    const courseRequirement = courseSettingRequirementFor(action.kind, request.method);
    if (courseRequirement) {
      const access = await dependencies.authenticateCourseSetting(db, { ...proof, raceId, required: courseRequirement, requireCsrf: write });
      if (access.status !== "authenticated") return resultFailure(access.status);
      if (access.principal.raceId !== raceId || !courseSettingAllows(access.principal, courseRequirement)) return failure(403, "FORBIDDEN");
      if (access.principal.guest && !guestMayUse(action.kind, request.method)) return failure(403, "FORBIDDEN");
      const context: RaceAdministratorRouteContext = { db, request, raceId, action, dependencies, proof, cursor, beforeVersion,
        courseSetting: access.principal };
      if (!write) return await retryReadConflicts(() => dispatchRaceAdministratorRoute(context));
      return await dispatchRaceAdministratorRoute(context);
    }
    // Rollen kontrolleras innan en ändring tolkas eller deltagardata läses. Funktionären får 403 för allt annat.
    const role = raceRoleFor(action.kind, request.method);
    const auth = await dependencies.authenticate(db, { ...proof, raceId, role, requireCsrf: write });
    // Frågan "har jag en session?" utan session är ett normalt svar, inte ett fel i webbläsarens konsol (PLAN.md steg 22).
    // Ägaren 2026-11-03: den som bara har banläggningen på tävlingen skickas dit i stället för till en tom arbetsyta, och
    // funktionären med banläggning ser den i sidopanelen.
    const courseLevel = async () => {
      if (action.kind !== "session" && action.kind !== "navigation") return undefined;
      const access = await dependencies.authenticateCourseSetting(db, { ...proof, raceId, required: "MAP", requireCsrf: false });
      return access.status === "authenticated" && access.principal.raceId === raceId ? access.principal.level : undefined;
    };
    if (action.kind === "session" && auth.status === "unauthorized") {
      const courseSetting = await courseLevel();
      return json(raceSessionAbsentSchema.parse({ formatVersion: 1, raceId, authenticated: false, ...(courseSetting ? { courseSetting } : {}) }));
    }
    if (auth.status !== "authenticated") return resultFailure(auth.status);
    if (!principalAllows(auth.principal, raceId, role)) return failure(403, "FORBIDDEN");
    // Demoläget: gästen provar men skriver inte ut, laddar inte ner och når inte tjänster utanför O-Tid (guest-demo-limits.ts).
    if (auth.principal.guest && !guestMayUse(action.kind, request.method)) return failure(403, "FORBIDDEN");
    if (action.kind === "navigation") {
      const courseSetting = auth.principal.role === "ADMIN" ? "EDIT" as const : await courseLevel();
      const facts = await dependencies.raceNavigationFacts(db, raceId);
      if (!facts) return failure(404, "NOT_FOUND");
      return json(raceNavigationResponseSchema.parse({ raceId, ...facts, role: auth.principal.role, ...(courseSetting ? { courseSetting } : {}) }));
    }
    if (action.kind === "session") {
      const courseSetting = auth.principal.role === "ADMIN" ? "EDIT" as const : await courseLevel();
      return json(raceSessionResponseSchema.parse({ formatVersion: 1, raceId, role: auth.principal.role, expiresAt: auth.principal.expiresAt,
        ...(courseSetting ? { courseSetting } : {}) }));
    }
    const context: RaceAdministratorRouteContext = { db, request, raceId, action, dependencies, proof, cursor, beforeVersion, environment };
    // Steg 51: en läsning (speakern, kvar i skogen, listorna) som avbröts av en samtidig ändring görs om i stället för 500.
    if (!write) return await retryReadConflicts(() => dispatchRaceAdministratorRoute(context));
    // Översynen 2026-11-02: en skrivning som PostgreSQL avbröt (40001, 40P01) görs om i databaspoolen (`createDatabase`).
    const response = await dispatchRaceAdministratorRoute(context);
    // Steg 54: en lyckad ändring syns direkt i det som delas eller cachas för inloggade (`race-change-generation.ts`).
    if (response.ok && !RESULT_WRITES.has(action.kind)) bumpRaceChangeGeneration(raceId);
    return response;
  } catch (error) {
    logServerError("race-administrator", `${request.method} ${action.kind}`, error);
    return failure(500, "INTERNAL_ERROR");
  }
}

async function dispatchRaceAdministratorRoute(context: RaceAdministratorRouteContext): Promise<Response> {
  const { action, dependencies } = context;
  return await handleRaceDayRoute(context) ?? await handlePreparationRoute(context) ?? await handleResultRoute(context) ??
    await handleEntryRoute(context) ?? await handleVariantRoute(context) ?? await handleRelayRoute(context) ?? await handleSourceRoute(context) ??
    await handleMapRoute(context) ?? await handleRouteChoiceRoute(context) ?? await handleCourseSettingRoute(context) ?? await handlePeopleRoute(context) ?? await handlePublicationRoute(context) ?? await handleRadioRoute(context) ??
    await handleCompetitionRoute(context) ?? await handleRemovalRoute(context) ?? await handleCorrectionRoute(context) ??
    await handlePartyRoute(context) ?? await handleBingoRoute(context) ?? await handleMastermindRoute(context) ?? await handleFeesRoute(context) ??
    (action.kind === "race-settings"
      ? await idempotentWrite(context, "race-settings", raceSettingsRequestSchema, raceSettingsResponseSchema, dependencies.raceSettings) : undefined) ??
    failure(500, "INTERNAL_ERROR");
}

/**
 * HTTP-metoderna per åtgärd (405 med `Allow` för andra). En åtgärd som inte står här tar PATCH när den gäller en deltagare
 * (`entryId`) eller klassens kapacitet, annars GET.
 */
const ROUTE_METHODS: Readonly<Partial<Record<Action["kind"], readonly string[]>>> = {
  people: ["GET", "POST", "PATCH", "DELETE"], "people-invitation": ["POST"], "uninterpreted-readouts": ["GET", "POST"],
  "uninterpreted-readouts-reread": ["POST"], party: ["GET", "POST"], "party-logo": ["PUT", "DELETE"], "party-guests": ["POST"],
  "party-desk-events": ["POST"], radio: ["GET", "PUT"], "radio-fetch": ["POST"], "race-publication": ["PUT", "DELETE"],
  "course-secrecy": ["PUT", "DELETE", "PATCH"], "race-map": ["GET", "PUT", "DELETE"], "race-map-image": ["GET"],
  "race-map-georeference": ["POST"], "race-map-source": ["GET", "POST", "PATCH", "DELETE"], "route-choice": ["GET"],
  "route-choice-calibration": ["GET"], "route-choice-settings": ["POST"], "route-choice-published": ["POST"],
  "course-setting": ["GET", "PUT"], "course-setting-revisions": ["GET", "POST"], "course-setting-revision": ["GET"],
  "course-setting-original": ["GET"], "course-setting-import": ["POST"], "course-setting-restore": ["POST"],
  "course-setting-transfer": ["POST"], "course-setting-notes": ["GET", "POST"], "course-setting-suggestions": ["GET", "POST"],
  "course-setting-edits": ["POST"], "course-setting-note-reply": ["POST"], "course-setting-suggestion-decision": ["POST"],
  "course-setting-mode": ["PUT"], "course-setting-note-status": ["PUT"], "course-setting-inspections": ["GET", "PUT"],
  "course-setting-fork-letters": ["GET"],
  "course-setting-map-link": ["GET", "POST", "DELETE"], "course-setting-print-jobs": ["GET", "POST"],
  "course-setting-print-job": ["DELETE"], "course-setting-print-job-pdf": ["GET"], "course-setting-print-link": ["GET", "POST", "DELETE"],
  "course-setting-print-link-profile": ["DELETE"],
  "course-setting-print-files": ["GET", "POST"], "course-setting-print-file": ["GET", "DELETE"], "course-setting-paper-images": ["POST"],
  "course-setting-paper-image": ["GET"], "course-setting-paper-library": ["GET", "POST"],
  "course-setting-paper-library-item": ["DELETE"], "course-setting-note": ["DELETE", "PATCH"],
  "course-setting-note-reply-item": ["DELETE", "PATCH"], "course-setting-note-photo": ["GET"], "course-setting-events": ["GET"],
  "participant-route": ["POST", "DELETE"], eventor: ["GET", "PUT", "DELETE"], "runner-database": ["GET", "POST", "DELETE"],
  "runner-search": ["POST"], "source-sync": ["GET", "POST"], "eventor-events": ["GET"], "eventor-test": ["POST"],
  "eventor-event": ["POST"], "eventor-sync-preview": ["POST"], "course-file-preview": ["POST"], "source-sync-consequence": ["POST"],
  "entry-status": ["GET", "POST"], "unknown-readout-resolution": ["GET", "POST"], "unknown-readout-dismissal": ["POST"], "transfer-preview": ["POST"],
  "remaining-runners": ["GET", "POST"],
  "class-result-recalculation": ["GET", "POST"], "race-corrections": ["GET", "POST"], draw: ["GET", "POST"],
  "results-official": ["GET", "POST"], "self-registration-cleanup": ["GET", "POST"], "review-conflicts": ["POST"],
  "conflict-candidate": ["GET"], session: ["GET", "DELETE"], "checkin-history": ["GET"], "effective-result": ["GET"], changes: ["GET"],
  "control-map": ["GET"], "entry-control-map": ["GET"], "start-correction": ["POST"], "manual-return-withdrawal": ["POST"],
  "manual-return": ["POST"], publication: ["POST"], "draw-preview": ["POST"], "race-date-move-preview": ["POST"], finalize: ["POST"],
  recalculate: ["POST"], registration: ["POST"], "registration-candidates": ["POST"], "manual-course-class": ["POST"],
  "manual-class": ["POST"], "course-edit-preview": ["POST"], "course-edit": ["POST"], "class-edit-preview": ["POST"],
  "class-edit": ["POST"], "rogaining-preview": ["POST"], rogaining: ["POST"], "entry-variant-preview": ["POST"],
  "entry-variant": ["POST"], "class-variant-distribution": ["POST"], "class-variant-rebalance-preview": ["POST"], "map-print": ["POST"], "map-reserve": ["POST"],
  "relay-class": ["POST"], "relay-team": ["POST"], "relay-leg-runner": ["POST"], "relay-start-times": ["POST"],
  "relay-class-edit": ["POST"], "relay-team-edit": ["POST"], "relay-team-removal": ["POST"], "relay-team-dns": ["POST"],
  "relay-leg-variant": ["POST"], "race-settings": ["POST"], "readout-registrations": ["POST"], "course-details": ["POST"],
  "entry-removal": ["POST"], "class-removal": ["POST"], "course-removal": ["POST"], "race-corrections-preview": ["POST"],
  "readout-reread": ["POST"], "readout-reread-preview": ["POST"], bingo: ["GET", "PUT"], mastermind: ["GET", "POST", "PUT"],
  "added-entries": ["GET"], "entry-paid-on-site": ["GET", "PUT"], "withdrawn-before-race": ["GET", "POST"], "late-withdrawals": ["GET"],
  "card-change-wishes": ["GET", "PUT"], fees: ["GET", "PUT", "POST"], "fees-file": ["POST"]
};

function allowedMethods(action: Action): string[] {
  // B5: en sparad kartfil (`race-map-source` med sha256) går bara att läsa.
  if (action.kind === "race-map-source" && action.sha256 !== undefined) return ["GET"];
  return [...(ROUTE_METHODS[action.kind] ?? ("entryId" in action || action.kind === "capacity" ? ["PATCH"] : ["GET"]))];
}
