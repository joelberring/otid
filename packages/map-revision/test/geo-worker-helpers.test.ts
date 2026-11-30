import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { mergeGroundGrids, readGroundGrid } from "../../../scripts/geo-cliffs.ts";
import { downsampleGroundTo2m, encodePng, moistureDxf, moistureFromHeightMaps, readHeightMap } from "../../../scripts/geo-moisture.ts";
import { POINT_BANDS } from "../../../scripts/geo-points.ts";
import { slimDxf } from "../../../scripts/geo-slim.ts";
import { waterFromGrids } from "../../../scripts/geo-water.ts";
import { iniWith, pngSize } from "../../../scripts/geo-worker.ts";
import {
  cliffsGeoJson, isAlreadySlimDxf, knollsGeoJson, readPngSize, runPool,
  streamMergeGroundFiles, streamMergePointFiles, streamMergeWaterFiles
} from "../../../scripts/geo-worker-helpers.ts";
import { readCliffCandidates } from "../src/base-map/cliff-choice";
import { isElongatedKnollCandidate, readKnollCandidates } from "../src/base-map/knoll-choice";

function writeHeader(buf: Buffer, minX: number, minY: number, cell: number, width: number, height: number): void {
  buf.writeDoubleLE(minX, 0);
  buf.writeDoubleLE(minY, 8);
  buf.writeDoubleLE(cell, 16);
  buf.writeBigUInt64LE(BigInt(width), 24);
  buf.writeBigUInt64LE(BigInt(height), 32);
}

