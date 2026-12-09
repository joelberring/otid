import type { OverprintPrimitive } from "@o-tid/course-setting";
import {
  epsgName, worldFileExtension, worldFileParameters, worldFileText, type MapGeoreference, type MapRotation, type WorldFileImageSize
} from "@o-tid/map-file";
import { MAX_RENDER_SIDE, MapRenderSession } from "./course-setting-map-protocol";
import { drawOverprint } from "./course-setting-draw";

/**
 * Ägaren 2026-12-09: banläggningens Fil → «Exportera karta som bild med världsfil (Livelox)». Kartan ritas med samma Worker
 * som banläggningen (`drawMap`), i rutor om högst `MAX_RENDER_SIDE` px som läggs ihop i en canvas, och kodas som PNG eller JPEG.
 * Bilden, världsfilen (.pgw/.jgw, `worldFileParameters`) och en kort läsmig med koordinatsystemet blir en zip.
 */
export type WorldFileFormat = "png" | "jpg";

/** Filnamnens stam: kartfilens namn utan ändelse och upplösningen, t.ex. `Skogen-200dpi`. */
export function worldFileStem(mapFileName: string | undefined, dpi: number): string {
  const name = (mapFileName ?? "").replace(/\.[^.]*$/, "").trim().replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 80) || "karta";
  return `${name}-${dpi}dpi`;
}

/** Rutorna (pixlar i den stora bilden) som Workern ritar en i taget. */
export function worldFileTiles(width: number, height: number, side = MAX_RENDER_SIDE): { x: number; y: number; width: number; height: number }[] {
  const tiles: { x: number; y: number; width: number; height: number }[] = [];
  for (let y = 0; y < height; y += side) for (let x = 0; x < width; x += side) {
    tiles.push({ x, y, width: Math.min(side, width - x), height: Math.min(side, height - y) });
  }
  return tiles;
}

/** En Worker med kartfilen inläst (egen, så att banläggningens kartvy inte störs). Rejectar om filen inte kan läsas. */
export function openWorldFileSession(createWorker: () => Worker, file: { bytes: ArrayBuffer; fileName: string },
  rotation: MapRotation | undefined): Promise<MapRenderSession> {
  return new Promise((resolve, reject) => {
    const session: MapRenderSession = new MapRenderSession(createWorker, () => resolve(session), code => {
      session.close();
      reject(new Error(`Kartan kunde inte läsas (${code})`));
    });
    session.load(file.bytes, file.fileName, rotation);
  });
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Ritar hela bilden: kartan i rutor och, om `overprint` finns, banan ovanpå. `onProgress` får andelen klara rutor.
 * `renderTile` är Workerns ritning (`MapRenderSession.render`) och kan bytas i test.
 */
export async function drawWorldFileImage(context: Canvas2D, size: WorldFileImageSize,
  renderTile: (request: { width: number; height: number; pxPerMm: number; origin: { x: number; y: number } }) => Promise<CanvasImageSource & { close?: () => void }>,
  options: { overprint?: readonly OverprintPrimitive[] | undefined; onProgress?: ((fraction: number) => void) | undefined } = {}) {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size.width, size.height);
  const tiles = worldFileTiles(size.width, size.height);
  for (const [index, tile] of tiles.entries()) {
    const origin = { x: size.origin.x + tile.x / size.pxPerMm, y: size.origin.y - tile.y / size.pxPerMm };
    const image = await renderTile({ width: tile.width, height: tile.height, pxPerMm: size.pxPerMm, origin });
    context.drawImage(image, tile.x, tile.y);
    image.close?.();
    options.onProgress?.((index + 1) / tiles.length);
  }
  // Kontrollbeskrivningen på kartan hoppas över (vägvalstjänsten visar banan, inte papperet).
  const overprint = options.overprint?.filter(primitive => primitive.kind !== "description") ?? [];
  if (overprint.length > 0) {
    drawOverprint(context, { centerX: size.origin.x + size.width / 2 / size.pxPerMm, centerY: size.origin.y - size.height / 2 / size.pxPerMm,
      pxPerMm: size.pxPerMm, width: size.width, height: size.height }, overprint);
  }
}

/** En ruta ur Workern som bild. */
export function renderTileWith(session: MapRenderSession) {
  return (request: { width: number; height: number; pxPerMm: number; origin: { x: number; y: number } }) =>
    new Promise<ImageBitmap>(resolve => { session.render(request, (_id, bitmap) => resolve(bitmap)); });
}

/** Läsmig i zip-filen: koordinatsystem, skala och upplösning. */
export function worldFileReadme(input: { georeference: MapGeoreference; size: WorldFileImageSize; imageName: string; worldName: string }): string {
  const { georeference, size } = input;
  const crs = georeference.crs.kind === "EPSG"
    ? `EPSG:${georeference.crs.code}${epsgName(georeference.crs.code) ? ` (${epsgName(georeference.crs.code)})` : ""}`
    : `okänt / unknown: ${georeference.crs.description}`;
  return [
    "O-Tid: karta som bild med världsfil / map image with world file",
    "",
    `Bild / image: ${input.imageName} (${size.width} × ${size.height} px, ${size.dpi} dpi)`,
    `Världsfil / world file: ${input.worldName}`,
    `Koordinatsystem / coordinate system: ${crs}`,
    `Kartans skala / map scale: 1:${georeference.scale}`,
    "",
    "Livelox: ladda upp bilden med världsfilen och välj koordinatsystemet ovan. Banorna läses ur IOF XML.",
    "Livelox: upload the image with its world file and choose the coordinate system above. Courses come from IOF XML."
  ].join("\r\n") + "\r\n";
}

/** Bilden, världsfilen och läsmig som zip (ingen komprimering: PNG och JPEG är redan packade). */
export async function worldFileZip(input: { image: Blob; format: WorldFileFormat; stem: string; georeference: MapGeoreference; size: WorldFileImageSize })
  : Promise<{ fileName: string; bytes: Uint8Array }> {
  const imageName = `${input.stem}.${input.format}`, worldName = `${input.stem}.${worldFileExtension(input.format)}`;
  const world = worldFileText(worldFileParameters(input.georeference, input.size));
  const encoder = new TextEncoder();
  const { zipSync } = await import("fflate");
  const bytes = zipSync({
    [imageName]: new Uint8Array(await input.image.arrayBuffer()),
    [worldName]: encoder.encode(world),
    [`${input.stem}-lasmig.txt`]: encoder.encode(worldFileReadme({ georeference: input.georeference, size: input.size, imageName, worldName }))
  }, { level: 0 });
  return { fileName: `${input.stem}.zip`, bytes };
}

/** Kodar canvasen som PNG eller JPEG (kvalitet 0,92). Null när webbläsaren inte orkar (för stor bild). */
export function encodeCanvas(canvas: HTMLCanvasElement, format: WorldFileFormat): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, format === "png" ? "image/png" : "image/jpeg", 0.92));
}
