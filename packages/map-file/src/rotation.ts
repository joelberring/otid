/**
 * ADR-0223 del 3 (ägaren 2026-11-30): «Räta upp kartan». Kartan vrids när den läses, aldrig i filen: alla koordinater och
 * kurvornas styrpunkter vrids runt en punkt, riktade punktsymboler följer terrängen, och texter och ytmönster behåller sin
 * vinkel på papperet (så att ortnamn står vågrätt och sankmarkens streck blir vinkelräta mot de nu lodräta nordlinjerna).
 * Georeferensen följer med, så att kartans mm → koordinat stämmer också för den vridna kartan. Ren räkning utan I/O.
 */
import { boundsOf } from "./geometry";
import type { MapGeoreference, MapObject, ParsedMap, PathCommand, Point } from "./model";

/** Vridningen: grader moturs (kartans y uppåt) runt `pivot` i kartans mm. */
export interface MapRotation {
  readonly degrees: number;
  readonly pivot: Point;
}

/** Högsta tillåtna vridning (grader) åt vardera hållet. */
export const MAP_ROTATION_MAX_DEGREES = 20;

const normalize = (value: number) => (((value % 360) + 360) % 360);

function turner(center: Point, degrees: number): (x: number, y: number) => Point {
  const radians = degrees * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians);
  return (x, y) => ({ x: center.x + (x - center.x) * cos - (y - center.y) * sin, y: center.y + (x - center.x) * sin + (y - center.y) * cos });
}

/** Punkten i den vridna kartan. */
export function rotatePoint(point: Point, rotation: MapRotation): Point {
  return turner(rotation.pivot, rotation.degrees)(point.x, point.y);
}

/** Punkten i den vridna kartan tillbaka i originalkartans mm. */
export function unrotatePoint(point: Point, rotation: MapRotation): Point {
  return turner(rotation.pivot, -rotation.degrees)(point.x, point.y);
}

/**
 * Hur objektens egna vinklar följer med. `FOLLOW` (kartritningens vrid, ägaren 2026-11-10): punktsymbolens, textens och
 * ytmönstrets vinkel följer med. `PAPER` (uppräkningen): bara punktsymboler som redan har en vinkel (riktade objekt) vrids;
 * texter och ytmönster behåller vinkeln på papperet.
 */
export type ObjectAngles = "FOLLOW" | "PAPER";

/** Objektet vridet `degrees` grader moturs runt `center`: alla punkter och kurvornas styrpunkter flyttas. */
export function rotateMapObject(object: MapObject, center: Point, degrees: number, angles: ObjectAngles = "FOLLOW"): MapObject {
  const turn = turner(center, degrees);
  const angle = (value: number) => normalize(value + degrees);
  const command = (item: PathCommand): PathCommand => {
    const to = turn(item.x, item.y);
    if (item.type !== "C") return { ...item, ...to };
    const first = turn(item.x1, item.y1), second = turn(item.x2, item.y2);
    return { ...item, ...to, x1: first.x, y1: first.y, x2: second.x, y2: second.y };
  };
  const follow = angles === "FOLLOW";
  if (object.kind === "point") return { ...object, at: turn(object.at.x, object.at.y), angle: follow || object.angle !== 0 ? angle(object.angle) : object.angle };
  if (object.kind === "text") return { ...object, at: turn(object.at.x, object.at.y), angle: follow ? angle(object.angle) : object.angle };
  if (object.kind === "line") return { ...object, path: object.path.map(command) };
  return { ...object, angle: follow ? angle(object.angle) : object.angle, rings: object.rings.map(ring => ring.map(command)) };
}

/**
 * Georeferensen för den vridna kartan: E = E0 + s·R(−g)·(p − ref) med p = R(−θ)·(p′ − ref′) ger samma meter när
 * referenspunkten i kartan vrids med och grivationen ökar med vridningen.
 */
export function rotateGeoreference(georef: MapGeoreference, rotation: MapRotation): MapGeoreference {
  return { ...georef, mapRefPoint: rotatePoint(georef.mapRefPoint, rotation), grivationDegrees: georef.grivationDegrees + rotation.degrees };
}

/** Kartan vriden (ingen vridning = samma objekt). Bounds räknas om. */
export function rotateParsedMap(map: ParsedMap, rotation: MapRotation | undefined): ParsedMap {
  if (!rotation || rotation.degrees === 0) return map;
  const objects = map.objects.map(object => rotateMapObject(object, rotation.pivot, rotation.degrees, "PAPER"));
  return { ...map, objects, bounds: boundsOf(objects), georeference: map.georeference ? rotateGeoreference(map.georeference, rotation) : null };
}

/** Samma vridning (vinkeln på en tiondels grad, vridpunkten på en tusendels mm). */
export function sameMapRotation(a: MapRotation | undefined, b: MapRotation | undefined): boolean {
  if (!a || !b) return (a?.degrees ?? 0) === (b?.degrees ?? 0);
  return Math.abs(a.degrees - b.degrees) < 1e-9 && Math.abs(a.pivot.x - b.pivot.x) < 1e-6 && Math.abs(a.pivot.y - b.pivot.y) < 1e-6;
}

/** Nyckel för cachar som är per kartfil: tom utan vridning, annars vinkel och vridpunkt. */
export function mapRotationKey(rotation: MapRotation | undefined): string {
  if (!rotation || rotation.degrees === 0) return "";
  return `@${rotation.degrees}:${rotation.pivot.x}:${rotation.pivot.y}`;
}

/**
 * Nordlinjernas lutning i kartan, grader medurs från kartans uppåt (positiv = linjerna lutar åt höger upptill): den
 * längdviktade medianen av alla raka delsträckor i linjer med symbol 601 (magnetiska nordlinjer, ISOM och ISSprOM). Att räta
 * upp kartan är att vrida den lika många grader moturs. Undefined om kartan inte har några nordlinjer.
 */
export function northLineTilt(map: Pick<ParsedMap, "objects" | "symbols">): { readonly degrees: number; readonly lines: number } | undefined {
  const segments: { angle: number; length: number }[] = [];
  let lines = 0;
  for (const object of map.objects) {
    if (object.kind !== "line" || map.symbols.get(object.symbol)?.code.main !== 601) continue;
    let counted = false;
    for (let index = 1; index < object.path.length; index += 1) {
      const from = object.path[index - 1]!, to = object.path[index]!;
      if (to.type === "M") continue;
      const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
      // Delar kortare än en halv mm (och pilspetsar som går tvärs) räknas inte.
      if (length < 0.5) continue;
      let angle = Math.atan2(dx, dy) * 180 / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      if (Math.abs(angle) > 45) continue;
      segments.push({ angle, length });
      counted = true;
    }
    if (counted) lines += 1;
  }
  if (segments.length === 0) return undefined;
  segments.sort((a, b) => a.angle - b.angle);
  const half = segments.reduce((sum, segment) => sum + segment.length, 0) / 2;
  let sum = 0;
  for (const segment of segments) {
    sum += segment.length;
    if (sum >= half) return { degrees: Math.round(segment.angle * 100) / 100, lines };
  }
  return { degrees: Math.round(segments[segments.length - 1]!.angle * 100) / 100, lines };
}
