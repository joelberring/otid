/// <reference lib="webworker" />
import {
  computeNumberObstacles, detailCircleGaps, drawTrainingMap, printableSymbols, suggestAt, symbolCatalog, type DescriptionSuggestion
} from "@o-tid/course-setting";
import {
  colorUsage, MapFileError, mapNorthFacts, northLineTilt, readMapFile, rotateParsedMap, type MapGeoreference, type MapRotation, type ParsedMap
} from "@o-tid/map-file";
import { PrintedMapCache } from "./printed-map-cache";
import { MAX_RENDER_SIDE, type MapRenderRequest, type MapRenderResponse } from "./course-setting-map-protocol";

/**
 * Steg 62 (ADR-0177): banläggningens karta i arrangörens webbläsare. Kartfilen läses en gång; varje vy ritas med
 * `drawMap` i en OffscreenCanvas och skickas som bild. Beställningar köas inte: ritas en vy medan en nyare kommer, hoppas
 * mellanliggande över.
 */
declare const self: DedicatedWorkerGlobalScope;

const post = (message: MapRenderResponse, transfer: Transferable[] = []) => self.postMessage(message, transfer);
let map: ParsedMap | undefined;
/** ADR-0223 del 3: vridningen kartan lästes med, och kartfilens egen georeferens och mitt (utan vridning). */
let loadedRotation: MapRotation | undefined;
let fileGeoreference: MapGeoreference | null = null;
let fileCenter: { x: number; y: number } | undefined;
let queued: Extract<MapRenderRequest, { type: "render" }> | undefined;
let drawing = false;
/** Tryckläget steg 2: kartan med profilens symbolmått, bara för att rita (ringklipp och förslag har `map`). */
const printedMaps = new PrintedMapCache();

async function render(request: Extract<MapRenderRequest, { type: "render" }>) {
  if (!map) return;
  const width = Math.max(1, Math.min(MAX_RENDER_SIDE, Math.round(request.width)));
  const height = Math.max(1, Math.min(MAX_RENDER_SIDE, Math.round(request.height)));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) { post({ type: "error", code: "NO_CANVAS" }); return; }
  // Träningsläget (ADR-0192): passen med klippning och filter; utan pass som vanligt.
  // ADR-0218: bara objekten som når in i bilden planeras och ritas (rumsligt index, byggt en gång per karta).
  drawTrainingMap(context, printedMaps.get(map, request.symbols), { pxPerMm: request.pxPerMm, origin: request.origin, cull: true, ...(request.colorAdjust ? { colorAdjust: request.colorAdjust } : {}),
    ...(request.onlyColors ? { onlyColors: new Set(request.onlyColors) } : {}), ...(request.background === false ? { background: false } : {}) }, request.passes);
  if (request.asPng) {
    const blob = await canvas.convertToBlob({ type: "image/png" });
    post({ type: "renderedPng", id: request.id, blob });
    return;
  }
  const bitmap = canvas.transferToImageBitmap();
  post({ type: "rendered", id: request.id, bitmap }, [bitmap]);
}

/** Ritar den senaste beställningen; nya som kommer under tiden ersätter varandra. */
function drain() {
  if (drawing) return;
  drawing = true;
  setTimeout(() => {
    void (async () => {
      try {
        const next = queued;
        queued = undefined;
        if (next) await render(next);
      } catch (error) {
        console.error("Kartan kunde inte ritas", error);
        post({ type: "error", code: "FAILED" });
      } finally {
        drawing = false;
        if (queued) drain();
      }
    })();
  }, 0);
}

self.onmessage = (event: MessageEvent<MapRenderRequest>) => {
  const request = event.data;
  if (request.type === "render") { queued = request; drain(); return; }
  if (request.type === "detailGaps") {
    // Ringklippen (ADR-0180 beslut 10): kartan är redan inläst här; första gången indexeras den (sparas per karta).
    let gaps = {}, failed = false, obstacles = {};
    try { if (map && request.circles.length > 0) gaps = detailCircleGaps(map, request.circles, { sprint: request.sprint }); }
    catch (error) { console.error("Ringklippen kunde inte räknas", error); failed = true; }
    // Kartans hinder för numren (ADR-0211 beslut 4); fel här gör bara att numren placeras som förut.
    try { if (map && request.points) obstacles = computeNumberObstacles(map, request.points); }
    catch (error) { console.error("Hindren för numren kunde inte räknas", error); }
    post({ type: "detailGaps", id: request.id, gaps, failed, obstacles });
    return;
  }
  if (request.type === "symbols") {
    post({ type: "symbols", id: request.id, symbols: map ? symbolCatalog(map) : [] });
    return;
  }
  if (request.type === "printableSymbols") {
    post({ type: "printableSymbols", id: request.id, symbols: map ? printableSymbols(map) : [] });
    return;
  }
  if (request.type === "north") {
    // Lutningen i den vridna kartan plus vridningen = lutningen i kartfilen.
    const tilt = map ? northLineTilt(map) : undefined, turned = loadedRotation?.degrees ?? 0;
    let magnetic: number | undefined;
    try { magnetic = fileGeoreference ? mapNorthFacts(fileGeoreference, new Date())?.difference : undefined; }
    catch (error) { console.error("Missvisningen kunde inte räknas", error); }
    post({ type: "north", id: request.id, facts: { ...(tilt ? { lines: { degrees: Math.round((tilt.degrees + turned) * 100) / 100, lines: tilt.lines } } : {}),
      ...(magnetic !== undefined ? { magnetic: Math.round(magnetic * 100) / 100 } : {}), ...(fileCenter ? { center: fileCenter } : {}) } });
    return;
  }
  if (request.type === "suggest") {
    // ADR-0180 beslut 13: förslagen på kartfilen som redan är inläst (indexeras första gången, sparas per karta).
    const suggestions: Record<string, DescriptionSuggestion[]> = {};
    let failed = false;
    try { if (map) for (const point of request.points) suggestions[point.id] = suggestAt(map, point.at, request.options); }
    catch (error) { console.error("Förslagen på kontrollbeskrivning kunde inte räknas", error); failed = true; }
    post({ type: "suggestions", id: request.id, suggestions, failed });
    return;
  }
  try {
    // ADR-0223 del 3: banläggningens vridning («Räta upp kartan»); georeferensen och ytan följer med.
    const file = readMapFile(new Uint8Array(request.bytes), request.fileName);
    fileGeoreference = file.georeference;
    fileCenter = file.bounds ? { x: (file.bounds.minX + file.bounds.maxX) / 2, y: (file.bounds.minY + file.bounds.maxY) / 2 } : undefined;
    loadedRotation = request.rotation;
    map = rotateParsedMap(file, request.rotation);
    if (!map.bounds || map.objects.length === 0) { post({ type: "error", code: "EMPTY" }); return; }
    post({ type: "loaded", bounds: map.bounds, scale: map.scale, georeference: map.georeference, colors: map.colors, usage: colorUsage(map) });
  } catch (error) {
    // Ett läsfel är ett begripligt besked till arrangören; allt annat loggas i webbläsarens konsol.
    if (error instanceof MapFileError) post({ type: "error", code: error.code });
    else { console.error("Kartfilen kunde inte läsas", error); post({ type: "error", code: "FAILED" }); }
  }
};
