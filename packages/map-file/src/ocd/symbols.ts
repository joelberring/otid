/** OCAD-symboler → modellens symboler. Mått i OCAD är 0,01 mm, vinklar 0,1 grad, textstorlek 0,1 punkt. */
import { moveElement, normalizeAngle, normalizeHatchAngle, ocdSymbolCode } from "../geometry";
import type { AreaSymbol, DashSpec, HatchStyle, LineSymbol, MapSymbol, PointElement, StrokeStyle, TextSymbol } from "../model";
import type { WarningCollector } from "../warnings";
import { indexBlocks, type Bytes } from "./bytes";
import { coordsToParts, readCoords } from "./coords";
import {
  AREA, ELEMENT, ELEMENT_TYPE, LINE, LINE_SYMBOL_FLAG, POINT, RECTANGLE, SYMBOL, SYMBOL_BLOCK_SIZE, SYMBOL_TYPE, TEXT, UNIT,
  VARIANT_V12, type OcdVariant
} from "./layout";

const MAX_SYMBOLS = 100_000;
const MAX_SYMBOL_BYTES = 1 << 20;
const POINT_PER_PT = 25.4 / 72;
/** Fälten i `LINE`, `AREA` … räknas från denna position (version 12). */
const BODY_V12 = 796;

/** OCAD 8 sparar 101.2 som 1012; modellen använder version 9:s 101002. */
export function v8SymbolNumber(number: number): number {
  return Math.floor(number / 10) * 1000 + (number % 10);
}

interface SymbolHead { readonly size: number; readonly number: number; readonly type: number }

function readHead(bytes: Bytes, position: number, variant: OcdVariant): SymbolHead {
  if (variant.symbolHeader === "V8") {
    bytes.check(position, 6, "symbol");
    return { size: bytes.i16(position), number: v8SymbolNumber(bytes.i16(position + 2)), type: bytes.i16(position + 4) };
  }
  return { size: bytes.i32(position + SYMBOL.size), number: bytes.i32(position + SYMBOL.number), type: bytes.u8(position + SYMBOL.type) };
}

export function readOcdSymbols(bytes: Bytes, first: number, warnings: WarningCollector, variant: OcdVariant = VARIANT_V12): Map<string, MapSymbol> {
  const symbols = new Map<string, MapSymbol>();
  const borders = new Map<string, number>();
  if (first === 0) return symbols;
  // Typdelens fält läses från `position + shift + LINE.…` så att samma konstanter gäller alla versioner.
  const shift = variant.symbolBody - BODY_V12;
  const headerEnd = variant.symbolBody;
  for (const block of indexBlocks(bytes, first, SYMBOL_BLOCK_SIZE)) {
    for (let index = 0; index < 256; index++) {
      const position = bytes.i32(block + 4 + index * 4);
      if (position <= 0) continue;
      if (symbols.size >= MAX_SYMBOLS) break;
      const { size, number, type } = readHead(bytes, position, variant);
      if (size < headerEnd || size > MAX_SYMBOL_BYTES) { warnings.add("BROKEN_SYMBOL"); continue; }
      bytes.check(position, size, "symbol");
      const id = String(number);
      const description = variant.description.kind === "UTF16"
        ? bytes.utf16(position + variant.description.at, SYMBOL.descriptionBytes)
        : bytes.pascal(position + variant.description.at, 31);
      const rawExtent = variant.symbolHeader === "V9" ? bytes.i32(position + SYMBOL.extent) : 0;
      const extent = rawExtent > 0 ? rawExtent * UNIT : undefined;
      const base = {
        id, code: ocdSymbolCode(number), name: description,
        hidden: (bytes.u8(position + SYMBOL.status) & 2) !== 0,
        ...(extent !== undefined ? { extent } : {})
      };
      // Symbolen ryms i filen (kontrollerat ovan). Är den kortare än typens fasta fält ritas den inte, men objekten behålls.
      const minimum = minimumSize(type, variant);
      const at = position + shift;
      let symbol: MapSymbol | null;
      if (minimum === undefined) symbol = null;
      else if (size - shift < minimum) { warnings.add("BROKEN_SYMBOL"); symbol = emptySymbol(type, base); }
      else symbol = convert(bytes, at, position + size, type, base, variant, warnings);
      if (!symbol) { warnings.add("UNKNOWN_SYMBOL_TYPE"); continue; }
      symbols.set(id, symbol);
      if (type === SYMBOL_TYPE.area && !variant.areaV8 && bytes.u8(at + AREA.borderOn) !== 0) {
        const border = bytes.i32(at + AREA.borderSymbol);
        if (border > 0) borders.set(id, border);
      }
    }
  }
  // Kantlinjen är en egen linjesymbol; streck och eventuella punktsymboler kopieras in när alla symboler är lästa.
  for (const [id, border] of borders) {
    const area = symbols.get(id);
    const line = symbols.get(String(border));
    if (area?.kind === "AREA" && line?.kind === "LINE") {
      const hasDec = Boolean(line.repeated || line.between || line.corner || line.start || line.end);
      const borderDecorations = hasDec
        ? {
            ...(line.repeated ? { repeated: line.repeated } : {}),
            ...(line.between ? { between: line.between } : {}),
            ...(line.corner ? { corner: line.corner } : {}),
            ...(line.start ? { start: line.start } : {}),
            ...(line.end ? { end: line.end } : {})
          }
        : undefined;
      symbols.set(id, { ...area, border: line.strokes, borderSymbol: line.id, ...(borderDecorations ? { borderDecorations } : {}) });
    }
  }
  return symbols;
}

