import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  epsgName, mapPointToProjected, mmToPixel, readMapFile, rotateParsedMap, worldFileExtension, worldFileImageSize, worldFileParameters,
  worldFilePoint, worldFileText, type MapGeoreference, type ParsedMap, type Point
} from "../src";

/** Ägaren 2026-12-09: kartan som bild med världsfil (Livelox). Kontrollerar att kända punkter hamnar rätt inom en pixel. */
const fixture = readFileSync(join(import.meta.dirname, "../../../fixtures/maps/kartfil.omap"), "utf8");
const read = (text: string): ParsedMap => readMapFile(new TextEncoder().encode(text), "kartfil.omap");

/** Samma fixtur med grivation och en referenspunkt som inte ligger i kartans nollpunkt. */
const rotatedFixture = fixture.replace('grivation="0">', 'grivation="4.9"><ref_point x="30" y="-40"/>');

/** Världsfilens tolkning (oberoende av koden): A, D, B, E, C, F ur texten. */
function parse(text: string): [number, number, number, number, number, number] {
  const values = text.trim().split(/\r?\n/).map(Number);
  expect(values).toHaveLength(6);
  return values as [number, number, number, number, number, number];
}

/** Var punkten (kartans mm) hamnar enligt världsfilen, jämfört med georeferensen, i pixlar. */
function errorInPixels(georef: MapGeoreference, image: { pxPerMm: number; origin: Point }, text: string, point: Point): number {
  const [a, d, b, e, c, f] = parse(text);
  const pixel = mmToPixel(image, point);
  // Pixelns index: mitten av pixel 0 ligger på 0,5 från bildens kant.
  const column = pixel.x - 0.5, row = pixel.y - 0.5;
  const fromWorld = { easting: a * column + b * row + c, northing: d * column + e * row + f };
  const truth = mapPointToProjected(georef, point);
  const pixelMetres = Math.hypot(a, d);
  return Math.hypot(fromWorld.easting - truth.easting, fromWorld.northing - truth.northing) / pixelMetres;
}

