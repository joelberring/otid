import { entryClassAdminListResponseSchema, entryClassChangeIdempotencyKeySchema, entryClassChangeRequestSchema,
  entryClassChangeResponseSchema, entryTransferCandidatesSchema,
  entryTransferRequestSchema, entryTransferIdempotencyKeySchema, entryTransferResponseSchema,
  entryCardChangeIdempotencyKeySchema, entryCardChangeRequestSchema, entryCardChangeResponseSchema, entryCardInUseResponseSchema,
  entryCardRentalChangeIdempotencyKeySchema, entryCardRentalChangeRequestSchema, entryCardRentalChangeResponseSchema,
  entryCardRentalReturnChangeIdempotencyKeySchema, entryCardRentalReturnChangeRequestSchema,
  entryCardRentalReturnChangeResponseSchema, entryCardRentalReuseIdempotencyKeySchema,
  entryCardRentalReuseRequestSchema, entryCardRentalReuseResponseSchema,
  entryStartTimeChangeIdempotencyKeySchema, entryStartTimeChangeRequestSchema, entryStartTimeChangeResponseSchema,
  entryIdentityAdminListResponseSchema, entryIdentityChangeIdempotencyKeySchema, entryIdentityChangeRequestSchema,
  entryRegistrationIdempotencyKeySchema, entryRegistrationRequestSchema, entryRegistrationCandidatesRequestSchema,
  entryRegistrationCandidatesResponseSchema, addedEntriesResponseSchema, entryPaidOnSiteRequestSchema,
  entryPaidOnSiteResponseSchema, withdrawnBeforeRaceResponseSchema, withdrawnBeforeRaceDecisionRequestSchema,
  withdrawnBeforeRaceDecisionResponseSchema, lateWithdrawalsResponseSchema, cardChangeWishesResponseSchema,
  cardChangeWishDoneRequestSchema, cardChangeWishDoneResponseSchema, entryTransferPreviewResponseSchema } from "@o-tid/contracts";
import {
  adminFailure as failure,
  hasNoRequestBody,
  privateJson as json,
  readJsonBody
} from "./security-policy";
import { parseIdentityReceipt } from "./entry-identity-client";

const ENTRY_IDENTITY_MAX_BODY_BYTES = 8 * 1024;
import { parseRegistrationReceipt } from "./entry-registration-client";
import { resultFailure, type RaceAdministratorRouteContext } from "./race-administrator-route-context";

