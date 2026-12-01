import { afterEach, describe, expect, it, vi } from "vitest";
import type { DeviceBatch, ReadoutRegistrationRequest, SportidentReadoutPayload } from "@o-tid/contracts";
import { payloadHash } from "./payload";
import { fetchWithTimeout, RequestTimeoutError, UPLOAD_TIMEOUT_MS } from "./network";
import { syncPending, TIMEOUT_STATUS } from "./sync";
import type { QueuedRegistration } from "./store";
import { ids, MemoryReadoutStore } from "./test-support";

/**
 * Granskningen inför nattävlingen 2026-12-09: en begäran som aldrig får svar (halvöppen anslutning på mobildata) avbryts efter
 * tidsgränsen, och en direktanmälan som får ett oväntat svar stoppar inte andra brickors avläsningar.
 */
const UNKNOWN = "7999001";
const OTHER = "7500001";
const REQUEST_ID = "20000000-0000-4000-8000-000000000001";

function payload(cardNumber: string, minute = 30): SportidentReadoutPayload {
  return { cardNumber, cardType: "SI10", startPunchedAt: "2026-10-01T17:00:00.000Z", finishPunchedAt: `2026-10-01T17:${minute}:00.000Z`,
    punches: [{ code: 31, punchedAt: "2026-10-01T17:10:00.000Z" }], untimedPunchCodes: [], frames: ["02"], simulated: true };
}

async function storeWith(cards: readonly string[]) {
  const store = new MemoryReadoutStore();
  for (const [index, card] of cards.entries()) {
    const value = payload(card, 30 + index);
    await store.append(ids.race, { packageVersion: 3, stationReceivedAt: "2026-10-01T17:31:00.000Z", payload: value, contentHash: await payloadHash(value) });
  }
  return store;
}

function registration(localSequence = 1): QueuedRegistration {
  return { raceId: ids.race, requestId: REQUEST_ID, localSequence, createdAt: "2026-10-01T17:31:30.000Z", status: "pending",
    request: { formatVersion: 1, requestId: REQUEST_ID, cardNumber: UNKNOWN, classId: ids.class, givenName: "Bo", familyName: "Ek",
      organisationName: null } };
}

const ack = (batch: DeviceBatch) => Response.json({ deviceId: batch.deviceId, highestContiguousSequence: batch.lastSequence,
  currentPackageVersion: 3, packageVersionStatus: "current", packageUpdateRequired: false,
  acknowledgements: batch.events.map((event) => ({ localSequence: event.localSequence, contentHash: event.contentHash, status: "stored",
    rawMessageId: ids.entry })) });

const receipt = (body: ReadoutRegistrationRequest) => Response.json({ formatVersion: 1, replayed: false, requestId: body.requestId,
  raceId: ids.race, cardNumber: body.cardNumber, outcome: "CREATED", entryId: ids.entry, entryName: "Bo Ek", className: "Lång",
  linkedResult: null, registeredAt: "2026-10-01T17:32:00.000Z" });

/** En begäran som aldrig får svar; med `honourAbort` avbryts den som en riktig `fetch` när signalen avbryts. */
function hanging(honourAbort: boolean, signals: AbortSignal[] = []) {
  return ((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
    if (init.signal) signals.push(init.signal);
    if (honourAbort) init.signal?.addEventListener("abort", () => reject(new DOMException("Avbruten", "AbortError")));
  })) as typeof globalThis.fetch;
}

afterEach(() => { vi.useRealTimers(); });