/** Minsta storlek per symboltyp (räknat som i version 12) för att de fasta fälten ska rymmas. */
function minimumSize(type: number, variant: OcdVariant): number | undefined {
  switch (type) {
    case SYMBOL_TYPE.point: return POINT.elements;
    case SYMBOL_TYPE.line: return LINE.elements;
    case SYMBOL_TYPE.area: return variant.areaData.elements;
    case SYMBOL_TYPE.text:
    case SYMBOL_TYPE.lineText: return TEXT.italic + 2;
    case SYMBOL_TYPE.rectangle: return RECTANGLE.width + 2;
    default: return undefined;
  }
}

type Base = Pick<MapSymbol, "id" | "code" | "name" | "hidden" | "extent">;

function emptySymbol(type: number, base: Base): MapSymbol | null {
  switch (type) {
    case SYMBOL_TYPE.point: return { ...base, kind: "POINT", elements: [] };
    case SYMBOL_TYPE.line: return { ...base, kind: "LINE", strokes: [] };
    case SYMBOL_TYPE.rectangle: return { ...base, kind: "LINE", strokes: [], rectangle: true };
    case SYMBOL_TYPE.area: return { ...base, kind: "AREA", hatches: [] };
    case SYMBOL_TYPE.text: return { ...base, kind: "TEXT", color: 0, size: 2, fontFamily: "Arial", bold: false, italic: false };
    case SYMBOL_TYPE.lineText: return { ...base, kind: "TEXT", color: 0, size: 2, fontFamily: "Arial", bold: false, italic: false, lineText: true };
    default: return null;
  }
}

function convert(
  bytes: Bytes, at: number, end: number, type: number, base: Base, variant: OcdVariant, warnings: WarningCollector
): MapSymbol | null {
  switch (type) {
    case SYMBOL_TYPE.point: {
      const words = bytes.u16(at + POINT.dataSize);
      return { ...base, kind: "POINT", elements: readElements(bytes, at + POINT.elements, words, end, warnings) };
    }
    case SYMBOL_TYPE.line: return { ...base, kind: "LINE", ...lineSymbol(bytes, at, end, variant, warnings) };
    case SYMBOL_TYPE.area: return { ...base, kind: "AREA", ...areaSymbol(bytes, at, end, variant, warnings) };
    case SYMBOL_TYPE.text: return { ...base, kind: "TEXT", ...textSymbol(bytes, at, end, type) };
    case SYMBOL_TYPE.lineText: return { ...base, kind: "TEXT", ...textSymbol(bytes, at, end, type), lineText: true };
    case SYMBOL_TYPE.rectangle: {
      const width = bytes.i16(at + RECTANGLE.width) * UNIT;
      const strokes: StrokeStyle[] = width > 0 ? [{ color: bytes.u16(at + RECTANGLE.color), width, join: "miter" }] : [];
      return { ...base, kind: "LINE", strokes, rectangle: true, ...(strokes.length > 0 ? { mainStroke: 0 } : {}) };
    }
    default: return null;
  }
}

