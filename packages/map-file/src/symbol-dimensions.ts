/**
 * Tryckläget steg 2 (ägaren 2026-11-30): kartsymbolernas mått ändras för en utskrift utan att kartfilen ändras, som när en
 * OCAD-användare ändrar en symbol i symbolredigeraren (t.ex. sankmarkens raster till linjebredd 0,08 och avstånd 0,33 mm).
 * Allt är i mm på kartan i kartans skala, samma tal som OCAD:s och Mappers symbolredigerare visar.
 *
 * `withSymbolDimensions` ger en ny karta där bara symboltabellen bytts; objekten är samma lista (delad referens). Den kartan
 * får bara RITAS (förhandsvisning och PDF). Allt som räknar utläggning (ringklipp, hinder för nummer, förslag) ska få
 * originalkartan, så att banans utläggning aldrig beror på tryckarens mått.
 *
 * Symbolen pekas ut med symbolnumret som i filen ("310", "310.0") och namnet som kontroll. En kombinerad Mapper-symbol (yta
 * med kantlinje) ändras i sina egna (privata) delar; delar som andra symboler delar har ett eget nummer.
 */
import type { AreaSymbol, LineSymbol, MapSymbol, ParsedMap, PointElement, StrokeStyle } from "./model";
import { moveElement } from "./geometry";
import { pathsBox } from "./render/geometry";
import { codeMatches, privateParts } from "./revision/symbol-colors";

/** Måtten som kan ändras, i mm. Fält som saknas är som i filen. */
export interface SymbolDimensionValues {
  /** Linjesymbol: huvudlinjens bredd (OCAD «Line width», Mapper «Line width»). */
  readonly lineWidth?: number | undefined;
  /** Yta med raster: rasterlinjernas bredd (OCAD «Hatch: Line width», Mapper linjemönstrets «Line width»). */
  readonly hatchWidth?: number | undefined;
  /** Yta med raster: avståndet mellan rasterlinjerna, mitt till mitt som i filen (OCAD «Distance», Mapper «Line spacing»). */
  readonly hatchSpacing?: number | undefined;
  /** Yta med mönster: avståndet längs raden (OCAD «Structure: Width», Mapper «Point distance»). */
  readonly structureWidth?: number | undefined;
  /**
   * Yta med mönster: avståndet mellan raderna (OCAD «Structure: Height», Mapper «Line spacing»). OCAD:s förskjutna rader:
   * avståndet mellan två rader, som i OCAD (modellens ruta är två rader).
   */
  readonly structureHeight?: number | undefined;
  /**
   * Yta med mönster: linjebredden i mönstrets linjeelement (t.ex. strecken i otydlig sankmark; OCAD: elementets «Line width»
   * i strukturen, Mapper: punktsymbolens linje). Alla linjeelement får bredden; cirklar och prickar behåller sina mått.
   */
  readonly structureLineWidth?: number | undefined;
  /** Yta: kantlinjens bredd (OCAD: kantlinjens linjesymbol, Mapper: den kombinerade symbolens linjedel). */
  readonly borderWidth?: number | undefined;
}

export type SymbolDimensionField = keyof SymbolDimensionValues;
export const SYMBOL_DIMENSION_FIELDS: readonly SymbolDimensionField[] = [
  "lineWidth", "hatchWidth", "hatchSpacing", "structureWidth", "structureHeight", "structureLineWidth", "borderWidth"
];

/** En symbols ändrade mått: symbolnumret som i filen, namnet som kontroll och bara måtten som ändrats. */
export interface SymbolDimensionChange extends SymbolDimensionValues {
  readonly code: string;
  readonly name?: string | undefined;
}

/** Symbolens nuvarande mått (mm) och vad som går att ändra; vinklarna går bara att läsa. */
export interface SymbolDimensions extends SymbolDimensionValues {
  /** Typen som kartan ritar den som (en kombinerad symbol med en yta är en yta). */
  readonly kind: "POINT" | "LINE" | "AREA" | "TEXT";
  /** Rastrets vinklar i grader (OCAD «Angle 1/2»), bara läsning. */
  readonly hatchAngles?: readonly number[] | undefined;
  /** Mönstrets vinkel i grader, bara läsning. */
  readonly structureAngle?: number | undefined;
  /** OCAD:s förskjutna rader. */
  readonly structureShifted?: boolean | undefined;
  /** Fälten som `withSymbolDimensions` kan ändra för symbolen. */
  readonly editable: readonly SymbolDimensionField[];
}

