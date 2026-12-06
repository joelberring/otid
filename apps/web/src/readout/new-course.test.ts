import { describe, expect, it } from "vitest";
import { type DeviceBatch, type ReadoutRegistrationRequest, type SportidentReadoutPayload } from "@o-tid/contracts";
import { rankClassesByCourseFit, type RaceSnapshot } from "@o-tid/domain";
import { evaluateLocally, withLocalRegistrations } from "./evaluate";
import { payloadHash } from "./payload";
import { syncPending } from "./sync";
import type { QueuedRegistration } from "./store";
import { ids, MemoryReadoutStore, testPackage } from "./test-support";

/**
 * «Ny bana från stämplingarna» (ägaren 2026-12-06): banan och klassen köas i direktanmälans begäran med klientens id:n, så att
 * nästa bricka hittar banan även utan nät och servern får allt i samma ordning.
 */
const FIRST = "7999101";
const SECOND = "7999102";
const course = { courseId: "30000000-0000-4000-8000-000000000001", courseVersionId: "30000000-0000-4000-8000-000000000002",
  courseName: "Bana 2", className: "Öppen", controlCodes: [41, 42, 43] };
const NEW_CLASS = "30000000-0000-4000-8000-000000000003";
const REQUEST_ONE = "30000000-0000-4000-8000-000000000011";
const REQUEST_TWO = "30000000-0000-4000-8000-000000000012";

function payload(cardNumber: string, codes: readonly number[] = [41, 42, 43]): SportidentReadoutPayload {
  return { cardNumber, cardType: "SI10", startPunchedAt: "2026-10-01T17:00:00.000Z", finishPunchedAt: "2026-10-01T17:30:00.000Z",
    punches: codes.map((code, index) => ({ code, punchedAt: `2026-10-01T17:${String(10 + index * 5)}:00.000Z` })),
    untimedPunchCodes: [], frames: ["02"], simulated: true };
}

function row(requestId: string, cardNumber: string, createdAt: string, withCourse: boolean, status: QueuedRegistration["status"] = "pending"): QueuedRegistration {
  return { raceId: ids.race, requestId, localSequence: 1, createdAt, status,
    request: { formatVersion: 1, requestId, cardNumber, classId: NEW_CLASS, givenName: "Bo", familyName: "Ek", organisationName: null,
      ...(withCourse ? { newCourse: course } : {}) } };
}

const receipt = (body: ReadoutRegistrationRequest) => Response.json({ formatVersion: 1, replayed: false, requestId: body.requestId,
  raceId: ids.race, cardNumber: body.cardNumber, outcome: "CREATED", entryId: ids.entry, entryName: "Bo Ek", className: "Öppen",
  linkedResult: null, registeredAt: "2026-10-01T17:32:00.000Z" });

const ack = (batch: DeviceBatch) => Response.json({ deviceId: batch.deviceId, highestContiguousSequence: batch.lastSequence,
  currentPackageVersion: 3, packageVersionStatus: "current", packageUpdateRequired: false,
  acknowledgements: batch.events.map((event) => ({ localSequence: event.localSequence, contentHash: event.contentHash, status: "stored",
    rawMessageId: ids.entry })) });

async function storeWith(...cards: string[]) {
  const store = new MemoryReadoutStore();
  for (const card of cards) {
    const value = payload(card);
    await store.append(ids.race, { packageVersion: 3, stationReceivedAt: "2026-10-01T17:31:00.000Z", payload: value, contentHash: await payloadHash(value) });
  }
  return store;
}

