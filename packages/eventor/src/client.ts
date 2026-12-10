import { createHash } from "node:crypto";
import { EventorAdapterError } from "./errors";
import {
  parseEventorClasses, parseEventorEntries, parseEventorEntryFees, parseEventorEvent, parseEventorEventList, parseEventorOrganisation,
  type EventorClass, type EventorEntryFee, type EventorEntryList, type EventorEvent, type EventorOrganisation
} from "./parse";
import { fail, MAX_XML_BYTES } from "./xml";
import {
  parseEventorCompetitorStream, parseEventorOrganisationStream, type EventorCompetitorList, type EventorOrganisationSummary
} from "./competitors";
import { parseEventorMemberStream, type EventorMemberHash } from "./members";
import { looksLikeZip, unzipFirstXml, type UnzipLimits } from "./zip";

/** Eventor Sverige. Andra adresser används bara när driften uttryckligen anger en (t.ex. en testserver). */
export const EVENTOR_BASE_URL = "https://eventor.orientering.se";
const API_KEY = /^[\x21-\x7e]{16,128}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Löpardatabasen: klubbarnas svar (168 löpare ≈ 110 kB) och hela landets (osäkert, tiotals MB) har egna gränser. Med
 * `zip=true` gäller den packade gränsen för zip-filen och den uppackade för XML:en (även när Eventor svarar okomprimerat).
 */
const MAX_CLUB_BYTES = 32 * 1024 * 1024;
const MAX_COUNTRY_ZIP_BYTES = 128 * 1024 * 1024;
const MAX_COUNTRY_UNPACKED_BYTES = 512 * 1024 * 1024;
const MAX_ORGANISATION_IDS = 50;

export interface EventorClientOptions {
  /** Klubbens API-nyckel. Skickas bara i headern `ApiKey`, aldrig i adressen eller loggar. */
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /** Tidsgräns för hela landets löpare (standard 10 minuter; hämtningen körs i bakgrunden). */
  readonly countryTimeoutMs?: number;
}

export interface EventorClassesAndEntries {
  readonly classes: readonly EventorClass[];
  readonly entries: EventorEntryList;
  /** SHA-256 av båda svaren; visar om källan ändrats mellan två läsningar. */
  readonly sourceHash: string;
}

/** Giltig nyckel att spara: 16–128 synliga ASCII-tecken (Eventors klubbnycklar är 32). */
export function isPlausibleEventorApiKey(value: string): boolean {
  return API_KEY.test(value);
}

/** Basadressen som driften angett: absolut http(s)-adress utan användaruppgifter, sökväg eller fråga. */
export function normalizeEventorBaseUrl(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { fail("INVALID_INPUT"); }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.search || url.hash ||
      (url.pathname !== "/" && url.pathname !== "")) fail("INVALID_INPUT");
  return url.origin;
}

function isXmlContentType(value: string | null): boolean {
  return !!value && /^(?:application|text)\/(?:[\w.+-]*\+)?xml(?:\s*;|\s*$)/i.test(value.trim());
}

/** Zippade svar: Eventor anger inte säkert typen, så även okänd binär typ godtas; innehållet avgörs av de första bytesen. */
function isZipContentType(value: string | null): boolean {
  return !value || /^application\/(?:zip|x-zip-compressed|x-zip|octet-stream)(?:\s*;|\s*$)/i.test(value.trim());
}

/** Iterator som först ger `first` och sedan resten av `rest`. */
async function* withFirst(first: Uint8Array, rest: AsyncIterator<Uint8Array>): AsyncGenerator<Uint8Array> {
  yield first;
  while (true) {
    const next = await rest.next();
    if (next.done) return;
    yield next.value;
  }
}

async function readBody(response: Response, signal: AbortSignal): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_XML_BYTES)) {
    void response.body?.cancel().catch(() => undefined);
    fail("RESPONSE_TOO_LARGE");
  }
  if (!response.body) fail("UPSTREAM_UNAVAILABLE");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      if (signal.aborted) fail("TIMEOUT");
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > MAX_XML_BYTES) fail("RESPONSE_TOO_LARGE");
      chunks.push(next.value);
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (error instanceof EventorAdapterError) throw error;
    fail(signal.aborted ? "TIMEOUT" : "UPSTREAM_UNAVAILABLE");
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}

/**
 * Läser Eventor med klubbens nyckel. Inga omdirigeringar, tidsgräns, storleksgräns och
 * bara XML-svar. Felen är koder utan innehåll från Eventor.
 */