describe("kartan som bild med världsfil", () => {
  it("fixturen utan grivation: 200 dpi, rena värden och referenspunkten på rätt meter", () => {
    const map = read(fixture);
    const georef = map.georeference!;
    expect(georef.crs).toEqual({ kind: "EPSG", code: 3006 });
    const image = worldFileImageSize(map.bounds, 200)!;
    expect(image.dpi).toBe(200);
    expect(image.reduced).toBe(false);
    // 120 × 100 mm plus 2 mm kant runt om, i 200 dpi.
    expect(image.width).toBe(Math.ceil(124 * 200 / 25.4));
    expect(image.height).toBe(Math.ceil(104 * 200 / 25.4));
    const [a, d, b, e, c, f] = worldFileParameters(georef, image);
    // 1:10 000 i 200 dpi: 25,4 mm / 200 · 10 m/mm = 1,27 m per pixel.
    expect(a).toBeCloseTo(1.27, 9);
    expect(e).toBeCloseTo(-1.27, 9);
    expect(b).toBeCloseTo(0, 9);
    expect(d).toBeCloseTo(0, 9);
    // Övre vänstra pixelns mitt: kartans (−2 mm, 102 mm) plus en halv pixel.
    expect(c).toBeCloseTo(675000 - 20 + 0.635, 6);
    expect(f).toBeCloseTo(6580000 + 1020 - 0.635, 6);
    const text = worldFileText([a, d, b, e, c, f]);
    for (const point of [georef.mapRefPoint, { x: 0, y: 0 }, { x: 120, y: 100 }, { x: 120, y: 0 }, { x: 37.3, y: 81.9 }]) {
      expect(errorInPixels(georef, image, text, point)).toBeLessThan(0.01);
    }
  });

  it("med grivation och referenspunkt utanför nollpunkten: B och D skilda från noll, punkterna rätt inom en pixel", () => {
    const map = read(rotatedFixture);
    const georef = map.georeference!;
    expect(georef.grivationDegrees).toBeCloseTo(4.9, 9);
    expect(georef.mapRefPoint).toEqual({ x: 30, y: 40 });
    for (const dpi of [150, 200, 300]) {
      const image = worldFileImageSize(map.bounds, dpi)!;
      const parameters = worldFileParameters(georef, image);
      const [a, d, b, e] = parameters;
      const metresPerPixel = 25.4 / dpi * 10;
      const g = 4.9 * Math.PI / 180;
      expect(a).toBeCloseTo(metresPerPixel * Math.cos(g), 9);
      expect(e).toBeCloseTo(-metresPerPixel * Math.cos(g), 9);
      expect(b).toBeCloseTo(-metresPerPixel * Math.sin(g), 9);
      expect(d).toBeCloseTo(-metresPerPixel * Math.sin(g), 9);
      const text = worldFileText(parameters);
      // Referenspunkten i kartan ger referenspunktens projicerade koordinater.
      const reference = mmToPixel(image, georef.mapRefPoint);
      const atReference = worldFilePoint(parse(text), reference.x - 0.5, reference.y - 0.5);
      expect(atReference.easting).toBeCloseTo(675000, 3);
      expect(atReference.northing).toBeCloseTo(6580000, 3);
      for (const point of [{ x: 0, y: 0 }, { x: 120, y: 100 }, { x: 0, y: 100 }, { x: 120, y: 0 }, { x: 64.2, y: 12.8 }]) {
        expect(errorInPixels(georef, image, text, point)).toBeLessThan(0.01);
      }
    }
  });

  it("banläggningens «Räta upp kartan»: bilden av den vridna kartan pekar ut samma meter för samma objekt", () => {
    const file = read(rotatedFixture);
    const turned = rotateParsedMap(file, { degrees: 7, pivot: { x: 60, y: 50 } });
    const image = worldFileImageSize(turned.bounds, 200)!;
    const parameters = worldFileParameters(turned.georeference!, image);
    expect(file.objects.length).toBe(turned.objects.length);
    // Punktobjekten ligger på samma meter i den ovridna kartfilen och i den vridna bilden.
    file.objects.forEach((object, index) => {
      const after = turned.objects[index]!;
      if (object.kind !== "point" || after.kind !== "point") return;
      const truth = mapPointToProjected(file.georeference!, object.at);
      const pixel = mmToPixel(image, after.at);
      const world = worldFilePoint(parameters, pixel.x - 0.5, pixel.y - 0.5);
      expect(Math.hypot(world.easting - truth.easting, world.northing - truth.northing)).toBeLessThan(0.01);
    });
  });

  it("sänker upplösningen till ett heltal dpi när bilden blir för stor", () => {
    const bounds = { minX: 0, minY: 0, maxX: 1200, maxY: 900 };
    const image = worldFileImageSize(bounds, 300)!;
    expect(image.reduced).toBe(true);
    expect(Number.isInteger(image.dpi)).toBe(true);
    expect(image.width).toBeLessThanOrEqual(16_000);
    expect(image.width * image.height).toBeLessThanOrEqual(80_000_000);
    expect(image.pxPerMm).toBeCloseTo(image.dpi / 25.4, 12);
    const small = worldFileImageSize(bounds, 300, { maxSide: 2000, maxPixels: 4_000_000 })!;
    expect(small.width).toBeLessThanOrEqual(2000);
    expect(small.width * small.height).toBeLessThanOrEqual(4_000_000);
    expect(worldFileImageSize(null, 200)).toBeUndefined();
  });

  it("skriver sex rader med CRLF, filändelse och koordinatsystemets namn", () => {
    expect(worldFileText([1.27, -0, 0, -1.27, 674980.635, 6581019.365])).toBe("1.27\r\n0\r\n0\r\n-1.27\r\n674980.635\r\n6581019.365\r\n");
    expect(worldFileExtension("png")).toBe("pgw");
    expect(worldFileExtension("jpg")).toBe("jgw");
    expect(epsgName(3006)).toBe("SWEREF 99 TM");
    expect(epsgName(3011)).toBe("SWEREF 99 18 00");
    expect(epsgName(32633)).toBe("WGS 84 / UTM 33N");
    expect(epsgName(4326)).toBeUndefined();
  });
});
