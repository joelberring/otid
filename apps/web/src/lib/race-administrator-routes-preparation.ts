import { classCapacityKeySchema, classCapacityRequestSchema, classCapacityResponseSchema,
  manualCourseClassCreateIdempotencyKeySchema, manualCourseClassCreateRequestSchema,
  manualCourseClassCreateResponseSchema, manualClassCreateIdempotencyKeySchema, manualClassCreateRequestSchema,
  manualClassCreateResponseSchema, courseEditListResponseSchema,
  courseEditPreviewRequestSchema, courseEditPreviewResponseSchema, courseEditIdempotencyKeySchema, courseEditRequestSchema,
  courseEditResponseSchema, classEditPreviewRequestSchema, classEditPreviewResponseSchema, classEditIdempotencyKeySchema,
  classEditRequestSchema, classEditResponseSchema,
  startDrawSetupResponseSchema,
  startDrawPreviewRequestSchema, startDrawPreviewResponseSchema, startDrawRequestSchema,
  startDrawIdempotencyKeySchema, startDrawResponseSchema, startListPublicationPreviewResponseSchema,
  startListPublicationRequestSchema, startListPublicationIdempotencyKeySchema, rogainingChangePreviewRequestSchema,
  rogainingChangePreviewResponseSchema, rogainingChangeIdempotencyKeySchema, rogainingChangeRequestSchema,
  rogainingChangeResponseSchema, raceDateMovePreviewRequestSchema, raceDateMovePreviewResponseSchema } from "@o-tid/contracts";
import {
  adminFailure as failure,
  hasNoRequestBody,
  privateJson as json,
  privateHeaders,
  readJsonBody
} from "./security-policy";
import { parseAdministratorPublicationReceipt } from "./administrator-publication-client";
import { resultFailure, type RaceAdministratorRouteContext } from "./race-administrator-route-context";

/** Lottningen bär inställningar per klass, startordning och seedning (PLAN.md steg 26): större än andra anrop. */
const START_DRAW_MAX_BODY_BYTES = 768 * 1024;

