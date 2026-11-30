/**
 * Tryckläget steg 2b (ägaren 2026-11-30): måtten i punktsymbolernas element och i linjesymbolernas streck, dubbellinje och
 * symboler längs linjen, som OCAD:s symbolredigerare visar dem (flikarna «Huvudlinje», «Dubbellinje», «Symboler längs linjen»
 * och punktsymbolens element). Bara ritningen: `withSymbolDimensions` använder funktionerna här, kartfilen ändras aldrig.
 */
import type { DashSpec, LineSymbol, Path, PointElement, RepeatedSymbol, StrokeStyle } from "./model";

/** Ändrat mått i ett element (punktsymbolens element, eller elementet i symbolen längs linjen). `index` räknas från 0. */
export interface SymbolElementChange {
  readonly index: number;
  /** Linjens bredd (element «linje») eller cirkelns linjebredd. */
  readonly lineWidth?: number | undefined;
  /** Cirkelns eller punktens diameter (som i OCAD: cirkelns mittlinje). */
  readonly diameter?: number | undefined;
}
export type SymbolElementField = "lineWidth" | "diameter";

/** Ett element som symbolredigeraren visar det: typ, färg (kartans id), mått och vilka mått som kan ändras. */
export interface SymbolElementInfo {
  readonly kind: PointElement["kind"];
  readonly color: number;
  readonly lineWidth?: number | undefined;
  readonly diameter?: number | undefined;
  readonly editable: readonly SymbolElementField[];
}

export function elementInfo(element: PointElement): SymbolElementInfo {
  switch (element.kind) {
    case "line": return { kind: "line", color: element.color, lineWidth: element.width, editable: ["lineWidth"] };
    case "circle": return { kind: "circle", color: element.color, diameter: element.diameter, lineWidth: element.lineWidth, editable: ["diameter", "lineWidth"] };
    case "dot": return { kind: "dot", color: element.color, diameter: element.diameter, editable: ["diameter"] };
    case "area": return { kind: "area", color: element.color, editable: [] };
  }
}

const scalePath = (path: Path, factor: number): Path => path.map(command => command.type === "C"
  ? { ...command, x1: command.x1 * factor, y1: command.y1 * factor, x2: command.x2 * factor, y2: command.y2 * factor, x: command.x * factor, y: command.y * factor }
  : { ...command, x: command.x * factor, y: command.y * factor });

/** Elementet förstorat eller förminskat kring symbolens mittpunkt (OCAD «Förstora/Förminska»): läge och alla mått. */
export function scaleElement(element: PointElement, factor: number): PointElement {
  const center = (point: { x: number; y: number }) => ({ x: point.x * factor, y: point.y * factor });
  switch (element.kind) {
    case "circle": return { ...element, center: center(element.center), diameter: element.diameter * factor, lineWidth: element.lineWidth * factor };
    case "dot": return { ...element, center: center(element.center), diameter: element.diameter * factor };
    case "line": return { ...element, path: scalePath(element.path, factor), width: element.width * factor };
    case "area": return { ...element, rings: element.rings.map(ring => scalePath(ring, factor)) };
  }
}

/** Hur långt elementet når ut från sitt läge (halva bredden eller diametern), för att se hur mycket symbolen växer. */
const reachOf = (element: PointElement) => element.kind === "line" ? element.width / 2
  : element.kind === "circle" ? (element.diameter + element.lineWidth) / 2 : element.kind === "dot" ? element.diameter / 2 : 0;

/**
 * Elementen med de ändrade måtten. Ett element som inte finns eller ett mått som inte passar elementet hoppas över och
 * rapporteras med elementets nummer (från 1, som i gränssnittet). `grew` = hur mycket symbolen som mest växt utåt (mm).
 */
export function withElementChanges(elements: readonly PointElement[], changes: readonly SymbolElementChange[] | undefined,
  ignore: (reason: string) => void): { elements: readonly PointElement[]; grew: number } {
  if (!changes || changes.length === 0) return { elements, grew: 0 };
  const out = [...elements];
  let grew = 0;
  for (const change of changes) {
    const element = out[change.index];
    const number = change.index + 1;
    if (!element) { ignore(`element ${number} finns inte i symbolen`); continue; }
    const allowed = elementInfo(element).editable;
    let next = element;
    if (change.lineWidth !== undefined) {
      if (!allowed.includes("lineWidth")) ignore(`element ${number} har ingen linjebredd`);
      else if (next.kind === "line") next = { ...next, width: change.lineWidth };
      else if (next.kind === "circle") next = { ...next, lineWidth: change.lineWidth };
    }
    if (change.diameter !== undefined) {
      if (!allowed.includes("diameter")) ignore(`element ${number} har ingen diameter`);
      else if (next.kind === "circle" || next.kind === "dot") next = { ...next, diameter: change.diameter };
    }
    grew = Math.max(grew, reachOf(next) - reachOf(element));
    out[change.index] = next;
  }
  return { elements: out, grew };
}

