import {
  GAP, type AreaSymbol, type HatchStyle, type LineSymbol, type MapColor, type MapObject, type MapSymbol, type ParsedMap, type Path,
  type Point, type PointElement, type StrokeStyle, type TextSymbol
} from "../model";
import { lineDecorations, type Placement } from "./along";
import { dashPolylines } from "./dash";
import { closeRing, flattenPath, offsetPolyline, pathsBox, withoutGaps, type Polyline } from "./geometry";
import { clamp01, rgbFromCmyk } from "../color";
import { spatialIndexOf } from "./spatial-index";

/**
 * Steg 59 (ADR-0179 beslut 2): kartan ritad för skärmen (inte för tryck) på en canvas i webbläsaren. Bara typerna för
 * canvas används; ingen DOM. Ritningen görs i filens färgordning: färgen med högst `rank` först och `rank` 0 sist, och
 * för varje färg alla delar av alla objekt som använder den (som OCAD och Mapper gör).
 *
 * Koordinater: kartans mm med y uppåt. `origin` är kartans punkt (mm) i bildens övre vänstra hörn, så att
 * pixel = ((x − origin.x)·pxPerMm, (origin.y − y)·pxPerMm).
 *
 * Vinklar i modellen är grader moturs (som hatch-vinkeln); objektens vinkel vrider punktsymboler, text och ytmönster.
 */
/** Canvasen i webbläsaren (CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D) eller PDF:ens motsvarighet. */
export type MapCanvasContext = MapDrawingContext;

/**
 * Steg 65: det som `drawMap` använder av en 2D-canvas. Canvasen i webbläsaren uppfyller det, och PDF:en
 * (`@o-tid/print-pdf`) har en egen med samma betydelse som skriver PDF-vägar, så att kartans geometri finns på ett ställe.
 */
export interface MapDrawingContext {
  readonly canvas: { readonly width: number; readonly height: number };
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  setLineDash(segments: number[]): void;
  stroke(): void;
  fill(fillRule?: CanvasFillRule): void;
  clip(fillRule?: CanvasFillRule): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  /** Textens kontur (K8b V6, OCAD `FrMode = 2`). */
  strokeText?(text: string, x: number, y: number): void;
}

export interface DrawMapOptions {
  readonly pxPerMm: number;
  readonly origin: Point;
  /**
   * Steg 64: färgerna för utskriften utan att kartfilen ändras (utskriftsprofilen), per färgens id: dold, ny CMYK och
   * ljusare (andel 0–1 mot vitt). Saknas = kartfilens färger.
   */
  readonly colorAdjust?: Readonly<Record<number, ColorAdjust>> | undefined;
  /** Steg 65: anropas före varje färgs delar med färgen (efter justeringen), så att PDF:en kan välja dekorfärg och övertryck. */
  readonly beforeColor?: ((color: MapColor) => void) | undefined;
  /** Högst så många mönsterpunkter per yta innan mönstret blir en tonad yta (förval `MAX_PATTERN_INSTANCES`). */
  readonly maxPatternInstances?: number | undefined;
  /** Fyll bilden med vitt först (förval ja). */
  readonly background?: boolean | undefined;
  /**
   * BL-profilerna: rita bara dessa färger (id), i kartans ordning. Banan kan då läggas mitt i färgordningen: färgerna under
   * banan först, banan, sedan färgerna över (utan bakgrund). Saknas = alla färger.
   */
  readonly onlyColors?: ReadonlySet<number> | undefined;
  /** Färger (id) som hoppas över helt (t.ex. dolda i profilen), utan planering, klipp eller mönsternotiser. */
  readonly excludeColors?: ReadonlySet<number> | undefined;
  /** Träningsläget (ADR-0192): rita bara inom klippningen (kartans mm). Saknas = hela bilden. */
  readonly clip?: MapClip | undefined;
  /** Träningsläget: objekt med dessa symboler (id) ritas inte. */
  readonly hiddenSymbols?: ReadonlySet<string> | undefined;
  /**
   * Kartprojektets skisslager (ägaren 2026-11-15): symboler som är dolda i filen (Mappers «dölj symbol») men ändå ska ritas.
   * `hiddenSymbols` går före.
   */
  readonly showHiddenSymbols?: ReadonlySet<string> | undefined;
  /**
   * Träningsläget (tonad karta): andel av färgen (0–1). Skärmen ritar färgen genomskinlig över papperet; PDF:en får färgen
   * utan tonen i `beforeColor` och skriver samma dekorfärg med lägre andel.
   */
  readonly tint?: number | undefined;
  /**
   * ADR-0218: rita bara objekten som når in i bilden (rumsligt index, byggt en gång per karta). Ger samma bild som utan;
   * förval nej, så att utskriften (PDF) ritar som förut.
   */
  readonly cull?: boolean | undefined;
}

