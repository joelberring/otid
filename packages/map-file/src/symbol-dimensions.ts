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
import type { AreaSymbol, LineSymbol, MapSymbol, ParsedMap, PointElement, PointSymbol } from "./model";
import { moveElement } from "./geometry";
import { pathsBox } from "./render/geometry";
import { codeMatches, privateParts } from "./revision/symbol-colors";
import {
  alongFollowsDash, doubleLineOf, elementInfo, framingOf, strokesReach, withLineChanges, withScaledElements, type SymbolElementChange,
  type SymbolElementInfo
} from "./symbol-dimensions-parts";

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
   * Yta med mönster: avståndet mellan raderna (OCAD «Structure: Height», Mapper «Line spacing»). Förskjutna rader: avståndet
   * mellan två rader, som i OCAD, också i en Mapper-fil (där «Line spacing» är det dubbla; `shiftedRows`).
   */
  readonly structureHeight?: number | undefined;
  /**
   * Yta med mönster: linjebredden i mönstrets linjeelement (t.ex. strecken i otydlig sankmark; OCAD: elementets «Line width»
   * i strukturen, Mapper: punktsymbolens linje). Alla linjeelement får bredden; cirklar och prickar behåller sina mått.
   */
  readonly structureLineWidth?: number | undefined;
  /** Yta: kantlinjens bredd (OCAD: kantlinjens linjesymbol, Mapper: den kombinerade symbolens linjedel). */
  readonly borderWidth?: number | undefined;
  /** Linje, streckad huvudlinje: strecklängd (OCAD «Main length», med gruppens mellanrum), mellanrum («Gap»), ändlängd («End length»). */
  readonly dashLength?: number | undefined;
  readonly dashGap?: number | undefined;
  readonly dashEndLength?: number | undefined;
  /** Linje med grupperade streck: mellanrummet i gruppen (OCAD «Sec. gap», Mapper «In-group break length»). */
  readonly dashSecondaryGap?: number | undefined;
  /** Dubbellinje: bredden mellan kantlinjerna (OCAD «Width») och kantlinjernas bredd («Left/Right line width»). */
  readonly doubleWidth?: number | undefined;
  readonly doubleLeftWidth?: number | undefined;
  readonly doubleRightWidth?: number | undefined;
  /** Symboler längs linjen: avståndet mellan dem (OCAD: huvudlängden när linjen inte är streckad). */
  readonly symbolSpacing?: number | undefined;
  /** Linje: ramlinjens bredd (OCAD «Ram», «Framing»). */
  readonly framingWidth?: number | undefined;
  /** Punktsymbol: förstora/förminska hela symbolen i procent (OCAD «Förstora/Förminska»); 100 = som i filen. */
  readonly scale?: number | undefined;
  /** Punktsymbolens element, eller elementen i symbolen längs linjen: linjebredd och diameter per element. */
  readonly elements?: readonly SymbolElementChange[] | undefined;
}

export type SymbolDimensionField = Exclude<keyof SymbolDimensionValues, "elements">;
export const SYMBOL_DIMENSION_FIELDS: readonly SymbolDimensionField[] = [
  "lineWidth", "hatchWidth", "hatchSpacing", "structureWidth", "structureHeight", "structureLineWidth", "borderWidth",
  "dashLength", "dashGap", "dashEndLength", "dashSecondaryGap", "doubleWidth", "doubleLeftWidth", "doubleRightWidth", "symbolSpacing", "framingWidth", "scale"
];

/** En symbols ändrade mått: symbolnumret som i filen, namnet som kontroll och bara måtten som ändrats. */
export interface SymbolDimensionChange extends SymbolDimensionValues {
  readonly code: string;
  readonly name?: string | undefined;
}

/** Symbolens nuvarande mått (mm) och vad som går att ändra; vinklarna går bara att läsa. */
export interface SymbolDimensions extends Omit<SymbolDimensionValues, "elements"> {
  /** Typen som kartan ritar den som (en kombinerad symbol med en yta är en yta). */
  readonly kind: "POINT" | "LINE" | "AREA" | "TEXT";
  /** Rastrets vinklar i grader (OCAD «Angle 1/2»), bara läsning. */
  readonly hatchAngles?: readonly number[] | undefined;
  /** Mönstrets vinkel i grader, bara läsning. */
  readonly structureAngle?: number | undefined;
  /** OCAD:s förskjutna rader. */
  readonly structureShifted?: boolean | undefined;
  /** Symboler längs linjen, bara läsning: ändlängd, antal per ställe, avstånd inom gruppen; om avståndet följer streckningen. */
  readonly symbolEndLength?: number | undefined;
  readonly symbolCount?: number | undefined;
  readonly symbolGroupSpacing?: number | undefined;
  readonly symbolFollowsDash?: boolean | undefined;
  /** Linjens övriga punktsymboler (hörn, start, slut, mellan), bara läsning. */
  readonly decorations?: readonly ("corner" | "start" | "end" | "between")[] | undefined;
  /** Text: teckenhöjd i mm, bara läsning. */
  readonly textSize?: number | undefined;
  /** Punktsymbolens element, eller elementen i symbolen längs linjen (i den ordning de ritas). */
  readonly elements?: readonly SymbolElementInfo[] | undefined;
  /** Fälten som `withSymbolDimensions` kan ändra för symbolen (elementens mått står i `elements`). */
  readonly editable: readonly SymbolDimensionField[];
}

