import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mapPointToWgs84, rotateGeoreference, type MapGeoreference, type MapRotation } from "@o-tid/map-file";
import { applyEdit, readPpen, rotateDocument, toOriginalMap, writeIofCourseData, writePpen, type CourseSettingDocument } from "../src";
import { testFilesDir } from "./helpers";

/** ADR-0223 del 3: «Räta upp kartan» – banorna vrids en gång med kartan, exporterna får originalets mm och riktiga koordinater. */

const marymoor = () => readPpen(readFileSync(join(testFilesDir, "exportxml", "marymoor.ppen"), "utf8")).document;
const rotation: MapRotation = { degrees: 4.8, pivot: { x: 100, y: -10 } };
const georeference: MapGeoreference = { scale: 15000, crs: { kind: "EPSG", code: 3006 }, refPoint: { easting: 674000, northing: 6573000 },
  mapRefPoint: { x: 0, y: 0 }, grivationDegrees: 2.1, combinedScaleFactor: 1 };

/** Alla tal i dokumentet utom de som en vridning inte ska ändra tillbaka exakt (tryckytorna växer till omslutande rektanglar). */
function numbers(document: CourseSettingDocument): number[] {
  return [
    ...Object.values(document.controls).flatMap(control => [control.at.x, control.at.y]),
    ...Object.values(document.courseControls).flatMap(item => item.numberAt ? [item.numberAt.x, item.numberAt.y] : []),
    ...Object.values(document.legs).flatMap(leg => leg.bends.flatMap(bend => [bend.x, bend.y])),
    ...document.specialObjects.flatMap(special => special.points.flatMap(point => [point.x, point.y]))
  ];
}

describe("banorna vrids med kartan", () => {
  it("vrider kontroller, nummer, brytpunkter och specialobjekt och tillbaka till samma värden", () => {
    const document = marymoor();
    const turned = rotateDocument(document, undefined, rotation);
    expect(turned.event.mapRotation).toEqual(rotation);
    expect(numbers(turned)).not.toEqual(numbers(document));
    const back = rotateDocument(turned, rotation, undefined);
    expect(back.event.mapRotation).toBeUndefined();
    const before = numbers(document), after = numbers(back);
    expect(after.length).toBe(before.length);
    after.forEach((value, index) => expect(value).toBeCloseTo(before[index]!, 3));
  });

  it("vrider passagens vinkel och ringavbrotten, men flyttar texter utan att vrida dem", () => {
    const document = marymoor();
    const crossing = Object.values(document.controls).find(control => control.kind === "CROSSING_POINT");
    const text = document.specialObjects.find(special => special.kind === "text" || special.kind === "descriptions");
    const turned = rotateDocument(document, undefined, rotation);
    if (crossing) expect(turned.controls[crossing.id]!.orientation).toBeCloseTo(((crossing.orientation ?? 0) + 4.8 + 360) % 360, 6);
    if (text) {
      const moved = turned.specialObjects.find(special => special.id === text.id)!;
      const width = (points: readonly { x: number }[]) => points[1]!.x - points[0]!.x;
      expect(width(moved.points)).toBeCloseTo(width(text.points), 4);
    }
  });

  it("ändrar vinkel som ett steg som kan ångras, med skillnaden, och avvisar mer än 20°", () => {
    const document = marymoor();
    const first = applyEdit(document, { type: "SET_MAP_ROTATION", rotation }).document;
    const second = applyEdit(first, { type: "SET_MAP_ROTATION", rotation: { ...rotation, degrees: 3 } }).document;
    const direct = rotateDocument(document, undefined, { ...rotation, degrees: 3 });
    numbers(second).forEach((value, index) => expect(value).toBeCloseTo(numbers(direct)[index]!, 3));
    const removed = applyEdit(second, { type: "SET_MAP_ROTATION", rotation: null }).document;
    expect(removed.event.mapRotation).toBeUndefined();
    numbers(removed).forEach((value, index) => expect(value).toBeCloseTo(numbers(document)[index]!, 3));
    expect(() => applyEdit(document, { type: "SET_MAP_ROTATION", rotation: { ...rotation, degrees: 25 } })).toThrow(/20/);
  });

  it("gör tryckytan till den vridna rektangelns omslutande rektangel", () => {
    const document: CourseSettingDocument = { ...marymoor(), event: { ...marymoor().event,
      printArea: { automatic: false, restrictToPageSize: false, rect: { minX: 0, minY: 0, maxX: 100, maxY: 50 } } } };
    const rect = rotateDocument(document, undefined, { degrees: 90, pivot: { x: 0, y: 0 } }).event.printArea!.rect!;
    expect(rect).toEqual({ minX: -50, minY: 0, maxX: 0, maxY: 100 });
  });
});

describe("exporterna med vriden karta", () => {
  it(".ppen har originalkartans mm och vridningen i eget element; O-Tid läser tillbaka samma dokument", () => {
    const document = marymoor();
    const turned = rotateDocument(document, undefined, rotation);
    const xml = writePpen(turned);
    expect(xml).toContain("otid:map-rotation");
    const asPurplePen = readPpen(writePpen(document)).document;
    const original = readPpen(xml.replace(/<otid:map-rotation[^>]*\/>/, "")).document;
    numbers(original).forEach((value, index) => expect(value).toBeCloseTo(numbers(asPurplePen)[index]!, 3));
    const again = readPpen(xml).document;
    expect(again.event.mapRotation).toEqual(rotation);
    numbers(again).forEach((value, index) => expect(value).toBeCloseTo(numbers(turned)[index]!, 3));
    expect(toOriginalMap(document)).toBe(document);
  });

  it("IOF XML: MapPosition i den vridna kartans mm, Position samma som före vridningen", () => {
    const document = marymoor();
    const turned = rotateDocument(document, undefined, rotation);
    const position = (georef: MapGeoreference) => (at: { x: number; y: number }) => mapPointToWgs84(georef, at);
    const plain = writeIofCourseData(document, { position: position(georeference), createTime: new Date(0) });
    const rotated = writeIofCourseData(turned, { position: position(rotateGeoreference(georeference, rotation)), createTime: new Date(0) });
    const positions = (xml: string) => [...xml.matchAll(/<Position lng="([^"]+)" lat="([^"]+)"/g)].map(match => [Number(match[1]), Number(match[2])]);
    const mapPositions = (xml: string) => [...xml.matchAll(/<MapPosition x="([^"]+)" y="([^"]+)"/g)].map(match => match[1]);
    expect(positions(plain).length).toBeGreaterThan(5);
    positions(rotated).forEach(([lng, lat], index) => {
      expect(lng).toBeCloseTo(positions(plain)[index]![0]!, 6);
      expect(lat).toBeCloseTo(positions(plain)[index]![1]!, 6);
    });
    expect(mapPositions(rotated)).not.toEqual(mapPositions(plain));
  });
});
