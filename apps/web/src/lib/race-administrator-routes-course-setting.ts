import { createHash } from "node:crypto";
import {
  COURSE_SETTING_EDITS_MAX, COURSE_SETTING_EDITS_MAX_BYTES, COURSE_SETTING_IMPORT_MAX_BYTES, COURSE_SETTING_NOTE_MAX_BYTES, COURSE_SETTING_SAVE_MAX_BYTES,
  courseSettingConflictSchema, courseSettingEditsSavedSchema, courseSettingForkLettersSchema, courseSettingInspectionsSchema, courseSettingModeRequestSchema, courseSettingNoteSchema, courseSettingNotesSchema,
  courseSettingRevisionLabeledSchema, courseSettingRevisionSchema, courseSettingRevisionsSchema, courseSettingSavedSchema, courseSettingStateSchema, courseSettingSuggestionDecidedSchema,
  courseSettingSuggestionSchema, courseSettingSuggestionsSchema, mapLinkCreatedSchema, mapLinkStateSchema, printLinkCreatedSchema, printLinkStateSchema, courseSettingTransferProblemSchema, PRINT_JOB_REQUEST_MAX_BYTES, printJobProblemSchema,
  printJobSchema, printJobsSchema, syncPreviewResponseSchema, PAPER_IMAGE_MAX_BYTES, PAPER_TEMPLATE_MAX_BYTES, paperImageSchema, paperLibrarySchema
} from "@o-tid/contracts";
import { createCourseSettingEventStream, publishCourseSettingEvent } from "./course-setting-events";
import { RACE_PRINT_FILE_LIMITS } from "@o-tid/application";
import { bufferView, matchesIfNoneMatch } from "./http-etag";
import { adminFailure as failure, privateHeaders, privateJson as json, readBoundedBytes, readJsonBody, RequestBodyError, validDeclaredLength } from "./security-policy";
import { resultFailure, type RaceAdministratorRouteContext } from "./race-administrator-route-context";
import { requestPublicOrigin } from "./public-origin-request";

/**
 * Steg 62 (ADR-0180): banläggningens routes. Läget (GET) och sparandet med versionskontroll (PUT), inläst .ppen (POST),
 * tidigare versioner (GET, återställ med POST), den inlästa filen orörd (GET) och "Överför till tävlingen" (POST, ger
 * banfilens förhandsvisning). Skrivningar kräver CSRF. 409 ger den aktuella versionen.
 *
 * Steg 66: behörigheten är banläggningens (`COURSE_SETTING_ROUTES` i race-roles.ts). Nytt: åtgärder (POST edits),
 * arbetssättet (PUT mode), notiser med svar, status och foto, förslag och beslut, och strömmen till editorn (GET events,
 * SSE). En lyckad skrivning ger ett besked i strömmen (`course-setting-events.ts`).
 *
 * Steg 67: "kollad" per kontroll (GET och PUT inspections).
 *
 * Steg 65: PDF för tryck (bara admin): jobben (GET), nytt jobb (POST, 201; samma requestId igen 200), ta bort (DELETE)
 * och den färdiga PDF:en (GET, som bilaga, privat och utan cache). PDF:en skrivs av utskriftsarbetaren, aldrig här.
 */
async function body(request: Request, maxBytes: number): Promise<unknown> {
  try { return await readJsonBody(request, maxBytes); } catch { return undefined; }
}

const TOO_LARGE = Symbol("too-large");
/**
 * Åtgärderna (översynen 2026-11-02): en för stor kropp eller fler än `COURSE_SETTING_EDITS_MAX` åtgärder ger 413, så att
 * klienten delar upp omgången i stället för att tro att åtgärderna är avvisade (400 betyder "läs om och försök igen").
 */
