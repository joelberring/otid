import {
  printLinkCreatedSchema, printLinkJobSchema, printLinkJobsSchema, printLinkOpenedProfileSchema, printLinkProfilesSchema, printLinkStateSchema,
  printLinkViewSchema, type PrintLinkColor, type PrintLinkCreated, type PrintLinkJob, type PrintLinkOpenedProfile, type PrintLinkSavedProfile,
  type PrintLinkState, type PrintLinkView
} from "@o-tid/contracts";
import type { PrinterChanges } from "@o-tid/course-setting";
import { courseSettingBase } from "./course-setting-api";
import { adminFetch, fetchUntilReached, fetchWithRetry } from "./retrying-fetch";

/**
 * ADR-0231: anropen för tryckarens länk. Arrangören (inloggad, CSRF) läser läget, skapar och stänger av länken. Tryckarens
 * sida (utan konto) skickar nyckeln och koden i huvudena `x-otid-print-link` och `x-otid-print-code`.
 */
export class PrintLinkHttpError extends Error {
  constructor(readonly status: number, readonly code?: string) { super(code ?? String(status)); }
}

async function failed(response: Response): Promise<PrintLinkHttpError> {
  let code: string | undefined;
  try { code = ((await response.json()) as { error?: string }).error; } catch { code = undefined; }
  return new PrintLinkHttpError(response.status, code);
}
async function parsed<T>(response: Response, schema: { parse: (value: unknown) => T }): Promise<T> {
  if (!response.ok) throw await failed(response);
  return schema.parse(await response.json());
}

const adminUrl = (raceId: string) => `${courseSettingBase(raceId)}/course-setting/print-link`;
const adminWrite = (raceId: string, method: "POST" | "DELETE", body: unknown) => adminFetch(adminUrl(raceId), { method,
  headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, fetchUntilReached);

export async function fetchPrintLinkState(raceId: string): Promise<PrintLinkState> {
  return parsed(await fetchWithRetry(adminUrl(raceId), { credentials: "same-origin", cache: "no-store" }), printLinkStateSchema);
}
export async function createPrintLink(raceId: string, request: { jobIds: string[]; recipient: string; lastDay: string; colors: PrintLinkColor[];
  symbols: readonly unknown[] })
  : Promise<PrintLinkCreated> {
  return parsed(await adminWrite(raceId, "POST", { formatVersion: 1, ...request }), printLinkCreatedSchema);
}
export async function revokePrintLink(raceId: string): Promise<PrintLinkState> {
  return parsed(await adminWrite(raceId, "DELETE", {}), printLinkStateSchema);
}

/** ADR-0231, tillägg: arrangören tar bort en sparad tryckprofil. */
export async function deleteSavedPrintProfile(raceId: string, profileId: string): Promise<void> {
  const response = await adminFetch(`${adminUrl(raceId)}/profiles/${encodeURIComponent(profileId)}`, { method: "DELETE" }, fetchUntilReached);
  if (!response.ok) throw await failed(response);
}

/** Länkens adress på den här servern: nyckeln i fragmentet, som webbläsaren aldrig skickar till servern. */
export const printLinkUrl = (token: string, origin = window.location.origin) => `${origin}/tryck#${token}`;

// --- Tryckaren ---

export interface PrintLinkKey { readonly token: string; readonly code: string }
const keyHeaders = (key: PrintLinkKey) => ({ "x-otid-print-link": key.token, "x-otid-print-code": key.code });

export async function fetchPrintLinkView(key: PrintLinkKey): Promise<PrintLinkView> {
  return parsed(await fetchWithRetry("/api/print-link", { cache: "no-store", credentials: "omit", headers: keyHeaders(key) }), printLinkViewSchema);
}
export async function fetchPrintLinkJobs(key: PrintLinkKey): Promise<PrintLinkJob[]> {
  return (await parsed(await fetchWithRetry("/api/print-link/jobs", { cache: "no-store", credentials: "omit", headers: keyHeaders(key) }),
    printLinkJobsSchema)).jobs;
}
export async function fetchPrintLinkMap(key: PrintLinkKey, signal: AbortSignal): Promise<{ bytes: ArrayBuffer; fileName: string }> {
  const response = await fetchWithRetry("/api/print-link/map", { credentials: "omit", signal, headers: keyHeaders(key) });
  if (!response.ok) throw await failed(response);
  const fileName = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "karta.omap";
  return { bytes: await response.arrayBuffer(), fileName };
}

const write = (key: PrintLinkKey, path: string, method: "PUT" | "POST", body: unknown) => fetchUntilReached(path, { method, credentials: "omit",
  headers: { "content-type": "application/json", ...keyHeaders(key) }, body: JSON.stringify(body) });

export async function savePrinterChanges(key: PrintLinkKey, changes: PrinterChanges): Promise<void> {
  const response = await write(key, "/api/print-link/profile", "PUT", { formatVersion: 1, ...changes });
  if (!response.ok) throw await failed(response);
}
export async function createPrinterPdf(key: PrintLinkKey, item: string, sides?: "FRONT" | "BACK"): Promise<PrintLinkJob> {
  return parsed(await write(key, "/api/print-link/jobs", "POST", { formatVersion: 1, requestId: crypto.randomUUID(), item, ...(sides ? { sides } : {}) }),
    printLinkJobSchema);
}

/** PDF:en hämtas med huvudena och sparas som fil (en vanlig länk kan inte bära koden). */
export async function downloadPrinterPdf(key: PrintLinkKey, jobId: string): Promise<void> {
  const response = await fetchWithRetry(`/api/print-link/jobs/${encodeURIComponent(jobId)}/pdf`, { credentials: "omit", headers: keyHeaders(key) });
  if (!response.ok) throw await failed(response);
  const fileName = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "tryck.pdf";
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(window.document.createElement("a"), { href: url, download: fileName });
  window.document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** «Spara» (`overwrite` = den öppnade profilen) och «Spara som…» (null). */
export async function saveSavedProfile(key: PrintLinkKey, name: string, overwrite: string | null)
  : Promise<{ profiles: PrintLinkSavedProfile[]; saved: PrintLinkSavedProfile }> {
  const value = await parsed(await write(key, "/api/print-link/profiles", "POST", { formatVersion: 1, name, overwrite }), printLinkProfilesSchema);
  if (!value.saved) throw new PrintLinkHttpError(500);
  return { profiles: value.profiles, saved: value.saved };
}
export async function openSavedProfile(key: PrintLinkKey, profileId: string): Promise<PrintLinkOpenedProfile> {
  return parsed(await write(key, `/api/print-link/profiles/${encodeURIComponent(profileId)}/open`, "POST", { formatVersion: 1 }), printLinkOpenedProfileSchema);
}
