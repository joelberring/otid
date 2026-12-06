import { HeavyWriteRefused } from "@o-tid/application";
import { describe, expect, it } from "vitest";
import { guarded } from "./club-route-handlers";
import { storagePauseBody } from "./storage-pause";
import { storagePauseMessage } from "./storage-pause-client";

/** ADR-0232: ett nekat tungt anrop blir 507 med ett vänligt besked på besökarens språk. */
describe("nekat tungt anrop", () => {
  it("nödbromsen och full kvot ger beskedet, på svenska och engelska", () => {
    expect(storagePauseBody({ reason: "DISK", usedPercent: 90, limitPercent: 85 }, "sv")).toEqual({ formatVersion: 1, error: "STORAGE_PAUSED",
      message: "Servern är nästan full just nu, så nya kartor och stora importer är pausade. Det du redan har fungerar som vanligt." });
    const full = storagePauseBody({ reason: "QUOTA", usedBytes: 5200 * 1048576, limitBytes: 5120 * 1048576, mapProjectBytes: 900 * 1048576 }, "en");
    expect(full).toMatchObject({ error: "ACCOUNT_STORAGE_FULL", quota: { usedMb: 5200, limitMb: 5120, mapProjectMb: 900 } });
    expect(full.message).toContain("5200 of 5120 MB");
    expect(storagePauseMessage(full)).toBe(full.message);
    expect(storagePauseMessage({ formatVersion: 1, error: "CONFLICT" })).toBeUndefined();
  });

  it("anropshanteraren gör undantaget till 507 (och annat till 500)", async () => {
    const paused = await guarded(async () => { throw new HeavyWriteRefused({ reason: "DISK", usedPercent: 90, limitPercent: 85 }); });
    expect(paused.status).toBe(507);
    expect(storagePauseMessage(await paused.json())).toContain("Servern är nästan full");
    const failed = await guarded(async () => { throw new Error("annat"); });
    expect(failed.status).toBe(500);
  });
});