/** Ritelement: `words` är datastorleken i enheter om 8 byte (ett elementhuvud är två enheter, en koordinat en). */
function readElements(bytes: Bytes, start: number, words: number, end: number, warnings: WarningCollector): PointElement[] {
  const elements: PointElement[] = [];
  const stop = start + words * 8;
  if (stop > end) { warnings.add("BROKEN_SYMBOL"); return elements; }
  let position = start;
  while (position + ELEMENT.header <= stop) {
    const type = bytes.u16(position + ELEMENT.type);
    const stFlags = bytes.u16(position + ELEMENT.flags);
    const color = bytes.u16(position + ELEMENT.color);
    const lineWidth = bytes.i16(position + ELEMENT.lineWidth) * UNIT;
    const diameter = bytes.i16(position + ELEMENT.diameter) * UNIT;
    const count = bytes.u16(position + ELEMENT.coordCount);
    const coordsAt = position + ELEMENT.header;
    if (coordsAt + count * 8 > stop) { warnings.add("BROKEN_SYMBOL"); break; }
    const coords = readCoords(bytes, coordsAt, count);
    const center = { x: coords.x[0] ?? 0, y: coords.y[0] ?? 0 };
    position = coordsAt + count * 8;
    switch (type) {
      case ELEMENT_TYPE.line:
        if (lineWidth > 0 && count >= 2) {
          elements.push({ kind: "line", color, width: lineWidth, path: coordsToParts(coords).flat(), ...(stFlags !== 0 ? styleOf(stFlags) : {}) });
        }
        break;
      case ELEMENT_TYPE.area: {
        const rings = coordsToParts(coords);
        if (rings.length > 0) elements.push({ kind: "area", color, rings });
        break;
      }
      case ELEMENT_TYPE.circle:
        if (diameter > 0 && lineWidth > 0) elements.push({ kind: "circle", color, center, diameter, lineWidth });
        break;
      case ELEMENT_TYPE.dot:
        if (diameter > 0) elements.push({ kind: "dot", color, center, diameter });
        break;
      default:
        warnings.add("BROKEN_SYMBOL");
    }
  }
  return elements;
}

function styleOf(style: number): Pick<StrokeStyle, "cap" | "join"> {
  switch (style) {
    case 1: return { cap: "round", join: "round" };
    case 2: return { cap: "butt", join: "round" };
    case 4: return { cap: "butt", join: "miter" };
    default: return { cap: "butt", join: "bevel" };
  }
}