describe("ny bana från stämplingarna i avläsningens kö", () => {
  it("utan nät: banan och klassen finns lokalt, löparen bedöms mot dem och nästa bricka hittar banan", () => {
    const pkg = testPackage();
    const local = withLocalRegistrations(pkg, [row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true)]);
    expect(evaluateLocally(payload(FIRST), local)).toMatchObject({ status: "OK", name: "Bo Ek", className: "Öppen" });
    expect(rankClassesByCourseFit(payload(SECOND).punches, local.raceSnapshot as RaceSnapshot)[0]).toMatchObject({ classId: NEW_CLASS, ok: true });
    // Nästa bricka direktanmäls i den nya klassen (bara klassens id) och bedöms mot banan, även innan något synkats.
    const both = withLocalRegistrations(pkg, [row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true),
      row(REQUEST_TWO, SECOND, "2026-10-01T17:41:00.000Z", false)]);
    expect(evaluateLocally(payload(SECOND, [41, 43]), both)).toMatchObject({ status: "MP", missingControls: [42] });
  });

  it("en avvisad begäran skapar ingen bana; när paketet har klassen gäller paketet", () => {
    const pkg = testPackage();
    expect(withLocalRegistrations(pkg, [row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true, "rejected")])).toBe(pkg);
    const once = withLocalRegistrations(pkg, [row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true)]);
    const twice = withLocalRegistrations(once, [row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true)]);
    expect(twice.raceSnapshot.courses).toHaveLength(2);
    expect(twice.raceSnapshot.classes).toHaveLength(2);
  });

  it("skickas i ordning före avläsningarna och samma begäran (samma id) går att skicka igen", async () => {
    const store = await storeWith(FIRST, SECOND);
    await store.addRegistration(row(REQUEST_TWO, SECOND, "2026-10-01T17:41:00.000Z", false));
    await store.addRegistration(row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true));
    const calls: string[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      if (url.endsWith("/readout-registrations")) {
        const body = JSON.parse(init.body as string) as ReadoutRegistrationRequest;
        calls.push(body.requestId);
        expect(new Headers(init.headers).get("idempotency-key")).toBe(`readout-registration:${body.requestId}`);
        return receipt(body);
      }
      calls.push("readouts");
      return ack(JSON.parse(init.body as string) as DeviceBatch);
    }) as typeof globalThis.fetch;
    expect(await syncPending(store, ids.race, { fetch, csrf: () => "token" })).toEqual({ kind: "synced", count: 2, registered: 2 });
    expect(calls).toEqual([REQUEST_ONE, REQUEST_TWO, "readouts"]);
    expect(store.registrations.find((item) => item.requestId === REQUEST_ONE)?.request).toMatchObject({ newCourse: course });
  });

  it("väntar banans begäran (inget svar) väntar nästa brickas anmälan till klassen och dess avläsning med den", async () => {
    const store = await storeWith(FIRST, SECOND);
    await store.addRegistration(row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true));
    await store.addRegistration({ ...row(REQUEST_TWO, SECOND, "2026-10-01T17:41:00.000Z", false), localSequence: 2 });
    const sent: string[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      if (url.endsWith("/readout-registrations")) {
        sent.push((JSON.parse(init.body as string) as ReadoutRegistrationRequest).requestId);
        return new Response(null, { status: 500 });
      }
      const batch = JSON.parse(init.body as string) as DeviceBatch;
      sent.push(...batch.events.map((event) => `readout ${event.payload.cardNumber}`));
      return ack(batch);
    }) as typeof globalThis.fetch;
    const outcome = await syncPending(store, ids.race, { fetch, csrf: () => "token" });
    expect(outcome).toMatchObject({ kind: "synced", registrationFailed: { cardNumber: FIRST, status: 500 } });
    // Bara banans begäran skickades; nästa brickas anmälan väntar på klassen. Avläsningarna (gjorda före anmälningarna) går.
    expect(sent.filter((value) => !value.startsWith("readout"))).toEqual([REQUEST_ONE]);
    expect(store.registrations.map((item) => item.status)).toEqual(["pending", "pending"]);
  });

  it("403 (inte admin) avvisar bara begäran med banan; resten av kön går", async () => {
    const store = await storeWith(FIRST);
    await store.addRegistration(row(REQUEST_ONE, FIRST, "2026-10-01T17:31:00.000Z", true));
    const fetch = (async (url: string, init: RequestInit) => url.endsWith("/readout-registrations")
      ? new Response(null, { status: 403 }) : ack(JSON.parse(init.body as string) as DeviceBatch)) as typeof globalThis.fetch;
    expect(await syncPending(store, ids.race, { fetch, csrf: () => "token" })).toEqual({ kind: "synced", count: 1 });
    expect(store.registrations[0]).toMatchObject({ status: "rejected", rejectedReason: "403" });
    // Utan bana betyder 403 fortfarande att inloggningen inte räcker.
    const plain = await storeWith(FIRST);
    await plain.addRegistration(row(REQUEST_TWO, FIRST, "2026-10-01T17:31:00.000Z", false));
    expect(await syncPending(plain, ids.race, { fetch, csrf: () => "token" })).toEqual({ kind: "unauthorized" });
  });
});
