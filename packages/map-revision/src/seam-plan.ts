import polygonClipping, { type Polygon } from "polygon-clipping";
import type { MapObject, Path, PathCommand, Point } from "@o-tid/map-file";
import { reversePath } from "./generalize-topology";
import { insidePolygon } from "./polygon-clip";
import { samplePath } from "./vector-fit";

/**
 * «Foga skarvarna» (ägaren 2026-12-03, sammanslagning av kartor: «kartorna kring Älvsjö, Långbro och Fruängen ska slås
 * ihop»). Varje källkarta läses in i sin etapp och klipps vid etappens gräns; här fogas det som möts över gränsen mellan två
 * etapper. Ren funktion i kartans mm, utan I/O.
 *
 * - **Gränserna** är de sträckor av etappernas kanter som ligger mot en annan etapp (inom toleransen). Kartans ytterkant är
 *   ingen skarv.
 * - **Linjer** med samma symbol vars ändar ligger vid en gräns, i var sin etapp och inom toleransen från varandra, fogas till
 *   en linje (närmaste par först, med en rak sträcka emellan när ändarna inte möts). Riktningskänsliga linjer (branter och
 *   stödmurar, `directional`) fogas bara huvud mot svans, så att taggarna pekar åt samma håll.
 * - **Ytor** med samma symbol som når en gräns från var sin etapp slås ihop till en yta när de möts; ytornas hörn inom
 *   toleransen från gränsen läggs först på gränsen, så att ett litet glapp mellan kartorna stängs.
 * - **Punkter** med samma symbol från var sin etapp inom toleransen från varandra vid en gräns tas en gång.
 * - Det som når en gräns men inte fick någon partner listas (`open`), så att det kan granskas.
 *
 * Ytor inom samma etapp slås aldrig ihop: kartritarens egna delningar (och normens delning av stora ytor) står kvar.
 */
export interface SeamObject { readonly key: string; readonly object: MapObject }
export type Ring = readonly Point[];
export interface SeamChange { readonly keep: string; readonly remove: readonly string[]; readonly object: MapObject }
export interface SeamPlan {
  readonly lines: readonly SeamChange[];
  readonly areas: readonly SeamChange[];
  /** Punkter som låg dubbelt vid en gräns: nycklarna som tas bort. */
  readonly points: readonly string[];
  /** Ändar och ytor vid en gräns som inte fick någon partner (platsen i mm). */
  readonly open: readonly Point[];
  /** Gränsernas sträckor mellan etapper (för att visa dem). */
  readonly borders: readonly (readonly [Point, Point])[];
}
export interface SeamOptions {
  /** Hur långt ifrån varandra (mm på kartan) delarna får ligga och ändå fogas. */
  readonly toleranceMm: number;
  /** Symboler vars riktning betyder något (branter, stödmurar): fogas bara huvud mot svans. */
  readonly directional?: ((symbol: string) => boolean) | undefined;
}

type Segment = readonly [Point, Point];
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function toSegment(p: Point, [a, b]: Segment): { d: number; at: Point } {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  const at = { x: a.x + t * dx, y: a.y + t * dy };
  return { d: dist(p, at), at };
}

/** Etappernas kantsträckor som ligger mot en annan etapp (kantens mittpunkt inom toleransen från den andras kant). */
export function seamBorders(stages: readonly (readonly Ring[])[], toleranceMm: number): Segment[] {
  const edges = stages.map(polygon => polygon.flatMap(ring => ring.map((point, index): Segment => [point, ring[(index + 1) % ring.length]!])));
  const out: Segment[] = [];
  edges.forEach((own, index) => {
    for (const edge of own) {
      // Kanten delas i bitar om några mm, så att bara den del som ligger mot grannen räknas.
      const length = dist(edge[0], edge[1]), pieces = Math.max(1, Math.ceil(length / Math.max(toleranceMm * 4, 1)));
      for (let k = 0; k < pieces; k += 1) {
        const a = { x: edge[0].x + (edge[1].x - edge[0].x) * k / pieces, y: edge[0].y + (edge[1].y - edge[0].y) * k / pieces };
        const b = { x: edge[0].x + (edge[1].x - edge[0].x) * (k + 1) / pieces, y: edge[0].y + (edge[1].y - edge[0].y) * (k + 1) / pieces };
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (edges.some((other, j) => j !== index && other.some(segment => toSegment(mid, segment).d <= toleranceMm))) out.push([a, b]);
      }
    }
  });
  return out;
}