/** Elementen förstorade (`scale` i procent) och sedan med de ändrade måtten; samma lista om inget ändras. */
export function withScaledElements(elements: readonly PointElement[], scale: number | undefined, changes: readonly SymbolElementChange[] | undefined,
  ignore: (reason: string) => void): { elements: readonly PointElement[]; factor: number; grew: number } {
  const factor = scale !== undefined && scale !== 100 ? scale / 100 : 1;
  const scaled = factor === 1 ? elements : elements.map(element => scaleElement(element, factor));
  const changed = withElementChanges(scaled, changes, ignore);
  return { elements: changed.elements, factor, grew: changed.grew };
}

// --- Linjesymbolen ---

/** Linjens dubbellinje: platserna i `strokes` för vänster och höger kantlinje och fyllningen, och bredden mellan kantlinjerna. */
export interface DoubleLine { readonly left?: number | undefined; readonly right?: number | undefined; readonly fill?: number | undefined; readonly width: number }

/**
 * Dubbellinjen i en linjesymbol (OCAD «Dubbellinje»): kantlinjerna är strecken med förskjutning (vänster +, höger −), bredden
 * är det fria avståndet mellan dem (OCAD «Width»; fyllningens bredd), och fyllningen ett streck utan förskjutning med den
 * bredden. Fler än en kantlinje per sida (Mapper med flera kanter) räknas inte som en dubbellinje här.
 */
export function doubleLineOf(line: LineSymbol): DoubleLine | undefined {
  const indexed = line.strokes.map((stroke, index) => ({ stroke, index }));
  const lefts = indexed.filter(item => (item.stroke.offset ?? 0) > 0), rights = indexed.filter(item => (item.stroke.offset ?? 0) < 0);
  if (lefts.length > 1 || rights.length > 1 || lefts.length + rights.length === 0) return undefined;
  const side = lefts[0] ?? rights[0]!;
  const width = Math.round((2 * Math.abs(side.stroke.offset!) - side.stroke.width) * 1e6) / 1e6;
  if (!(width > 0)) return undefined;
  const fill = indexed.find(item => item.index !== line.mainStroke && !item.stroke.offset && Math.abs(item.stroke.width - width) < 0.006);
  return { left: lefts[0]?.index, right: rights[0]?.index, fill: fill?.index, width };
}

/** Ramlinjen (OCAD «Ram»): platsen för strecket utan förskjutning som inte är huvudlinjen eller dubbellinjens fyllning. */
export function framingOf(line: LineSymbol, double: DoubleLine | undefined): number | undefined {
  const index = line.strokes.findIndex((stroke, at) => at !== line.mainStroke && at !== double?.fill && !stroke.offset);
  return index >= 0 ? index : undefined;
}

/** Streckningen: OCAD:s tal (huvudlängd med gruppens mellanrum, mellanrum, ändlängd) som `dash`-listan ritar. */
export function dashArray(spec: DashSpec): number[] {
  const secondary = spec.secondaryGap ?? 0;
  if (secondary > 0) {
    const half = Math.max((spec.mainLength - secondary) / 2, 0.01);
    return spec.mainGap > 0 ? [half, secondary, half, spec.mainGap] : [Math.max(spec.mainLength - secondary, 0.01), secondary];
  }
  return [spec.mainLength, spec.mainGap];
}

export interface LineChange {
  readonly dashLength?: number | undefined;
  readonly dashGap?: number | undefined;
  readonly dashEndLength?: number | undefined;
  readonly dashSecondaryGap?: number | undefined;
  readonly doubleWidth?: number | undefined;
  readonly doubleLeftWidth?: number | undefined;
  readonly doubleRightWidth?: number | undefined;
  readonly symbolSpacing?: number | undefined;
  readonly framingWidth?: number | undefined;
  readonly elements?: readonly SymbolElementChange[] | undefined;
}
type LineField = Exclude<keyof LineChange, "elements">;

/** Hur långt strecken når ut från linjen. */
export const strokesReach = (strokes: readonly StrokeStyle[] | undefined) =>
  (strokes ?? []).reduce((reach, stroke) => Math.max(reach, stroke.width / 2 + Math.abs(stroke.offset ?? 0)), 0);

/** Symbolerna längs linjen följer streckningen (som i OCAD och Mapper) när huvudlinjen är streckad. */
export const alongFollowsDash = (line: LineSymbol) => line.mainStroke !== undefined && line.strokes[line.mainStroke]?.dashSpec !== undefined;

/**
 * Linjesymbolen med ändrad streckning, dubbellinje, avstånd mellan symbolerna och elementen i symbolen längs linjen. Fält som
 * inte passar symbolen hoppas över (`ignore`). Är huvudlinjen streckad följer symbolerna längs linjen streckningen: avståndet
 * ändras lika mycket som strecklängden och mellanrummet tillsammans.
 */