describe("geo-arbetarens hjälpare (Etapp G2A)", () => {
  it("iniWith stöder tvåstegs output_dxf med bakåtkompatibelt förval", () => {
    const base = "output_dxf=1\nsavetempfolders=1\nbatch=0\n";
    expect(iniWith(base, {})).toContain("output_dxf=1");
    expect(iniWith(base, {}, false, true, 2, false)).toContain("output_dxf=0");
    expect(iniWith(base, {}, false, true, 2, false)).toContain("savetempfolders=0");
    expect(iniWith(base, {}, false, true, 2, true)).toContain("output_dxf=1");
  });

  it("readPngSize läser enbart PNG-huvudet ur fil", async () => {
    const dir = await mkdtemp(join(tmpdir(), "otid-pngsize-"));
    try {
      const png = encodePng(37, 23, () => [10, 20, 30, 255]);
      const file = join(dir, "test.png");
      await writeFile(file, png);
      expect(await readPngSize(file, pngSize)).toEqual({ width: 37, height: 23 });
      const bad = join(dir, "bad.bin");
      await writeFile(bad, Buffer.from("inte en png"));
      expect(await readPngSize(bad, pngSize)).toBeUndefined();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("iniWith stöder contoursonly=1, formline=3 -> formline=2 + formlinesteepness=0.25 och filtrerar otidgeo-nycklar", () => {
    const base = "output_dxf=1\ncontoursonly=0\nformline=2\nformlinesteepness=0.37\n";
    const out = iniWith(base, {
      formline: 3, profile: 1, form_rise: 0.6, smooth_m: 1.0, taubin: 1, min_loop_area: 20, min_clearance: 1.0,
      formline_gap: 5, formline_max_slope: 20, veg_smooth: 0.65, overview: 0
    }, false, false, 2, false, true);
    expect(out).toContain("contoursonly=1");
    expect(out).toContain("formline=2");
    expect(out).toContain("formlinesteepness=0.25");
    expect(out).not.toContain("profile=");
    expect(out).not.toContain("form_rise=");
    expect(out).not.toContain("smooth_m=");
    expect(out).not.toContain("taubin=");
    expect(out).not.toContain("min_loop_area=");
    expect(out).not.toContain("veg_smooth=");
    expect(out).not.toContain("overview=");
    // Uttrycklig formlinesteepness vinner över 0.25-förvalet för formline=3.
    const explicit = iniWith(base, { formline: 3, formlinesteepness: 0.18 }, false, false, 1, true, true);
    expect(explicit).toContain("formlinesteepness=0.18");
  });

  it("isAlreadySlimDxf skiljer slimmade/egna DXF från råa Karttapullautin-DXF", () => {
    const rawPullauta = "  0\nSECTION\n  2\nENTITIES\n  0\nPOLYLINE\n  8\ncontour\n 66\n1\n 70\n0\n  0\nVERTEX\n 10\n664780.123456789\n 20\n6576500.987654321\n  0\nSEQEND\n  0\nENDSEC\n  0\nEOF\n";
    expect(isAlreadySlimDxf(rawPullauta)).toBe(false);
    expect(isAlreadySlimDxf(slimDxf(rawPullauta))).toBe(true);
    const own = moistureDxf([{ name: "dike", closed: false, parts: [[[664780.12, 6576500.34], [664790.5, 6576510.75]]] }]);
    expect(isAlreadySlimDxf(own)).toBe(true);
  });

  it("streamMergeGroundFiles slår ihop beskurna mark*.bin i SharedArrayBuffer och raderar indatafilerna", async () => {
    const dir = await mkdtemp(join(tmpdir(), "otid-stream-g-"));
    try {
      // Två beskurna delrutor på samma 1 m-rutnät som överlappar i kolumn 2 (x = 1002).
      const mkTile = (minX: number, minY: number, w: number, h: number, fn: (x: number, y: number) => number) => {
        const buf = Buffer.alloc(40 + w * h * 4);
        writeHeader(buf, minX, minY, 1, w, h);
        for (let x = 0; x < w; x += 1) for (let y = 0; y < h; y += 1) buf.writeFloatLE(fn(x, y), 40 + (x * h + y) * 4);
        return buf;
      };
      await writeFile(join(dir, "mark0.bin"), mkTile(1000, 2000, 3, 2, (x) => 10 + x));
      await writeFile(join(dir, "mark1.bin"), mkTile(1002, 2000, 3, 2, (x) => 20 + x));
      const merged = await streamMergeGroundFiles(dir, ["mark0.bin", "mark1.bin"], 0);
      expect(merged).toBeDefined();
      expect(merged!.z.buffer).toBeInstanceOf(SharedArrayBuffer);
      expect([merged!.minX, merged!.minY, merged!.width, merged!.height]).toEqual([1000, 2000, 5, 2]);
      // x=0 -> 10, x=1 -> 11, x=2 -> medel(12, 20) = 16, x=3 -> 21, x=4 -> 22
      expect(Array.from({ length: 5 }, (_, x) => merged!.z[x * 2])).toEqual([10, 11, 16, 21, 22]);
      expect(await readdir(dir)).toEqual([]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("streamMergePointFiles slår ihop beskurna punkter*.bin och väger intensitet & spridning", async () => {
    const dir = await mkdtemp(join(tmpdir(), "otid-stream-p-"));
    try {
      const mkPts = (minX: number, minY: number, w: number, h: number, cells: number[][]) => {
        const buf = Buffer.alloc(40 + w * h * POINT_BANDS * 4);
        writeHeader(buf, minX, minY, 2, w, h);
        cells.forEach((cell, i) => cell.forEach((v, b) => buf.writeFloatLE(v, 40 + (i * POINT_BANDS + b) * 4)));
        return buf;
      };
      await writeFile(join(dir, "punkter0.bin"), mkPts(1000, 2000, 1, 1, [[12, 10, 4, 1, 2, 3, 3000, 0.1]]));
      await writeFile(join(dir, "punkter1.bin"), mkPts(1000, 2000, 2, 1, [[15, 10, 6, 0, 0, 4, 6000, 0.2], [5, 4, 4, 0, 0, 0, 1000, 0.05]]));
      const merged = await streamMergePointFiles(dir, ["punkter0.bin", "punkter1.bin"]);
      expect(merged).toMatchObject({ minX: 1000, minY: 2000, cell: 2, width: 2, height: 1 });
      expect([...merged!.values.subarray(0, 6)]).toEqual([15, 20, 10, 1, 2, 7]);
      expect(merged!.values[6]).toBeCloseTo(4800, 1);
      expect(merged!.values[7]).toBeCloseTo(Math.sqrt((4 * 0.01 + 6 * 0.04) / 10), 4);
      expect(merged!.values[POINT_BANDS]).toBe(5);
      expect(await readdir(dir)).toEqual([]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("streamMergeWaterFiles slår ihop beskurna vatten*.bin på globalt 2 m-rutnät och raderar dem", async () => {
    const dir = await mkdtemp(join(tmpdir(), "otid-stream-w-"));
    try {
      const mkWater = (minX: number, minY: number, w: number, h: number, fill: number) => {
        const buf = Buffer.alloc(40 + w * h, fill);
        writeHeader(buf, minX, minY, 2, w, h);
        return buf;
      };
      // Vänster halva: mark (bit 1); höger halva: 20×20 sjö med vattenpunkter (bit 2).
      await writeFile(join(dir, "vatten0.bin"), mkWater(1000, 2000, 10, 20, 1));
      await writeFile(join(dir, "vatten1.bin"), mkWater(1020, 2000, 20, 20, 2));
      const merged = await streamMergeWaterFiles(dir, ["vatten0.bin", "vatten1.bin"]);
      expect(merged).toMatchObject({ minX: 1000, minY: 2000, cell: 2, width: 30, height: 20 });
      const water = waterFromGrids([merged!]);
      expect(water.at(1005, 2010)).toBe(false);
      expect(water.at(1035, 2020)).toBe(true);
      expect(await readdir(dir)).toEqual([]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("downsampleGroundTo2m ger fukt-paritet mot Karttapullautins xyz2.hmap på Kungshatt", async () => {
    const fixture = join(import.meta.dirname, "../../../fixtures/laser/kungshatt-300m");
    const hmap = readHeightMap(new Uint8Array(gunzipSync(await readFile(join(fixture, "xyz2.hmap.gz")))));
    const ground = mergeGroundGrids([readGroundGrid(new Uint8Array(gunzipSync(await readFile(join(fixture, "mark.bin.gz")))))]);
    const ref = moistureFromHeightMaps([hmap]);
    const fromMark = moistureFromHeightMaps([downsampleGroundTo2m(ground)]);
    expect(fromMark.summary.wetAreas).toBe(ref.summary.wetAreas);
    expect(fromMark.summary.moistAreas).toBe(ref.summary.moistAreas);
    expect(fromMark.summary.channels).toBe(ref.summary.channels);
    expect(Math.abs(fromMark.summary.wetHa - ref.summary.wetHa)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(fromMark.summary.moistHa - ref.summary.moistHa)).toBeLessThanOrEqual(0.05);
  });

  it("runPool begränsar samtidigheten och slutför alla uppgifter", async () => {
    let active = 0, peak = 0;
    const seen: number[] = [];
    await runPool([1, 2, 3, 4, 5, 6, 7], 3, async n => {
      active += 1;
      if (active > peak) peak = active;
      await new Promise(resolve => setTimeout(resolve, 10));
      seen.push(n);
      active -= 1;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThanOrEqual(2);
    expect(seen.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("cliffsGeoJson och knollsGeoJson vidarebefordrar slope/sharpness samt aspect/angle med Rust-paritet", () => {
    const cliffJson = cliffsGeoJson([
      { line: [[664780.14, 6576500.26], [664790.04, 6576505.84]], drop3: 4.126, drop6: 5.504, length: 18.456, slope: 42.34, sharpness: 0.7496 },
      { line: [[664800, 6576510], [664810, 6576515]], drop3: 2.1, drop6: Number.NaN, length: 11.18, slope: Number.NaN, sharpness: Number.NaN },
      { line: [[Number.NaN, 6576510], [664810, 6576515]], drop3: 2.0, drop6: 2.5, length: 10 }
    ]);
    const parsedCliffs = JSON.parse(cliffJson) as { features: { properties: Record<string, unknown> }[] };
    expect(parsedCliffs.features).toHaveLength(2);
    expect(parsedCliffs.features[0]!.properties).toEqual({ drop3: 4.13, drop6: 5.5, length: 18.46, slope: 42.3, sharpness: 0.75 });
    expect(parsedCliffs.features[1]!.properties).toEqual({ drop3: 2.1, drop6: null, length: 11.18, slope: null, sharpness: null });
    const roundTrippedCliffs = readCliffCandidates(parsedCliffs);
    expect(roundTrippedCliffs).toHaveLength(2);
    expect(roundTrippedCliffs[0]).toMatchObject({ drop3: 4.13, drop6: 5.5, length: 18.46, slope: 42.3, sharpness: 0.75 });
    expect(Number.isNaN(roundTrippedCliffs[1]!.drop6)).toBe(true);
    expect(roundTrippedCliffs[1]!.slope).toBeUndefined();

    const knollJson = knollsGeoJson([
      { at: [664780.14, 6576500.26], rise: 1.456, share: 0.9123, footM2: 32.4, aspect: 2.136, angle: 179.96 },
      { at: [664790.5, 6576510.5], rise: 1.8, share: 0.95, footM2: 14.2, wet: true, aspect: 0.8, angle: -15 }
    ]);
    const parsedKnolls = JSON.parse(knollJson) as { features: { properties: Record<string, unknown> }[] };
    expect(parsedKnolls.features[0]!.properties).toEqual({ rise: 1.46, share: 0.912, foot: 32, aspect: 2.14, angle: 0 });
    expect(parsedKnolls.features[1]!.properties).toEqual({ rise: 1.8, share: 0.95, foot: 14, wet: 1, aspect: 1, angle: 165 });
    const roundTrippedKnolls = readKnollCandidates(parsedKnolls);
    expect(roundTrippedKnolls).toHaveLength(2);
    expect(isElongatedKnollCandidate(roundTrippedKnolls[0]!)).toBe(true);
    expect(isElongatedKnollCandidate(roundTrippedKnolls[1]!)).toBe(false);
  });
});