/**
 * Klippning i kartans mm (ADR-0192 beslut 9). En yta är ringar som fylls jämn–udda (ytor med hål, utan överlapp): rita bara
 * inom varje yta i `within` och utanför varje yta i `without`.
 */
export interface MapClip {
  readonly within?: readonly (readonly (readonly Point[])[])[] | undefined;
  readonly without?: readonly (readonly (readonly Point[])[])[] | undefined;
}

export interface ColorAdjust {
  readonly hidden?: boolean | undefined;
  readonly cmyk?: MapColor["cmyk"] | undefined;
  readonly lighten?: number | undefined;
  /** Papperets justering (andelar per kanal, läggs på sist och klipps till 0–1; tryckläget steg 2b). */
  readonly paper?: MapColor["cmyk"] | undefined;
}

export interface DrawMapReport {
  /** Delar som ritats (en del = en färg i ett objekt). */
  readonly parts: number;
  /** Förenklingar i skärmbilden, på svenska för arrangören. */
  readonly simplifications: readonly string[];
}

/**
 * Färgen som den ska ritas med justeringen (dold = helt genomskinlig). `lighten` −1…1: positivt mot vitt (färgens tryck
 * minskar), negativt mörkare (trycket ökar, högst 100 %).
 */
export function adjustedColor(color: MapColor, adjust: ColorAdjust | undefined): MapColor {
  if (!adjust) return color;
  if (adjust.hidden) return { ...color, opacity: 0 };
  const source = adjust.cmyk ?? color.cmyk;
  const amount = Math.max(-1, Math.min(1, Number.isFinite(adjust.lighten) ? adjust.lighten! : 0));
  // Ljusare (> 0) ger mindre färg, mörkare (< 0) mer.
  const ink = (value: number) => clamp01(value * (1 - amount));
  const paper = adjust.paper;
  // Vitt (0 % i alla kanaler, t.ex. kartans vita täckfärger) förblir vitt: papperet lägger aldrig färg där inget trycks.
  const white = ink(source.c) <= 0 && ink(source.m) <= 0 && ink(source.y) <= 0 && ink(source.k) <= 0;
  const onPaper = paper !== undefined && !white && (paper.c !== 0 || paper.m !== 0 || paper.y !== 0 || paper.k !== 0);
  const cmyk = onPaper
    ? { c: clamp01(ink(source.c) + paper.c), m: clamp01(ink(source.m) + paper.m), y: clamp01(ink(source.y) + paper.y), k: clamp01(ink(source.k) + paper.k) }
    : { c: ink(source.c), m: ink(source.m), y: ink(source.y), k: ink(source.k) };
  if (!adjust.cmyk && amount === 0 && !onPaper) return color;
  // Ljusare utan ny CMYK: skärmens färg blandas mot vitt; annars räknas den ur CMYK.
  const rgb = adjust.cmyk || amount < 0 || onPaper ? rgbFromCmyk(cmyk)
    : { r: color.rgb.r + (1 - color.rgb.r) * amount, g: color.rgb.g + (1 - color.rgb.g) * amount, b: color.rgb.b + (1 - color.rgb.b) * amount };
  return { ...color, cmyk, rgb };
}

/** Högst så många mönsterpunkter per yta; fler ritas som tonad yta (skärmen blir ändå en jämn ton). */
export const MAX_PATTERN_INSTANCES = 20_000;
/** Högst så många punktsymboler av ett slag per linje. */
const MAX_REPEATS = 20_000;
const DEGREES = Math.PI / 180;

type Drawer = (ctx: MapCanvasContext) => void;

class Simplifications {
  private readonly patterns = new Set<string>();
  private readonly other = new Set<string>();
  pattern(code: string) { this.patterns.add(code); }
  add(text: string) { this.other.add(text); }
  list(): string[] {
    const codes = [...this.patterns].sort((a, b) => a.localeCompare(b, "sv-SE", { numeric: true }));
    const out = codes.length === 0 ? [] : [codes.length === 1 ? `Mönstret för ${codes[0]} ritas som tonad yta`
      : `Mönstren för ${codes.slice(0, 8).join(", ")}${codes.length > 8 ? " m.fl." : ""} ritas som tonade ytor`];
    return [...out, ...[...this.other].sort((a, b) => a.localeCompare(b, "sv-SE"))];
  }
}

function css(color: MapColor, alpha = 1): string {
  const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  const opacity = Math.min(1, Math.max(0, color.opacity * alpha));
  return `rgba(${channel(color.rgb.r)}, ${channel(color.rgb.g)}, ${channel(color.rgb.b)}, ${Math.round(opacity * 1000) / 1000})`;
}

