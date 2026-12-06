import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { packArchive, sha256Of, unpackArchive } from "../src/map-project-archive-format";
import { mapProjectArchiveSettings, mapProjectArchiveSettingsProblems } from "../src/map-project-archive-settings";

/** ADR-0233: filformatet för kartprojektens arkiv (packning och uppackning) och inställningarna. */
describe("kartprojektens arkiv: filformatet", () => {
  const header = { formatVersion: 1 as const, kind: "OBJECTS" as const, projectId: "p", rows: 3, seq: 42 };
  const pages = ['[{"a": 1.000000000000000000001, "t": "2026-12-06T10:00:00.123456+00:00"}]', '[{"b": "rad\\nbrytning"}, {"c": null}]'];

  it("packar och packar upp exakt, sida för sida (talen som text, utan JavaScripts avrundning)", async () => {
    const bytes = await packArchive(header, pages);
    const unpacked = unpackArchive(bytes);
    expect(unpacked.header).toEqual(header);
    expect(unpacked.pages).toEqual(pages);
  });

  it("samma innehåll ger samma fil (samma sha256)", async () => {
    expect(sha256Of(await packArchive(header, pages))).toBe(sha256Of(await packArchive(header, pages)));
  });

  it("tar sidor ur en asynkron ström", async () => {
    async function* stream() { for (const page of pages) yield page; }
    expect(unpackArchive(await packArchive(header, stream())).pages).toEqual(pages);
  });

  it("vägrar en sida med rå radbrytning eller som inte är en lista", async () => {
    await expect(packArchive(header, ["[1,\n2]"])).rejects.toThrow();
    await expect(packArchive(header, ['{"a":1}'])).rejects.toThrow();
  });

  it("vägrar en avkortad fil, ett okänt huvud och skräp", async () => {
    const bytes = await packArchive(header, pages);
    expect(() => unpackArchive(bytes.subarray(0, bytes.byteLength - 8))).toThrow();
    expect(() => unpackArchive(gzipSync(Buffer.from('{"formatVersion":2,"kind":"OBJECTS","projectId":"p","rows":0}\n')))).toThrow();
    expect(() => unpackArchive(gzipSync(Buffer.from('{"formatVersion":1,"kind":"OBJECTS","projectId":"p","rows":0}\n[1]')))).toThrow();
    expect(() => unpackArchive(Buffer.from("inte gzip"))).toThrow();
  });
});

describe("kartprojektens arkiv: inställningarna", () => {
  it("förval: på när förrådet är på, annars av; historik 1 h, sömn 14 dygn", () => {
    expect(mapProjectArchiveSettings({ OTID_STORE_MODE: "on" })).toEqual({ mode: "on", historyHours: 1, sleepDays: 14 });
    expect(mapProjectArchiveSettings({})).toEqual({ mode: "off", historyHours: 1, sleepDays: 14 });
    expect(mapProjectArchiveSettings({ OTID_STORE_MODE: "on", OTID_MAP_PROJECT_ARCHIVE: "log", OTID_MAP_PROJECT_HISTORY_HOURS: "6",
      OTID_MAP_PROJECT_SLEEP_DAYS: "30" })).toEqual({ mode: "log", historyHours: 6, sleepDays: 30 });
    expect(mapProjectArchiveSettings({ OTID_STORE_MODE: "on", OTID_MAP_PROJECT_ARCHIVE: "off" }).mode).toBe("off");
  });

  it("ogiltiga värden ger förvalet och en rad i loggen", () => {
    expect(mapProjectArchiveSettings({ OTID_MAP_PROJECT_SLEEP_DAYS: "-1", OTID_MAP_PROJECT_ARCHIVE: "kanske" })).toEqual({ mode: "off", historyHours: 1, sleepDays: 14 });
    expect(mapProjectArchiveSettingsProblems({ OTID_MAP_PROJECT_SLEEP_DAYS: "x", OTID_MAP_PROJECT_ARCHIVE: "kanske" })).toHaveLength(2);
  });
});
