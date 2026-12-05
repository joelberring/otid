import { describe, expect, it } from "vitest";
import type { ClubDeviceView } from "@o-tid/contracts";
import { clubDevicesSv } from "../i18n/club-devices-sv";
import { checkedToday, clubDevicesCsv, defaultSince, deviceAttention, filterDevices, formatActive } from "./club-device-check";

/** Ägaren 2026-12-05: klubbens enhetsregister inför en tävling – behöver åtgärd, filtren och CSV-filen. */
const NOW = new Date(2026, 11, 5, 18, 0, 0).getTime();
const device = (serialNumber: number, extra: Partial<ClubDeviceView> = {}): ClubDeviceView => ({ serialNumber, model: "BSF8", firmware: "656",
  code: 31, mode: 2, batteryDate: "2024-03-01", batteryCapacityRaw: 71, memoryKb: 128, backupCount: 12, clockOffsetMs: 0, note: "",
  firstSeenAt: new Date(2026, 10, 1).toISOString(), lastReadAt: new Date(2026, 11, 5, 17, 0).toISOString(), lastReadBy: "Enar Enhet", status: "IN_USE", activeMinutes: 240,
  ...extra });

describe("klubbens enhetsregister", () => {
  it("behöver åtgärd: batteri äldre än fem år, klockan mer än 2 s fel, trasig", () => {
    expect(deviceAttention(device(1), NOW)).toEqual([]);
    expect(deviceAttention(device(1, { batteryDate: "2020-12-01" }), NOW)).toEqual(["battery"]);
    expect(deviceAttention(device(1, { clockOffsetMs: 2000 }), NOW)).toEqual([]);
    expect(deviceAttention(device(1, { clockOffsetMs: -2500 }), NOW)).toEqual(["clock"]);
    expect(deviceAttention(device(1, { status: "BROKEN", clockOffsetMs: null, batteryDate: null }), NOW)).toEqual(["broken"]);
    expect(deviceAttention(device(1, { status: "SPARE" }), NOW)).toEqual([]);
  });

  it("filtren: ordnat efter kod, inte kontrollerade sedan ett datum, behöver åtgärd; i dag", () => {
    const old = device(3, { code: 33, lastReadAt: new Date(2026, 10, 1, 12).toISOString() });
    const list = [device(2, { code: 45 }), old, device(1, { code: null }), device(4, { code: 31, status: "BROKEN" })];
    expect(filterDevices(list, {}, NOW).map(row => row.serialNumber)).toEqual([4, 3, 2, 1]);
    expect(defaultSince(NOW)).toBe("2026-11-21");
    expect(filterDevices(list, { notCheckedSince: defaultSince(NOW) }, NOW).map(row => row.serialNumber)).toEqual([3]);
    expect(filterDevices(list, { needsAction: true }, NOW).map(row => row.serialNumber)).toEqual([4]);
    expect(checkedToday(list[0]!.lastReadAt, NOW)).toBe(true);
    expect(checkedToday(old.lastReadAt, NOW)).toBe(false);
  });

  it("aktiv tid i timmar och minuter", () => {
    expect([formatActive(240), formatActive(725), formatActive(45), formatActive(0), formatActive(null)]).toEqual(["4 h", "12 h 5 min", "45 min", "0 min", "–"]);
  });

  it("CSV: rubrikerna, en rad per enhet, status, åtgärd och formelskydd", () => {
    const csv = clubDevicesCsv([device(200514, { batteryDate: "2020-12-01", clockOffsetMs: -4200, status: "SPARE", note: "=låda 2", mode: 0x12, activeMinutes: 720 })],
      { header: clubDevicesSv.csvHeader, modes: clubDevicesSv.modes, statuses: clubDevicesSv.statuses, attention: clubDevicesSv.attention,
        airPlus: clubDevicesSv.airPlus }, NOW);
    const [header, row] = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
    expect(header!.split(";")).toEqual([...clubDevicesSv.csvHeader]);
    expect(row!.split(";")).toEqual(["31", "200514", "BSF8", "656", "Kontroll (AIR+)", "Reserv", "2020-12-01", "6.0", "71", "På", "720", "-4", "12",
      "2026-12-05 17:00", "Enar Enhet", "Gammalt batteri, Klockan går fel", "'=låda 2"]);
  });
});
