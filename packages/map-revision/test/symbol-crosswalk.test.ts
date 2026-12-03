import { describe, expect, it } from "vitest";
import { newMapFile, readMapFile, type MapSymbol, type ParsedMap } from "@o-tid/map-file";
import { crosswalkCode, crosswalkGaps, crosswalkMapping, crosswalkSymbol, importLayers, mapFileSource, symbolObjectKind, yearOf, type ImportLayer } from "../src";

const target = readMapFile(newMapFile({ symbolSet: "ISSPROM2019-2", scale: 4000, refPoint: { easting: 670000, northing: 6575000 }, declinationDegrees: 0 }), "t.omap");
const targets = [...target.symbols.values()].map(symbol => ({ id: symbol.id, code: symbol.code.text, kind: symbolObjectKind(target, symbol), name: symbol.name }));
const codeOf = (id: string | null | undefined) => id ? targets.find(row => row.id === id)?.code : id;
const layer = (name: string, shape: Partial<Pick<ImportLayer, "points" | "lines" | "closedLines" | "areas">>): ImportLayer =>
  ({ name, count: 1, points: 0, lines: 0, closedLines: 0, areas: 0, ...shape });

describe("symbolöversättning till ISSprOM 2019-2 (ägaren 2026-12-03)", () => {
  it("den äldre sprintnormen (Östbergahöjden 2021): samma nummer kan vara olika saker, formen avgör", () => {
    const cases: [string, Partial<ImportLayer>, string | null | undefined][] = [
      ["112 Punkthöjd", { points: 10 }, "109"], ["113 Avlång punkthöjd", { points: 3 }, "110"], ["115 Liten naturlig grop", { points: 1 }, "111"],
      ["116 Liten grävd grop", { points: 1 }, "112"], ["104 Lutningsstreck", { points: 26 }, "101.1"],
      ["203.1 Passerbar brant / skrent", { lines: 51 }, "202"], ["201.1 Opasserbar brant", { lines: 2 }, "201"],
      ["421 Opasserbar vegetation", { areas: 6 }, "411"], ["421.1 Opasserbar vegetation", { lines: 52 }, "411.1"],
      ["526.1 Byggnad (fyllning)", { areas: 74 }, "521"], ["526.2 Skärmtak el. överbyggnad", { areas: 34 }, "522"],
      ["527.1 Förbjudet område", { areas: 155 }, "520"], ["529 Belagd yta (stadsmiljö)", { areas: 102 }, "501"],
      ["529.1 Konturlinje och trappa", { lines: 300, closedLines: 49 }, "501.1"], ["529.2 Trappa", { lines: 21 }, "532"],
      ["522 Passerbart staket el. ledstång", { lines: 51 }, "516"], ["524 Opasserbart staket", { lines: 22 }, "518"],
      ["519.1 Passerbar mur", { lines: 3 }, "513.1"], ["521.1 Opasserbar mur", { lines: 25 }, "515"],
      ["418 Enskilt stort träd", { points: 32 }, "417"], ["419 Buske eller litet träd", { points: 81 }, "418"],
      ["212.1 Berg i dagen (grå)", { areas: 7 }, "214"], ["304.1 Opasserbar vattenyta", { areas: 1 }, "301"],
      ["506.1 Icke belagd stig i stadsmiljö", { lines: 2 }, "505"], ["507 Liten obelagd stig", { lines: 10 }, "506"],
      ["414 Exakt begränsningslinje", { lines: 126 }, "415"], ["540 Speciellt föremål", { points: 8 }, "531"],
      // Kanter som får sin kant på annat sätt, och sådant som aldrig är kartbild.
      ["526.4 Byggnad (konturlinje)", { lines: 101 }, null], ["601.1 Meridian (blå)", { lines: 7 }, null], ["714 Temporära konstruktioner", { areas: 1 }, null],
      ["1.1 Loggröd", { areas: 6 }, null], ["850.3 Rektangel/Ram", { lines: 2 }, null],
      // Utan motsvarighet i samma form: inget förslag, kartritaren väljer.
      ["210 Stenig mark (0,20)", { points: 15 }, undefined], ["529.4 Belagd stig i skogsmiljö", { lines: 1 }, undefined]
    ];
    for (const [name, shape, want] of cases) expect([name, codeOf(crosswalkSymbol(layer(name, shape), targets, "ISSOM"))]).toEqual([name, want]);
  });

  it("OCAD:s ISSprOM-uppsättning (Bandhagen–Hagsätra 2022): undernumren efter form och namn", () => {
    const cases: [string, Partial<ImportLayer>, string | null | undefined][] = [
      ["501.1 Paved area, upper (light traffic), (area", { areas: 663 }, "501"], ["501.2 Paved area, lower (light traffic)", { areas: 1711 }, "501"],
      ["501.100 Step or edge of paved area", { lines: 4987 }, "501.1"], ["501.300 Paved area with scattered trees, light traffic", { areas: 25 }, "501.3"],
      ["509.100 Railway", { lines: 32 }, "509.1"], ["512.200 Undergång eller tunnel", { lines: 62 }, "512.2"], ["513.101 Passable wall, not dotted", { lines: 57 }, "513.1"],
      ["513.200 Passable retained wall", { lines: 34 }, "513.2"], ["520.1 Area that shall not be entered (area)", { areas: 449 }, "520"],
      ["521 Building", { areas: 1254 }, "521"], ["521.2 Building (outline)", { lines: 7 }, null], ["522.100 Pillar", { points: 3 }, "522.1"],
      ["532.1 Stairway, 2.8 m", { lines: 9 }, "532"], ["201.1 Impassable cliff without tags", { lines: 306 }, "201"], ["201.2 Cliff tag", { lines: 32 }, null],
      ["302.4 Crossable body of water (border line)", { lines: 2 }, "302.1"], ["411.1  Uncrossable vegetation, hedge", { lines: 246 }, "411.1"],
      ["109 Small knoll", { points: 151 }, "109"], ["101.1 Slope line for contour", { points: 483 }, "101.1"], ["601.1 Magnetic north line blue", { lines: 66 }, null],
      ["501.10 Paved footpath 1.4 m", { lines: 29 }, undefined]
    ];
    for (const [name, shape, want] of cases) expect([name, codeOf(crosswalkSymbol(layer(name, shape), targets, "ISSPROM"))]).toEqual([name, want]);
  });

  it("med höjden ur lasern följer kurvor, hjälpkurvor och lutningsstreck inte med, men punkthöjder och branter gör", () => {
    const layers = [layer("101 Höjdkurva", { lines: 83 }), layer("103 Hjälpkurva", { lines: 53 }), layer("104 Lutningsstreck", { points: 26 }),
      layer("112 Punkthöjd", { points: 10 }), layer("203.1 Passerbar brant / skrent", { lines: 51 })];
    const kept = [...crosswalkMapping(layers, targets, "ISSOM", { heightFromLaser: true }).keys()];
    expect(kept).toEqual(["112 Punkthöjd", "203.1 Passerbar brant / skrent"]);
    expect([...crosswalkMapping(layers, targets, "ISSOM").keys()]).toHaveLength(5);
    expect(crosswalkGaps([...layers, layer("210 Stenig mark (0,20)", { points: 3 })], targets, "ISSOM", { heightFromLaser: true }))
      .toEqual({ never: ["101 Höjdkurva", "103 Hjälpkurva", "104 Lutningsstreck"], unknown: ["210 Stenig mark (0,20)"] });
  });

  it("en skogskarta och ett lager utan nummer", () => {
    expect(crosswalkCode({ code: "406", name: "Skog", kind: "area" }, "ISOM")).toBe("406");
    expect(crosswalkSymbol(layer("Byggnader", { areas: 3 }), targets, "ISSOM")).toBeUndefined();
  });

  it("året ur filnamnet", () => {
    expect(yearOf("Östbergahöjden210117_OCAD12_georef.ocd.omap")).toBe(2021);
    expect(yearOf("Herrängen-LångbroPark_20231105 (1).ocd")).toBe(2023);
    expect(yearOf("Bandhagen Hagsatra 4000 2022 ISSprOM19-2 ocad 18_20230412.ocd")).toBe(2022);
    expect(yearOf("Lida.ocd")).toBeUndefined();
  });
});