async function editsBody(request: Request): Promise<unknown> {
  const declared = request.headers.get("content-length");
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > COURSE_SETTING_EDITS_MAX_BYTES) return TOO_LARGE;
  let value: unknown;
  try { value = await readJsonBody(request, COURSE_SETTING_EDITS_MAX_BYTES); } catch (error) {
    return error instanceof RequestBodyError && error.message === "Bodyn är för stor" ? TOO_LARGE : undefined;
  }
  const edits = typeof value === "object" && value !== null ? (value as { edits?: unknown }).edits : undefined;
  return Array.isArray(edits) && edits.length > COURSE_SETTING_EDITS_MAX ? TOO_LARGE : value;
}

type Saved = { status: string; response?: unknown; conflict?: unknown };
function saved(result: Saved, raceId: string, by: string): Response {
  if (result.status === "version-conflict") return json(courseSettingConflictSchema.parse(result.conflict), 409);
  if (result.status !== "ok") return resultFailure(result.status);
  const response = courseSettingSavedSchema.parse(result.response);
  if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
  publishCourseSettingEvent(raceId, { type: "version", version: response.version, by });
  return json(response);
}

/** Filnamnet i Content-Disposition: bokstäver, siffror och några tecken; alltid .ppen. */
export function ppenFileName(fileName: string): string {
  const name = fileName.replace(/[^\p{L}\p{N} ._-]/gu, "_").replace(/\.ppen$/i, "").trim().slice(0, 120) || "banlaggning";
  return `${name}.ppen`;
}