export interface SymbolDimensionsReport {
  /** Symbolnummer som inte finns i kartan (ändringen hoppas över). */
  readonly unknown: readonly string[];
  /** Symbolnummer som finns men med ett annat namn än ändringen (ändringen gäller ändå). */
  readonly renamed: readonly { readonly code: string; readonly expected: string; readonly actual: string }[];
  /** Fält som inte gäller symbolen eller har ett ogiltigt värde (hoppas över). */
  readonly ignored: readonly { readonly code: string; readonly field: SymbolDimensionField; readonly reason: string }[];
}

export interface SymbolDimensionsResult {
  /** Kartan med de nya måtten: `symbols` är ny, allt annat (objekten, färgerna …) samma referens. Utan ändringar samma karta. */
  readonly map: ParsedMap;
  readonly report: SymbolDimensionsReport;
}

type Symbols = ReadonlyMap<string, MapSymbol>;

const positive = (value: number | undefined): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const strokesReach = (strokes: readonly StrokeStyle[] | undefined) =>
  (strokes ?? []).reduce((reach, stroke) => Math.max(reach, stroke.width / 2 + Math.abs(stroke.offset ?? 0)), 0);

/** Delarna i en kombinerad symbol som bara den har (tom lista för andra symboler). */
const partsOf = (symbols: Symbols, symbol: MapSymbol) => privateParts(symbols, symbol);

function drawnKind(symbols: Symbols, symbol: MapSymbol): SymbolDimensions["kind"] {
  if (symbol.kind !== "COMBINED") return symbol.kind;
  const parts = symbol.parts.flatMap(id => symbols.get(id) ?? []);
  if (parts.some(part => part.kind === "AREA")) return "AREA";
  if (parts.some(part => part.kind === "LINE")) return "LINE";
  return parts.some(part => part.kind === "TEXT") ? "TEXT" : "POINT";
}

/** Huvudlinjens bredd i en linjesymbol, när den har en. */
const mainWidth = (line: LineSymbol) => line.mainStroke === undefined ? undefined : line.strokes[line.mainStroke]?.width;

/** Kantlinjens huvudstreck i en yta (OCAD): platsen i `border`. */
function borderIndex(symbols: Symbols, area: AreaSymbol): number | undefined {
  if (!area.border || area.border.length === 0) return undefined;
  const line = area.borderSymbol ? symbols.get(area.borderSymbol) : undefined;
  if (line?.kind === "LINE" && line.mainStroke !== undefined && line.mainStroke < area.border.length) return line.mainStroke;
  return area.border.length === 1 ? 0 : undefined;
}

/** Symbolens nuvarande mått i mm, som symbolredigeraren visar dem. */
export function symbolDimensions(symbols: Symbols, symbol: MapSymbol): SymbolDimensions {
  const kind = drawnKind(symbols, symbol);
  const parts = symbol.kind === "COMBINED" ? partsOf(symbols, symbol) : [symbol];
  const area = parts.find((part): part is AreaSymbol => part.kind === "AREA");
  const lines = parts.filter((part): part is LineSymbol => part.kind === "LINE" && part.mainStroke !== undefined);
  const editable: SymbolDimensionField[] = [];
  const values: { -readonly [K in keyof SymbolDimensions]?: SymbolDimensions[K] } = {};
  if (kind === "LINE" && lines[0]) { values.lineWidth = mainWidth(lines[0]); editable.push("lineWidth"); }
  if (kind === "AREA" && area) {
    const hatch = area.hatches[0];
    if (hatch) {
      values.hatchWidth = hatch.width; values.hatchSpacing = hatch.spacing; values.hatchAngles = area.hatches.map(item => item.angle);
      editable.push("hatchWidth", "hatchSpacing");
    }
    if (area.pattern) {
      values.structureWidth = area.pattern.dx;
      values.structureHeight = area.pattern.shifted ? area.pattern.dy / 2 : area.pattern.dy;
      values.structureAngle = area.pattern.angle ?? 0;
      if (area.pattern.shifted) values.structureShifted = true;
      editable.push("structureWidth", "structureHeight");
      const line = area.pattern.elements.find(element => element.kind === "line");
      if (line?.kind === "line") { values.structureLineWidth = line.width; editable.push("structureLineWidth"); }
    }
    const index = borderIndex(symbols, area);
    if (index !== undefined) { values.borderWidth = area.border![index]!.width; editable.push("borderWidth"); }
    else if (symbol.kind === "COMBINED" && lines[0]) { values.borderWidth = mainWidth(lines[0]); editable.push("borderWidth"); }
  }
  return { kind, ...values, editable };
}