export interface SymbolDimensionsReport {
  /** Symbolnummer som inte finns i kartan (ändringen hoppas över). */
  readonly unknown: readonly string[];
  /** Symbolnummer som finns men med ett annat namn än ändringen (ändringen gäller ändå). */
  readonly renamed: readonly { readonly code: string; readonly expected: string; readonly actual: string }[];
  /** Fält som inte gäller symbolen eller har ett ogiltigt värde (hoppas över); `elements` = ett elements mått. */
  readonly ignored: readonly { readonly code: string; readonly field: SymbolDimensionField | "elements"; readonly reason: string }[];
}

export interface SymbolDimensionsResult {
  /** Kartan med de nya måtten: `symbols` är ny, allt annat (objekten, färgerna …) samma referens. Utan ändringar samma karta. */
  readonly map: ParsedMap;
  readonly report: SymbolDimensionsReport;
}

type Symbols = ReadonlyMap<string, MapSymbol>;

const positive = (value: number | undefined): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
/** Mellanrum får vara 0 (OCAD:s streck utan mellanrum men med gruppens mellanrum). */
const GAPS: ReadonlySet<SymbolDimensionField> = new Set(["dashGap", "dashSecondaryGap"]);

/** Delarna i en kombinerad symbol som bara den har (tom lista för andra symboler). */
const partsOf = (symbols: Symbols, symbol: MapSymbol) => privateParts(symbols, symbol);

function drawnKind(symbols: Symbols, symbol: MapSymbol): SymbolDimensions["kind"] {
  if (symbol.kind !== "COMBINED") return symbol.kind;
  const parts = symbol.parts.flatMap(id => symbols.get(id) ?? []);
  if (parts.some(part => part.kind === "AREA")) return "AREA";
  if (parts.some(part => part.kind === "LINE")) return "LINE";
  return parts.some(part => part.kind === "TEXT") ? "TEXT" : "POINT";
}

type AreaPattern = NonNullable<AreaSymbol["pattern"]>;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** Elementen är lika bortsett från läget (typ, färg och mått). */
function sameShape(a: PointElement, b: PointElement): boolean {
  if (a.kind !== b.kind || a.color !== b.color) return false;
  if (a.kind === "line" && b.kind === "line") return near(a.width, b.width) && a.path.length === b.path.length;
  if (a.kind === "circle" && b.kind === "circle") return near(a.diameter, b.diameter) && near(a.lineWidth, b.lineWidth);
  if (a.kind === "dot" && b.kind === "dot") return near(a.diameter, b.diameter);
  return a.kind === "area" && b.kind === "area" && a.rings.length === b.rings.length;
}
/**
 * Förskjutna rader (OCAD «Structure mode: shifted rows»). OCAD-läsaren sätter `shifted`. Mapper sparar samma mönster som två
 * mönster med dubbla radavståndet, det andra en halv ruta åt sidan och en rad ned (Mappers OcdFileImport, O-Tids nya och omvandlade
 * Mapper-kartor): i modellen samma ruta, där andra halvan av elementen är den första flyttad (±bredd/2, ±höjd/2). Höjden är då
 * radavståndet i båda formaten (OCAD:s «Height»), så att ett sparat mått betyder samma sak i OCAD- och Mapper-filen.
 */
