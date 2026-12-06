import { describe, expect, it } from "vitest";
import type { Database } from "@o-tid/database";
import { publicRouteUploadRoute } from "./public-route-upload-route";

/**
 * Ägaren 2026-12-06: den publika GPS-uppladdningens skydd i webben, före tjänsten (som testas mot PostgreSQL i
 * packages/application/test/integration/publik-gps-uppladdning.test.ts).
 */
const environment = { NODE_ENV: "test", O_TID_PUBLIC_ORIGIN: "http://localhost:3000" } as const;
const unusedDb = new Proxy({}, { get: () => { throw new Error("Databasen ska inte användas"); } }) as Database;
const raceId = "00000000-0000-4000-8000-000000000001", resultId = "00000000-0000-4000-8000-000000000002";
const url = `http://localhost:3000/api/public/races/${raceId}/results/${resultId}/gps-route`;

const post = (headers: Record<string, string>, body: BodyInit = "<gpx/>") =>
  publicRouteUploadRoute(unusedDb, new Request(url, { method: "POST", headers, body }), raceId, resultId, environment);

describe("publik uppladdning av GPS-spår i webben", () => {
  it("kräver exakt Origin", async () => {
    const response = await post({ "content-type": "application/gpx+xml" });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ formatVersion: 1, error: "FORBIDDEN" });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await post({ origin: "https://annan.example", "content-type": "application/gpx+xml" })).status).toBe(403);
  });

  it("kräver GPX-typen och en body, och avvisar för stora filer", async () => {
    const origin = "http://localhost:3000";
    expect((await post({ origin, "content-type": "application/json" })).status).toBe(400);
    expect((await post({ origin, "content-type": "application/gpx+xml", "content-length": String(9 * 1024 * 1024) })).status).toBe(413);
    const tooLarge = await post({ origin, "content-type": "application/gpx+xml" }, new Uint8Array(8 * 1024 * 1024 + 1));
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toEqual({ formatVersion: 1, error: "TOO_LARGE" });
  });
});
