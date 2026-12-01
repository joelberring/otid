import {
  createPrintLinkJob, listPrintLinkJobs, openPrintLinkSavedProfile, readPrintLinkJobPdf, readPrintLinkMapFile, readPrintLinkView, savePrintLinkProfile,
  savePrintLinkSavedProfile
} from "@o-tid/application";
import {
  printLinkErrorResponseSchema, printLinkJobSchema, printLinkJobsSchema, printLinkOpenedProfileSchema, printLinkProfilesSchema, printLinkViewSchema,
  type PrintLinkErrorCode
} from "@o-tid/contracts";
import type { Database } from "@o-tid/database";
import { bufferView, ifNoneMatchSha256, matchesIfNoneMatch } from "./http-etag";
import {
  SecurityConfigurationError, clientAddress, hasExpectedOrigin, privateHeaders, readJsonBody, securityPolicy
} from "./security-policy";
import { logServerError } from "./server-error-log";

/**
 * ADR-0231: tryckarens länk (`/tryck#<nyckel>`). Nyckeln står i adressens fragment (skickas aldrig av webbläsaren) och sidan
 * skickar den och koden i huvudena `x-otid-print-link` och `x-otid-print-code`; inget konto och ingen session. Routes under
 * `/api/print-link/*` går till tävlingens instans (inte `/api/public/*`), så Caddy behöver inte ändras.
 *
 * - Ett anrop från en annan sajt kan inte sätta huvudena utan att webbläsaren frågar först (och svaret tillåter det inte).
 * - Skrivningar kräver dessutom exakt Origin och JSON och avvisar `Sec-Fetch-Site: cross-site`.
 * - Ogiltig, avstängd, utgången, låst och okänd länk ger samma svar (404 LINK_INVALID); fel kod 401 CODE_INVALID.
 * - Svaren cachas aldrig (`private, no-store`; kartfilen `private, no-cache` med ETag).
 */
export const PRINT_LINK_TOKEN_HEADER = "x-otid-print-link";
export const PRINT_LINK_CODE_HEADER = "x-otid-print-code";
type Environment = Partial<Pick<NodeJS.ProcessEnv, "NODE_ENV" | "O_TID_PUBLIC_ORIGIN">>;

export const printLinkServices = { view: readPrintLinkView, mapFile: readPrintLinkMapFile, profile: savePrintLinkProfile, jobs: listPrintLinkJobs,
  createJob: createPrintLinkJob, pdf: readPrintLinkJobPdf, saveSaved: savePrintLinkSavedProfile, openSaved: openPrintLinkSavedProfile };
export type PrintLinkServices = typeof printLinkServices;

function failure(status: 400 | 401 | 403 | 404 | 409 | 429 | 500, error: PrintLinkErrorCode): Response {
  return Response.json(printLinkErrorResponseSchema.parse({ formatVersion: 1, error }), {
    status, headers: { ...privateHeaders, ...(status === 429 ? { "retry-after": "600" } : {}) } });
}
function linkFailure(status: "invalid" | "rate-limited" | "code"): Response {
  return status === "invalid" ? failure(404, "LINK_INVALID") : status === "code" ? failure(401, "CODE_INVALID") : failure(429, "RATE_LIMITED");
}
const isLinkFailure = (status: string): status is "invalid" | "rate-limited" | "code" => status === "invalid" || status === "rate-limited" || status === "code";

/** Nyckeln och koden ur huvudena, och klientens adress för spärren. */
function credentials(request: Request) {
  return { token: request.headers.get(PRINT_LINK_TOKEN_HEADER) ?? "", code: request.headers.get(PRINT_LINK_CODE_HEADER) ?? "",
    clientKey: clientAddress(request) };
}

async function guarded(name: string, run: () => Promise<Response>): Promise<Response> {
  try { return await run(); } catch (error) { logServerError("print-link", name, error); return failure(500, "INTERNAL_ERROR"); }
}

/** Skrivningen kommer från sidan själv: exakt Origin, JSON och länkens huvud. */
function sameOrigin(request: Request, environment: Environment): boolean | "configuration" {
  let policy;
  try { policy = securityPolicy(environment); } catch (error) { if (error instanceof SecurityConfigurationError) return "configuration"; throw error; }
  return hasExpectedOrigin(request, policy) && (request.headers.get(PRINT_LINK_TOKEN_HEADER) ?? "") !== ""
    && request.headers.get("sec-fetch-site") !== "cross-site";
}
async function writeBody(request: Request, environment: Environment, maxBytes: number): Promise<Response | { body: unknown }> {
  const origin = sameOrigin(request, environment);
  if (origin === "configuration") return failure(500, "INTERNAL_ERROR");
  if (!origin) return failure(403, "FORBIDDEN");
  try { return { body: await readJsonBody(request, maxBytes) }; } catch { return failure(400, "INVALID_REQUEST"); }
}

/** Sidan: utskrifterna, färgtabellen, ändringarna och PDF:erna (GET). */
export async function printLinkViewRoute(db: Database, request: Request, services: PrintLinkServices = printLinkServices): Promise<Response> {
  return guarded("view", async () => {
    const result = await services.view(db, credentials(request));
    if (result.status !== "ok") return linkFailure(result.status);
    return Response.json(printLinkViewSchema.parse(result.response), { headers: privateHeaders });
  });
}