describe("en kartfil som underlag (ägaren 2026-12-03)", () => {
  const sym = (id: string, text: string, kind: MapSymbol["kind"], name: string) => ({ id, code: { text, main: Number(text.split(".")[0]), sub: Number(text.split(".")[1] ?? 0) },
    name, kind, hidden: false }) as unknown as MapSymbol;
  const map = {
    ...target, scale: 5000,
    georeference: { ...target.georeference!, scale: 5000, grivationDegrees: 0, mapRefPoint: { x: 0, y: 0 }, refPoint: { easting: 670000, northing: 6575000 } },
    symbols: new Map([["a", sym("a", "526.1", "AREA", "Byggnad (fyllning)")], ["p", sym("p", "113", "POINT", "Avlång punkthöjd")],
      ["l", sym("l", "529.1", "LINE", "Konturlinje och trappa")], ["t", sym("t", "800", "TEXT", "Text")]]),
    objects: [
      { kind: "area", symbol: "a", angle: 0, rings: [[{ type: "M", x: 0, y: 0 }, { type: "L", x: 2, y: 0 }, { type: "L", x: 2, y: 2 }, { type: "L", x: 0, y: 2 }, { type: "L", x: 0, y: 0 }]] },
      { kind: "point", symbol: "p", at: { x: 1, y: 1 }, angle: 90 },
      { kind: "line", symbol: "l", path: [{ type: "M", x: 0, y: 0 }, { type: "C", x1: 1, y1: 1, x2: 2, y2: 1, x: 3, y: 0 }] },
      { kind: "text", symbol: "t", at: { x: 0, y: 0 }, angle: 0, text: "Östberga" }
    ]
  } as unknown as ParsedMap;

  it("ett lager per symbol i kartans koordinatsystem, normen och året; text tas inte med", () => {
    const data = mapFileSource(map, "Östbergahöjden210117.omap");
    expect(data.crs).toBe(3006);
    expect(data.skipped).toBe(1);
    expect(data.sourceMap).toMatchObject({ norm: "ISSOM", scale: 5000, year: 2021 });
    expect(importLayers(data).map(row => row.name)).toEqual(["526.1 Byggnad (fyllning)", "113 Avlång punkthöjd", "529.1 Konturlinje och trappa"]);
    const area = data.features[0]!.geometry;
    // 2 mm i 1:5 000 = 10 m; den upprepade sista punkten tas bort.
    expect(area.kind === "area" && area.rings[0]).toEqual([[670000, 6575000], [670010, 6575000], [670010, 6575010], [670000, 6575010]]);
    const point = data.features[1]!.geometry;
    // Vinkeln 90°: symbolens streck pekar i +x (öster), en mm bort.
    expect(point.kind === "point" && point.toward).toEqual([670010, 6575005]);
    const line = data.features[2]!.geometry;
    expect(line.kind === "line" && line.points.length).toBeGreaterThan(4);
  });

  it("utan georeferens går den inte att läsa in", () => {
    expect(() => mapFileSource({ ...map, georeference: null } as ParsedMap)).toThrow(/georeferens/);
  });
});