function trace(ctx: MapCanvasContext, path: Path) {
  for (const command of path) {
    if (command.type === "M") ctx.moveTo(command.x, command.y);
    else if (command.type === "L") ctx.lineTo(command.x, command.y);
    else ctx.bezierCurveTo(command.x1, command.y1, command.x2, command.y2, command.x, command.y);
  }
}

function tracePolylines(ctx: MapCanvasContext, lines: readonly Polyline[]) {
  for (const line of lines) line.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
}

function strokeStyle(ctx: MapCanvasContext, stroke: StrokeStyle, color: MapColor) {
  ctx.strokeStyle = css(color);
  ctx.lineWidth = stroke.width;
  ctx.lineCap = stroke.cap ?? "butt";
  ctx.lineJoin = stroke.join ?? "miter";
  ctx.setLineDash(stroke.dash && stroke.dash.length > 0 && stroke.dash.every(value => value >= 0) && stroke.dash.some(value => value > 0)
    ? [...stroke.dash] : []);
}

/** En del av en punktsymbol, i symbolens egna mm (mittpunkten i origo, y uppåt). */
function drawElement(ctx: MapCanvasContext, element: PointElement, color: MapColor) {
  ctx.beginPath();
  if (element.kind === "circle") {
    // `diameter` är mittlinjens diameter (innerDiameter + lineWidth i både OCAD och Mapper).
    ctx.arc(element.center.x, element.center.y, element.diameter / 2, 0, Math.PI * 2);
    ctx.strokeStyle = css(color); ctx.lineWidth = element.lineWidth; ctx.setLineDash([]);
    ctx.stroke();
  } else if (element.kind === "dot") {
    ctx.arc(element.center.x, element.center.y, element.diameter / 2, 0, Math.PI * 2);
    ctx.fillStyle = css(color);
    ctx.fill();
  } else if (element.kind === "line") {
    trace(ctx, element.path);
    ctx.strokeStyle = css(color); ctx.lineWidth = element.width; ctx.lineCap = element.cap ?? "butt"; ctx.lineJoin = element.join ?? "miter"; ctx.setLineDash([]);
    ctx.stroke();
  } else {
    for (const ring of element.rings) trace(ctx, ring);
    ctx.fillStyle = css(color);
    ctx.fill("evenodd");
  }
}

function placed(ctx: MapCanvasContext, at: Point, angleRadians: number, draw: () => void, stretch = 1) {
  ctx.save();
  ctx.translate(at.x, at.y);
  if (angleRadians !== 0) ctx.rotate(angleRadians);
  if (stretch !== 1) ctx.scale(1, stretch);
  draw();
  ctx.restore();
}

interface LinePlanInfo {
  readonly active: boolean;
  readonly strokes: readonly StrokeStyle[];
  readonly decorationSymbol: LineSymbol | undefined;
}

interface AreaPlanInfo {
  readonly active: boolean;
  readonly fill: number | undefined;
  readonly hatches: readonly HatchStyle[];
  readonly patternActive: boolean;
  readonly borderInfo: LinePlanInfo | undefined;
}

/** Samlar ritningen per färg. */
class Plan {
  readonly byColor = new Map<number, Drawer[]>();
  private readonly resolved = new Map<string, readonly MapSymbol[]>();
  private readonly elementGroups = new Map<readonly PointElement[], Map<number, PointElement[]>>();
  private readonly elementAccepts = new Map<readonly PointElement[], boolean>();
  private readonly lineCache = new Map<LineSymbol, LinePlanInfo>();
  private readonly areaCache = new Map<AreaSymbol, AreaPlanInfo>();
  private readonly symbolActiveCache = new Map<MapSymbol, boolean>();

