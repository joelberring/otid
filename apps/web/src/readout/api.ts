import { readoutPackageSchema, runnerSearchResponseSchema, type ReadoutPackage, type RunnerSearchRequest,
  type RunnerSearchResponse } from "@o-tid/contracts";
import { inLanguage } from "../lib/in-language";
import { fetchWithTimeout, PACKAGE_TIMEOUT_MS, SMALL_REQUEST_TIMEOUT_MS } from "./network";

const ORGANIZER_CSRF = { loopback: "otid_organizer_csrf", secure: "__Host-otid-organizer-csrf" } as const;

function readCookie(names: { loopback: string; secure: string }, cookieText = document.cookie, url = new URL(window.location.href)): string | undefined {
  const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const name = loopback ? names.loopback : names.secure;
  const values = cookieText.split(";").map((part) => part.trim()).filter((part) => part.startsWith(`${name}=`));
  if (values.length !== 1) return undefined;
  const value = values[0]!.slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}

/** Kontots CSRF-kaka; samma kontosession gäller avläsningen (ADR-0173 beslut 4). */
export const accountCsrf = () => readCookie(ORGANIZER_CSRF);

export type PackageOutcome =
  /** `sessionExpiresAt`: när inloggningen går ut enligt servern (ADR-0205 tillägg 2026-12-01), om svaret sa det. */
  | { readonly kind: "ok"; readonly value: ReadoutPackage; readonly sessionExpiresAt?: string }
  | { readonly kind: "unauthorized" }
  | { readonly kind: "offline" }
  | { readonly kind: "failed"; readonly status: number };

/** Rubriken där servern säger när stationens inloggning går ut (`readout-station-route-handlers.ts`). */
const SESSION_EXPIRES_HEADER = "x-otid-session-expires";

export async function fetchReadoutPackage(raceId: string, fetcher: typeof fetch = fetch): Promise<PackageOutcome> {
  let response: Response;
  try {
    response = await fetchWithTimeout(fetcher, `/api/admin/races/${encodeURIComponent(raceId)}/administrator/readout-package`, {
      credentials: "same-origin", cache: "no-store"
    }, PACKAGE_TIMEOUT_MS);
  } catch {
    // Nätfel eller inget svar inom tidsgränsen: det sparade paketet gäller tills nästa hämtning.
    return { kind: "offline" };
  }
  if (response.status === 401 || response.status === 403) return { kind: "unauthorized" };
  if (!response.ok) return { kind: "failed", status: response.status };
  const value = readoutPackageSchema.parse(await response.json());
  if (value.raceId !== raceId) throw new Error(inLanguage("Avläsningspaketet gäller ett annat lopp", "The read-out package belongs to a different race"));
  const expires = response.headers.get(SESSION_EXPIRES_HEADER);
  return { kind: "ok", value, ...(expires && Number.isFinite(Date.parse(expires)) ? { sessionExpiresAt: expires } : {}) };
}

/**
 * Sökning i löpardatabasen på servern (PLAN.md steg 29), när hela landet ligger där och nätet finns. Förslagen är en
 * hjälp: utan nät, utan inloggning eller vid serverfel blir det inga förslag från servern (paketets förslag finns kvar).
 */
export async function searchRunnerDatabase(raceId: string, request: RunnerSearchRequest): Promise<RunnerSearchResponse | undefined> {
  const csrf = accountCsrf();
  if (!csrf) return undefined;
  let response: Response;
  try {
    response = await fetchWithTimeout(fetch, `/api/admin/races/${encodeURIComponent(raceId)}/administrator/runner-database/search`, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "content-type": "application/json", "x-otid-csrf": csrf }, body: JSON.stringify(request)
    }, SMALL_REQUEST_TIMEOUT_MS);
  } catch {
    return undefined;
  }
  if (!response.ok) return undefined;
  const value = runnerSearchResponseSchema.parse(await response.json());
  if (value.raceId !== raceId) throw new Error(inLanguage("Sökningen gäller ett annat lopp", "The search belongs to a different race"));
  return value;
}