function lineSymbol(
  bytes: Bytes, at: number, end: number, variant: OcdVariant, warnings: WarningCollector
): Pick<LineSymbol, "strokes" | "repeated" | "between" | "corner" | "start" | "end" | "mainStroke"> {
  const strokes: StrokeStyle[] = [];
  const style = styleOf(bytes.u16(at + LINE.style));
  const framingColor = bytes.i16(at + LINE.framingColor);
  const framingWidth = bytes.i16(at + LINE.framingWidth) * UNIT;
  if (framingColor >= 0 && framingWidth > 0) {
    strokes.push({ color: framingColor, width: framingWidth, ...styleOf(bytes.u16(at + LINE.framingStyle)) });
  }

  // Dubbellinje: läge 1 = heldragna kanter, 2 = vänster streckad, 3 = båda kanter streckade, 4 = allt (även fyllning)
  // streckat med DblLength/DblGap. DblFlags bit 0 = fyllning på, bit 1 = bakgrundsfärg på (inte streckad fyllning).
  // DblWidth är det inre fria avståndet mellan vänster och höger kantlinje (fyllningens bredd); kantlinjernas mittlinjer
  // ligger därför på +(DblWidth + left) / 2 respektive −(DblWidth + right) / 2 (total yttre bredd = DblWidth + left + right,
  // vilket motsvarar TBaseSym.Extent = DblWidth/2 + max(left, right) i OCAD).
  const doubleMode = bytes.u16(at + LINE.doubleMode);
  if (doubleMode !== 0) {
    const doubleFlags = bytes.u16(at + LINE.doubleFlags);
    const doubleWidth = bytes.i16(at + LINE.doubleWidth) * UNIT;
    const doubleLength = bytes.i16(at + LINE.doubleLength) * UNIT;
    const doubleGap = bytes.i16(at + LINE.doubleGap) * UNIT;
    const hasDoubleDash = doubleLength > 0 && doubleGap > 0;
    const doubleDash = hasDoubleDash ? [doubleLength, doubleGap] : undefined;
    const doubleDashSpec: DashSpec | undefined = hasDoubleDash
      ? { mainLength: doubleLength, mainGap: doubleGap, endLength: doubleLength / 2 } : undefined;
    const fillColor = bytes.i16(at + LINE.doubleColor);
    if ((doubleFlags & 1) !== 0 && fillColor >= 0 && doubleWidth > 0) {
      const fillDashed = doubleMode === 4 && (doubleFlags & 2) === 0;
      strokes.push({
        color: fillColor, width: doubleWidth, cap: style.cap, join: style.join,
        ...(fillDashed && doubleDash ? { dash: doubleDash, dashSpec: doubleDashSpec } : {})
      });
    }
    const leftColor = bytes.i16(at + LINE.doubleLeftColor);
    const rightColor = bytes.i16(at + LINE.doubleRightColor);
    const left = bytes.i16(at + LINE.doubleLeftWidth) * UNIT;
    const right = bytes.i16(at + LINE.doubleRightWidth) * UNIT;
    if (leftColor >= 0 && left > 0) {
      const leftDashed = doubleMode >= 2;
      strokes.push({
        color: leftColor, width: left, offset: (doubleWidth + left) / 2, cap: style.cap, join: style.join,
        ...(leftDashed && doubleDash ? { dash: doubleDash, dashSpec: doubleDashSpec } : {})
      });
    }
    if (rightColor >= 0 && right > 0) {
      const rightDashed = doubleMode >= 3;
      strokes.push({
        color: rightColor, width: right, offset: -(doubleWidth + right) / 2, cap: style.cap, join: style.join,
        ...(rightDashed && doubleDash ? { dash: doubleDash, dashSpec: doubleDashSpec } : {})
      });
    }
  }

  const lineColor = bytes.i16(at + LINE.color);
  const width = bytes.i16(at + LINE.width) * UNIT;
  if (lineColor >= 0 && width > 0) {
    const mainLength = bytes.i16(at + LINE.mainLength) * UNIT;
    const endLength = bytes.i16(at + LINE.endLength) * UNIT;
    const mainGap = bytes.i16(at + LINE.mainGap) * UNIT;
    const secondaryGap = bytes.i16(at + LINE.secondaryGap) * UNIT;
    let dash: number[] | undefined;
    let dashSpec: DashSpec | undefined;
    if (mainLength > 0 && (mainGap > 0 || secondaryGap > 0)) {
      if (secondaryGap > 0) {
        const half = Math.max((mainLength - secondaryGap) / 2, 0.01);
        dash = mainGap > 0 ? [half, secondaryGap, half, mainGap] : [mainLength - secondaryGap, secondaryGap];
      } else {
        dash = [mainLength, mainGap];
      }
      dashSpec = {
        mainLength,
        mainGap: Math.max(0, mainGap),
        endLength: endLength > 0 ? endLength : mainLength,
        ...(secondaryGap > 0 ? { secondaryGap } : {})
      };
    }
    strokes.push({ color: lineColor, width, ...style, dash, ...(dashSpec ? { dashSpec } : {}) });
  }

  const mainStroke = lineColor >= 0 && width > 0 ? strokes.length - 1 : undefined;
  return { strokes, ...(mainStroke !== undefined ? { mainStroke } : {}), ...lineDecorations(bytes, at, end, variant, warnings) };
}

/**
 * Linjesymbolens punktsymboler. Elementen ligger efter varandra: primär, sekundär, hörn, start och slut, var och en
 * med sin storlek i enheter om 8 byte. Sekundär-, hörn-, start- och slutsymbolen används bara när flaggan är satt.
 *
 * Primärsymbolen ligger i mitten av streckens mellanrum (eller med strecklängdens avstånd när linjen inte är streckad),
 * första och sista slutlängden in från ändarna; `symbolCount` symboler per ställe med `symbolDistance` emellan.
 */