export function shiftedRows(pattern: AreaPattern): boolean {
  if (pattern.shifted) return true;
  const count = pattern.elements.length;
  if (count === 0 || count % 2 !== 0) return false;
  const half = count / 2;
  return pattern.elements.slice(0, half).every((first, index) => {
    const second = pattern.elements[half + index]!;
    const a = centerOf(first), b = centerOf(second);
    return sameShape(first, second) && near(Math.abs(b.x - a.x), pattern.dx / 2) && near(Math.abs(b.y - a.y), pattern.dy / 2);
  });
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

/** Linjesymbolens mått: huvudlinjen, streckningen, dubbellinjen, ramen och symbolerna längs linjen. */
function lineDimensions(line: LineSymbol, values: Record<string, unknown>, editable: SymbolDimensionField[]): void {
  const main = line.mainStroke !== undefined ? line.strokes[line.mainStroke] : undefined;
  if (main) { values.lineWidth = main.width; editable.push("lineWidth"); }
  const spec = main?.dashSpec;
  if (spec) {
    values.dashLength = spec.mainLength; values.dashGap = spec.mainGap; values.dashEndLength = spec.endLength;
    editable.push("dashLength", "dashGap", "dashEndLength");
    if (spec.secondaryGap && spec.secondaryGap > 0) { values.dashSecondaryGap = spec.secondaryGap; editable.push("dashSecondaryGap"); }
  }
  const double = doubleLineOf(line);
  if (double) {
    values.doubleWidth = double.width; editable.push("doubleWidth");
    if (double.left !== undefined) { values.doubleLeftWidth = line.strokes[double.left]!.width; editable.push("doubleLeftWidth"); }
    if (double.right !== undefined) { values.doubleRightWidth = line.strokes[double.right]!.width; editable.push("doubleRightWidth"); }
  }
  const framing = framingOf(line, double);
  if (framing !== undefined) { values.framingWidth = line.strokes[framing]!.width; editable.push("framingWidth"); }
  if (line.repeated) {
    values.symbolSpacing = line.repeated.spacing;
    if (line.repeated.endLength !== undefined) values.symbolEndLength = line.repeated.endLength;
    if ((line.repeated.count ?? 1) > 1) { values.symbolCount = line.repeated.count; values.symbolGroupSpacing = line.repeated.groupSpacing ?? 0; }
    if (alongFollowsDash(line)) values.symbolFollowsDash = true; else editable.push("symbolSpacing");
    values.elements = line.repeated.elements.map(elementInfo);
  }
  const decorations = (["between", "corner", "start", "end"] as const).filter(key => line[key] !== undefined);
  if (decorations.length > 0) values.decorations = decorations;
}

/** Symbolens nuvarande mått i mm, som symbolredigeraren visar dem. */
export function symbolDimensions(symbols: Symbols, symbol: MapSymbol): SymbolDimensions {
  const kind = drawnKind(symbols, symbol);
  const parts = symbol.kind === "COMBINED" ? partsOf(symbols, symbol) : [symbol];
  const area = parts.find((part): part is AreaSymbol => part.kind === "AREA");
  const lines = parts.filter((part): part is LineSymbol => part.kind === "LINE" && part.mainStroke !== undefined);
  const editable: SymbolDimensionField[] = [];
  const values: Record<string, unknown> = {};
  if (kind === "LINE" && symbol.kind === "LINE") lineDimensions(symbol, values, editable);
  else if (kind === "LINE" && lines[0]) { values.lineWidth = mainWidth(lines[0]); editable.push("lineWidth"); }
  if (symbol.kind === "POINT" && symbol.elements.length > 0) {
    values.scale = 100; editable.push("scale");
    values.elements = symbol.elements.map(elementInfo);
  }
  if (symbol.kind === "TEXT") values.textSize = symbol.size;
  if (kind === "AREA" && area) {
    const hatch = area.hatches[0];
    if (hatch) {
      values.hatchWidth = hatch.width; values.hatchSpacing = hatch.spacing; values.hatchAngles = area.hatches.map(item => item.angle);
      editable.push("hatchWidth", "hatchSpacing");
    }
    if (area.pattern) {
      const shifted = shiftedRows(area.pattern);
      values.structureWidth = area.pattern.dx;
      values.structureHeight = shifted ? area.pattern.dy / 2 : area.pattern.dy;
      values.structureAngle = area.pattern.angle ?? 0;
      if (shifted) values.structureShifted = true;
      editable.push("structureWidth", "structureHeight");
      const line = area.pattern.elements.find(element => element.kind === "line");
      if (line?.kind === "line") { values.structureLineWidth = line.width; editable.push("structureLineWidth"); }
    }
    const index = borderIndex(symbols, area);
    if (index !== undefined) { values.borderWidth = area.border![index]!.width; editable.push("borderWidth"); }
    else if (symbol.kind === "COMBINED" && lines[0]) { values.borderWidth = mainWidth(lines[0]); editable.push("borderWidth"); }
  }
  return { kind, ...values, editable } as SymbolDimensions;
}

/** Elementets mitt (rutan runt det). */
function centerOf(element: PointElement): { x: number; y: number } {
  if (element.kind === "circle" || element.kind === "dot") return element.center;
  const box = pathsBox(element.kind === "line" ? [element.path] : element.rings);
  return box ? { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } : { x: 0, y: 0 };
}

interface Ignore { (field: SymbolDimensionField | "elements", reason: string): void }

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
      const dy = change.structureHeight !== undefined ? (shiftedRows(pattern) ? 2 * change.structureHeight : change.structureHeight) : pattern.dy;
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
    if (positive(value) || (GAPS.has(field) && value === 0)) out[field] = value;
    else ignore(field, "måttet är inte ett positivt tal");
  }
  const elements = (change.elements ?? []).filter(item => {
    const ok = Number.isInteger(item.index) && item.index >= 0 && (item.lineWidth === undefined || positive(item.lineWidth))
      && (item.diameter === undefined || positive(item.diameter));
    if (!ok) ignore("elements", `element ${item.index + 1}: måttet är inte ett positivt tal`);
    return ok;
  });
  return { ...out, ...(elements.length > 0 ? { elements } : {}) };
}