  constructor(
    readonly colors: ReadonlyMap<number, MapColor>,
    readonly simplifications: Simplifications,
    readonly excludeColors?: ReadonlySet<number> | undefined,
    readonly onlyColors?: ReadonlySet<number> | undefined
  ) {}
  wants(colorId: number): boolean {
    if (this.excludeColors?.has(colorId)) return false;
    if (this.onlyColors && !this.onlyColors.has(colorId)) return false;
    const color = this.colors.get(colorId);
    return color !== undefined && color.opacity > 0;
  }
  /** Sann om färgen ska ritas eller saknas i färgtabellen (så att notisen om saknade färger bevaras). */
  accepts(colorId: number): boolean {
    if (this.excludeColors?.has(colorId)) return false;
    if (this.onlyColors && !this.onlyColors.has(colorId)) return false;
    const color = this.colors.get(colorId);
    return color === undefined || color.opacity > 0;
  }
  resolve(symbols: ParsedMap["symbols"], id: string, showHidden: boolean): readonly MapSymbol[] {
    let list = this.resolved.get(id);
    if (list === undefined) {
      list = resolveSymbols(symbols, id, 0, new Set(), showHidden);
      this.resolved.set(id, list);
    }
    return list;
  }
  elementsByColor(elements: readonly PointElement[]): Map<number, PointElement[]> {
    let groups = this.elementGroups.get(elements);
    if (groups === undefined) {
      groups = groupElementsByColor(elements);
      this.elementGroups.set(elements, groups);
    }
    return groups;
  }
  acceptsAnyElement(elements: readonly PointElement[]): boolean {
    let accepted = this.elementAccepts.get(elements);
    if (accepted === undefined) {
      accepted = false;
      for (const colorId of this.elementsByColor(elements).keys()) {
        if (this.accepts(colorId)) { accepted = true; break; }
      }
      this.elementAccepts.set(elements, accepted);
    }
    return accepted;
  }
  lineInfo(symbol: LineSymbol): LinePlanInfo {
    let info = this.lineCache.get(symbol);
    if (info !== undefined) return info;
    const strokes = symbol.strokes.filter(stroke => stroke.width > 0 && this.accepts(stroke.color));
    const repeated = symbol.repeated && symbol.repeated.spacing > 0 && this.acceptsAnyElement(symbol.repeated.elements) ? symbol.repeated : undefined;
    const between = symbol.between && symbol.between.spacing > 0 && this.acceptsAnyElement(symbol.between.elements) ? symbol.between : undefined;
    const corner = symbol.corner && this.acceptsAnyElement(symbol.corner.elements) ? symbol.corner : undefined;
    const start = symbol.start && this.acceptsAnyElement(symbol.start.elements) ? symbol.start : undefined;
    const end = symbol.end && this.acceptsAnyElement(symbol.end.elements) ? symbol.end : undefined;
    let decorationSymbol: LineSymbol | undefined;
    if (repeated || between || corner || start || end) {
      decorationSymbol = repeated === symbol.repeated && between === symbol.between && corner === symbol.corner && start === symbol.start && end === symbol.end
        ? symbol : { ...symbol, repeated, between, corner, start, end };
    }
    info = { active: strokes.length > 0 || decorationSymbol !== undefined, strokes, decorationSymbol };
    this.lineCache.set(symbol, info);
    return info;
  }
  areaInfo(symbol: AreaSymbol): AreaPlanInfo {
    let info = this.areaCache.get(symbol);
    if (info !== undefined) return info;
    const fill = symbol.fill !== undefined && this.accepts(symbol.fill) ? symbol.fill : undefined;
    const hatches = symbol.hatches.filter(hatch => hatch.spacing > 0 && hatch.width > 0 && this.accepts(hatch.color));
    const pattern = symbol.pattern;
    const patternActive = Boolean(pattern && pattern.elements.length > 0 && pattern.dx > 0 && pattern.dy > 0 && this.acceptsAnyElement(pattern.elements));
    let borderInfo: LinePlanInfo | undefined;
    if (symbol.border || symbol.borderDecorations) {
      const candidate = this.lineInfo({ ...symbol, kind: "LINE", strokes: symbol.border ?? [], ...symbol.borderDecorations });
      if (candidate.active) borderInfo = candidate;
    }
    info = { active: fill !== undefined || hatches.length > 0 || patternActive || borderInfo !== undefined, fill, hatches, patternActive, borderInfo };
    this.areaCache.set(symbol, info);
    return info;
  }
  symbolActive(symbol: MapSymbol): boolean {
    let active = this.symbolActiveCache.get(symbol);
    if (active !== undefined) return active;
    switch (symbol.kind) {
      case "POINT": active = this.acceptsAnyElement(symbol.elements); break;
      case "LINE": active = this.lineInfo(symbol).active; break;
      case "AREA": active = this.areaInfo(symbol).active; break;
      case "TEXT": active = this.accepts(symbol.color) || Boolean(symbol.framing && symbol.framing.width > 0 && this.accepts(symbol.framing.color)); break;
      case "COMBINED": active = false; break;
    }
    this.symbolActiveCache.set(symbol, active);
    return active;
  }
  add(colorId: number, drawer: (ctx: MapCanvasContext, color: MapColor) => void) {
    if (this.excludeColors?.has(colorId)) return;
    if (this.onlyColors && !this.onlyColors.has(colorId)) return;
    const color = this.colors.get(colorId);
    // En färg som inte finns i färgtabellen (t.ex. Mappers registerfärg för passmärken) ritas inte.
    if (!color) { this.simplifications.add("Delar i färger som saknas i färgtabellen (t.ex. passmärken) ritas inte"); return; }
    if (color.opacity <= 0) return;
    const list = this.byColor.get(colorId);
    const item: Drawer = ctx => drawer(ctx, color);
    if (list) list.push(item); else this.byColor.set(colorId, [item]);
  }
}

