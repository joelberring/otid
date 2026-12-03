import { flattenPath, mapPointToProjected, type MapSymbol, type ParsedMap, type Point } from "@o-tid/map-file";
import { mapNorm } from "./map-norm";
import { VectorParseError, type SourceData, type SourceFeature } from "./vector-parse";

/**
 * Ägaren 2026-12-03 («kartorna kring Älvsjö, Långbro och Fruängen ska slås ihop … målet är ny kartnorm»): en annan
 * orienteringskarta (OCAD eller Mapper) som underlag. Objekten blir underlagets objekt i kartfilens koordinatsystem, ett lager
 * per symbol med numret och namnet («526.1 Byggnad (fyllning)»), så att importens val per lager, profiler, inpassning,
 * klippning mot en etapp och sprintstädning gäller som för en DXF. Symbolerna översätts till kartans egna med
 * `symbol-crosswalk.ts`. Ren funktion utan I/O.
 *
 * - Text, dolda symboler och objekt utan symbol tas inte med (räknas i `skipped`).
 * - Kurvor plattas till linjer (0,25 mm i källkartan); ringarnas första är ytterkanten, resten hål.
 * - En punkts vridning följer med som en punkt den pekar mot, i samma riktning som importen läser den (`toward`), så att
 *   avlånga kullar, lutningsstreck och trappor behåller sin riktning också när kartorna har olika missvisning.
 */
export function mapFileSource(map: ParsedMap, fileName = ""): SourceData {
  const georef = map.georeference;
  if (!georef || georef.crs.kind !== "EPSG") {
    throw new VectorParseError("Kartfilen saknar georeferens i ett känt koordinatsystem. Georeferera den i OCAD eller Mapper först.");
  }
  const project = (point: Point): [number, number] => { const { easting, northing } = mapPointToProjected(georef, point); return [easting, northing]; };
  const layerOf = (symbol: MapSymbol) => `${symbol.code.text} ${symbol.name}`.trim();
  const features: SourceFeature[] = [];
  let skipped = 0;
  for (const object of map.objects) {
    const symbol = map.symbols.get(object.symbol);
    if (!symbol || symbol.hidden || object.kind === "text" || symbol.kind === "TEXT") { skipped += 1; continue; }
    const layer = layerOf(symbol);
    if (object.kind === "point") {
      const radians = object.angle * Math.PI / 180;
      const toward = { x: object.at.x + Math.sin(radians), y: object.at.y - Math.cos(radians) };
      features.push({ layer, geometry: { kind: "point", at: project(object.at), toward: project(toward) } });
    } else if (object.kind === "line") {
      for (const line of flattenPath(object.path)) {
        if (line.length < 2) { skipped += 1; continue; }
        const first = line[0]!, last = line[line.length - 1]!;
        const closed = line.length > 3 && first.x === last.x && first.y === last.y;
        features.push({ layer, geometry: { kind: "line", points: (closed ? line.slice(0, -1) : line).map(project), closed } });
      }
    } else {
      const rings = object.rings.map(ring => flattenPath(ring)[0] ?? []).map(ring => {
        const first = ring[0], last = ring[ring.length - 1];
        return (first && last && ring.length > 1 && first.x === last.x && first.y === last.y ? ring.slice(0, -1) : ring).map(project);
      }).filter(ring => ring.length >= 3);
      if (!rings.length) { skipped += 1; continue; }
      features.push({ layer, geometry: { kind: "area", rings } });
    }
  }
  const symbols = [...map.symbols.values()].map(symbol => ({ code: symbol.code.text, kind: symbol.kind, name: symbol.name }));
  return { features, crs: georef.crs.code, skipped,
    sourceMap: { norm: mapNorm({ scale: map.scale, symbols }), scale: map.scale, symbols: map.symbols.size, objects: map.objects.length, year: yearOf(fileName) } };
}

/** Året i ett filnamn: fyra siffror 19xx/20xx, annars sex eller åtta siffror som börjar med ett datum (210117, 20231105). */
export function yearOf(fileName: string): number | undefined {
  const now = new Date().getFullYear();
  const four = [...fileName.matchAll(/(?<!\d)(19[6-9]\d|20\d\d)(?!\d)/g)].map(match => Number(match[1])).filter(year => year <= now);
  if (four.length) return Math.max(...four);
  const eight = /(?<!\d)(20\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/.exec(fileName);
  if (eight && Number(eight[1]) <= now) return Number(eight[1]);
  const six = /(?<!\d)(\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/.exec(fileName);
  if (six) { const year = 2000 + Number(six[1]); if (year <= now) return year; }
  return undefined;
}
