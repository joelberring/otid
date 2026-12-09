/**
 * Kartan som bild med världsfil (ägaren 2026-12-09, för Livelox och liknande vägvalstjänster): bildens storlek i en vald
 * upplösning och världsfilens sex rader i kartans projicerade koordinatsystem.
 *
 * Världsfilen (ESRI): X = A·kolumn + B·rad + C, Y = D·kolumn + E·rad + F, där (kolumn, rad) är pixelns index och (C, F) är
 * mitten av den övre vänstra pixeln. Raderna står i ordningen A, D, B, E, C, F. Med grivation (kartans rutnät vridet mot
 * papperet, eller banläggningens «Räta upp kartan») blir B och D skilda från noll.
 */
import { mapPointToProjected } from "./georef";
import type { MapGeoreference, Point } from "./model";

/** Högst så många pixlar per sida (som `MAX_RENDER_SIDE` för kartbilden). */
export const WORLD_FILE_MAX_SIDE = 16_000;
/** Högst så många pixlar i bilden: 80 miljoner ≈ 320 MB i webbläsarens canvas innan bilden kodas. */
export const WORLD_FILE_MAX_PIXELS = 80_000_000;
/** Vit kant runt kartans objekt (mm). */
export const WORLD_FILE_MARGIN_MM = 2;

export interface WorldFileImageSize {
  readonly width: number;
  readonly height: number;
  /** Upplösningen som bilden får (heltal); lägre än den önskade när bilden annars blivit för stor. */
  readonly dpi: number;
  /** = dpi / 25,4. */
  readonly pxPerMm: number;
  /** Kartans punkt (mm, y uppåt) i bildens övre vänstra hörn (pixelns kant, inte mitt). */
  readonly origin: Point;
  readonly reduced: boolean;
}

/**
 * Bildens storlek för kartans yta (`bounds` plus kant) i `dpi` (kartans mm på papper). Blir bilden större än gränserna sänks
 * upplösningen till närmaste heltal dpi som ryms. Undefined utan yta.
 */
export function worldFileImageSize(bounds: { minX: number; minY: number; maxX: number; maxY: number } | null | undefined, dpi: number,
  limits: { maxSide?: number; maxPixels?: number } = {}): WorldFileImageSize | undefined {
  if (!bounds || !(dpi > 0)) return undefined;
  const maxSide = limits.maxSide ?? WORLD_FILE_MAX_SIDE, maxPixels = limits.maxPixels ?? WORLD_FILE_MAX_PIXELS;
  const widthMm = Math.max(1, bounds.maxX - bounds.minX + 2 * WORLD_FILE_MARGIN_MM);
  const heightMm = Math.max(1, bounds.maxY - bounds.minY + 2 * WORLD_FILE_MARGIN_MM);
  const sizeAt = (chosen: number) => {
    const pxPerMm = chosen / 25.4;
    return { pxPerMm, width: Math.ceil(widthMm * pxPerMm), height: Math.ceil(heightMm * pxPerMm) };
  };
  const fits = (size: { width: number; height: number }) => size.width <= maxSide && size.height <= maxSide && size.width * size.height <= maxPixels;
  let chosen = Math.round(dpi);
  let size = sizeAt(chosen);
  if (!fits(size)) {
    const largest = Math.min(maxSide / widthMm, maxSide / heightMm, Math.sqrt(maxPixels / (widthMm * heightMm))) * 25.4;
    chosen = Math.floor(largest);
    size = sizeAt(chosen);
    while (chosen > 1 && !fits(size)) { chosen -= 1; size = sizeAt(chosen); }
    if (chosen < 1 || !fits(size)) return undefined;
  }
  return { ...size, dpi: chosen, origin: { x: bounds.minX - WORLD_FILE_MARGIN_MM, y: bounds.maxY + WORLD_FILE_MARGIN_MM },
    reduced: chosen < Math.round(dpi) };
}

/** Världsfilens sex värden i filens ordning: A, D, B, E, C, F. */
export type WorldFileParameters = readonly [a: number, d: number, b: number, e: number, c: number, f: number];

/** Kartans mm för mitten av pixeln (kolumn, rad). */
function pixelCenterMm(image: { pxPerMm: number; origin: Point }, column: number, row: number): Point {
  return { x: image.origin.x + (column + 0.5) / image.pxPerMm, y: image.origin.y - (row + 0.5) / image.pxPerMm };
}

/**
 * Världsfilen för en bild av kartan (`pxPerMm`, `origin` som `worldFileImageSize`) ur kartans georeferens. Avbildningen
 * kartans mm → projicerade meter är affin (`mapPointToProjected`), så tre pixelmitt räcker: (0, 0), (1, 0) och (0, 1).
 */
export function worldFileParameters(georeference: MapGeoreference, image: { pxPerMm: number; origin: Point }): WorldFileParameters {
  const corner = mapPointToProjected(georeference, pixelCenterMm(image, 0, 0));
  const right = mapPointToProjected(georeference, pixelCenterMm(image, 1, 0));
  const down = mapPointToProjected(georeference, pixelCenterMm(image, 0, 1));
  return [right.easting - corner.easting, right.northing - corner.northing, down.easting - corner.easting, down.northing - corner.northing,
    corner.easting, corner.northing];
}

/** Projicerade koordinater för pixelindex (kolumn, rad; heltal = pixelns mitt) enligt världsfilen. */
export function worldFilePoint(parameters: WorldFileParameters, column: number, row: number): { easting: number; northing: number } {
  const [a, d, b, e, c, f] = parameters;
  return { easting: a * column + b * row + c, northing: d * column + e * row + f };
}

/** Ett tal med högst tio decimaler, utan onödiga nollor och utan "-0". */
function number(value: number): string {
  const rounded = Number(value.toFixed(10));
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/** Världsfilens text: sex rader (A, D, B, E, C, F), radslut CRLF som OCAD och de flesta GIS-program skriver. */
export function worldFileText(parameters: WorldFileParameters): string {
  return parameters.map(number).join("\r\n") + "\r\n";
}

/** Världsfilens filändelse för bilden: .pgw för PNG, .jgw för JPEG. */
export function worldFileExtension(format: "png" | "jpg"): "pgw" | "jgw" {
  return format === "png" ? "pgw" : "jgw";
}

const SWEREF99_LOCAL: Readonly<Record<number, string>> = {
  3007: "12 00", 3008: "13 30", 3009: "15 00", 3010: "16 30", 3011: "18 00", 3012: "14 15",
  3013: "15 45", 3014: "17 15", 3015: "18 45", 3016: "20 15", 3017: "21 45", 3018: "23 15"
};

/** Namnet på ett koordinatsystem som O-Tid känner (`isSupportedEpsg`), annars undefined. */
export function epsgName(code: number): string | undefined {
  if (code === 3006) return "SWEREF 99 TM";
  const local = SWEREF99_LOCAL[code];
  if (local) return `SWEREF 99 ${local}`;
  if (code === 3021) return "RT 90 2.5 gon V";
  if (code >= 32601 && code <= 32660) return `WGS 84 / UTM ${code - 32600}N`;
  if (code >= 32701 && code <= 32760) return `WGS 84 / UTM ${code - 32700}S`;
  if (code >= 25828 && code <= 25838) return `ETRS89 / UTM ${code - 25800}N`;
  return undefined;
}