function groupElementsByColor(elements: readonly PointElement[]): Map<number, PointElement[]> {
  const out = new Map<number, PointElement[]>();
  for (const element of elements) {
    const list = out.get(element.color);
    if (list) list.push(element); else out.set(element.color, [element]);
  }
  return out;
}

function planPoint(plan: Plan, elements: readonly PointElement[], at: Point, angleDegrees: number) {
  for (const [colorId, parts] of plan.elementsByColor(elements)) {
    if (!plan.accepts(colorId)) continue;
    plan.add(colorId, (ctx, color) => placed(ctx, at, angleDegrees * DEGREES, () => { for (const part of parts) drawElement(ctx, part, color); }));
  }
}

/** Ett streck längs vägarna, utan luckorna för dess sida (vänster eller höger kantlinje, annars huvudlinjen). */
function planStroke(plan: Plan, stroke: StrokeStyle, input: readonly Path[]) {
  if (!(stroke.width > 0) || !plan.accepts(stroke.color)) return;
  const bit = stroke.offset && stroke.offset > 0 ? GAP.left : stroke.offset && stroke.offset < 0 ? GAP.right : GAP.main;
  const paths = input.map(path => withoutGaps(path, bit));
  if (stroke.dashSpec) {
    const dashed = dashPolylines(paths, stroke.dashSpec, stroke.offset);
    if (dashed.length === 0) return;
    plan.add(stroke.color, (ctx, color) => {
      ctx.beginPath();
      tracePolylines(ctx, dashed);
      strokeStyle(ctx, { ...stroke, dash: undefined }, color);
      ctx.stroke();
    });
    return;
  }
  plan.add(stroke.color, (ctx, color) => {
    ctx.beginPath();
    if (stroke.offset) tracePolylines(ctx, paths.flatMap(path => flattenPath(path).map(line => offsetPolyline(line, stroke.offset!))));
    else for (const path of paths) trace(ctx, path);
    strokeStyle(ctx, stroke, color);
    ctx.stroke();
  });
}

/** Linjens streck och dess punktsymboler (upprepade, i hörnen, i början och i slutet). */
function planLine(plan: Plan, info: LinePlanInfo, paths: readonly Path[]) {
  for (const stroke of info.strokes) planStroke(plan, stroke, paths);
  const symbol = info.decorationSymbol;
  if (!symbol) return;
  for (const { elements, places } of lineDecorations(symbol, paths, MAX_REPEATS)) {
    if (places.length >= MAX_REPEATS && elements.some(element => plan.wants(element.color))) {
      plan.simplifications.add(`Upprepade tecken längs ${symbol.code.text} ritas bara delvis`);
    }
    planPlacements(plan, elements, places);
  }
}

function planPlacements(plan: Plan, elements: readonly PointElement[], places: readonly Placement[]) {
  for (const [colorId, parts] of plan.elementsByColor(elements)) {
    if (!plan.accepts(colorId)) continue;
    plan.add(colorId, (ctx, color) => {
      for (const place of places) {
        placed(ctx, place.at, place.angle, () => { for (const part of parts) drawElement(ctx, part, color); }, place.stretch);
      }
    });
  }
}

function clipTo(ctx: MapCanvasContext, rings: readonly Path[]) {
  ctx.beginPath();
  for (const ring of rings) trace(ctx, ring);
  ctx.clip("evenodd");
}

function fillRings(ctx: MapCanvasContext, rings: readonly Path[], style: string) {
  ctx.beginPath();
  for (const ring of rings) trace(ctx, ring);
  ctx.fillStyle = style;
  ctx.fill("evenodd");
}

/**
 * Rutans hörn i ett nät som är vridet `angle` radianer runt kartans origo: minsta och största läge längs nätets två axlar.
 * Mönster och raster förankras i kartans origo (som OCAD och Mapper), inte i varje ytas mitt: två ytor bredvid varandra får
 * då samma ränder och samma prickar över gränsen (ägaren 2026-11-15: «kärren ligger dubbelt i raster»).
 */
function rotatedBox(box: { minX: number; minY: number; maxX: number; maxY: number }, angle: number) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, y] of [[box.minX, box.minY], [box.maxX, box.minY], [box.minX, box.maxY], [box.maxX, box.maxY]] as const) {
    const u = x * cos + y * sin, v = -x * sin + y * cos;
    minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
  }
  return { minU, maxU, minV, maxV };
}

