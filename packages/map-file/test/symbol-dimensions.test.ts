import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  convertMapToOcd, convertMapToOmap, newMapFile, newOcdFile, readMapFile, symbolDimensions, withSymbolDimensions, type AreaSymbol, type LineSymbol, type MapSymbol, type ParsedMap, type PointSymbol
} from "../src";
import { shiftedRows } from "../src/symbol-dimensions";

const fixture = (name: string) => readMapFile(new Uint8Array(readFileSync(join(import.meta.dirname, "../../../fixtures/maps", name))), name);
const byCode = (map: ParsedMap, code: string): MapSymbol => {
  const symbol = [...map.symbols.values()].find(item => item.code.text === code || item.code.text === `${code}.0` || item.code.text === code.replace(/\.0$/, ""));
  if (!symbol) throw new Error(`ingen symbol ${code}`);
  return symbol;
};
const KUNGSHATT = { easting: 663_000, northing: 6_577_000 };

/** Varje symbol utom de uppräknade är samma objekt som förut; objekten, färgerna och resten av kartan är samma referens. */
function expectOnlyChanged(before: ParsedMap, after: ParsedMap, changedIds: readonly string[]) {
  expect(after).not.toBe(before);
  expect(after.objects).toBe(before.objects);
  expect(after.colors).toBe(before.colors);
  expect(after.bounds).toBe(before.bounds);
  expect(after.georeference).toBe(before.georeference);
  expect([...after.symbols.keys()]).toEqual([...before.symbols.keys()]);
  for (const [id, symbol] of before.symbols) {
    if (changedIds.includes(id)) expect(after.symbols.get(id)).not.toBe(symbol);
    else expect(after.symbols.get(id)).toBe(symbol);
  }
}

