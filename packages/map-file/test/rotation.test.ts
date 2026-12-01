import { describe, expect, it } from "vitest";
import { mapPointToWgs84 } from "../src/georef";
import type { MapObject, MapSymbol, ParsedMap } from "../src/model";
import { northLineTilt, rotateGeoreference, rotateParsedMap, rotatePoint, unrotatePoint, type MapRotation } from "../src/rotation";

/** ADR-0223 del 3: «Räta upp kartan» – kartan vrids när den läses, inte i filen. */

const code = (main: number) => ({ text: String(main), main, sub: 0 });
const symbols = new Map<string, MapSymbol>([
  ["north", { id: "north", code: code(601), name: "Nordlinje", hidden: false, kind: "LINE", strokes: [{ color: 1, width: 0.18 }] }],
  ["path", { id: "path", code: code(505), name: "Stig", hidden: false, kind: "LINE", strokes: [{ color: 1, width: 0.25 }] }],
  ["stone", { id: "stone", code: code(206), name: "Sten", hidden: false, kind: "POINT", elements: [] }],
  ["marsh", { id: "marsh", code: code(308), name: "Sankmark", hidden: false, kind: "AREA", hatches: [{ color: 3, width: 0.1, spacing: 0.5, angle: 0 }] }],
  ["name", { id: "name", code: code(999), name: "Ortnamn", hidden: false, kind: "TEXT", color: 1, size: 3, fontFamily: "Arial", bold: false, italic: false }]
]);

/** En nordlinje 200 mm lång som lutar `degrees` medurs från kartans uppåt, genom (x, 0). */
const northLine = (x: number, degrees: number, length = 200): MapObject => {
  const radians = degrees * Math.PI / 180;
  return { kind: "line", symbol: "north", path: [{ type: "M", x, y: 0 }, { type: "L", x: x + length * Math.sin(radians), y: length * Math.cos(radians) }] };
};

const georeference = { scale: 15000, crs: { kind: "EPSG" as const, code: 3006 }, refPoint: { easting: 674000, northing: 6573000 },
  mapRefPoint: { x: 10, y: 20 }, grivationDegrees: 1.3, combinedScaleFactor: 1 };

const mapWith = (objects: MapObject[]): ParsedMap => ({ format: "OCD", version: "OCAD 2018", colors: [], symbols, objects, scale: 15000,
  georeference, bounds: { minX: 0, minY: 0, maxX: 200, maxY: 200 }, warnings: [] });

describe("nordlinjernas lutning", () => {
  it("är den längdviktade medianen av 601-linjerna, medurs positiv", () => {
    const map = mapWith([northLine(0, 4.8), northLine(60, 4.8), northLine(120, 4.9, 300), northLine(180, 2, 30),
      { kind: "line", symbol: "path", path: [{ type: "M", x: 0, y: 0 }, { type: "L", x: 100, y: 10 }] }]);
    expect(northLineTilt(map)).toEqual({ degrees: 4.8, lines: 4 });
    expect(northLineTilt(mapWith([northLine(0, -3.2)]))?.degrees).toBe(-3.2);
  });
  it("ger inget utan nordlinjer", () => {
    expect(northLineTilt(mapWith([{ kind: "point", symbol: "stone", at: { x: 1, y: 1 }, angle: 0 }]))).toBeUndefined();
  });
  it("blir noll när kartan vrids med lutningen", () => {
    const map = mapWith([northLine(0, 4.8), northLine(60, 4.8)]);
    const rotated = rotateParsedMap(map, { degrees: 4.8, pivot: { x: 100, y: 100 } });
    expect(northLineTilt(rotated)?.degrees).toBeCloseTo(0, 6);
  });
});

describe("den vridna kartan", () => {
  const rotation: MapRotation = { degrees: 90, pivot: { x: 0, y: 0 } };
  const map = mapWith([
    { kind: "point", symbol: "stone", at: { x: 10, y: 0 }, angle: 0 },
    { kind: "point", symbol: "stone", at: { x: 10, y: 0 }, angle: 30 },
    { kind: "text", symbol: "name", at: { x: 0, y: 10 }, angle: 0, text: "Mossen" },
    { kind: "area", symbol: "marsh", angle: 15, rings: [[{ type: "M", x: 0, y: 0 }, { type: "L", x: 20, y: 0 }, { type: "L", x: 20, y: 10 }]] },
    { kind: "line", symbol: "path", path: [{ type: "M", x: 0, y: 0 }, { type: "C", x1: 5, y1: 0, x2: 10, y2: 5, x: 10, y: 10 }] }
  ]);
  const rotated = rotateParsedMap(map, rotation);

  it("vrider koordinater och styrpunkter, och riktade punkter men inte texter och ytmönster", () => {
    const [upright, directed, text, area, line] = rotated.objects as MapObject[];
    expect(upright).toMatchObject({ angle: 0 });
    if (upright?.kind !== "point" || directed?.kind !== "point" || text?.kind !== "text" || area?.kind !== "area" || line?.kind !== "line") throw new Error("form");
    expect(upright.at.x).toBeCloseTo(0, 9); expect(upright.at.y).toBeCloseTo(10, 9);
    expect(directed.angle).toBeCloseTo(120, 9);
    expect(text.angle).toBe(0); expect(text.at.x).toBeCloseTo(-10, 9);
    expect(area.angle).toBe(15);
    const curve = line.path[1]!;
    if (curve.type !== "C") throw new Error("form");
    expect(curve.x1).toBeCloseTo(0, 9); expect(curve.y1).toBeCloseTo(5, 9);
    expect(curve.x2).toBeCloseTo(-5, 9); expect(curve.y2).toBeCloseTo(10, 9);
  });
  it("räknar om ytan och lämnar kartan orörd utan vridning", () => {
    expect(rotated.bounds?.minX).toBeCloseTo(-10, 9); expect(rotated.bounds?.maxY).toBeCloseTo(20, 9);
    expect(rotateParsedMap(map, undefined)).toBe(map);
    expect(rotateParsedMap(map, { degrees: 0, pivot: { x: 5, y: 5 } })).toBe(map);
  });
  it("ger samma lat/lng för en punkt i den vridna kartan som för motsvarande punkt i originalet", () => {
    for (const degrees of [4.8, -12.5, 20]) {
      const turn: MapRotation = { degrees, pivot: { x: 137.2, y: -41.9 } };
      const georef = rotateGeoreference(georeference, turn);
      for (const point of [{ x: 0, y: 0 }, { x: 300, y: 450 }, { x: -120, y: 80 }]) {
        const original = mapPointToWgs84(georeference, point), moved = mapPointToWgs84(georef, rotatePoint(point, turn));
        // 1 mm på kartan i 1:15 000 är 15 m; kravet är långt under det.
        expect(Math.abs(original.latitude - moved.latitude) * 111_000).toBeLessThan(0.01);
        expect(Math.abs(original.longitude - moved.longitude) * 111_000 * Math.cos(original.latitude * Math.PI / 180)).toBeLessThan(0.01);
        const back = unrotatePoint(rotatePoint(point, turn), turn);
        expect(back.x).toBeCloseTo(point.x, 9); expect(back.y).toBeCloseTo(point.y, 9);
      }
    }
    expect(rotated.georeference?.grivationDegrees).toBeCloseTo(91.3, 9);
  });
});
