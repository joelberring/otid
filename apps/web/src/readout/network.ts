/**
 * Tidsgränser för avläsningsstationens anrop (granskningen inför nattävlingen 2026-12-09). På mobildata kan en anslutning
 * bli halvöppen: begäran får aldrig något svar och utan tidsgräns väntar synken för alltid, och alla senare synkar hoppas
 * över så länge den väntar. Med tidsgränsen avbryts begäran och räknas som att servern inte svarade; kön ligger kvar.
 */

/** Avläsningar och direktanmälningar (en sats kan vara upp till 100 avläsningar). */
export const UPLOAD_TIMEOUT_MS = 20_000;
/** Avläsningspaketet (hela tävlingens anmälningar). */
export const PACKAGE_TIMEOUT_MS = 20_000;
/** Små anrop: bardisken, tolkningsfel, sökning i löpardatabasen. */
export const SMALL_REQUEST_TIMEOUT_MS = 10_000;

/** Servern svarade inte inom tidsgränsen (begäran avbröts). Ett nätfel, inte ett svar: inget i kön ändras. */
export class RequestTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Inget svar inom ${Math.round(timeoutMs / 1_000)} s`);
    this.name = "RequestTimeoutError";
  }
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * `fetch` med tidsgräns som också gäller själva kroppen: svaret läses färdigt innan tidsgränsen släpps, så att en
 * anslutning som tystnar mitt i svaret också avbryts. Ger ett nytt `Response` med samma status, rubriker och kropp.
 * Kastar `RequestTimeoutError` vid tidsgränsen och annars samma fel som `fetch` (nätfel).
 */
export async function fetchWithTimeout(fetcher: typeof fetch, input: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Avbrottet ger alltid ett fel här, även om den som svarar inte bryr sig om signalen.
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new RequestTimeoutError(timeoutMs)); }, timeoutMs);
  });
  const read = (async () => {
    const response = await fetcher(input, { ...init, signal: controller.signal });
    const body = NULL_BODY_STATUSES.has(response.status) ? null : await response.arrayBuffer();
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  })();
  // Ett sent fel från den avbrutna begäran (AbortError) har redan ersatts av tidsgränsen och ska inte bli ett ohanterat fel.
  read.catch(() => undefined);
  try {
    return await Promise.race([read, expired]);
  } finally {
    clearTimeout(timer);
  }
}