/** Deltagare: lista, anmälan, identitet, klass, bricka, hyrbricka, betalning och starttid. Ger undefined för åtgärder som inte hör till gruppen. */
export async function handleEntryRoute(context: RaceAdministratorRouteContext): Promise<Response | undefined> {
  const { db, request, raceId, action, dependencies, proof } = context;
  if (action.kind === "participants") {
    const result = await dependencies.participants(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = entryClassAdminListResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  // ADR-0170 tillägg 2026-12-01: "Tillagda i O-Tid" och "Betald på plats" (bara administratören, `race-roles.ts`).
  if (action.kind === "added-entries") {
    if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.addedEntries(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = addedEntriesResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "entry-paid-on-site") {
    let result;
    if (request.method === "GET") {
      if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
      result = await dependencies.entryPaidOnSite(db, { ...proof, raceId, entryId: action.entryId });
    } else {
      let body: unknown;
      try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
      const parsed = entryPaidOnSiteRequestSchema.safeParse(body);
      if (!parsed.success) return failure(400, "INVALID_REQUEST");
      result = await dependencies.setEntryPaidOnSite(db, { ...proof, raceId, entryId: action.entryId, request: parsed.data });
    }
    if (result.status !== "ok") return resultFailure(result.status);
    const response = entryPaidOnSiteResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  // ADR-0170 tillägg 2026-12-05: "Avanmälda före tävlingen" och "Återbud (ska betala)" (bara administratören, i tjänsterna).
  if (action.kind === "withdrawn-before-race") {
    let result;
    if (request.method === "GET") {
      if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
      result = await dependencies.withdrawnBeforeRace(db, { ...proof, raceId });
      if (result.status !== "ok") return resultFailure(result.status);
      const response = withdrawnBeforeRaceResponseSchema.parse(result.response);
      return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
    }
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = withdrawnBeforeRaceDecisionRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const decided = await dependencies.decideWithdrawnBeforeRace(db, { ...proof, raceId, request: parsed.data });
    if (decided.status !== "saved") return resultFailure(decided.status);
    const response = withdrawnBeforeRaceDecisionResponseSchema.parse(decided.response);
    return response.raceId === raceId && response.requestId === parsed.data.requestId ? json(response) : failure(500, "INTERNAL_ERROR");
  }
  // Ägaren 2026-12-06: "Önskade brickbyten" (bara administratören, i tjänsterna).
  if (action.kind === "card-change-wishes") {
    if (request.method === "GET") {
      if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.cardChangeWishes(db, { ...proof, raceId });
      if (result.status !== "ok") return resultFailure(result.status);
      const response = cardChangeWishesResponseSchema.parse(result.response);
      return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
    }
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = cardChangeWishDoneRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const saved = await dependencies.setCardChangeWishDone(db, { ...proof, raceId, request: parsed.data });
    if (saved.status !== "saved") return resultFailure(saved.status);
    const response = cardChangeWishDoneResponseSchema.parse(saved.response);
    return response.raceId === raceId && response.wishId === parsed.data.wishId ? json(response) : failure(500, "INTERNAL_ERROR");
  }
  if (action.kind === "late-withdrawals") {
    if (!await hasNoRequestBody(request)) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.lateWithdrawals(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = lateWithdrawalsResponseSchema.parse(result.response);
    return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
  }
  if (action.kind === "transfer-candidates") {
    const result = await dependencies.transferCandidates(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = entryTransferCandidatesSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "registration-candidates") {
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryRegistrationCandidatesRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.registrationCandidates(db, { ...proof, raceId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = entryRegistrationCandidatesResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "registration") {
    const key = entryRegistrationIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryRegistrationRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.registration(db, { ...proof, raceId, idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "registered") return resultFailure(result.status);
    return json(parseRegistrationReceipt(result.response, raceId, {
      id: key.data.slice("entry-registration:".length), request: parsed.data
    }));
  }
  if (action.kind === "identity-candidates") {
    const result = await dependencies.identityCandidates(db, { ...proof, raceId });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = entryIdentityAdminListResponseSchema.parse(result.response);
    if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "identity") {
    const key = entryIdentityChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request, ENTRY_IDENTITY_MAX_BODY_BYTES); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryIdentityChangeRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.identity(db, { ...proof, raceId, entryId: action.entryId, idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    return json(parseIdentityReceipt(result.response, raceId, {
      id: key.data.slice("entry-identity-change:".length), entryId: action.entryId, request: parsed.data
    }));
  }
  if (action.kind === "start-time") {
    const key = entryStartTimeChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryStartTimeChangeRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.startTime(db, { ...proof, raceId, entryId: action.entryId, idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    const response = entryStartTimeChangeResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId || response.classId !== parsed.data.expectedClassId ||
      response.requestId !== key.data.slice("entry-start-time-change:".length) || response.entryVersionBefore !== parsed.data.expectedEntryVersion ||
      response.previousFixedStartTime !== parsed.data.expectedFixedStartTime ||
      response.fixedStartTime !== parsed.data.fixedStartTime) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "card") {
    const key = entryCardChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryCardChangeRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.card(db, { ...proof, raceId, entryId: action.entryId, idempotencyKey: key.data, request: parsed.data });
    // Översynen 2026-11-02: brickan är aktiv hos en annan löpare – säg vem, så att administratören kan byta med hen.
    if (result.status === "card-in-use") {
      return json(entryCardInUseResponseSchema.parse({ formatVersion: 1, error: "CARD_IN_USE", holder: result.holder }), 409);
    }
    if (result.status !== "changed") return resultFailure(result.status);
    const response = entryCardChangeResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId || response.classId !== parsed.data.expectedClassId ||
      response.requestId !== key.data.slice("entry-card-change:".length) || response.entryVersionBefore !== parsed.data.expectedEntryVersion ||
      response.activeAssignment.cardNumber !== parsed.data.cardNumber ||
      (response.previousAssignment?.id ?? null) !== (parsed.data.expectedAssignment?.id ?? null) ||
      (response.previousAssignment?.cardNumber ?? null) !== (parsed.data.expectedAssignment?.cardNumber ?? null) ||
      response.swappedWith?.entryId !== parsed.data.swapWith?.entryId) {
      return failure(500, "INTERNAL_ERROR");
    }
    return json(response);
  }
  if (action.kind === "card-rental") {
    const key = entryCardRentalChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryCardRentalChangeRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.cardRental(db, { ...proof, raceId, entryId: action.entryId,
      idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    const response = entryCardRentalChangeResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId ||
      response.classId !== parsed.data.expectedClassId ||
      response.requestId !== key.data.slice("entry-card-rental-change:".length) ||
      response.assignment.id !== parsed.data.expectedAssignment.id ||
      response.assignment.cardNumber !== parsed.data.expectedAssignment.cardNumber ||
      response.previousIsRental !== parsed.data.expectedAssignment.isRental || response.isRental !== parsed.data.isRental ||
      response.entryVersionBefore !== parsed.data.expectedEntryVersion) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "card-rental-return") {
    const key = entryCardRentalReturnChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryCardRentalReturnChangeRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.cardRentalReturn(db, { ...proof, raceId, entryId: action.entryId,
      idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    const response = entryCardRentalReturnChangeResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId ||
      response.classId !== parsed.data.expectedClassId ||
      response.requestId !== key.data.slice("entry-card-rental-return-change:".length) ||
      response.assignment.id !== parsed.data.expectedAssignment.id ||
      response.assignment.cardNumber !== parsed.data.expectedAssignment.cardNumber ||
      response.previousRentalReturned !== parsed.data.expectedAssignment.rentalReturned ||
      response.rentalReturned !== parsed.data.rentalReturned ||
      response.entryVersionBefore !== parsed.data.expectedEntryVersion) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  if (action.kind === "card-rental-reuse") {
    const key = entryCardRentalReuseIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryCardRentalReuseRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.cardRentalReuse(db, { ...proof, raceId, entryId: action.entryId,
      idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    const response = entryCardRentalReuseResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.target.entryId !== action.entryId ||
      response.target.classId !== parsed.data.expectedTargetClassId ||
      response.requestId !== key.data.slice("entry-card-rental-reuse:".length) ||
      response.source.entryId !== parsed.data.source.entryId || response.source.classId !== parsed.data.source.classId ||
      response.source.assignment.id !== parsed.data.source.assignment.id ||
      response.source.assignment.cardNumber !== parsed.data.source.assignment.cardNumber ||
      response.sourceEntryVersionBefore !== parsed.data.source.entryVersion ||
      response.targetEntryVersionBefore !== parsed.data.expectedTargetEntryVersion) return failure(500, "INTERNAL_ERROR");
    return json(response);
  }
  // Ägaren 2026-12-09: klassbytets förhandsvisning (starttid, variant och resultat), utan idempotensnyckel – den ändrar inget.
  if (action.kind === "transfer-preview") {
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryTransferRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.transferPreview(db, { ...proof, raceId, entryId: action.entryId, request: parsed.data });
    if (result.status !== "ok") return resultFailure(result.status);
    const response = entryTransferPreviewResponseSchema.parse(result.response);
    return response.raceId === raceId && response.entryId === action.entryId ? json(response) : failure(500, "INTERNAL_ERROR");
  }
  if (action.kind === "transfer") {
    const key = entryTransferIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryTransferRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.transfer(db, { ...proof, raceId, entryId: action.entryId,
      idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "transferred") return resultFailure(result.status);
    const response = entryTransferResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId ||
      response.requestId !== key.data.slice("entry-transfer:".length) || JSON.stringify(response.request) !== JSON.stringify(parsed.data)) {
      return failure(500, "INTERNAL_ERROR");
    }
    return json(response);
  }
  if (action.kind === "class") {
    const key = entryClassChangeIdempotencyKeySchema.safeParse(request.headers.get("idempotency-key"));
    if (!key.success) return failure(400, "INVALID_REQUEST");
    let body: unknown;
    try { body = await readJsonBody(request); } catch { return failure(400, "INVALID_REQUEST"); }
    const parsed = entryClassChangeRequestSchema.safeParse(body);
    if (!parsed.success) return failure(400, "INVALID_REQUEST");
    const result = await dependencies.changeClass(db, { ...proof, raceId, entryId: action.entryId,
      idempotencyKey: key.data, request: parsed.data });
    if (result.status !== "changed") return resultFailure(result.status);
    const response = entryClassChangeResponseSchema.parse(result.response);
    if (response.raceId !== raceId || response.entryId !== action.entryId || response.classId !== parsed.data.classId ||
      response.entryVersionBefore !== parsed.data.expectedEntryVersion || response.requestId !== key.data.slice("entry-class-change:".length)) {
      return failure(500, "INTERNAL_ERROR");
    }
    return json(response);
  }
  return undefined;
}