describe("withSymbolDimensions (tryckläget steg 2)", () => {
  for (const name of ["kartfil.ocd", "kartfil.omap"]) {
    it(`${name}: sankmarkens raster får nya mått och inget annat ändras`, () => {
      const map = fixture(name);
      const marsh = byCode(map, "308.0") as AreaSymbol;
      expect(symbolDimensions(map.symbols, marsh)).toMatchObject({ kind: "AREA", hatchWidth: 0.1, hatchSpacing: 0.3, hatchAngles: [0], editable: ["hatchWidth", "hatchSpacing"] });
      const before = JSON.stringify([...map.symbols.entries()]);
      const { map: printed, report } = withSymbolDimensions(map, [{ code: "308.0", name: "Sankmark", hatchWidth: 0.08, hatchSpacing: 0.33 }]);
      expect(report).toEqual({ unknown: [], renamed: [], ignored: [] });
      const after = printed.symbols.get(marsh.id) as AreaSymbol;
      expect(after.hatches).toEqual([{ ...marsh.hatches[0]!, width: 0.08, spacing: 0.33 }]);
      expect({ ...after, hatches: marsh.hatches }).toEqual(marsh);
      expectOnlyChanged(map, printed, [marsh.id]);
      // Kartan som lästes är orörd.
      expect(JSON.stringify([...map.symbols.entries()])).toBe(before);
    });

    it(`${name}: linjebredd, okänt nummer, annat namn och fält som inte gäller`, () => {
      const map = fixture(name);
      const contour = byCode(map, "101.0") as LineSymbol;
      expect(symbolDimensions(map.symbols, contour)).toMatchObject({ kind: "LINE", lineWidth: 0.14, editable: ["lineWidth"] });
      const { map: printed, report } = withSymbolDimensions(map, [
        { code: "101", name: "Kurva", lineWidth: 0.18, hatchWidth: 0.1 },
        { code: "999.9", lineWidth: 1 },
        { code: "206.0", lineWidth: 0.5 },
        { code: "505.0", lineWidth: -1 }
      ]);
      expect((printed.symbols.get(contour.id) as LineSymbol).strokes[0]!.width).toBe(0.18);
      expect(report.unknown).toEqual(["999.9"]);
      expect(report.renamed).toEqual([{ code: "101", expected: "Kurva", actual: "Höjdkurva" }]);
      expect(report.ignored.map(item => `${item.code} ${item.field}`)).toEqual(["101 hatchWidth", "206.0 lineWidth", "505.0 lineWidth"]);
      expectOnlyChanged(map, printed, [contour.id]);
    });
  }

  it("utan ändringar är kartan samma objekt", () => {
    const map = fixture("kartfil.omap");
    expect(withSymbolDimensions(map, undefined).map).toBe(map);
    expect(withSymbolDimensions(map, []).map).toBe(map);
    expect(withSymbolDimensions(map, [{ code: "404.0", lineWidth: 1 }]).map).toBe(map);
  });

  it("avståndet måste vara större än linjebredden", () => {
    const map = fixture("kartfil.ocd");
    const { map: printed, report } = withSymbolDimensions(map, [{ code: "308.0", hatchWidth: 0.4 }]);
    expect(printed).toBe(map);
    expect(report.ignored).toEqual([{ code: "308.0", field: "hatchWidth", reason: "avståndet måste vara större än linjebredden" }]);
  });

  it("ny ISOM-karta (Mapper): otydlig sankmark får nytt mönster och elementen behåller storleken", () => {
    const map = readMapFile(newMapFile({ symbolSet: "ISOM2017-2", scale: 15000, refPoint: KUNGSHATT }), "ny.omap");
    const indistinct = byCode(map, "310") as AreaSymbol;
    const now = symbolDimensions(map.symbols, indistinct);
    expect(now.editable).toEqual(["structureWidth", "structureHeight", "structureLineWidth"]);
    expect(now.structureLineWidth).toBeCloseTo(0.12);
    const thin = withSymbolDimensions(map, [{ code: "310", structureLineWidth: 0.08, structureHeight: 0.33 }]).map;
    expect(symbolDimensions(thin.symbols, thin.symbols.get(indistinct.id)!)).toMatchObject({ structureLineWidth: 0.08, structureHeight: 0.33, structureWidth: now.structureWidth });
    const { map: printed } = withSymbolDimensions(map, [{ code: "310", structureWidth: now.structureWidth! * 2, structureHeight: now.structureHeight! * 2 }]);
    const after = printed.symbols.get(indistinct.id) as AreaSymbol;
    expect(after.pattern!.dx).toBeCloseTo(indistinct.pattern!.dx * 2);
    expect(after.pattern!.dy).toBeCloseTo(indistinct.pattern!.dy * 2);
    expect(after.pattern!.elements.map(element => element.kind === "line" ? element.width : 0))
      .toEqual(indistinct.pattern!.elements.map(element => element.kind === "line" ? element.width : 0));
    expectOnlyChanged(map, printed, [indistinct.id]);
  });

  it("OCAD: förskjutna rader räknas i OCAD:s strukturhöjd och den förskjutna raden följer med", () => {
    const map = fixture("kartfil.ocd");
    const dot = { kind: "dot" as const, color: 2, center: { x: 0, y: 0 }, diameter: 0.2 };
    const area: AreaSymbol = { id: "310000", code: { text: "310.0", main: 310, sub: 0 }, name: "Otydlig sankmark", hidden: false, kind: "AREA", hatches: [],
      pattern: { elements: [dot, { ...dot, center: { x: 0.8, y: -0.4 } }], dx: 1.6, dy: 0.8, angle: 0, shifted: true } };
    const withArea: ParsedMap = { ...map, symbols: new Map([...map.symbols, [area.id, area]]) };
    expect(symbolDimensions(withArea.symbols, area)).toMatchObject({ structureWidth: 1.6, structureHeight: 0.4, structureShifted: true });
    const after = withSymbolDimensions(withArea, [{ code: "310.0", structureWidth: 2, structureHeight: 0.33 }]).map.symbols.get(area.id) as AreaSymbol;
    expect(after.pattern).toMatchObject({ dx: 2, dy: 0.66, shifted: true });
    const shiftedDot = after.pattern!.elements[1]!;
    expect(shiftedDot.kind === "dot" && shiftedDot.center.x).toBeCloseTo(1);
    expect(shiftedDot.kind === "dot" && shiftedDot.center.y).toBeCloseTo(-0.33);
    expect(shiftedDot.kind === "dot" && shiftedDot.diameter).toBe(0.2);
  });

  it("förskjutna rader betyder samma sak i OCAD- och Mapper-filen (Mapper: två mönster med dubbla radavståndet)", () => {
    const ocdBytes = newOcdFile({ symbolSet: "ISOM2017-2", scale: 15000, refPoint: KUNGSHATT });
    const maps = [
      readMapFile(ocdBytes, "ny.ocd"),
      readMapFile(newMapFile({ symbolSet: "ISOM2017-2", scale: 15000, refPoint: KUNGSHATT }), "ny.omap"),
      readMapFile(convertMapToOmap(readMapFile(ocdBytes, "ny.ocd")).bytes, "omvandlad.omap")
    ];
    for (const map of maps) {
      const indistinct = byCode(map, "310") as AreaSymbol;
      expect(shiftedRows(indistinct.pattern!)).toBe(true);
      // OCAD:s «Height» = radavståndet 0,42 mm, också i Mapper-filen där «Line spacing» är 0,84.
      expect(symbolDimensions(map.symbols, indistinct)).toMatchObject({ structureWidth: 1.6, structureHeight: 0.42, structureShifted: true });
      // Samma profilrad (t.ex. sparad på OCAD-kartan) ger samma ritade mönster i alla tre.
      const after = withSymbolDimensions(map, [{ code: indistinct.code.text, structureHeight: 0.33 }]).map.symbols.get(indistinct.id) as AreaSymbol;
      expect(after.pattern!.dy).toBeCloseTo(0.66, 9);
      const rows = after.pattern!.elements.map(element => element.kind === "line" ? element.path[0]!.y : NaN);
      expect(Math.abs(rows[1]! - rows[0]!)).toBeCloseTo(0.33, 9);
    }
    // Ett vanligt mönster utan förskjutning känns inte igen som förskjutet.
    const dot = { kind: "dot" as const, color: 2, center: { x: 0, y: 0 }, diameter: 0.2 };
    expect(shiftedRows({ elements: [dot, { ...dot, center: { x: 0.4, y: 0 } }], dx: 1.6, dy: 0.8, angle: 0 })).toBe(false);
    expect(shiftedRows({ elements: [dot, { ...dot, diameter: 0.3, center: { x: 0.8, y: -0.4 } }], dx: 1.6, dy: 0.8, angle: 0 })).toBe(false);
  });

  it("kantlinje: OCAD-ytan följer sin linjesymbol, Mappers kombinerade symbol ändras i sin linjedel", () => {
    const omap = readMapFile(newMapFile({ symbolSet: "ISOM2017-2", scale: 15000, refPoint: KUNGSHATT }), "ny.omap");
    const ocd = readMapFile(convertMapToOcd(omap).bytes, "ny.ocd");
    for (const map of [omap, ocd]) {
      const uncrossable = byCode(map, "307");
      const now = symbolDimensions(map.symbols, uncrossable);
      expect(now.kind).toBe("AREA");
      expect(now.borderWidth).toBeCloseTo(0.14);
      const { map: printed, report } = withSymbolDimensions(map, [{ code: uncrossable.code.text, borderWidth: 0.2, hatchWidth: 0.1 }]);
      expect(report.ignored).toEqual([]);
      const changed = symbolDimensions(printed.symbols, printed.symbols.get(uncrossable.id)!);
      expect(changed.borderWidth).toBeCloseTo(0.2);
      expect(changed.hatchWidth).toBeCloseTo(0.1);
      expect(printed.objects).toBe(map.objects);
    }
    // OCAD: ändras kantlinjens egen linjesymbol följer ytan med, som i OCAD.
    const area = byCode(ocd, "307") as AreaSymbol;
    const line = ocd.symbols.get(area.borderSymbol!)!;
    const printed = withSymbolDimensions(ocd, [{ code: line.code.text, lineWidth: 0.25 }]).map;
    expect(symbolDimensions(printed.symbols, printed.symbols.get(area.id)!).borderWidth).toBeCloseTo(0.25);
  });
});