/** Förberedelse: banor (Redigera bana), klasser (Redigera klass), maxantal, lottning och publicering av startlista. Ger undefined för åtgärder som inte hör till gruppen. */
export async function handlePreparationRoute(context: RaceAdministratorRouteContext): Promise<Response | undefined> {
  const { db, request, raceId, action, dependencies, proof } = context;
  if (action.kind === "courses") {
    if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.courses(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = courseEditListResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "course-edit-preview") {
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = courseEditPreviewRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.courseEditPreview(db, { ...proof, raceId, courseId: action.courseId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = courseEditPreviewResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.courseId !== action.courseId ||
        JSON.stringify(response.controlCodes) !== JSON.stringify(parsed.data.controlCodes ?? []) ||
        // Steg 49: en prövad struktur ger varianterna i `forking`.
        (parsed.data.forking !== undefined) !== (response.forking !== undefined)) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "course-edit") {
    const key = courseEditIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = courseEditRequestSchema.safeParse(body);
    if (!parsed.success || parsed.data.courseId !== action.courseId || key.data !== `course-edit:${parsed.data.requestId}`) {
      return failure(400, "INVALID_REQUEST");
    }
    const result = await dependencies.courseEdit(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    // Någon löpares status ändras sedan beskedet visades: klienten hämtar nytt besked och frågar igen.
    if (result.status === "confirmation-required") return failure(409, "CONFLICT");
    if (result.status !== "edited") return resultFailure(result.status);
    const response = courseEditResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.courseId !== action.courseId || response.requestId !== parsed.data.requestId ||
        JSON.stringify(response.request) !== JSON.stringify(parsed.data)) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "class-edit-preview") {
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = classEditPreviewRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.classEditPreview(db, { ...proof, raceId, classId: action.classId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = classEditPreviewResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.classId !== action.classId || response.courseId !== parsed.data.courseId ||
        response.startRule !== parsed.data.startRule) {
      return failure(500, "INTERNAL_ERROR");
    }
    return json(response);
  }
  if (action.kind === "class-edit") {
    const key = classEditIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = classEditRequestSchema.safeParse(body);
    if (!parsed.success || parsed.data.classId !== action.classId || key.data !== `class-edit:${parsed.data.requestId}`) {
      return failure(400, "INVALID_REQUEST");
    }
    const result = await dependencies.classEdit(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    // Någon löpares status ändras sedan beskedet visades: klienten hämtar nytt besked och frågar igen.
    if (result.status === "confirmation-required") return failure(409, "CONFLICT");
    if (result.status !== "edited") return resultFailure(result.status);
    const response = classEditResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.classId !== action.classId || response.requestId !== parsed.data.requestId ||
        JSON.stringify(response.request) !== JSON.stringify(parsed.data)) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "rogaining-preview") {
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = rogainingChangePreviewRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.rogainingPreview(db, { ...proof, raceId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = rogainingChangePreviewResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "rogaining") {
    const key = rogainingChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = rogainingChangeRequestSchema.safeParse(body);
    if (!parsed.success || key.data !== `rogaining-change:${parsed.data.requestId}`) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.rogaining(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    // Någon löpares status eller summa ändras sedan beskedet visades: klienten hämtar nytt besked och frågar igen.
    if (result.status === "confirmation-required") return failure(409, "CONFLICT");
    if (result.status !== "changed") return resultFailure(result.status);
    const response = rogainingChangeResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.requestId !== parsed.data.requestId ||
        JSON.stringify(response.request) !== JSON.stringify(parsed.data)) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "start-list-export") {
    // PLAN.md steg 13: startlistan som den ser ut nu (inte den publicerade) som IOF XML.
    // ?format=meos: filen till MeOS som reserv (bricka och varianten som i banfilen).
    const meos = new URL(request.url).searchParams.get("format") === "meos";
    const result = await dependencies.startListExport(db, { ...proof, raceId, ...(meos ? { meos: true } : {}) });
    if (result.status === "empty") return failure(404, "NOT_FOUND");
    if (result.status !== "exported") return resultFailure(result.status);
    return new Response(result.xml, { headers: { ...privateHeaders, "content-type": "application/xml; charset=utf-8",
      "content-disposition": `attachment; filename="${meos ? "meos-startlista" : "startlista"}.xml"` } });
  }
  if (action.kind === "publication-preview") {
    const result = await dependencies.publicationPreview(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = startListPublicationPreviewResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "publication") {
    const key = startListPublicationIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = startListPublicationRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.publication(db, { ...proof, raceId, request: parsed.data, idempotencyKey: key.data });
    if (result.status !== "decided") return resultFailure(result.status);
    return json(parseAdministratorPublicationReceipt(result.response, raceId, {
      id: key.data.slice("start-list-publication:".length), request: parsed.data
    }));
  }
  if (action.kind === "draw" && request.method === "GET") {
    if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.drawSetup(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = startDrawSetupResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "race-date-move-preview") {
    let body: unknown;
    try { body = await readJsonBody(request, 4 * 1024); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = raceDateMovePreviewRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.raceDateMovePreview(db, { ...proof, raceId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = raceDateMovePreviewResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "draw-preview") {
    let body: unknown;
    try { body = await readJsonBody(request, START_DRAW_MAX_BODY_BYTES); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = startDrawPreviewRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.drawPreview(db, { ...proof, raceId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = startDrawPreviewResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.classes.length !== parsed.data.classes.length) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "draw") {
    const key = startDrawIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request, START_DRAW_MAX_BODY_BYTES); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = startDrawRequestSchema.safeParse(body);
    if (!parsed.success || key.data !== `start-draw:${parsed.data.requestId}`) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.draw(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    // Starttider eller resultat ändras sedan beskedet visades: klienten hämtar nytt besked och frågar igen.
    if (result.status === "confirmation-required") return failure(409, "CONFLICT");
    if (result.status !== "drawn") return resultFailure(result.status);
    const response = startDrawResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.requestId !== parsed.data.requestId ||
        JSON.stringify(response.request) !== JSON.stringify(parsed.data)) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "manual-class") {
    const key = manualClassCreateIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = manualClassCreateRequestSchema.safeParse(body);
    if (!parsed.success || key.data !== `manual-class-create:${parsed.data.requestId}`) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.manualClass(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "created") return resultFailure(result.status);
    const response = manualClassCreateResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.requestId !== parsed.data.requestId ||
      JSON.stringify(response.request) !== JSON.stringify(parsed.data)) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "manual-course-class") {
    const key = manualCourseClassCreateIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = manualCourseClassCreateRequestSchema.safeParse(body);
    if (!parsed.success || key.data.slice("manual-course-class-create:".length) !== parsed.data.requestId) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.manualCourseClass(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "created") return resultFailure(result.status);
    const response = manualCourseClassCreateResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.requestId !== parsed.data.requestId ||
      JSON.stringify(response.request) !== JSON.stringify(parsed.data)) {
      return failure(500, "INTERNAL_ERROR");
    }
    return json(response);
  }
  if (action.kind === "capacity") {
    const key = classCapacityKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = classCapacityRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.capacity(db, { ...proof, raceId, classId: action.classId, idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    const response = classCapacityResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.classId !== action.classId || response.requestId !== key.data.slice("class-capacity:".length) ||
      response.versionBefore !== parsed.data.expectedCapacityVersion || response.previousMaxEntries !== parsed.data.expectedMaxEntries || response.maxEntries !== parsed.data.maxEntries) {
      return failure(500, "INTERNAL_ERROR");
    }
    return json(response);
  }
  return undefined;
}