export async function handleCourseSettingRoute(context: RaceAdministratorRouteContext): Promise<Response | undefined> {
  const { db, request, raceId, action, dependencies, proof } = context;
  const input = { ...proof, raceId };
  const by = context.courseSetting?.accountId ?? "";
  switch (action.kind) {
    case "course-setting": {
      if (request.method === "GET") {
        const result = await dependencies.courseSetting(db, { ...input, origin: requestPublicOrigin(request) });
        if (result.status !== "ok") return resultFailure(result.status);
        const response = courseSettingStateSchema.parse(result.response);
        return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
      }
      const value = await body(request, COURSE_SETTING_SAVE_MAX_BYTES);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      return saved(await dependencies.courseSettingSave(db, { ...input, request: value }), raceId, by);
    }
    case "course-setting-import": {
      const value = await body(request, COURSE_SETTING_IMPORT_MAX_BYTES);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      return saved(await dependencies.courseSettingImport(db, { ...input, request: value }), raceId, by);
    }
    case "course-setting-restore": {
      const value = await body(request, 4096);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      return saved(await dependencies.courseSettingRestore(db, { ...input, request: value }), raceId, by);
    }
    case "course-setting-revisions": {
      // Ägaren 2026-11-17: POST ger en version ett namn (eller sparar den nuvarande som namngiven version).
      if (request.method === "POST") {
        const value = await body(request, 4096);
        if (value === undefined) return failure(400, "INVALID_REQUEST");
        const labeled = await dependencies.courseSettingRevisionLabel(db, { ...input, request: value });
        if (labeled.status === "conflict") return failure(409, "CONFLICT");
        if (labeled.status !== "ok") return resultFailure(labeled.status);
        const response = courseSettingRevisionLabeledSchema.parse(labeled.response);
        return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
      }
      const result = await dependencies.courseSettingRevisions(db, input);
      if (result.status !== "ok") return resultFailure(result.status);
      const response = courseSettingRevisionsSchema.parse(result.response);
      return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
    }
    case "course-setting-revision": {
      // Versionen prövas efter rollen (en funktionär får 403 oavsett adress).
      if (!Number.isSafeInteger(action.version) || action.version < 1 || action.version > 2_147_483_647) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingRevision(db, { ...input, version: action.version });
      if (result.status !== "ok") return resultFailure(result.status);
      const response = courseSettingRevisionSchema.parse(result.response);
      return response.raceId === raceId && response.version === action.version ? json(response) : failure(500, "INTERNAL_ERROR");
    }
    case "course-setting-original": {
      const result = await dependencies.courseSettingOriginal(db, input);
      if (result.status !== "ok") return resultFailure(result.status);
      const name = ppenFileName(result.fileName);
      return new Response(result.ppen, { headers: { ...privateHeaders, "content-type": "application/xml; charset=utf-8",
        "content-disposition": `attachment; filename="banlaggning.ppen"; filename*=UTF-8''${encodeURIComponent(name)}` } });
    }
    case "course-setting-transfer": {
      const value = await body(request, 4096);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingTransfer(db, { ...input, request: value });
      if (result.status === "version-conflict") return json(courseSettingConflictSchema.parse(result.conflict), 409);
      if (result.status === "problem") return json(courseSettingTransferProblemSchema.parse(result.problem), 422);
      if (result.status !== "ok") return resultFailure(result.status);
      const response = syncPreviewResponseSchema.parse(result.response);
      return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
    }
    case "course-setting-edits": {
      const value = await editsBody(request);
      if (value === TOO_LARGE) return resultFailure("too-large");
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingEdits(db, { ...input, request: value });
      if (result.status !== "ok") return resultFailure(result.status);
      const response = courseSettingEditsSavedSchema.parse(result.response);
      if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
      if (response.applied > 0) publishCourseSettingEvent(raceId, { type: "version", version: response.version, by });
      return json(response);
    }
    case "course-setting-mode": {
      const value = await body(request, 1024);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingMode(db, { ...input, request: value });
      if (result.status !== "ok") return resultFailure(result.status);
      publishCourseSettingEvent(raceId, { type: "mode", by });
      return json(courseSettingModeRequestSchema.parse({ formatVersion: 1, mode: result.mode }));
    }
    case "course-setting-notes": {
      if (request.method === "GET") {
        const result = await dependencies.courseSettingNotes(db, input);
        if (result.status !== "ok") return resultFailure(result.status);
        const response = courseSettingNotesSchema.parse(result.response);
        return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
      }
      const value = await body(request, COURSE_SETTING_NOTE_MAX_BYTES);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      return note(await dependencies.courseSettingNote(db, { ...input, request: value }), raceId, by);
    }
    case "course-setting-note-reply": {
      const value = await body(request, 16 * 1024);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      return note(await dependencies.courseSettingNoteReply(db, { ...input, noteId: action.noteId, request: value }), raceId, by);
    }
    case "course-setting-note-status": {
      const value = await body(request, 1024);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      return note(await dependencies.courseSettingNoteStatus(db, { ...input, noteId: action.noteId, request: value }), raceId, by);
    }
    // ADR-0181 beslut 8: ta bort en notis (med svar och foto) eller ett svar; öppna editorer får beskedet i strömmen.
    case "course-setting-note": {
      if (request.method === "PATCH") {
        const value = await body(request, 16 * 1024);
        if (value === undefined) return failure(400, "INVALID_REQUEST");
        return note(await dependencies.courseSettingNoteEdit(db, { ...input, noteId: action.noteId, request: value }), raceId, by);
      }
      const result = await dependencies.courseSettingNoteDelete(db, { ...input, noteId: action.noteId });
      if (result.status !== "ok") return resultFailure(result.status);
      publishCourseSettingEvent(raceId, { type: "notes", by });
      return new Response(null, { status: 204, headers: privateHeaders });
    }
    // ADR-0214: länken till kartritaren. Nyckeln finns bara i svaret när länken skapas.
    case "course-setting-map-link": {
      if (request.method === "GET") {
        const result = await dependencies.mapLink(db, input);
        return result.status === "ok" ? json(mapLinkStateSchema.parse(result.response)) : resultFailure(result.status);
      }
      if (request.method === "DELETE") {
        const result = await dependencies.mapLinkRevoke(db, input);
        return result.status === "ok" ? json(mapLinkStateSchema.parse(result.response)) : resultFailure(result.status);
      }
      const value = await body(request, 1024);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.mapLinkCreate(db, { ...input, request: value });
      return result.status === "ok" ? json(mapLinkCreatedSchema.parse(result.response), 201) : resultFailure(result.status);
    }
    case "course-setting-note-reply-item":
      if (request.method === "PATCH") {
        const value = await body(request, 16 * 1024);
        if (value === undefined) return failure(400, "INVALID_REQUEST");
        return note(await dependencies.courseSettingNoteEdit(db, { ...input, noteId: action.noteId, replyId: action.replyId, request: value }), raceId, by);
      }
      return note(await dependencies.courseSettingNoteReplyDelete(db, { ...input, noteId: action.noteId, replyId: action.replyId }), raceId, by);
    case "course-setting-note-photo": {
      const result = await dependencies.courseSettingNotePhoto(db, { ...input, noteId: action.noteId });
      if (result.status !== "ok") return resultFailure(result.status);
      const etag = `"${createHash("sha256").update(result.photo).digest("hex")}"`;
      const headers = {
        ...privateHeaders,
        "cache-control": "private, max-age=86400, immutable",
        etag,
        vary: "Cookie",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox"
      };
      if (matchesIfNoneMatch(request.headers.get("if-none-match"), etag)) {
        return new Response(null, { status: 304, headers });
      }
      return new Response(bufferView(result.photo), { headers: { ...headers, "content-type": result.mediaType,
        "content-length": String(result.photo.byteLength) } });
    }
    case "course-setting-suggestions": {
      if (request.method === "GET") {
        const result = await dependencies.courseSettingSuggestions(db, input);
        if (result.status !== "ok") return resultFailure(result.status);
        const response = courseSettingSuggestionsSchema.parse(result.response);
        return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
      }
      const value = await body(request, COURSE_SETTING_EDITS_MAX_BYTES);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingSuggestion(db, { ...input, request: value });
      if (result.status !== "ok") return resultFailure(result.status);
      publishCourseSettingEvent(raceId, { type: "suggestions", by });
      return json(courseSettingSuggestionSchema.parse(result.suggestion));
    }
    case "course-setting-suggestion-decision": {
      const value = await body(request, 64 * 1024);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingSuggestionDecision(db, { ...input, suggestionId: action.suggestionId, request: value });
      if (result.status !== "ok") return resultFailure(result.status);
      const response = courseSettingSuggestionDecidedSchema.parse(result.response);
      if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
      publishCourseSettingEvent(raceId, { type: "suggestions", by });
      if (response.saved && response.saved.applied > 0) publishCourseSettingEvent(raceId, { type: "version", version: response.saved.version, by });
      return json(response);
    }
    case "course-setting-inspections": {
      if (request.method === "GET") {
        const result = await dependencies.courseSettingInspections(db, input);
        if (result.status !== "ok") return resultFailure(result.status);
        const response = courseSettingInspectionsSchema.parse(result.response);
        return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
      }
      const value = await body(request, 4096);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.courseSettingInspection(db, { ...input, request: value });
      if (result.status !== "ok") return resultFailure(result.status);
      const response = courseSettingInspectionsSchema.parse(result.response);
      if (response.raceId !== raceId) return failure(500, "INTERNAL_ERROR");
      if (result.changed) publishCourseSettingEvent(raceId, { type: "inspections", by });
      return json(response);
    }
    case "course-setting-fork-letters": {
      const result = await dependencies.courseSettingForkLetters(db, input);
      if (result.status !== "ok") return resultFailure(result.status);
      const response = courseSettingForkLettersSchema.parse(result.response);
      return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
    }
    case "course-setting-print-jobs": {
      if (request.method === "GET") {
        const result = await dependencies.printJobs(db, input);
        if (result.status !== "ok") return resultFailure(result.status);
        const response = printJobsSchema.parse(result.response);
        return response.raceId === raceId ? json(response) : failure(500, "INTERNAL_ERROR");
      }
      const value = await body(request, PRINT_JOB_REQUEST_MAX_BYTES);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.printJobCreate(db, { ...input, request: value, origin: requestPublicOrigin(request) });
      if (result.status === "problem") return json(printJobProblemSchema.parse(result.problem), 422);
      if (result.status !== "ok") return resultFailure(result.status);
      return json(printJobSchema.parse(result.job), result.created ? 201 : 200);
    }
    // ADR-0231: tryckarens länk («Skicka till tryck»). Nyckeln och koden finns bara i svaret när länken skapas.
    case "course-setting-print-link": {
      if (request.method === "GET") {
        const result = await dependencies.printLink(db, input);
        return result.status === "ok" ? json(printLinkStateSchema.parse(result.response)) : resultFailure(result.status);
      }
      if (request.method === "DELETE") {
        const result = await dependencies.printLinkRevoke(db, input);
        return result.status === "ok" ? json(printLinkStateSchema.parse(result.response)) : resultFailure(result.status);
      }
      const value = await body(request, 64 * 1024);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.printLinkCreate(db, { ...input, request: value });
      return result.status === "ok" ? json(printLinkCreatedSchema.parse(result.response), 201) : resultFailure(result.status);
    }
    case "course-setting-print-link-profile": {
      const result = await dependencies.printLinkProfileDelete(db, { ...input, profileId: action.profileId });
      return result.status === "ok" ? new Response(null, { status: 204, headers: privateHeaders }) : resultFailure(result.status);
    }
    case "course-setting-print-job": {
      const result = await dependencies.printJobDelete(db, { ...input, jobId: action.jobId });
      if (result.status !== "ok") return resultFailure(result.status);
      return new Response(null, { status: 204, headers: privateHeaders });
    }
    case "course-setting-print-job-pdf": {
      const result = await dependencies.printJobPdf(db, { ...input, jobId: action.jobId });
      if (result.status !== "ok") return resultFailure(result.status);
      // Utan kopia (en PDF kan vara stor).
      return new Response(new Uint8Array(result.pdf.buffer as ArrayBuffer, result.pdf.byteOffset, result.pdf.byteLength), { headers: { ...privateHeaders,
        "content-type": "application/pdf", "content-length": String(result.pdf.byteLength),
        "content-disposition": `attachment; filename="${result.fileName}"` } });
    }
    case "course-setting-print-files": {
      if (request.method === "GET") {
        const result = await dependencies.printFiles(db, input);
        if (result.status !== "ok") return resultFailure(result.status);
        return json({ formatVersion: 1, raceId, files: result.files, maxBytes: RACE_PRINT_FILE_LIMITS.maxBytes });
      }
      const header = (name: string) => { try { return decodeURIComponent(request.headers.get(name) ?? ""); } catch { return ""; } };
      const fileName = header("x-otid-file-name").slice(0, 200), label = header("x-otid-label").slice(0, 200);
      let result;
      if ((request.headers.get("content-type") ?? "") === "application/pdf") {
        if (!validDeclaredLength(request, RACE_PRINT_FILE_LIMITS.maxBytes)) return resultFailure("too-large");
        let pdf: Uint8Array;
        try { pdf = await readBoundedBytes(request, RACE_PRINT_FILE_LIMITS.maxBytes); }
        catch (error) { if (error instanceof RequestBodyError) return resultFailure("too-large"); throw error; }
        result = await dependencies.printFileSave(db, { ...input, fileName, label, pdf });
      } else {
        const value = await body(request, 1024) as { fromJobId?: unknown } | undefined;
        if (typeof value?.fromJobId !== "string" || !/^[0-9a-f-]{36}$/.test(value.fromJobId)) return failure(400, "INVALID_REQUEST");
        result = await dependencies.printFileSave(db, { ...input, fileName, label, fromJobId: value.fromJobId });
      }
      if (result.status !== "ok") return resultFailure(result.status);
      return json(result.file, 201);
    }
    case "course-setting-print-file": {
      if (request.method === "DELETE") {
        const result = await dependencies.printFileRemove(db, { ...input, fileId: action.fileId });
        if (result.status !== "ok") return resultFailure(result.status);
        return new Response(null, { status: 204, headers: privateHeaders });
      }
      const result = await dependencies.printFile(db, { ...input, fileId: action.fileId });
      if (result.status !== "ok") return resultFailure(result.status);
      const ascii = result.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
      return new Response(new Uint8Array(result.pdf.buffer as ArrayBuffer, result.pdf.byteOffset, result.pdf.byteLength), { headers: { ...privateHeaders,
        "content-type": "application/pdf", "content-length": String(result.pdf.byteLength),
        "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(result.fileName)}` } });
    }
    // ADR-0197: papperets bild (PNG eller JPEG, högst 2 MB, typen prövas mot innehållet i tjänsten) och bilden tillbaka.
    case "course-setting-paper-images": {
      const mediaType = request.headers.get("content-type") ?? "";
      if (!["image/png", "image/jpeg"].includes(mediaType) || !validDeclaredLength(request, PAPER_IMAGE_MAX_BYTES)) return failure(400, "INVALID_REQUEST");
      let image: Uint8Array;
      try { image = await readBoundedBytes(request, PAPER_IMAGE_MAX_BYTES); }
      catch (error) { if (error instanceof RequestBodyError) return resultFailure("too-large"); throw error; }
      const result = await dependencies.paperImageUpload(db, { ...input, mediaType, image });
      if (result.status !== "ok") return resultFailure(result.status);
      return json(paperImageSchema.parse(result.response));
    }
    case "course-setting-paper-image": {
      const result = await dependencies.paperImage(db, { ...input, sha256: action.sha256 });
      if (result.status !== "ok") return resultFailure(result.status);
      const etag = `"${action.sha256}"`;
      const headers = {
        ...privateHeaders,
        "cache-control": "private, max-age=86400, immutable",
        etag,
        vary: "Cookie",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox"
      };
      if (matchesIfNoneMatch(request.headers.get("if-none-match"), etag)) {
        return new Response(null, { status: 304, headers });
      }
      // Innehållet ändras aldrig för samma sha256: får sparas privat i webbläsaren.
      return new Response(bufferView(result.image), { headers: { ...headers,
        "content-type": result.mediaType, "content-length": String(result.image.byteLength) } });
    }
    case "course-setting-paper-library": {
      if (request.method === "GET") {
        const result = await dependencies.paperLibrary(db, input);
        if (result.status !== "ok") return resultFailure(result.status);
        return json(paperLibrarySchema.parse(result.response));
      }
      const value = await body(request, PAPER_TEMPLATE_MAX_BYTES);
      if (value === undefined) return failure(400, "INVALID_REQUEST");
      const result = await dependencies.paperLibrarySave(db, { ...input, request: value });
      if (result.status !== "ok") return resultFailure(result.status);
      return json(paperLibrarySchema.parse(result.response));
    }
    case "course-setting-paper-library-item": {
      const result = await dependencies.paperLibraryDelete(db, { ...input, templateId: action.templateId });
      if (result.status !== "ok") return resultFailure(result.status);
      return json(paperLibrarySchema.parse(result.response));
    }
    case "course-setting-events": {
      const viewer = context.courseSetting;
      if (!viewer) return failure(403, "FORBIDDEN");
      const stream = createCourseSettingEventStream(request, raceId, { accountId: viewer.accountId, displayName: viewer.displayName || null,
        level: viewer.level });
      if (!stream) return new Response(null, { status: 503, headers: { ...privateHeaders, "retry-after": "20" } });
      return new Response(stream, { headers: { ...privateHeaders, "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "private, no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
    }
    default:
      return undefined;
  }
}

function note(result: { status: string; note?: unknown }, raceId: string, by: string): Response {
  if (result.status !== "ok") return resultFailure(result.status);
  publishCourseSettingEvent(raceId, { type: "notes", by });
  return json(courseSettingNoteSchema.parse(result.note));
}