const LINE_FIELDS: readonly SymbolDimensionField[] = ["lineWidth", "dashLength", "dashGap", "dashEndLength", "dashSecondaryGap", "doubleWidth",
  "doubleLeftWidth", "doubleRightWidth", "symbolSpacing", "framingWidth"];
const AREA_FIELDS: readonly SymbolDimensionField[] = ["hatchWidth", "hatchSpacing", "structureWidth", "structureHeight", "structureLineWidth", "borderWidth"];

/** Punktsymbolen förstorad och med elementens nya mått. */
function withPointChanges(point: PointSymbol, values: SymbolDimensionValues, ignore: Ignore): PointSymbol {
  if (values.scale === undefined && !values.elements) return point;
  const { elements, factor, grew } = withScaledElements(point.elements, values.scale, values.elements, reason => ignore("elements", reason));
  if (elements === point.elements) return point;
  const extent = point.extent !== undefined ? point.extent * factor + Math.max(0, grew) : undefined;
  return { ...point, elements, ...(extent !== undefined ? { extent } : {}) };
}

/**
 * Kartan med symbolernas mått ändrade (se filens början). Okända symbolnummer och fält som inte gäller symbolen hoppas över
 * och står i rapporten. Utan ändringar (eller när inget gäller) är kartan samma objekt som `map`.
 */
export function withSymbolDimensions(map: ParsedMap, changes: readonly SymbolDimensionChange[] | undefined): SymbolDimensionsResult {
  const unknown: string[] = [], renamed: { code: string; expected: string; actual: string }[] = [];
  const ignored: { code: string; field: SymbolDimensionField | "elements"; reason: string }[] = [];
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
      const combined = target.kind === "COMBINED";
      const fieldsFor: readonly SymbolDimensionField[] = kind === "LINE" ? (combined ? ["lineWidth"] : LINE_FIELDS)
        : kind === "AREA" ? AREA_FIELDS : kind === "POINT" && !combined ? ["scale"] : [];
      for (const field of SYMBOL_DIMENSION_FIELDS) {
        if (values[field] !== undefined && !fieldsFor.includes(field)) ignore(field, kind === "POINT" ? "gäller inte en punktsymbol" : `gäller inte en symbol av typen ${kind}`);
      }
      if (values.elements && (combined || (kind !== "POINT" && kind !== "LINE"))) ignore("elements", `gäller inte en symbol av typen ${kind}`);
      const parts = target.kind === "COMBINED" ? partsOf(symbols, target) : [target];
      const firstLine = parts.find((part): part is LineSymbol => part.kind === "LINE" && part.mainStroke !== undefined);
      for (const part of parts) {
        const current = out.get(part.id) ?? part;
        let next: MapSymbol = current;
        if (current.kind === "LINE" && kind === "LINE" && values.lineWidth !== undefined) {
          if (current.mainStroke === undefined) { if (target.kind !== "COMBINED") ignore("lineWidth", "linjen har ingen huvudlinje"); }
          else if (part === firstLine || target.kind !== "COMBINED") { next = withLineWidth(current, values.lineWidth, mapperBorders); changedLines.add(current.id); }
        }
        if (next.kind === "LINE" && kind === "LINE" && !combined) {
          const changed = withLineChanges(next, values, ignore);
          if (changed !== next) { next = changed; changedLines.add(current.id); }
        }
        if (current.kind === "POINT" && !combined) next = withPointChanges(current, values, ignore);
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