/** Linjer med jämnt avstånd i hatch-vinkeln (plus objektets vinkel), förankrade i kartans origo och klippta till ytan. */
function drawHatch(ctx: MapCanvasContext, rings: readonly Path[], hatch: HatchStyle, angleDegrees: number, color: MapColor) {
  const box = pathsBox(rings);
  if (!box) return;
  const angle = (hatch.angle + angleDegrees) * DEGREES;
  const { minU, maxU, minV, maxV } = rotatedBox(box, angle);
  const first = Math.floor((minV - hatch.width) / hatch.spacing), last = Math.ceil((maxV + hatch.width) / hatch.spacing);
  ctx.save();
  clipTo(ctx, rings);
  ctx.rotate(angle);
  ctx.beginPath();
  for (let index = first; index <= last; index += 1) {
    ctx.moveTo(minU - hatch.width, index * hatch.spacing);
    ctx.lineTo(maxU + hatch.width, index * hatch.spacing);
  }
  ctx.strokeStyle = css(color); ctx.lineWidth = hatch.width; ctx.lineCap = "butt"; ctx.setLineDash([]);
  ctx.stroke();
  ctx.restore();
}

/** Andel av rutan som mönstrets delar täcker, för den tonade ytan när mönstret är för tätt att rita. */
function coverage(parts: readonly PointElement[], dx: number, dy: number): number {
  let area = 0;
  for (const part of parts) {
    if (part.kind === "dot") area += Math.PI * (part.diameter / 2) ** 2;
    else if (part.kind === "circle") area += Math.PI * part.diameter * part.lineWidth;
    else if (part.kind === "line") area += part.width * flattenPath(part.path).reduce((sum, line) =>
      sum + line.slice(1).reduce((length, point, index) => length + Math.hypot(point.x - line[index]!.x, point.y - line[index]!.y), 0), 0);
    else { const box = pathsBox(part.rings); if (box) area += (box.maxX - box.minX) * (box.maxY - box.minY) * 0.6; }
  }
  return Math.min(1, Math.max(0.1, area / (dx * dy)));
}

/** Deterministisk hash i [-1, 1] per rutcell och del, för OCAD:s oregelbundna ytmönster (`StructDraw = 3`). */
function cellJitter(i: number, j: number, salt: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(salt, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 0x7fffffff - 1;
}

function planArea(plan: Plan, symbol: AreaSymbol, info: AreaPlanInfo, rings: readonly Path[], angleDegrees: number, maxInstances: number) {
  if (rings.length === 0) return;
  if (info.fill !== undefined) plan.add(info.fill, (ctx, color) => fillRings(ctx, rings, css(color)));
  for (const hatch of info.hatches) {
    plan.add(hatch.color, (ctx, color) => drawHatch(ctx, rings, hatch, angleDegrees, color));
  }
  const pattern = symbol.pattern;
  if (info.patternActive && pattern) {
    const box = pathsBox(rings);
    if (box) {
      // Rutnätets egen vinkel (symbolen) plus objektets vinkel; nätet förankras i kartans origo (`rotatedBox`).
      const rotation = ((pattern.angle ?? 0) + angleDegrees) * DEGREES;
      const { minU, maxU, minV, maxV } = rotatedBox(box, rotation);
      const i0 = Math.floor(minU / pattern.dx) - 1, i1 = Math.ceil(maxU / pattern.dx) + 1;
      const j0 = Math.floor(minV / pattern.dy) - 1, j1 = Math.ceil(maxV / pattern.dy) + 1;
      const instances = (i1 - i0 + 1) * (j1 - j0 + 1);
      const groups = plan.elementsByColor(pattern.elements);
      if (instances > maxInstances) {
        if ([...groups.keys()].some(colorId => plan.wants(colorId))) plan.simplifications.pattern(symbol.code.text);
        for (const [colorId, parts] of groups) {
          if (!plan.accepts(colorId)) continue;
          const alpha = coverage(parts, pattern.dx, pattern.dy);
          plan.add(colorId, (ctx, color) => fillRings(ctx, rings, css(color, alpha)));
        }
      } else {
        const irregular = pattern.irregular;
        for (const [colorId, parts] of groups) {
          if (!plan.accepts(colorId)) continue;
          plan.add(colorId, (ctx, color) => {
            ctx.save();
            clipTo(ctx, rings);
            if (rotation !== 0) ctx.rotate(rotation);
            for (let i = i0; i <= i1; i += 1) for (let j = j0; j <= j1; j += 1) {
              if (irregular) {
                parts.forEach((part, partIndex) => {
                  const jx = cellJitter(i, j, partIndex * 2 + 1) * irregular.jitterX;
                  const jy = cellJitter(i, j, partIndex * 2 + 2) * irregular.jitterY;
                  placed(ctx, { x: i * pattern.dx + jx, y: j * pattern.dy + jy }, 0, () => drawElement(ctx, part, color));
                });
              } else {
                placed(ctx, { x: i * pattern.dx, y: j * pattern.dy }, 0, () => { for (const part of parts) drawElement(ctx, part, color); });
              }
            }
            ctx.restore();
          });
        }
      }
    }
  }
  if (info.borderInfo) {
    const closed = rings.map(closeRing);
    planLine(plan, info.borderInfo, closed);
  }
}

function planText(plan: Plan, symbol: TextSymbol, object: Extract<MapObject, { kind: "text" }>, options: DrawMapOptions) {
  if (!object.text.trim() || !(symbol.size > 0)) return;
  const lineStep = symbol.lineSpacing ?? 1.15;
  const draw = (ctx: MapCanvasContext, paint: (line: string, y: number) => void) => {
    // Texten ritas i bildens pixlar (y nedåt) så att typsnittet inte speglas och får sin storlek i px.
    const px = (object.at.x - options.origin.x) * options.pxPerMm, py = (options.origin.y - object.at.y) * options.pxPerMm;
    const size = symbol.size * options.pxPerMm;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, px, py);
    if (object.angle !== 0) ctx.rotate(-object.angle * DEGREES);
    ctx.font = `${symbol.italic ? "italic " : ""}${symbol.bold ? "bold " : ""}${Math.round(size * 1000) / 1000}px ${fontFamily(symbol.fontFamily)}`;
    ctx.textAlign = symbol.align ?? "left";
    ctx.textBaseline = symbol.baseline ?? "alphabetic";
    object.text.split(/\r?\n/).forEach((line, index) => paint(line, index * size * lineStep));
    ctx.restore();
  };
  // K8b V6: konturen (Mappers framing) under texten, i sin egen färg.
  const framing = symbol.framing;
  if (framing && framing.width > 0 && plan.accepts(framing.color)) {
    plan.add(framing.color, (ctx, color) => draw(ctx, (line, y) => {
      ctx.strokeStyle = css(color);
      ctx.lineWidth = framing.width * options.pxPerMm;
      ctx.lineJoin = "round";
      ctx.strokeText?.(line, 0, y);
    }));
  }
  if (plan.accepts(symbol.color)) {
    plan.add(symbol.color, (ctx, color) => draw(ctx, (line, y) => { ctx.fillStyle = css(color); ctx.fillText(line, 0, y); }));
  }
}