/** Närmaste gräns för punkten, om den ligger inom toleransen. */
function nearBorder(p: Point, borders: readonly Segment[], toleranceMm: number): { d: number; at: Point } | undefined {
  let best: { d: number; at: Point } | undefined;
  for (const segment of borders) {
    const hit = toSegment(p, segment);
    if (hit.d <= toleranceMm && (!best || hit.d < best.d)) best = hit;
  }
  return best;
}

/** Etappen (index) som punkten ligger i, annars -1. */
const stageOf = (p: Point, stages: readonly (readonly Ring[])[]) => stages.findIndex(polygon => insidePolygon(polygon, p));

const endOf = (path: Path, which: "start" | "end"): Point => { const command = path[which === "start" ? 0 : path.length - 1]!; return { x: command.x, y: command.y }; };
const simple = (path: Path) => path.length >= 2 && path[0]!.type === "M" && path.slice(1).every(command => command.type !== "M");
/** En punkt en bit in på linjen från änden (för att se vilken etapp linjen ligger i, inte gränsen den slutar vid). */
function inward(path: Path, which: "start" | "end", toleranceMm: number): Point {
  const points = samplePath(which === "start" ? path : reversePath(path), Math.max(toleranceMm / 2, 0.05));
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    walked += dist(points[i - 1]!, points[i]!);
    if (walked >= toleranceMm * 2) return points[i]!;
  }
  return points[Math.floor(points.length / 2)] ?? endOf(path, which);
}

