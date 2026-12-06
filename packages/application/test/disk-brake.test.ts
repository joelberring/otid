import { afterEach, describe, expect, it } from "vitest";
import { diskBrakeSettings, diskBrakeSettingsProblems, diskBrakeState, nextDiskBrake, resetDiskBrake } from "../src/disk-brake";
import { heavyWriteText } from "../src/heavy-writes";
import { brakeLine, serverProblems, serverWatchSettings, type ServerSnapshot } from "../src/server-report";

/** ADR-0232: nödbromsens gräns, hysteres och mätning en gång i minuten. */
describe("nödbromsen på disken", () => {
  afterEach(() => resetDiskBrake());

  it("läser gränsen: förval 85, släpper 2 under, 0 och off stänger av, ogiltigt ger förvalet", () => {
    expect(diskBrakeSettings({})).toEqual({ limitPercent: 85, releasePercent: 83 });
    expect(diskBrakeSettings({ OTID_DISK_BRAKE_PERCENT: "90" })).toEqual({ limitPercent: 90, releasePercent: 88 });
    expect(diskBrakeSettings({ OTID_DISK_BRAKE_PERCENT: "0" })).toEqual({ limitPercent: null, releasePercent: null });
    expect(diskBrakeSettings({ OTID_DISK_BRAKE_PERCENT: "OFF" })).toEqual({ limitPercent: null, releasePercent: null });
    expect(diskBrakeSettings({ OTID_DISK_BRAKE_PERCENT: "nittio" }).limitPercent).toBe(85);
    expect(diskBrakeSettings({ OTID_DISK_BRAKE_PERCENT: "101" }).limitPercent).toBe(85);
    expect(diskBrakeSettingsProblems({ OTID_DISK_BRAKE_PERCENT: "nittio" })).toHaveLength(1);
    expect(diskBrakeSettingsProblems({ OTID_DISK_BRAKE_PERCENT: "off" })).toEqual([]);
  });

  it("slår till vid gränsen och släpper först under släppgränsen (hysteres)", () => {
    const settings = diskBrakeSettings({});
    expect(nextDiskBrake(false, 84.9, settings)).toBe(false);
    expect(nextDiskBrake(false, 85, settings)).toBe(true);
    expect(nextDiskBrake(true, 84, settings)).toBe(true);
    expect(nextDiskBrake(true, 83, settings)).toBe(true);
    expect(nextDiskBrake(true, 82.9, settings)).toBe(false);
    expect(nextDiskBrake(false, 84, settings)).toBe(false);
    // En misslyckad mätning behåller läget; avstängd broms är alltid av.
    expect(nextDiskBrake(true, null, settings)).toBe(true);
    expect(nextDiskBrake(false, null, settings)).toBe(false);
    expect(nextDiskBrake(true, 99, diskBrakeSettings({ OTID_DISK_BRAKE_PERCENT: "off" }))).toBe(false);
  });

  it("mäter högst en gång i minuten och följer hysteresen mellan mätningarna", async () => {
    const readings = [86, 84, 82];
    let calls = 0;
    const measure = async () => { calls += 1; return readings.shift() ?? null; };
    const t0 = new Date("2026-12-06T10:00:00Z");
    const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);
    const first = await diskBrakeState({ env: {}, now: t0, measure });
    expect(first).toMatchObject({ engaged: true, usedPercent: 86, limitPercent: 85, releasePercent: 83, since: t0 });
    // Inom minuten: samma läge, ingen ny mätning (samtidiga anrop delar en).
    await Promise.all([diskBrakeState({ env: {}, now: at(30), measure }), diskBrakeState({ env: {}, now: at(59), measure })]);
    expect(calls).toBe(1);
    expect((await diskBrakeState({ env: {}, now: at(61), measure })).engaged).toBe(true);
    expect(calls).toBe(2);
    const released = await diskBrakeState({ env: {}, now: at(125), measure });
    expect(released).toMatchObject({ engaged: false, usedPercent: 82, since: null });
  });

  it("avstängd broms mäter inte och är av", async () => {
    let calls = 0;
    const state = await diskBrakeState({ env: { OTID_DISK_BRAKE_PERCENT: "off" }, measure: async () => { calls += 1; return 99; } });
    expect(state.engaged).toBe(false);
    expect(state.limitPercent).toBeNull();
    expect(calls).toBe(0);
  });

  it("larmar superadmin och står i veckorapporten", () => {
    const brake = { engaged: true, usedPercent: 86.2, limitPercent: 85, releasePercent: 83, measuredAt: new Date(), since: new Date("2026-12-06T09:00:00Z") };
    const snapshot = { at: new Date("2026-12-06T10:00:00Z"), disk: null, memory: null, load: null, backups: null, monitor: null,
      database: { totalBytes: 0, mapBytes: 0, imageBytes: 0, printBytes: 0 }, maps: { storedBytes: 0, quotaBytes: null },
      counts: { accounts: 0, accountsNew: 0, clubs: 0, events: 0, races: 0, upcomingRaces: 0, upcomingPublished: 0, upcomingEntries: 0, upcomingMaxEntries: 0 },
      brake } satisfies ServerSnapshot;
    expect(serverProblems(snapshot, serverWatchSettings({})).get("DISK_BRAKE")).toContain("Nödbromsen är på");
    expect(serverProblems({ ...snapshot, brake: { ...brake, engaged: false, since: null } }, serverWatchSettings({})).has("DISK_BRAKE")).toBe(false);
    expect(brakeLine(brake)).toContain("PÅ");
    expect(brakeLine({ ...brake, engaged: false })).toContain("slår till vid 85 %, släpper under 83 %");
    expect(brakeLine({ ...brake, engaged: false, limitPercent: null, releasePercent: null })).toContain("avstängd");
  });

  it("beskedet till användaren", () => {
    expect(heavyWriteText({ reason: "DISK", usedPercent: 90, limitPercent: 85 }, "sv")).toBe(
      "Servern är nästan full just nu, så nya kartor och stora importer är pausade. Det du redan har fungerar som vanligt.");
    expect(heavyWriteText({ reason: "QUOTA", usedBytes: 5121 * 1024 * 1024, limitBytes: 5120 * 1024 * 1024, mapProjectBytes: 600 * 1024 * 1024 }, "en"))
      .toContain("5121 of 5120 MB used (map projects 600 MB)");
  });
});