function lineDecorations(
  bytes: Bytes, at: number, end: number, variant: OcdVariant, warnings: WarningCollector
): Pick<LineSymbol, "repeated" | "between" | "corner" | "start" | "end"> {
  // Före version 11 finns inga flaggor: en punktsymbol med ritdata används.
  const flags = variant.lineSymbolFlags ? bytes.u8(at + LINE.useSymbolFlags) : 0xff;
  const sizes = [LINE.primaryDataSize, LINE.secondaryDataSize, LINE.cornerDataSize, LINE.startDataSize, LINE.endDataSize]
    .map(offset => bytes.u16(at + offset));
  let position = at + LINE.elements;
  const groups = sizes.map(words => {
    const elements = words > 0 ? readElements(bytes, position, words, end, warnings) : [];
    position += words * 8;
    return elements;
  });
  const [primary, secondary, corner, start, finish] = groups as [PointElement[], PointElement[], PointElement[], PointElement[], PointElement[]];
  const mainLength = bytes.i16(at + LINE.mainLength) * UNIT;
  const mainGap = Math.max(0, bytes.i16(at + LINE.mainGap) * UNIT);
  const secondaryGap = Math.max(0, bytes.i16(at + LINE.secondaryGap) * UNIT);
  const gapOffset = mainGap > 0 ? mainGap / 2 : secondaryGap > 0 ? secondaryGap / 2 : 0;
  const spacing = mainLength + mainGap;
  const count = bytes.i16(at + LINE.symbolCount);
  const along = {
    spacing,
    endLength: Math.max(0, bytes.i16(at + LINE.endLength) * UNIT) + gapOffset,
    // OCAD lägger alltid minst en symbol, även när filen säger noll.
    minimum: Math.max(1, bytes.i16(at + LINE.minimumSymbols) + 1)
  };
  const use = (elements: PointElement[], flag: number) => elements.length > 0 && (flags & flag) !== 0;
  return {
    repeated: primary.length > 0 && count > 0 && spacing > 0
      ? { elements: primary, ...along, count, groupSpacing: Math.max(0, bytes.i16(at + LINE.symbolDistance) * UNIT) }
      : undefined,
    between: use(secondary, LINE_SYMBOL_FLAG.secondary) && spacing > 0 ? { elements: secondary, ...along } : undefined,
    corner: use(corner, LINE_SYMBOL_FLAG.corner) ? { elements: corner, stretch: true } : undefined,
    start: use(start, LINE_SYMBOL_FLAG.start) ? { elements: start } : undefined,
    end: use(finish, LINE_SYMBOL_FLAG.end) ? { elements: finish } : undefined
  };
}

/**
 * Version 8 har ingen kantlinje: de fyra första byten är AreaFlags och FillOn (16 bit, vid 798) i stället för kantlinjens
 * nummer. Fyllningens färg, rastret och mönstret ligger på samma ställe i alla versioner.
 */
const AREA_V8_FILL_ON = 798;