export function withLineChanges(line: LineSymbol, change: LineChange, ignore: (field: LineField | "elements", reason: string) => void): LineSymbol {
  let strokes = line.strokes;
  let repeated = line.repeated, between = line.between;
  const main = line.mainStroke !== undefined ? strokes[line.mainStroke] : undefined;
  const dashFields = ["dashLength", "dashGap", "dashEndLength", "dashSecondaryGap"] as const;
  if (dashFields.some(field => change[field] !== undefined)) {
    const spec = main?.dashSpec;
    if (!spec) { for (const field of dashFields) if (change[field] !== undefined) ignore(field, "huvudlinjen är inte streckad"); }
    else {
      if (change.dashSecondaryGap !== undefined && !(spec.secondaryGap && spec.secondaryGap > 0)) ignore("dashSecondaryGap", "strecken är inte grupperade");
      const next: DashSpec = {
        mainLength: change.dashLength ?? spec.mainLength, mainGap: change.dashGap ?? spec.mainGap,
        endLength: change.dashEndLength ?? spec.endLength,
        ...(spec.secondaryGap ? { secondaryGap: change.dashSecondaryGap ?? spec.secondaryGap } : {})
      };
      if ((next.secondaryGap ?? 0) >= next.mainLength) ignore(change.dashSecondaryGap !== undefined ? "dashSecondaryGap" : "dashLength", "mellanrummet i gruppen måste vara kortare än strecket");
      else if (next.mainGap <= 0 && !(next.secondaryGap && next.secondaryGap > 0)) ignore("dashGap", "streckad linje behöver ett mellanrum");
      else {
        strokes = strokes.map((stroke, at) => at === line.mainStroke ? { ...stroke, dashSpec: next, dash: dashArray(next) } : stroke);
        const along = (next.mainLength - spec.mainLength) + (next.mainGap - spec.mainGap);
        const end = (next.endLength - spec.endLength) + (next.mainGap - spec.mainGap) / 2;
        const follow = (item: RepeatedSymbol | undefined) => item && { ...item, spacing: Math.max(0.01, item.spacing + along),
          ...(item.endLength !== undefined ? { endLength: Math.max(0, item.endLength + end) } : {}) };
        repeated = follow(repeated); between = follow(between);
      }
    }
  }
  const doubleFields = ["doubleWidth", "doubleLeftWidth", "doubleRightWidth"] as const;
  if (doubleFields.some(field => change[field] !== undefined)) {
    const double = doubleLineOf(line);
    if (!double) { for (const field of doubleFields) if (change[field] !== undefined) ignore(field, "linjen har ingen dubbellinje"); }
    else {
      if (change.doubleLeftWidth !== undefined && double.left === undefined) ignore("doubleLeftWidth", "dubbellinjen har ingen vänster kantlinje");
      if (change.doubleRightWidth !== undefined && double.right === undefined) ignore("doubleRightWidth", "dubbellinjen har ingen höger kantlinje");
      const width = change.doubleWidth ?? double.width;
      strokes = strokes.map((stroke, at) => {
        if (at === double.left) { const own = change.doubleLeftWidth ?? stroke.width; return { ...stroke, width: own, offset: (width + own) / 2 }; }
        if (at === double.right) { const own = change.doubleRightWidth ?? stroke.width; return { ...stroke, width: own, offset: -(width + own) / 2 }; }
        if (at === double.fill) return { ...stroke, width };
        return stroke;
      });
    }
  }
  if (change.framingWidth !== undefined) {
    const framing = framingOf(line, doubleLineOf(line));
    if (framing === undefined) ignore("framingWidth", "linjen har ingen ram");
    else strokes = strokes.map((stroke, at) => at === framing ? { ...stroke, width: change.framingWidth! } : stroke);
  }
  if (change.symbolSpacing !== undefined) {
    if (!repeated) ignore("symbolSpacing", "linjen har inga symboler längs linjen");
    else if (alongFollowsDash(line)) ignore("symbolSpacing", "avståndet följer streckningen");
    else {
      repeated = { ...repeated, spacing: change.symbolSpacing };
      if (between) between = { ...between, spacing: change.symbolSpacing };
    }
  }
  let grew = 0;
  if (change.elements && change.elements.length > 0) {
    if (!repeated) ignore("elements", "linjen har inga symboler längs linjen");
    else {
      const changed = withElementChanges(repeated.elements, change.elements, reason => ignore("elements", reason));
      repeated = { ...repeated, elements: changed.elements };
      grew = changed.grew;
    }
  }
  if (strokes === line.strokes && repeated === line.repeated && between === line.between) return line;
  const next: LineSymbol = { ...line, strokes, ...(repeated ? { repeated } : {}), ...(between ? { between } : {}) };
  const reach = Math.max(strokesReach(strokes), (line.extent ?? 0) + grew);
  return next.extent !== undefined && reach > next.extent ? { ...next, extent: reach } : next;
}