/** Elementets mitt (rutan runt det). */
function centerOf(element: PointElement): { x: number; y: number } {
  if (element.kind === "circle" || element.kind === "dot") return element.center;
  const box = pathsBox(element.kind === "line" ? [element.path] : element.rings);
  return box ? { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } : { x: 0, y: 0 };
}

interface Ignore { (field: SymbolDimensionField, reason: string): void }

/** Huvudlinjen med ny bredd; i Mapper ligger kantlinjerna mot huvudlinjens kant och flyttas med (OCAD: oberoende). */
function withLineWidth(line: LineSymbol, width: number, mapperBorders: boolean): LineSymbol {
  const index = line.mainStroke!;
  const old = line.strokes[index]!.width;
  const strokes = line.strokes.map((stroke, at) => {
    if (at === index) return { ...stroke, width };
    if (mapperBorders && stroke.offset !== undefined && stroke.offset !== 0) {
      return { ...stroke, offset: stroke.offset + Math.sign(stroke.offset) * (width - old) / 2 };
    }
    return stroke;
  });
  return grown({ ...line, strokes }, strokesReach(strokes));
}

function grown<T extends MapSymbol>(symbol: T, reach: number): T {
  return symbol.extent !== undefined && reach > symbol.extent ? { ...symbol, extent: reach } : symbol;
}

function withAreaDimensions(symbols: Symbols, area: AreaSymbol, change: SymbolDimensionValues, ignore: Ignore, combined: boolean): AreaSymbol {
  let next = area;
  if (change.hatchWidth !== undefined || change.hatchSpacing !== undefined) {
    if (area.hatches.length === 0) {
      if (change.hatchWidth !== undefined) ignore("hatchWidth", "ytan har inget raster");
      if (change.hatchSpacing !== undefined) ignore("hatchSpacing", "ytan har inget raster");
    } else {
      const hatches = area.hatches.map(hatch => ({ ...hatch, width: change.hatchWidth ?? hatch.width, spacing: change.hatchSpacing ?? hatch.spacing }));
      if (hatches.some(hatch => hatch.spacing <= hatch.width)) {
        ignore(change.hatchSpacing !== undefined ? "hatchSpacing" : "hatchWidth", "avståndet måste vara större än linjebredden");
      } else next = { ...next, hatches };
    }
  }
  if (change.structureWidth !== undefined || change.structureHeight !== undefined || change.structureLineWidth !== undefined) {
    const pattern = area.pattern;
    const lineWidth = change.structureLineWidth;
    if (!pattern) {
      for (const field of ["structureWidth", "structureHeight", "structureLineWidth"] as const) if (change[field] !== undefined) ignore(field, "ytan har inget mönster");
    } else {
      if (lineWidth !== undefined && !pattern.elements.some(element => element.kind === "line")) ignore("structureLineWidth", "mönstret har inga linjer");
      const dx = change.structureWidth ?? pattern.dx;
      const dy = change.structureHeight !== undefined ? (pattern.shifted ? 2 * change.structureHeight : change.structureHeight) : pattern.dy;
      const rx = dx / pattern.dx, ry = dy / pattern.dy;
      // Elementens lägen i rutan följer med (förskjutna rader, Mappers förskjutna mönster); elementen själva behåller storleken.
      const elements = pattern.elements.map(element => {
        const center = centerOf(element);
        const placed = moveElement(element, center.x * (rx - 1), center.y * (ry - 1));
        return placed.kind === "line" && lineWidth !== undefined ? { ...placed, width: lineWidth } : placed;
      });
      const irregular = pattern.irregular && { ...pattern.irregular, jitterX: pattern.irregular.jitterX * rx, jitterY: pattern.irregular.jitterY * ry };
      next = { ...next, pattern: { ...pattern, elements, dx, dy, ...(irregular ? { irregular } : {}) } };
    }
  }
  if (change.borderWidth !== undefined && !combined) {
    const index = borderIndex(symbols, area);
    if (index === undefined) ignore("borderWidth", "ytan har ingen kantlinje");
    else {
      const border = area.border!.map((stroke, at) => at === index ? { ...stroke, width: change.borderWidth! } : stroke);
      next = grown({ ...next, border }, strokesReach(border));
    }
  }
  return next;
}

function validValues(change: SymbolDimensionChange, ignore: Ignore): SymbolDimensionValues {
  const out: { -readonly [K in SymbolDimensionField]?: number } = {};
  for (const field of SYMBOL_DIMENSION_FIELDS) {
    const value = change[field];
    if (value === undefined) continue;
    if (positive(value)) out[field] = value;
    else ignore(field, "måttet är inte ett positivt tal");
  }
  return out;
}