export function seamPlan(objects: readonly SeamObject[], stages: readonly (readonly Ring[])[], options: SeamOptions): SeamPlan {
  const tol = options.toleranceMm, borders = seamBorders(stages, tol);
  if (!borders.length || stages.length < 2) return { lines: [], areas: [], points: [], open: [], borders };
  const open: Point[] = [];

  // Linjerna: ändarna vid en gräns, paras närmast först.
  type Chain = { keys: string[]; path: PathCommand[]; head: string; tail: string; symbol: string; base: MapObject };
  const chains = new Map<string, Chain>(), endStage = new Map<string, number>(), freeEnds: { id: string; key: string; which: "start" | "end"; at: Point; symbol: string }[] = [];
  for (const { key, object } of objects) {
    if (object.kind !== "line" || !simple(object.path)) continue;
    for (const which of ["start", "end"] as const) {
      const at = endOf(object.path, which);
      if (!nearBorder(at, borders, tol)) continue;
      const id = `${key}:${which}`;
      freeEnds.push({ id, key, which, at, symbol: object.symbol });
      endStage.set(id, stageOf(inward(object.path, which, tol), stages));
      if (!chains.has(key)) chains.set(key, { keys: [key], path: [...object.path], head: `${key}:start`, tail: `${key}:end`, symbol: object.symbol, base: object });
    }
  }
  const pairs: { a: typeof freeEnds[number]; b: typeof freeEnds[number]; gap: number }[] = [];
  for (let i = 0; i < freeEnds.length; i += 1) for (let j = i + 1; j < freeEnds.length; j += 1) {
    const a = freeEnds[i]!, b = freeEnds[j]!;
    if (a.key === b.key || a.symbol !== b.symbol) continue;
    const sa = endStage.get(a.id)!, sb = endStage.get(b.id)!;
    if (sa === sb || sa < 0 || sb < 0) continue;
    const gap = dist(a.at, b.at);
    if (gap <= tol) pairs.push({ a, b, gap });
  }
  pairs.sort((x, y) => x.gap - y.gap);
  const owner = new Map<string, string>([...chains.keys()].map(key => [key, key]));
  const find = (key: string): string => { let k = key; while (owner.get(k) !== k) k = owner.get(k)!; return k; };
  const used = new Set<string>();
  for (const { a, b } of pairs) {
    if (used.has(a.id) || used.has(b.id)) continue;
    const ca = chains.get(find(a.key))!, cb = chains.get(find(b.key))!;
    if (ca === cb) continue;
    const directional = options.directional?.(ca.symbol) ?? false;
    // ca slutar i a, cb börjar i b (vänds om det behövs och får).
    let left = ca, right = cb, leftEnd = a.id, rightEnd = b.id;
    if (directional && !(left.tail === leftEnd && right.head === rightEnd)) {
      if (cb.tail === b.id && ca.head === a.id) { left = cb; right = ca; leftEnd = b.id; rightEnd = a.id; } else continue;
    }
    const leftPath = left.tail === leftEnd ? left.path : reversePath(left.path);
    const leftHead = left.tail === leftEnd ? left.head : left.tail;
    const rightPath = right.head === rightEnd ? right.path : reversePath(right.path);
    const rightTail = right.head === rightEnd ? right.tail : right.head;
    const last = leftPath[leftPath.length - 1]!, first = rightPath[0]!;
    const bridge: PathCommand[] = dist(last, first) < 1e-6 ? [] : [{ type: "L", x: first.x, y: first.y }];
    const joined: Chain = { keys: [...left.keys, ...right.keys], path: [...leftPath, ...bridge, ...rightPath.slice(1)], head: leftHead, tail: rightTail, symbol: left.symbol, base: left.base };
    const keep = left.keys[0]!;
    chains.set(keep, joined); chains.delete(right.keys[0]!);
    for (const key of joined.keys) owner.set(key, keep);
    used.add(a.id); used.add(b.id);
  }
  const lines: SeamChange[] = [...chains.values()].filter(chain => chain.keys.length > 1)
    .map(chain => ({ keep: chain.keys[0]!, remove: chain.keys.slice(1), object: { ...chain.base, path: chain.path } as MapObject }));
  for (const end of freeEnds) if (!used.has(end.id)) open.push(end.at);

  // Ytorna: de som når en gräns, per symbol; hörnen nära gränsen läggs på den.
  type Piece = { key: string; object: Extract<MapObject, { kind: "area" }>; polygon: Polygon; stage: number; at: Point };
  const pieces = new Map<string, Piece[]>();
  for (const { key, object } of objects) {
    if (object.kind !== "area") continue;
    const rings = object.rings.map(ring => samplePath(ring, 0.5));
    const touching = rings[0]?.find(point => nearBorder(point, borders, tol));
    if (!rings[0] || !touching) continue;
    const snapped = rings.map(ring => ring.map(point => nearBorder(point, borders, tol)?.at ?? point));
    const polygon = snapped.map(ring => { const closed = ring.map(p => [p.x, p.y] as [number, number]); if (closed.length) closed.push([...closed[0]!]); return closed; })
      .filter(ring => ring.length >= 4);
    if (!polygon.length) continue;
    const inner = rings[0].find(point => !nearBorder(point, borders, tol * 2)) ?? rings[0][0]!;
    const list = pieces.get(object.symbol) ?? [];
    list.push({ key, object, polygon, stage: stageOf(inner, stages), at: touching });
    pieces.set(object.symbol, list);
  }
  const areas: SeamChange[] = [];
  for (const list of pieces.values()) {
    const left = [...list];
    while (left.length) {
      const first = left.shift()!;
      let current: Polygon = first.polygon;
      const group = [first], stagesIn = new Set([first.stage]);
      let grown = true;
      while (grown) {
        grown = false;
        for (const candidate of [...left]) {
          if (stagesIn.has(candidate.stage) || candidate.stage < 0) continue;
          let merged;
          try { merged = polygonClipping.union(current, candidate.polygon); } catch { continue; }
          if (merged.length !== 1) continue;
          current = merged[0]!; group.push(candidate); stagesIn.add(candidate.stage); left.splice(left.indexOf(candidate), 1); grown = true;
        }
      }
      if (group.length < 2) { open.push(first.at); continue; }
      const rings: PathCommand[][] = current.map(ring => ring.slice(0, -1).map(([x, y], i) => ({ type: i === 0 ? "M" as const : "L" as const, x, y })))
        .map(ring => [...ring, { type: "L" as const, x: ring[0]!.x, y: ring[0]!.y }]);
      areas.push({ keep: first.key, remove: group.slice(1).map(piece => piece.key), object: { ...first.object, rings } });
    }
  }

  // Punkterna: samma symbol från var sin etapp, nära varandra vid en gräns.
  const points: string[] = [];
  const near = objects.flatMap(({ key, object }) => object.kind === "point" && nearBorder(object.at, borders, tol)
    ? [{ key, symbol: object.symbol, at: object.at, stage: stageOf(object.at, stages) }] : []);
  const gone = new Set<string>();
  for (let i = 0; i < near.length; i += 1) for (let j = i + 1; j < near.length; j += 1) {
    const a = near[i]!, b = near[j]!;
    if (gone.has(a.key) || gone.has(b.key) || a.symbol !== b.symbol || a.stage === b.stage) continue;
    if (dist(a.at, b.at) <= tol) { gone.add(b.key); points.push(b.key); }
  }
  return { lines, areas, points, open, borders };
}
