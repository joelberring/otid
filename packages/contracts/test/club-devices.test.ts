import { describe, expect, it } from "vitest";
import { CLUB_DEVICE_STATUSES, clubDeviceDeleteSchema, clubDeviceNoteSchema, clubDeviceRecordSchema } from "../src/club-devices";

/** Ägaren 2026-11-08 och 2026-12-05: klubbens enhetsregister – utläsningen, anteckningen, statusen (migration 0157) och borttagning. */
describe("klubbens enhetsregister", () => {
  it("statusen är I bruk, Reserv eller Trasig eller ska bytas, och värdena passar databasens form", () => {
    expect(CLUB_DEVICE_STATUSES).toEqual(["IN_USE", "SPARE", "BROKEN"]);
    for (const status of CLUB_DEVICE_STATUSES) expect(status).toMatch(/^[A-Z_]{1,20}$/);
  });

  it("PUT: anteckningen, statusen eller båda, men inte ingenting", () => {
    expect(clubDeviceNoteSchema.safeParse({ formatVersion: 1, serialNumber: 200514, note: " Klubbstugan " }).data).toMatchObject({ note: "Klubbstugan" });
    expect(clubDeviceNoteSchema.safeParse({ formatVersion: 1, serialNumber: 200514, status: "BROKEN" }).success).toBe(true);
    expect(clubDeviceNoteSchema.safeParse({ formatVersion: 1, serialNumber: 200514, status: "BROKEN", note: "" }).success).toBe(true);
    expect(clubDeviceNoteSchema.safeParse({ formatVersion: 1, serialNumber: 200514 }).success).toBe(false);
    expect(clubDeviceNoteSchema.safeParse({ formatVersion: 1, serialNumber: 200514, status: "LOST" }).success).toBe(false);
    expect(clubDeviceNoteSchema.safeParse({ formatVersion: 1, serialNumber: 200514, status: "IN_USE", extra: 1 }).success).toBe(false);
  });

  it("utläsningen: koden 0–511, serienumret och borttagning", () => {
    const record = { formatVersion: 1, serialNumber: 200514, model: "BSF8", firmware: "656", code: 31, mode: 2, batteryDate: "2022-03-01",
      batteryCapacityRaw: 71, memoryKb: 128, backupCount: 3, clockOffsetMs: -1200 };
    expect(clubDeviceRecordSchema.safeParse(record).success).toBe(true);
    expect(clubDeviceRecordSchema.safeParse({ ...record, code: 512 }).success).toBe(false);
    expect(clubDeviceRecordSchema.safeParse({ ...record, status: "SPARE" }).success).toBe(false);
    // Ägaren 2026-12-05: aktiv tid i minuter (0x7E–0x7F); valfri för äldre klienter.
    expect(clubDeviceRecordSchema.safeParse({ ...record, activeMinutes: 720 }).success).toBe(true);
    expect(clubDeviceRecordSchema.safeParse({ ...record, activeMinutes: null }).success).toBe(true);
    expect(clubDeviceRecordSchema.safeParse({ ...record, activeMinutes: 65_536 }).success).toBe(false);
    expect(clubDeviceDeleteSchema.safeParse({ formatVersion: 1, serialNumber: 0 }).success).toBe(false);
  });
});