describe("tidsgräns för stationens anrop", () => {
  it("fetchWithTimeout avbryter signalen och kastar RequestTimeoutError, även om svaret aldrig bryr sig om signalen", async () => {
    vi.useFakeTimers();
    for (const honourAbort of [true, false]) {
      const signals: AbortSignal[] = [];
      const result = fetchWithTimeout(hanging(honourAbort, signals), "/x", {}, 1_000).catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await result).toBeInstanceOf(RequestTimeoutError);
      expect(signals[0]?.aborted).toBe(true);
    }
  });

  it("en uppladdning som hänger avbryts, räknas som att servern inte svarar, och nästa synk skickar kön", async () => {
    vi.useFakeTimers();
    const store = await storeWith([OTHER]);
    const result = syncPending(store, ids.race, { fetch: hanging(true), csrf: () => "token" });
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
    expect(await result).toEqual({ kind: "unavailable", status: TIMEOUT_STATUS, count: 0 });
    expect(store.items[0]!.status).toBe("pending");
    vi.useRealTimers();
    const fetch = (async (_url: string, init: RequestInit) => ack(JSON.parse(init.body as string) as DeviceBatch)) as typeof globalThis.fetch;
    expect(await syncPending(store, ids.race, { fetch, csrf: () => "token" })).toEqual({ kind: "synced", count: 1 });
    expect(store.items[0]!.status).toBe("stored");
  });

  it("ett svar som tystnar mitt i kroppen avbryts också", async () => {
    vi.useFakeTimers();
    const store = await storeWith([OTHER]);
    const stalled = ((_url: string, init: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode("{"));
        init.signal?.addEventListener("abort", () => controller.error(new DOMException("Avbruten", "AbortError")));
      } });
      return Promise.resolve(new Response(body, { status: 200 }));
    }) as typeof globalThis.fetch;
    const result = syncPending(store, ids.race, { fetch: stalled, csrf: () => "token" });
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
    expect(await result).toEqual({ kind: "unavailable", status: TIMEOUT_STATUS, count: 0 });
    expect(store.items[0]!.status).toBe("pending");
  });
});

describe("en direktanmälan som inte går fram stoppar inte andra brickor", () => {
  it("500 för anmälan: andra brickors avläsningar skickas, brickans senare avläsning väntar, anmälan skickas igen och sedan resten", async () => {
    // Löpnummer 1: avläsningen anmälan gjordes för, 2: en annan bricka, 3: samma bricka igen (efter anmälan).
    const store = await storeWith([UNKNOWN, OTHER, UNKNOWN]);
    await store.addRegistration(registration(1));
    const calls: string[] = [];
    let registrationStatus = 500;
    const fetch = (async (url: string, init: RequestInit) => {
      if (url.endsWith("/readout-registrations")) {
        calls.push("anmälan");
        return registrationStatus === 200 ? receipt(JSON.parse(init.body as string) as ReadoutRegistrationRequest)
          : new Response(null, { status: registrationStatus });
      }
      const batch = JSON.parse(init.body as string) as DeviceBatch;
      calls.push(`avläsning ${batch.events.map((event) => event.localSequence).join(",")}`);
      return ack(batch);
    }) as typeof globalThis.fetch;

    expect(await syncPending(store, ids.race, { fetch, csrf: () => "token" }))
      .toEqual({ kind: "synced", count: 2, registrationFailed: { cardNumber: UNKNOWN, status: 500 } });
    expect(calls).toEqual(["anmälan", "avläsning 1,2"]);
    expect(store.items.map((item) => item.status)).toEqual(["stored", "stored", "pending"]);
    expect(store.registrations[0]!.status).toBe("pending");

    // Samma fel igen: inget kastas eller hålls för gott; avläsningen ligger kvar.
    calls.length = 0;
    expect(await syncPending(store, ids.race, { fetch, csrf: () => "token" }))
      .toEqual({ kind: "synced", count: 0, registrationFailed: { cardNumber: UNKNOWN, status: 500 } });
    expect(calls).toEqual(["anmälan"]);
    expect(store.items[2]!.status).toBe("pending");

    // Servern fungerar igen: anmälan först, sedan brickans väntande avläsning.
    registrationStatus = 200;
    calls.length = 0;
    expect(await syncPending(store, ids.race, { fetch, csrf: () => "token" })).toEqual({ kind: "synced", count: 1, registered: 1 });
    expect(calls).toEqual(["anmälan", "avläsning 3"]);
    expect(store.items.map((item) => item.status)).toEqual(["stored", "stored", "stored"]);
    expect(store.registrations[0]!.status).toBe("stored");
  });

  it("inget svar på anmälan: andra brickors avläsningar skickas ändå, anmälan ligger kvar", async () => {
    vi.useFakeTimers();
    const store = await storeWith([UNKNOWN, OTHER, UNKNOWN]);
    await store.addRegistration(registration(1));
    const fetch = ((url: string, init: RequestInit) => url.endsWith("/readout-registrations")
      ? hanging(true)(url, init) : Promise.resolve(ack(JSON.parse(init.body as string) as DeviceBatch))) as typeof globalThis.fetch;
    const result = syncPending(store, ids.race, { fetch, csrf: () => "token" });
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
    expect(await result).toEqual({ kind: "synced", count: 2, registrationFailed: { cardNumber: UNKNOWN, status: TIMEOUT_STATUS } });
    expect(store.items.map((item) => item.status)).toEqual(["stored", "stored", "pending"]);
    expect(store.registrations[0]!.status).toBe("pending");
  });
});