function areaSymbol(
  bytes: Bytes, at: number, end: number, variant: OcdVariant, warnings: WarningCollector
): Pick<AreaSymbol, "fill" | "hatches" | "pattern"> {
  const fillOn = variant.areaV8 ? bytes.u16(at + AREA_V8_FILL_ON) !== 0 : bytes.u8(at + AREA.fillOn) !== 0;
  const fill = fillOn ? bytes.u16(at + AREA.fillColor) : undefined;
  const hatches: HatchStyle[] = [];
  const hatchMode = bytes.u16(at + AREA.hatchMode);
  if (hatchMode === 1 || hatchMode === 2) {
    const color = bytes.u16(at + AREA.hatchColor);
    const width = bytes.u16(at + AREA.hatchWidth) * UNIT;
    // Rastrets avstånd: från version 9 mitt till mitt (OCAD «Distance»); i version 8 och tidigare mellanrummet mellan linjerna,
    // så linjebredden läggs till (som Mappers OcdFileImport: `line_spacing += line_width` för version ≤ 8).
    const spacing = bytes.u16(at + AREA.hatchDistance) * UNIT + (variant.areaV8 ? width : 0);
    const angles = [bytes.i16(at + AREA.hatchAngle1), ...(hatchMode === 2 ? [bytes.i16(at + AREA.hatchAngle2)] : [])];
    if (width > 0 && spacing > 0) for (const angle of angles) hatches.push({ color, width, spacing, angle: normalizeHatchAngle(angle / 10) });
  }
  // Mönster 1 = raka rader, 2 = varannan rad förskjuten en halv ruta. Det senare blir en dubbelt så hög ruta med
  // elementen två gånger, så att modellen bara behöver ett rakt rutnät.
  // Version 8 saknar FillOn/BorderOn som byte före mönstret: fälten ligger 2 byte tidigare (T2).
  let pattern: AreaSymbol["pattern"];
  const shift = variant.areaV8 ? -2 : 0;
  const structureMode = bytes.u8(at + AREA.structureMode + shift);
  if (structureMode === 1 || structureMode === 2) {
    const dx = bytes.u16(at + AREA.structureWidth + shift) * UNIT;
    const dy = bytes.u16(at + AREA.structureHeight + shift) * UNIT;
    const elements = readElements(bytes, at + variant.areaData.elements, bytes.u16(at + variant.areaData.dataSize), end, warnings);
    const angle = normalizeAngle(bytes.i16(at + AREA.structureAngle + shift) / 10);
    let irregular: NonNullable<AreaSymbol["pattern"]>["irregular"];
    if (!variant.areaV8 && variant.areaData.dataSize >= AREA.dataSize && bytes.u8(at + AREA.structureDraw) === 3) {
      const varX = bytes.u8(at + AREA.structureVarX);
      const varY = bytes.u8(at + AREA.structureVarY);
      const minDist = bytes.u16(at + AREA.structureMinDist) * UNIT;
      if (varX > 0 || varY > 0) {
        irregular = {
          jitterX: (varX / 100) * dx / 2,
          jitterY: (varY / 100) * dy / 2,
          ...(minDist > 0 ? { minDist } : {})
        };
      }
    }
    if (elements.length > 0 && dx > 0 && dy > 0) {
      pattern = structureMode === 1
        ? { elements, dx, dy, angle, ...(irregular ? { irregular } : {}) }
        : { elements: [...elements, ...elements.map(element => moveElement(element, dx / 2, -dy))], dx, dy: 2 * dy, angle, ...(irregular ? { irregular } : {}), shifted: true };
    }
  }
  return { fill, hatches, pattern };
}

function textSymbol(
  bytes: Bytes, at: number, end: number, type: number
): Pick<TextSymbol, "color" | "size" | "fontFamily" | "bold" | "italic" | "align" | "baseline" | "lineSpacing" | "framing"> {
  let align: TextSymbol["align"];
  let baseline: TextSymbol["baseline"];
  if (at + TEXT.alignment + 2 <= end) {
    const raw = bytes.u16(at + TEXT.alignment);
    const h = raw & 3;
    const v = (raw >> 2) & 3;
    if (h === 1) align = "center";
    else if (h === 2) align = "right";
    if (v === 1) baseline = "middle";
    else if (v === 2) baseline = "top";
  }
  let lineSpacing: number | undefined;
  if (at + TEXT.lineSpace + 2 <= end) {
    const raw = bytes.i16(at + TEXT.lineSpace);
    if (raw > 0) lineSpacing = raw / 100;
  }
  let framing: TextSymbol["framing"];
  if (type === SYMBOL_TYPE.text && at + TEXT.framingEnd <= end && bytes.u8(at + TEXT.frMode) === 2) {
    const frColor = bytes.i16(at + TEXT.frColor);
    const frWidth = bytes.i16(at + TEXT.frWidth) * UNIT;
    if (frColor >= 0 && frWidth > 0) framing = { color: frColor, width: 2 * frWidth };
  }
  return {
    color: bytes.u16(at + TEXT.color),
    size: (bytes.u16(at + TEXT.fontSize) / 10) * POINT_PER_PT,
    fontFamily: bytes.pascal(at + TEXT.fontName, TEXT.fontNameCapacity) || "Arial",
    bold: bytes.u16(at + TEXT.fontWeight) >= 600,
    italic: bytes.u8(at + TEXT.italic) !== 0,
    ...(align ? { align } : {}),
    ...(baseline ? { baseline } : {}),
    ...(lineSpacing !== undefined ? { lineSpacing } : {}),
    ...(framing ? { framing } : {})
  };
}