/**
 * Kartan med symbolernas mått ändrade (se filens början). Okända symbolnummer och fält som inte gäller symbolen hoppas över
 * och står i rapporten. Utan ändringar (eller när inget gäller) är kartan samma objekt som `map`.
 */
export function withSymbolDimensions(map: ParsedMap, changes: readonly SymbolDimensionChange[] | undefined): SymbolDimensionsResult {
  const unknown: string[] = [], renamed: { code: string; expected: string; actual: string }[] = [];
  const ignored: { code: string; field: SymbolDimensionField; reason: string }[] = [];
  const report = () => ({ unknown, renamed, ignored });
  if (!changes || changes.length === 0) return { map, report: report() };
  const symbols = map.symbols;
  const isPrivate = new Set<string>();
  for (const symbol of symbols.values()) for (const part of partsOf(symbols, symbol)) isPrivate.add(part.id);
  const mapperBorders = map.format === "OMAP";
  const out = new Map(symbols);
  const changedLines = new Set<string>();
  const ownBorder = new Set<string>();
  let touched = false;

  for (const change of changes) {
    const ignore: Ignore = (field, reason) => ignored.push({ code: change.code, field, reason });
    const candidates = [...symbols.values()].filter(symbol => !isPrivate.has(symbol.id) && codeMatches(symbol, change.code.trim()));
    if (candidates.length === 0) { unknown.push(change.code); continue; }
    const wanted = change.name?.trim().toLowerCase();
    const named = wanted ? candidates.filter(symbol => symbol.name.trim().toLowerCase() === wanted) : candidates;
    const targets = named.length > 0 ? named : candidates;
    if (wanted && named.length === 0) renamed.push({ code: change.code, expected: change.name!, actual: candidates[0]!.name });
    const values = validValues(change, ignore);
    for (const target of targets) {
      const kind = drawnKind(symbols, target);
      const fieldsFor: readonly SymbolDimensionField[] = kind === "LINE" ? ["lineWidth"]
        : kind === "AREA" ? ["hatchWidth", "hatchSpacing", "structureWidth", "structureHeight", "structureLineWidth", "borderWidth"] : [];
      for (const field of SYMBOL_DIMENSION_FIELDS) {
        if (values[field] !== undefined && !fieldsFor.includes(field)) ignore(field, kind === "POINT" ? "punktsymbolers mått ändras inte" : `gäller inte en symbol av typen ${kind}`);
      }
      const parts = target.kind === "COMBINED" ? partsOf(symbols, target) : [target];
      const firstLine = parts.find((part): part is LineSymbol => part.kind === "LINE" && part.mainStroke !== undefined);
      for (const part of parts) {
        const current = out.get(part.id) ?? part;
        let next: MapSymbol = current;
        if (current.kind === "LINE" && kind === "LINE" && values.lineWidth !== undefined) {
          if (current.mainStroke === undefined) { if (target.kind !== "COMBINED") ignore("lineWidth", "linjen har ingen huvudlinje"); }
          else if (part === firstLine || target.kind !== "COMBINED") { next = withLineWidth(current, values.lineWidth, mapperBorders); changedLines.add(current.id); }
        }
        if (current.kind === "LINE" && kind === "AREA" && values.borderWidth !== undefined && part === firstLine) {
          next = withLineWidth(current, values.borderWidth, mapperBorders);
        }
        if (current.kind === "AREA" && kind === "AREA") {
          next = withAreaDimensions(symbols, current, values, ignore, target.kind === "COMBINED");
          if (values.borderWidth !== undefined && target.kind !== "COMBINED") ownBorder.add(current.id);
        }
        if (next !== current) { out.set(part.id, next); touched = true; }
      }
      if (target.kind === "COMBINED" && kind === "LINE" && values.lineWidth !== undefined && !firstLine) ignore("lineWidth", "linjen har ingen huvudlinje");
      if (target.kind === "COMBINED" && kind === "AREA" && values.borderWidth !== undefined && !firstLine) ignore("borderWidth", "ytan har ingen kantlinje");
    }
  }
  // OCAD: kantlinjen är en egen linjesymbol. Ändras den, följer ytornas kantlinjer med (utom där ytan fått en egen bredd).
  for (const symbol of out.values()) {
    if (symbol.kind !== "AREA" || !symbol.borderSymbol || !changedLines.has(symbol.borderSymbol) || ownBorder.has(symbol.id)) continue;
    const line = out.get(symbol.borderSymbol);
    if (line?.kind === "LINE") { out.set(symbol.id, grown({ ...symbol, border: line.strokes }, strokesReach(line.strokes))); touched = true; }
  }
  return { map: touched ? { ...map, symbols: out } : map, report: report() };
}
