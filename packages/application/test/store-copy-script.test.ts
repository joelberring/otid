import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * ADR-0229 tillägg 2026-12-06: `deploy/store-copy.sh` – det som går att pröva utan nätverk och restic: jämförelsen av förrådet
 * och kopian (vad som ska kopieras, fördröjd glömska av borttaget) och tolkningen av ListObjectsV2-svaret.
 */
const script = path.resolve(import.meta.dirname, "../../../deploy/store-copy.sh");
const DAY = 86_400;
const NOW = 1_796_600_000;
const sha = (n: number) => n.toString(16).padStart(64, "0");
let dirs: string[] = [];
afterEach(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); dirs = []; });

function plan(source: string[][], copy: string[][], gone: string[][], days = 30) {
  const dir = mkdtempSync(path.join(tmpdir(), "store-copy-"));
  dirs.push(dir);
  const write = (name: string, rows: string[][]) => writeFileSync(path.join(dir, name), rows.map(row => `${row.join("\t")}\n`).join(""));
  write("source", source); write("copy", copy); write("gone-in", gone);
  const result = spawnSync("sh", [script, "plan", path.join(dir, "source"), path.join(dir, "copy"), path.join(dir, "gone-in"), String(NOW), String(days), dir],
    { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
  const read = (name: string) => readFileSync(path.join(dir, name), "utf8").split("\n").filter(Boolean).map(line => line.split("\t")).sort();
  return { todo: read("todo"), gone: read("gone"), forget: read("forget").map(row => row[0]), kept: read("kept")[0] };
}

describe("store-copy.sh: syntax", () => {
  it("klarar sh -n (också backup.sh)", () => {
    for (const file of [script, path.resolve(import.meta.dirname, "../../../deploy/backup.sh")]) {
      const result = spawnSync("sh", ["-n", file], { encoding: "utf8" });
      expect(result.status, result.stderr).toBe(0);
    }
  });
});

describe("store-copy.sh: jämförelsen", () => {
  it("kopierar bara det som är nytt (nyckel och etag), och räknar det som redan finns", () => {
    const result = plan(
      [[`map-content/${sha(1)}`, "e1", "100"], [`map-content/${sha(2)}`, "e2", "200"], [`map-content/${sha(3)}`, "e3", "300"]],
      [[`map-content/${sha(1)}`, "e1", "100", "snap1"], [`map-content/${sha(2)}`, "e2", "200", "snap2"]],
      []);
    expect(result.todo).toEqual([[`map-content/${sha(3)}`, "e3", "300"]]);
    expect(result.gone).toEqual([]);
    expect(result.forget).toEqual([]);
    expect(result.kept).toEqual(["2", "300"]);
  });

  it("ett överskrivet objekt (ny etag) kopieras igen och den gamla kopian väntar på sina dygn", () => {
    const result = plan([["club/a.xml", "new", "10"]], [["club/a.xml", "old", "9", "snapOld"]], []);
    expect(result.todo).toEqual([["club/a.xml", "new", "10"]]);
    expect(result.gone).toEqual([["snapOld", String(NOW)]]);
    expect(result.forget).toEqual([]);
  });

  it("borttaget i förrådet glöms först efter OTID_STORE_KEEP_DELETED_DAYS dygn från att det märktes", () => {
    const copy = [[`map-content/${sha(1)}`, "e1", "100", "early"], [`map-content/${sha(2)}`, "e2", "200", "late"],
      [`map-content/${sha(3)}`, "e3", "300", "fresh"]];
    const result = plan([], copy, [["early", String(NOW - 30 * DAY)], ["late", String(NOW - 29 * DAY)]], 30);
    expect(result.forget).toEqual(["early"]);
    expect(result.gone).toEqual([["fresh", String(NOW)], ["late", String(NOW - 29 * DAY)]]);
    expect(result.kept).toEqual(["0", "0"]);
  });

  it("ett objekt som kommer tillbaka tas ur väntan, och dubbletter glöms direkt", () => {
    const key = `map-content/${sha(4)}`;
    const result = plan([[key, "e4", "40"]], [[key, "e4", "40", "first"], [key, "e4", "40", "second"]], [["first", String(NOW - 40 * DAY)]]);
    expect(result.todo).toEqual([]);
    expect(result.gone).toEqual([]);
    expect(result.forget).toEqual(["second"]);
  });
});

describe("store-copy.sh: listningen", () => {
  it("läser nyckel, etag och längd ur ListObjectsV2 och hoppar över raw-laser/", () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult><Name>otid</Name><IsTruncated>false</IsTruncated>' +
      `<Contents><Key>map-content/${sha(1)}</Key><LastModified>2026-12-01T00:00:00.000Z</LastModified><ETag>&quot;abc&quot;</ETag>` +
      "<Size>123</Size><StorageClass>STANDARD</StorageClass></Contents>\n" +
      "<Contents><Key>raw-laser/1/laserdata.zip</Key><ETag>\"x\"</ETag><Size>9</Size></Contents>" +
      "<Contents><Size>5</Size><Key>map-archive/a&amp;b</Key><ETag>\"def-2\"</ETag></Contents></ListBucketResult>";
    const result = spawnSync("sh", [script, "parse-listing"], { input: xml, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`map-content/${sha(1)}\tabc\t123\nmap-archive/a&b\tdef-2\t5\n`);
  });
});