export function eventorClient(options: EventorClientOptions) {
  if (typeof options.apiKey !== "string" || !isPlausibleEventorApiKey(options.apiKey)) fail("INVALID_INPUT");
  const origin = normalizeEventorBaseUrl(options.baseUrl ?? EVENTOR_BASE_URL);
  const fetchImplementation = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const countryTimeoutMs = options.countryTimeoutMs ?? 600_000;

  /** Gör anropet och kontrollerar status och innehållstyp. Kroppen läses av den som anropar. */
  async function open(path: string, signal: AbortSignal, timedOut: () => boolean, zip = false): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImplementation(`${origin}${path}`, { method: "GET", redirect: "error", cache: "no-store",
        credentials: "omit", signal, headers: { ApiKey: options.apiKey,
          Accept: zip ? "application/zip, application/xml;q=0.9, text/xml;q=0.8" : "application/xml, text/xml;q=0.9" } });
    } catch {
      fail(timedOut() ? "TIMEOUT" : "UPSTREAM_UNAVAILABLE");
    }
    if (response.status === 401 || response.status === 403) { void response.body?.cancel().catch(() => undefined); fail("REJECTED"); }
    if (response.status === 404) { void response.body?.cancel().catch(() => undefined); fail("NOT_FOUND"); }
    const type = response.headers.get("content-type");
    if (!response.ok || !(isXmlContentType(type) || (zip && isZipContentType(type)))) {
      void response.body?.cancel().catch(() => undefined);
      fail("UPSTREAM_UNAVAILABLE");
    }
    return response;
  }

  async function get(path: string): Promise<{ xml: string; sourceHash: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await open(path, controller.signal, () => controller.signal.aborted);
      const bytes = await readBody(response, controller.signal);
      let xml: string;
      try { xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { fail("INVALID_XML"); }
      return { xml, sourceHash: createHash("sha256").update(bytes).digest("hex") };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Stora svar (löpardatabasen, PLAN.md steg 29): kroppen läses som ström med egen storleks- och tidsgräns och lämnas
   * som text i bitar till `consume`, som tolkar den medan den kommer. Med `unzip` får svaret vara en zip-fil (Eventors
   * `zip=true`): den känns igen på de första bytesen ("PK"), packas upp medan den kommer (`unzipFirstXml`) och den packade
   * storleken räknas mot `maxBytes`. Ett okomprimerat XML-svar godtas också och räknas då mot `unzip.maxUnpackedBytes`.
   */
  async function stream<T>(path: string, limits: { maxBytes: number; timeoutMs: number; unzip?: UnzipLimits },
    consume: (chunks: AsyncIterable<string>) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
    try {
      const response = await open(path, controller.signal, () => controller.signal.aborted, !!limits.unzip);
      const declared = response.headers.get("content-length");
      const largest = limits.unzip ? Math.max(limits.maxBytes, limits.unzip.maxUnpackedBytes) : limits.maxBytes;
      if (declared && (!/^\d+$/.test(declared) || Number(declared) > largest)) {
        void response.body?.cancel().catch(() => undefined);
        fail("RESPONSE_TOO_LARGE");
      }
      if (!response.body) fail("UPSTREAM_UNAVAILABLE");
      const reader = response.body.getReader();
      /** Svarets bytes som de kommer; gränsen sätts när den första biten visat om det är en zip. */
      async function* bytes(): AsyncGenerator<Uint8Array> {
        let length = 0;
        let limit: number | undefined;
        while (true) {
          let next: ReadableStreamReadResult<Uint8Array>;
          try { next = await reader.read(); } catch { fail(controller.signal.aborted ? "TIMEOUT" : "UPSTREAM_UNAVAILABLE"); }
          if (next.done) break;
          if (next.value.byteLength === 0) continue;
          if (limit === undefined) {
            limit = limits.unzip && !looksLikeZip(next.value) ? limits.unzip.maxUnpackedBytes : limits.maxBytes;
          }
          length += next.value.byteLength;
          if (length > limit) fail("RESPONSE_TOO_LARGE");
          yield next.value;
        }
      }
      async function* plain(source: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
        const iterator = source[Symbol.asyncIterator]();
        const first = await iterator.next();
        if (first.done) return;
        if (limits.unzip && looksLikeZip(first.value)) {
          yield* unzipFirstXml({ [Symbol.asyncIterator]: () => withFirst(first.value, iterator) }, limits.unzip);
          return;
        }
        yield first.value;
        while (true) {
          const next = await iterator.next();
          if (next.done) return;
          yield next.value;
        }
      }
      async function* chunks(): AsyncIterable<string> {
        const decoder = new TextDecoder("utf-8", { fatal: true });
        for await (const value of plain(bytes())) {
          let text: string;
          try { text = decoder.decode(value, { stream: true }); } catch { fail("INVALID_XML"); }
          yield text;
        }
        let rest: string;
        try { rest = decoder.decode(); } catch { fail("INVALID_XML"); }
        if (rest) yield rest;
      }
      try {
        return await consume(chunks());
      } catch (error) {
        void reader.cancel().catch(() => undefined);
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  function id(value: string): string {
    if (!ID.test(value)) fail("INVALID_INPUT");
    return encodeURIComponent(value);
  }

  return {
    /** Klubben som nyckeln tillhör. Används för att testa anslutningen. */
    async organisation(): Promise<EventorOrganisation> {
      return parseEventorOrganisation((await get("/api/organisation/apiKey")).xml);
    },
    /** Tävlingar som klubben arrangerar mellan två datum. */
    async events(input: { organisationId: string; fromDate: string; toDate: string }): Promise<readonly EventorEvent[]> {
      if (!DATE.test(input.fromDate) || !DATE.test(input.toDate)) fail("INVALID_INPUT");
      const xml = (await get(`/api/events?organisationIds=${id(input.organisationId)}&fromDate=${input.fromDate}&toDate=${input.toDate}`)).xml;
      return parseEventorEventList(xml);
    },
    async event(eventId: string): Promise<EventorEvent> {
      const event = parseEventorEvent((await get(`/api/event/${id(eventId)}`)).xml);
      if (event.id !== eventId) fail("INVALID_XML");
      return event;
    },
    /** Tävlingens avgifter (`/api/entryfees/events/{id}`); anmälningarna pekar på dem med `feeIds`. */
    async entryFees(eventId: string): Promise<readonly EventorEntryFee[]> {
      return parseEventorEntryFees((await get(`/api/entryfees/events/${id(eventId)}`)).xml);
    },
    /** Klasser och anmälningar (med person, klubb och bricka) för en tävling. */
    async classesAndEntries(eventId: string): Promise<EventorClassesAndEntries> {
      const classes = await get(`/api/eventclasses?eventId=${id(eventId)}`);
      const entries = await get(`/api/entries?eventIds=${id(eventId)}&includePersonElement=true&includeOrganisationElement=true&includeEntryFees=true`);
      const parsedClasses = parseEventorClasses(classes.xml);
      const parsedEntries = parseEventorEntries(entries.xml);
      const classIds = new Set(parsedClasses.map((value) => value.id));
      if ([...parsedEntries.entries, ...parsedEntries.teams].some((entry) => !classIds.has(entry.classId))) fail("INVALID_XML");
      return { classes: parsedClasses, entries: parsedEntries,
        sourceHash: createHash("sha256").update(`${classes.sourceHash}:${entries.sourceHash}`).digest("hex") };
    },
    /**
     * Löpare med bricka (PLAN.md steg 29): klubbarnas (`organisationIds`) eller hela landets (`wholeCountry`). Hämtas som
     * zip (`zip=true`, IOF XML 3.0) och packas upp och tolkas medan svaret kommer; `onProgress` får antalet lästa löpare.
     */
    async competitors(input: { organisationIds: readonly string[] } | { wholeCountry: true },
      onProgress?: (competitors: number) => void): Promise<EventorCompetitorList> {
      const whole = "wholeCountry" in input;
      if (!whole && (input.organisationIds.length === 0 || input.organisationIds.length > MAX_ORGANISATION_IDS)) fail("INVALID_INPUT");
      const query = whole ? "" : `organisationIds=${input.organisationIds.map(id).join(",")}&`;
      return stream(`/api/export/cachedcompetitors?${query}includePreselectedClasses=false&zip=true&version=3.0`,
        whole ? { maxBytes: MAX_COUNTRY_ZIP_BYTES, timeoutMs: countryTimeoutMs, unzip: { maxUnpackedBytes: MAX_COUNTRY_UNPACKED_BYTES } }
          : { maxBytes: MAX_CLUB_BYTES, timeoutMs: timeoutMs * 4, unzip: { maxUnpackedBytes: MAX_CLUB_BYTES } },
        (chunks) => parseEventorCompetitorStream(chunks, onProgress));
    },
    /**
     * ADR-0209: klubbens medlemmar som person-id och hash av e-postadressen (`hashEmail`); inget annat lämnar tolkningen.
     */
    async organisationMembers(organisationId: string, hashEmail: (email: string) => string): Promise<readonly EventorMemberHash[]> {
      return stream(`/api/persons/organisations/${id(organisationId)}?includeContactDetails=true`,
        { maxBytes: MAX_CLUB_BYTES, timeoutMs: timeoutMs * 4 }, (chunks) => parseEventorMemberStream(chunks, hashEmail));
    },
    /** Alla organisationer i Eventor (förbund, distrikt och klubbar). */
    async organisations(): Promise<readonly EventorOrganisationSummary[]> {
      return stream("/api/organisations", { maxBytes: MAX_CLUB_BYTES, timeoutMs: timeoutMs * 4 }, parseEventorOrganisationStream);
    }
  };
}

export type EventorClient = ReturnType<typeof eventorClient>;
