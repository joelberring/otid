import { describe, expect, it } from "vitest";
import { listClubDevices, recordClubDevice, changeClubDevice } from "../../src/club-devices";
import { clubHelpers, ledarDatabase } from "./ledarflode-fixtures";
import { registerTestAccount } from "./accounts";

/**
 * Ägaren 2026-12-05: klubbens Kontrollera enheter sparar i enhetsregistret (migration 0102) och statusen (migration 0157). Ledare
 * sparar, sätter status och skriver anteckningar; medlemmar ser listan men får inte skriva; administratörer tar bort. Mot PostgreSQL.
 */
const db = ledarDatabase("klubbens_enheter");
const NOW = new Date("2026-12-05T17:00:00Z");
const { member, linkedClub } = clubHelpers(db, NOW);
const record = (serialNumber: number, code: number, extra: Record<string, unknown> = {}) => ({ formatVersion: 1, serialNumber, model: "BSF8",
  firmware: "656", code, mode: 2, batteryDate: "2022-03-01", batteryCapacityRaw: 71, memoryKb: 128, backupCount: 3, clockOffsetMs: -1200, ...extra });

describe("klubbens enhetsregister inför en tävling", () => {
  it("ledaren sparar i serie (samma enhet två gånger blir en rad), sätter status; medlemmen läser men får inte skriva; admin tar bort", async () => {
    const club = await linkedClub("OK Enheter");
    const leader = await member(club.clubId, "LEADER", club.owner.accountId);
    const reader = await member(club.clubId, "READER", club.owner.accountId);
    const admin = await member(club.clubId, "ADMIN", club.owner.accountId);
    const outsider = await registerTestAccount(db, undefined, NOW);
    const input = (proof: typeof leader.proof, request: unknown) => ({ ...proof, clubId: club.clubId, request });

    expect((await recordClubDevice(db, input(leader.proof, record(200514, 31)), NOW)).status).toBe("ok");
    expect((await recordClubDevice(db, input(leader.proof, record(200600, 32)), NOW)).status).toBe("ok");
    const later = new Date(NOW.getTime() + 60_000);
    const again = await recordClubDevice(db, input(leader.proof, record(200514, 45, { clockOffsetMs: 0, backupCount: 5, mode: 0x12, activeMinutes: 720 })), later);
    expect(again).toMatchObject({ status: "ok", device: { serialNumber: 200514, code: 45, clockOffsetMs: 0, backupCount: 5, status: "IN_USE",
      mode: 0x12, activeMinutes: 720 } });
    // En äldre klient (utan aktiv tid) sparar null; en orimlig aktiv tid avvisas.
    expect(await recordClubDevice(db, input(leader.proof, record(200600, 32)), NOW)).toMatchObject({ status: "ok", device: { activeMinutes: null } });
    expect((await recordClubDevice(db, input(leader.proof, record(200600, 32, { activeMinutes: 70_000 })), NOW)).status).toBe("invalid-request");

    // Medlemmen ser listan (med klubbens namn och serverns klocka) men får inte spara, ändra status eller ta bort.
    const seen = await listClubDevices(db, { ...reader.proof, clubId: club.clubId }, later);
    if (seen.status !== "ok") throw new Error(seen.status);
    expect(seen.list).toMatchObject({ canRecord: false, canDelete: false, clubName: "OK Enheter", serverTime: later.toISOString() });
    expect(seen.list.devices.map(device => [device.serialNumber, device.code])).toEqual([[200600, 32], [200514, 45]]);
    expect(seen.list.devices[1]).toMatchObject({ lastReadAt: later.toISOString(), batteryDate: "2022-03-01", batteryCapacityRaw: 71, firmware: "656" });
    expect(seen.list.devices[1]!.lastReadBy).toBeTruthy();
    expect((await recordClubDevice(db, input(reader.proof, record(200700, 33)), NOW)).status).toBe("forbidden");
    expect((await changeClubDevice(db, { ...input(reader.proof, { formatVersion: 1, serialNumber: 200514, status: "BROKEN" }), remove: false }, NOW)).status)
      .toBe("forbidden");
    expect((await changeClubDevice(db, { ...input(reader.proof, { formatVersion: 1, serialNumber: 200514 }), remove: true }, NOW)).status).toBe("forbidden");
    expect((await listClubDevices(db, { ...outsider.proof, clubId: club.clubId }, NOW)).status).not.toBe("ok");

    // Ledaren sätter status och anteckning; statusen rör inte senast kontrollerad.
    expect((await changeClubDevice(db, { ...input(leader.proof, { formatVersion: 1, serialNumber: 200514, status: "BROKEN" }), remove: false }, NOW)).status)
      .toBe("ok");
    expect((await changeClubDevice(db, { ...input(leader.proof, { formatVersion: 1, serialNumber: 200600, status: "SPARE", note: "Låda 2" }), remove: false },
      NOW)).status).toBe("ok");
    expect((await changeClubDevice(db, { ...input(leader.proof, { formatVersion: 1, serialNumber: 200600, status: "LOST" }), remove: false }, NOW)).status)
      .toBe("invalid-request");
    expect((await changeClubDevice(db, { ...input(leader.proof, { formatVersion: 1, serialNumber: 999 }), remove: true }, NOW)).status).toBe("forbidden");
    const after = await listClubDevices(db, { ...leader.proof, clubId: club.clubId }, NOW);
    if (after.status !== "ok") throw new Error(after.status);
    expect(after.list).toMatchObject({ canRecord: true, canDelete: false });
    expect(after.list.devices.map(device => [device.serialNumber, device.status, device.note, device.lastReadAt])).toEqual([
      [200600, "SPARE", "Låda 2", NOW.toISOString()], [200514, "BROKEN", "", later.toISOString()]]);
    // En ny utläsning behåller statusen.
    await recordClubDevice(db, input(leader.proof, record(200514, 45)), later);
    const kept = await listClubDevices(db, { ...leader.proof, clubId: club.clubId }, NOW);
    expect(kept.status === "ok" && kept.list.devices.find(device => device.serialNumber === 200514)?.status).toBe("BROKEN");

    // Administratören tar bort.
    expect((await changeClubDevice(db, { ...input(admin.proof, { formatVersion: 1, serialNumber: 200600 }), remove: true }, NOW)).status).toBe("ok");
    const left = await listClubDevices(db, { ...admin.proof, clubId: club.clubId }, NOW);
    expect(left.status === "ok" && left.list).toMatchObject({ canDelete: true, devices: [{ serialNumber: 200514 }] });

    // Ägaren 2026-12-06 (migration 0159): batteriets förbrukning (0x34–0x37) sparas; utan fältet null.
    expect(left.status === "ok" && left.list.devices[0]!.batteryUsedRaw).toBeNull();
    expect(await recordClubDevice(db, input(leader.proof, record(577769, 31, { batteryUsedRaw: 0x0012875a })), NOW))
      .toMatchObject({ status: "ok", device: { batteryUsedRaw: 1_214_298 } });
    expect((await recordClubDevice(db, input(leader.proof, record(200601, 33, { batteryUsedRaw: 4_294_967_296 })), NOW)).status).toBe("invalid-request");
  });
});