/** Kartfilen för förhandsvisningen (GET); samma fil igen (If-None-Match) ger 304 efter att länken prövats. */
export async function printLinkMapRoute(db: Database, request: Request, services: PrintLinkServices = printLinkServices): Promise<Response> {
  return guarded("map", async () => {
    const ifNoneMatch = request.headers.get("if-none-match");
    const result = await services.mapFile(db, { ...credentials(request), ifNoneMatch: ifNoneMatchSha256(ifNoneMatch) });
    if (isLinkFailure(result.status)) return linkFailure(result.status as "invalid");
    if (result.status === "forbidden") return failure(403, "FORBIDDEN");
    if (result.status === "not-found" || !("sha256" in result)) return failure(404, "NOT_FOUND");
    const etag = `"${result.sha256}"`;
    const cache = { ...privateHeaders, "cache-control": "private, no-cache", etag };
    if (result.status === "not-modified" || matchesIfNoneMatch(ifNoneMatch, etag)) return new Response(null, { status: 304, headers: cache });
    const extension = result.format === "OCD" ? "ocd" : "omap";
    return new Response(bufferView(result.file), { headers: { ...cache, "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="karta.${extension}"`, "content-length": String(result.file.byteLength) } });
  });
}

/** Tryckarens färger (PUT, sparas automatiskt). */
export async function printLinkProfileRoute(db: Database, request: Request, environment: Environment = process.env,
  services: PrintLinkServices = printLinkServices): Promise<Response> {
  const read = await writeBody(request, environment, 64 * 1024);
  if (read instanceof Response) return read;
  return guarded("profile", async () => {
    const result = await services.profile(db, { ...credentials(request), request: read.body });
    if (result.status === "ok") return Response.json({ formatVersion: 1, profileUpdatedAt: result.profileUpdatedAt }, { headers: privateHeaders });
    return result.status === "invalid-request" ? failure(400, "INVALID_REQUEST") : linkFailure(result.status);
  });
}

/** Tryckarens PDF:er (GET) och «Skapa PDF» (POST). */
export async function printLinkJobsRoute(db: Database, request: Request, environment: Environment = process.env,
  services: PrintLinkServices = printLinkServices): Promise<Response> {
  if (request.method === "GET") {
    return guarded("jobs", async () => {
      const result = await services.jobs(db, credentials(request));
      if (result.status !== "ok") return linkFailure(result.status);
      return Response.json(printLinkJobsSchema.parse({ formatVersion: 1, jobs: result.jobs }), { headers: privateHeaders });
    });
  }
  const read = await writeBody(request, environment, 4 * 1024);
  if (read instanceof Response) return read;
  return guarded("job", async () => {
    const result = await services.createJob(db, { ...credentials(request), request: read.body });
    switch (result.status) {
      case "ok": return Response.json(printLinkJobSchema.parse(result.job), { status: result.created ? 201 : 200, headers: privateHeaders });
      case "invalid-request": return failure(400, "INVALID_REQUEST");
      case "not-found": return failure(404, "NOT_FOUND");
      case "busy": return failure(409, "BUSY");
      case "conflict": return failure(409, "INVALID_REQUEST");
      case "variant-differs": return failure(409, "VARIANT_DIFFERS");
      default: return linkFailure(result.status);
    }
  });
}

/** Tryckarens PDF (GET, bara länkens egna jobb). */
export async function printLinkPdfRoute(db: Database, request: Request, jobId: string, services: PrintLinkServices = printLinkServices): Promise<Response> {
  return guarded("pdf", async () => {
    const result = await services.pdf(db, { ...credentials(request), jobId });
    if (result.status === "not-found") return failure(404, "NOT_FOUND");
    if (result.status !== "ok") return linkFailure(result.status);
    return new Response(new Uint8Array(result.pdf.buffer as ArrayBuffer, result.pdf.byteOffset, result.pdf.byteLength), { headers: { ...privateHeaders,
      "content-type": "application/pdf", "content-length": String(result.pdf.byteLength), "content-disposition": `attachment; filename="${result.fileName}"` } });
  });
}

/** ADR-0231, tillägg: «Spara» och «Spara som…» (POST); färgerna tas ur länken. 409 NAME_TAKEN när namnet finns hos ägaren. */
export async function printLinkSavedProfilesRoute(db: Database, request: Request, environment: Environment = process.env,
  services: PrintLinkServices = printLinkServices): Promise<Response> {
  const read = await writeBody(request, environment, 4 * 1024);
  if (read instanceof Response) return read;
  return guarded("saved-profile", async () => {
    const result = await services.saveSaved(db, { ...credentials(request), request: read.body });
    switch (result.status) {
      case "ok": return Response.json(printLinkProfilesSchema.parse({ formatVersion: 1, profiles: result.profiles, saved: result.saved }), { headers: privateHeaders });
      case "invalid-request": return failure(400, "INVALID_REQUEST");
      case "not-found": return failure(404, "NOT_FOUND");
      case "name-taken": return failure(409, "NAME_TAKEN");
      default: return linkFailure(result.status);
    }
  });
}

/** ADR-0231, tillägg: «Öppna profil…» (POST) – profilen på den här kartans färger; färger som saknas redovisas. */
export async function printLinkOpenProfileRoute(db: Database, request: Request, profileId: string, environment: Environment = process.env,
  services: PrintLinkServices = printLinkServices): Promise<Response> {
  const read = await writeBody(request, environment, 1024);
  if (read instanceof Response) return read;
  return guarded("open-profile", async () => {
    const result = await services.openSaved(db, { ...credentials(request), profileId });
    switch (result.status) {
      case "ok": return Response.json(printLinkOpenedProfileSchema.parse(result.response), { headers: privateHeaders });
      case "invalid-request": return failure(400, "INVALID_REQUEST");
      case "not-found": return failure(404, "NOT_FOUND");
      default: return linkFailure(result.status);
    }
  });
}