describe("withSymbolDimensions, steg 2b: element, streck, dubbellinje och symboler längs linjen", () => {
  const code = (text: string) => { const [main = "0", sub = "0"] = text.split("."); return { text, main: Number(main), sub: Number(sub) }; };
  const line = (x: number) => ({ kind: "line" as const, color: 16, width: 0.1, path: [{ type: "M" as const, x: -x, y: 0 }, { type: "L" as const, x, y: 0 }] });
  const marshPoint: PointSymbol = { id: "308001", code: code("308.1"), name: "Sankmark (minimimått)", hidden: false, kind: "POINT", extent: 0.34,
    elements: [line(0.3), { ...line(0.2), path: [{ type: "M", x: -0.2, y: 0.3 }, { type: "L", x: 0.2, y: 0.3 }] }, { kind: "area", color: 16, rings: [] }] };
  const narrowMarsh: LineSymbol = { id: "309000", code: code("309.0"), name: "Smal sankmark, surdrag", hidden: false, kind: "LINE", extent: 0.12, strokes: [],
    repeated: { elements: [{ kind: "dot", color: 14, center: { x: 0, y: 0 }, diameter: 0.25 }], spacing: 0.45, endLength: 0, minimum: 1, count: 1, groupSpacing: 0 } };
  const road: LineSymbol = { id: "502002", code: code("502.2"), name: "Bred väg", hidden: false, kind: "LINE", extent: 0.29, strokes: [
    { color: 19, width: 0.44 }, { color: 8, width: 0.3 }, { color: 10, width: 0.14, offset: 0.22 }, { color: 10, width: 0.14, offset: -0.22 }] };
  const smallWall: LineSymbol = { id: "106000", code: code("106.0"), name: "Liten jordvall", hidden: false, kind: "LINE", extent: 0.22, mainStroke: 0,
    strokes: [{ color: 15, width: 0.18, dash: [1.65, 0.35], dashSpec: { mainLength: 2, mainGap: 0, endLength: 0.6, secondaryGap: 0.35 } }],
    repeated: { elements: [{ kind: "dot", color: 15, center: { x: 0, y: 0 }, diameter: 0.45 }], spacing: 2, endLength: 0.775, minimum: 1, count: 1, groupSpacing: 0 } };
  const withSymbols = (map: ParsedMap) => ({ ...map, symbols: new Map([...map.symbols, ...[marshPoint, narrowMarsh, road, smallWall].map(item => [item.id, item] as const)]) });

  it("punktsymbolen: elementen listas och får egen linjebredd; förstora gäller hela symbolen", () => {
    const map = withSymbols(fixture("kartfil.ocd"));
    expect(symbolDimensions(map.symbols, marshPoint)).toMatchObject({ kind: "POINT", scale: 100, editable: ["scale"],
      elements: [{ kind: "line", color: 16, lineWidth: 0.1, editable: ["lineWidth"] }, { kind: "line", lineWidth: 0.1 }, { kind: "area", editable: [] }] });
    const { map: printed, report } = withSymbolDimensions(map, [{ code: "308.1", name: "Sankmark (minimimått)",
      elements: [{ index: 0, lineWidth: 0.08 }, { index: 1, lineWidth: 0.08 }, { index: 2, lineWidth: 0.1 }, { index: 7, diameter: 1 }] }]);
    expect(report.ignored.map(item => item.reason)).toEqual(["element 3 har ingen linjebredd", "element 8 finns inte i symbolen"]);
    const after = printed.symbols.get(marshPoint.id) as PointSymbol;
    expect(after.elements.map(element => element.kind === "line" ? element.width : null)).toEqual([0.08, 0.08, null]);
    expectOnlyChanged(map, printed, [marshPoint.id]);
    const larger = withSymbolDimensions(map, [{ code: "308.1", scale: 150, elements: [{ index: 1, lineWidth: 0.12 }] }]).map.symbols.get(marshPoint.id) as PointSymbol;
    const [first, second] = larger.elements;
    expect(first?.kind === "line" && first.width).toBeCloseTo(0.15);
    expect(first?.kind === "line" && first.path[1]?.x).toBeCloseTo(0.45);
    expect(second?.kind === "line" && second.width).toBe(0.12);
    expect(larger.extent).toBeCloseTo(0.51);
  });

  it("symboler längs linjen (surdrag): avståndet och punktens diameter", () => {
    const map = withSymbols(fixture("kartfil.ocd"));
    expect(symbolDimensions(map.symbols, narrowMarsh)).toMatchObject({ kind: "LINE", symbolSpacing: 0.45, editable: ["symbolSpacing"],
      elements: [{ kind: "dot", color: 14, diameter: 0.25, editable: ["diameter"] }] });
    const { map: printed, report } = withSymbolDimensions(map, [{ code: "309", name: "Smal sankmark, surdrag", symbolSpacing: 0.5, elements: [{ index: 0, diameter: 0.3 }], lineWidth: 0.2 }]);
    expect(report.ignored).toEqual([{ code: "309", field: "lineWidth", reason: "linjen har ingen huvudlinje" }]);
    const after = printed.symbols.get(narrowMarsh.id) as LineSymbol;
    expect(after.repeated).toMatchObject({ spacing: 0.5, endLength: 0, count: 1 });
    expect(after.repeated!.elements[0]).toMatchObject({ kind: "dot", diameter: 0.3 });
    expect(after.extent).toBeCloseTo(0.145);
    expectOnlyChanged(map, printed, [narrowMarsh.id]);
  });

  it("dubbellinjen: bredden mellan kantlinjerna, kantlinjerna och fyllningen; ramen ändras inte", () => {
    const map = withSymbols(fixture("kartfil.ocd"));
    expect(symbolDimensions(map.symbols, road)).toMatchObject({ doubleWidth: 0.3, doubleLeftWidth: 0.14, doubleRightWidth: 0.14, framingWidth: 0.44,
      editable: ["doubleWidth", "doubleLeftWidth", "doubleRightWidth", "framingWidth"] });
    const after = withSymbolDimensions(map, [{ code: "502.2", doubleWidth: 0.4, doubleLeftWidth: 0.1 }]).map.symbols.get(road.id) as LineSymbol;
    expect(after.strokes).toEqual([{ color: 19, width: 0.44 }, { color: 8, width: 0.4 }, { color: 10, width: 0.1, offset: 0.25 }, { color: 10, width: 0.14, offset: -0.27 }]);
    expect(after.extent).toBeCloseTo(0.34);
    const framed = withSymbolDimensions(map, [{ code: "502.2", framingWidth: 0.5 }]).map.symbols.get(road.id) as LineSymbol;
    expect(framed.strokes[0]).toEqual({ color: 19, width: 0.5 });
  });

  it("streckningen: grupperade streck, och symbolerna längs linjen följer streckningen", () => {
    const map = withSymbols(fixture("kartfil.ocd"));
    expect(symbolDimensions(map.symbols, smallWall)).toMatchObject({ dashLength: 2, dashGap: 0, dashEndLength: 0.6, dashSecondaryGap: 0.35, symbolFollowsDash: true,
      editable: ["lineWidth", "dashLength", "dashGap", "dashEndLength", "dashSecondaryGap"] });
    const { map: printed, report } = withSymbolDimensions(map, [{ code: "106.0", dashLength: 3, dashSecondaryGap: 0.4, symbolSpacing: 1 }]);
    expect(report.ignored).toEqual([{ code: "106.0", field: "symbolSpacing", reason: "avståndet följer streckningen" }]);
    const after = printed.symbols.get(smallWall.id) as LineSymbol;
    expect(after.strokes[0]).toMatchObject({ dash: [2.6, 0.4], dashSpec: { mainLength: 3, mainGap: 0, endLength: 0.6, secondaryGap: 0.4 } });
    expect(after.repeated).toMatchObject({ spacing: 3, endLength: 0.775 });
    expect(withSymbolDimensions(map, [{ code: "106.0", dashSecondaryGap: 3 }]).report.ignored[0]?.reason).toBe("mellanrummet i gruppen måste vara kortare än strecket");
    const plain = byCode(map, "505.0") as LineSymbol;
    const path = withSymbolDimensions(map, [{ code: "505.0", dashLength: 3, dashGap: 0.5 }]).map.symbols.get(plain.id) as LineSymbol;
    expect(path.strokes[path.mainStroke!]).toMatchObject({ dash: [3, 0.5], dashSpec: { mainLength: 3, mainGap: 0.5 } });
  });
});