const SERIF = /times|georgia|garamond|serif|roman|book|cambria|palatino/i;

/** Filens typsnitt med ett liknande som reserv (serif eller sans-serif) när det saknas på datorn. */
function fontFamily(name: string): string {
  const clean = name.replace(/["\\;{}]/g, "").trim();
  const fallback = SERIF.test(clean) && !/sans/i.test(clean) ? "serif" : "sans-serif";
  return clean ? `"${clean}", ${fallback}` : "sans-serif";
}

/** Delarna i en kombinerad symbol (Mapper), utan cirklar och med ett tak för djupet. */
function resolveSymbols(symbols: ParsedMap["symbols"], id: string, depth = 0, seen = new Set<string>(), showHidden = false): MapSymbol[] {
  const symbol = symbols.get(id);
  if (!symbol || (symbol.hidden && !showHidden) || depth > 8 || seen.has(id)) return [];
  if (symbol.kind !== "COMBINED") return [symbol];
  const next = new Set(seen).add(id);
  return symbol.parts.flatMap(part => resolveSymbols(symbols, part, depth + 1, next, showHidden));
}

function planObject(plan: Plan, map: ParsedMap, object: MapObject, options: DrawMapOptions): number {
  let parts = 0;
  if (options.hiddenSymbols?.has(object.symbol)) return 0;
  const maxInstances = options.maxPatternInstances ?? MAX_PATTERN_INSTANCES;
  for (const symbol of plan.resolve(map.symbols, object.symbol, options.showHiddenSymbols?.has(object.symbol) === true)) {
    switch (object.kind) {
      case "point":
        if (symbol.kind === "POINT") {
          parts += 1;
          if (plan.symbolActive(symbol)) planPoint(plan, symbol.elements, object.at, object.angle);
        }
        break;
      case "line":
        if (symbol.kind === "LINE") {
          parts += 1;
          const info = plan.lineInfo(symbol);
          if (info.active) planLine(plan, info, [object.path]);
        } else if (symbol.kind === "AREA") {
          parts += 1;
          const info = plan.areaInfo(symbol);
          if (info.active) planArea(plan, symbol, info, [object.path], 0, maxInstances);
        }
        break;
      case "area":
        if (symbol.kind === "AREA") {
          parts += 1;
          const info = plan.areaInfo(symbol);
          if (info.active) planArea(plan, symbol, info, object.rings, object.angle, maxInstances);
        } else if (symbol.kind === "LINE") {
          parts += 1;
          const info = plan.lineInfo(symbol);
          if (info.active) planLine(plan, info, object.rings.map(closeRing));
        }
        break;
      case "text":
        if (symbol.kind === "TEXT") {
          parts += 1;
          if (plan.symbolActive(symbol)) planText(plan, symbol, object, options);
        }
        break;
    }
  }
  return parts;
}

/**
 * Ritar kartan på `ctx`. Bilden fylls först med vitt (papperet). Returnerar antalet ritade delar och förenklingarna.
 */
export function drawMap(ctx: MapCanvasContext, map: ParsedMap, options: DrawMapOptions): DrawMapReport {
  const simplifications = new Simplifications();
  simplifications.add("Text ritas med standardtypsnitt och vänsterställd");
  if (map.colors.some(color => color.spot)) simplifications.add("Dekorfärger och övertryck visas som vanliga färger");
  const colors = new Map(map.colors.map(color => [color.id, adjustedColor(color, options.colorAdjust?.[color.id])]));
  const ink = options.tint === undefined ? 1 : clamp01(options.tint);
  const drawColors = ink < 1 ? new Map([...colors].map(([id, color]) => [id, { ...color, opacity: color.opacity * ink }])) : colors;
  const plan = new Plan(drawColors, simplifications, options.excludeColors, options.onlyColors);
  let parts = 0;
  if (options.cull) {
    // Bildens yta i kartans mm med en liten marginal (kantutjämning och avrundning).
    const margin = 0.5 + 2 / options.pxPerMm;
    const visible = spatialIndexOf(map).query({ minX: options.origin.x - margin, maxX: options.origin.x + ctx.canvas.width / options.pxPerMm + margin,
      minY: options.origin.y - ctx.canvas.height / options.pxPerMm - margin, maxY: options.origin.y + margin });
    for (const index of visible) parts += planObject(plan, map, map.objects[index]!, options);
  } else for (const object of map.objects) parts += planObject(plan, map, object, options);
  if (options.background !== false) {
    const width = ctx.canvas.width, height = ctx.canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
  // Kartans mm (y uppåt) → bildens pixlar (y nedåt).
  ctx.setTransform(options.pxPerMm, 0, 0, -options.pxPerMm, -options.origin.x * options.pxPerMm, options.origin.y * options.pxPerMm);
  const clipped = options.clip !== undefined;
  if (options.clip) {
    ctx.save();
    applyClip(ctx, options.clip, {
      minX: options.origin.x, maxX: options.origin.x + ctx.canvas.width / options.pxPerMm,
      minY: options.origin.y - ctx.canvas.height / options.pxPerMm, maxY: options.origin.y
    });
  }
  const order = [...map.colors].sort((left, right) => right.rank - left.rank || left.id - right.id);
  for (const color of order) {
    if (options.excludeColors?.has(color.id)) continue;
    if (options.onlyColors && !options.onlyColors.has(color.id)) continue;
    const drawers = plan.byColor.get(color.id);
    if (!drawers || drawers.length === 0) continue;
    options.beforeColor?.(colors.get(color.id)!);
    for (const drawer of drawers) drawer(ctx);
  }
  if (clipped) ctx.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { parts, simplifications: simplifications.list() };
}

function traceRing(ctx: MapCanvasContext, ring: readonly Point[]) {
  ring.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
}

/** Klippningen i kartans mm; `view` = bildens yta i kartans mm (ramen runt varje `without`). */
function applyClip(ctx: MapCanvasContext, clip: MapClip, view: { minX: number; minY: number; maxX: number; maxY: number }) {
  const pad = Math.max(view.maxX - view.minX, view.maxY - view.minY) + 10;
  const frame = [{ x: view.minX - pad, y: view.minY - pad }, { x: view.maxX + pad, y: view.minY - pad },
    { x: view.maxX + pad, y: view.maxY + pad }, { x: view.minX - pad, y: view.maxY + pad }];
  for (const region of clip.within ?? []) {
    ctx.beginPath();
    for (const ring of region) if (ring.length >= 3) traceRing(ctx, ring);
    ctx.clip("evenodd");
  }
  for (const region of clip.without ?? []) {
    if (!region.some(ring => ring.length >= 3)) continue;
    ctx.beginPath();
    traceRing(ctx, frame);
    for (const ring of region) if (ring.length >= 3) traceRing(ctx, ring);
    ctx.clip("evenodd");
  }
}
