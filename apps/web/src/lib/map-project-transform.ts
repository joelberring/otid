import { rotateMapObject, type MapObject, type Point } from "@o-tid/map-file";
import { objectBox, type Box } from "@o-tid/map-revision";

/** Ägaren 2026-11-10: flera markerade objekt flyttas och vrids tillsammans (som i Illustrator). */

/** Rutan runt objekten (kartans mm), eller inget för en tom lista. */
export function boundsOf(objects: readonly MapObject[]): Box | undefined {
  if (objects.length === 0) return undefined;
  const boxes = objects.map(objectBox);
  return { minX: Math.min(...boxes.map(box => box.minX)), minY: Math.min(...boxes.map(box => box.minY)),
    maxX: Math.max(...boxes.map(box => box.maxX)), maxY: Math.max(...boxes.map(box => box.maxY)) };
}

export const centerOf = (box: Box): Point => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });

/** Vinkeln från mitten till punkten, i grader moturs (kartans y pekar uppåt). */
export const angleFrom = (center: Point, point: Point): number => Math.atan2(point.y - center.y, point.x - center.x) * 180 / Math.PI;

/** Objektet vridet `degrees` grader moturs runt `center` (punktsymbolens, textens och ytmönstrets vinkel följer med). */
export const rotateObject = (object: MapObject, center: Point, degrees: number): MapObject => rotateMapObject(object, center, degrees);
