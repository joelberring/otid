import type {
  CircleArc, DescriptionSuggestion, DetailCircle, NumberObstaclesData, PrintableSymbol, PrintSymbolOverride, SuggestOptions, SymbolCatalogEntry, TrainingMapPass
} from "@o-tid/course-setting";
import type { ColorAdjust, ColorUsage, MapColor, MapGeoreference, MapRotation, Point } from "@o-tid/map-file";
import type { Bounds } from "./course-setting-viewport";

/**
 * Steg 62 (ADR-0177): banläggningens karta ritas i en Worker ur kartfilen, utsnittet som syns i den upplösning som syns.
 * Kartfilen läses en gång; varje ny vy ger en ny bild (en äldre beställning som inte hunnit ritas hoppas över).
 */
export type MapRenderRequest =
  /** ADR-0223 del 3: `rotation` = banläggningens «Räta upp kartan» (kartan vrids när den läses, filen ändras inte). */
  | { readonly type: "load"; readonly bytes: ArrayBuffer; readonly fileName: string; readonly rotation?: MapRotation | undefined }
  | { readonly type: "render"; readonly id: number; readonly width: number; readonly height: number; readonly pxPerMm: number;
      readonly origin: Point;
      /** Steg 64: kartans färger enligt utskriftsprofilen (kartfilen ändras inte). */
      readonly colorAdjust?: Readonly<Record<number, ColorAdjust>> | undefined;
      /** BL-förslaget: bara dessa färger (id), och utan vit bakgrund (kartan över banan i tabellens ordning). */
      readonly onlyColors?: readonly number[] | undefined;
      readonly background?: boolean | undefined;
      /** Träningsläget (ADR-0192 beslut 9): kartan i pass med klippning och filter. */
      readonly passes?: readonly TrainingMapPass[] | undefined;
      /** ADR-0219 (K1): symbolerna (id) som inte ritas; bara kartprojektets Worker läser det. */
      readonly hiddenSymbols?: readonly string[] | undefined;
      /** Ägaren 2026-11-09: låsta lager som visas nedtonade (symbolernas id); bara kartprojektets Worker läser det. */
      readonly dimmedSymbols?: readonly string[] | undefined;
      /** Kartprojektets skisslager (ägaren 2026-11-15): symboler som är dolda i kartfilen men ritas; bara kartprojektets Worker. */
      readonly shownSymbols?: readonly string[] | undefined;
      /** Förhandsvisning/utskrift: koda bilden som PNG-Blob i Workern (`convertToBlob`) i stället för på huvudtråden. */
      readonly asPng?: boolean | undefined;
      /** Tryckläget steg 2: symbolernas mått enligt utskriftsprofilen (bara ritningen; ringklipp och förslag har kartfilens mått). */
      readonly symbols?: readonly PrintSymbolOverride[] | undefined }
  /** Tryckläget steg 2: kartans symboler med nuvarande mått (`printableSymbols`), för symbolmåtten i utskriftsprofilen. */
  | { readonly type: "printableSymbols"; readonly id: number }
  /** Träningsläget: kartans symboler med grupp och antal (symbolfiltrets val per symbol). */
  | { readonly type: "symbols"; readonly id: number }
  /** Ringklipp (ADR-0180 beslut 10): detaljgapen för ringarna, räknade på kartfilen som redan är inläst. */
  | { readonly type: "detailGaps"; readonly id: number; readonly circles: readonly DetailCircle[]; readonly sprint: boolean;
      /** ADR-0211 beslut 4: kontrollerna vars nummer placeras; svaret får kartans hinder för numren. */
      readonly points?: readonly { readonly id: string; readonly at: Point }[] | undefined }
  /** ADR-0223 del 3: «Räta upp kartan» – nordlinjernas lutning och dagens magnetiska nord i kartfilen (utan vridning). */
  | { readonly type: "north"; readonly id: number }
  /** ADR-0180 beslut 13: förslag på kontrollbeskrivning för punkterna (kontrollens id och läge). */
  | { readonly type: "suggest"; readonly id: number; readonly points: readonly SuggestPoint[]; readonly options: SuggestOptions };

export interface MapNorth {
  readonly lines?: { readonly degrees: number; readonly lines: number } | undefined;
  readonly magnetic?: number | undefined;
  /** Kartfilens mitt (originalkartans mm): vridpunkten när vinkeln sätts första gången. */
  readonly center?: Point | undefined;
}

export interface SuggestPoint { readonly id: string; readonly at: Point }
export type SuggestionsByControl = Readonly<Record<string, readonly DescriptionSuggestion[]>>;

export type MapRenderErrorCode = "NOT_A_MAP_FILE" | "UNSUPPORTED_VERSION" | "TRUNCATED" | "INVALID" | "EMPTY" | "NO_CANVAS" | "FAILED";

export type MapRenderResponse =
  | { readonly type: "loaded"; readonly bounds: Bounds; readonly scale: number; readonly georeference: MapGeoreference | null;
      /** Steg 64: kartfilens färger (utskriftsprofilen och förhandskontrollen). */
      readonly colors: readonly MapColor[];
      /** BL-förslaget: vad varje färg används till (`colorUsage`). */
      readonly usage?: ReadonlyMap<number, ColorUsage> | undefined }
  | { readonly type: "rendered"; readonly id: number; readonly bitmap: ImageBitmap }
  | { readonly type: "renderedPng"; readonly id: number; readonly blob: Blob }
  /** Tomt när kartan inte är inläst; `failed` när uträkningen misslyckades (ringarna ritas då hela och editorn säger det). */
  | { readonly type: "detailGaps"; readonly id: number; readonly gaps: Readonly<Record<string, readonly CircleArc[]>>; readonly failed?: boolean;
      readonly obstacles?: Readonly<Record<string, NumberObstaclesData>> | undefined }
  /** Tomt när kartan inte är inläst; `failed` när uträkningen misslyckades (editorn säger det). */
  | { readonly type: "suggestions"; readonly id: number; readonly suggestions: SuggestionsByControl; readonly failed?: boolean }
  | { readonly type: "symbols"; readonly id: number; readonly symbols: readonly SymbolCatalogEntry[] }
  /**
   * Kartfilens nordlinjer (lutning medurs, antal linjer) och hur många grader moturs kartan behöver vridas för att peka mot
   * dagens magnetiska nord ur georeferensen (`magnetic`); saknas när kartan inte har dem.
   */
  | { readonly type: "north"; readonly id: number; readonly facts: MapNorth }
  /** Tomt när kartan inte är inläst. */
  | { readonly type: "printableSymbols"; readonly id: number; readonly symbols: readonly PrintableSymbol[] }
  | { readonly type: "error"; readonly code: MapRenderErrorCode };

/** Bildens största sida i pixlar (webbläsarnas gräns för en canvas med marginal). */
export const MAX_RENDER_SIDE = 4096;

/** Workern sedd från sidan: `load` en gång, sedan `render` för varje ny vy; bara det senaste svaret används. */
export class MapRenderSession {
  private readonly worker: Worker;
  private latest = 0;
  private onRendered: ((id: number, bitmap: ImageBitmap) => void) | undefined;
  private onRenderedPng: ((id: number, blob: Blob) => void) | undefined;
  private latestGaps = 0;
  private onGaps: ((gaps: Readonly<Record<string, readonly CircleArc[]>>, failed: boolean, obstacles: Readonly<Record<string, NumberObstaclesData>>) => void) | undefined;
  private latestSuggest = 0;
  private onSuggestions: ((suggestions: SuggestionsByControl, failed: boolean) => void) | undefined;
  private latestSymbols = 0;
  private onSymbols: ((symbols: readonly SymbolCatalogEntry[]) => void) | undefined;
  private latestNorth = 0;
  private onNorth: ((facts: MapNorth) => void) | undefined;
  private latestPrintable = 0;
  private onPrintable: ((symbols: readonly PrintableSymbol[]) => void) | undefined;

  constructor(createWorker: () => Worker, private readonly onLoaded: (bounds: Bounds, scale: number, georeference: MapGeoreference | null,
    colors: readonly MapColor[], usage: ReadonlyMap<number, ColorUsage>) => void,
    private readonly onError: (code: MapRenderErrorCode) => void) {
    this.worker = createWorker();
    this.worker.onmessage = (event: MessageEvent<MapRenderResponse>) => {
      const message = event.data;
      if (message.type === "loaded") this.onLoaded(message.bounds, message.scale, message.georeference, message.colors, message.usage ?? new Map());
      else if (message.type === "error") this.onError(message.code);
      else if (message.type === "detailGaps") { if (message.id === this.latestGaps) this.onGaps?.(message.gaps, message.failed === true, message.obstacles ?? {}); }
      else if (message.type === "suggestions") { if (message.id === this.latestSuggest) this.onSuggestions?.(message.suggestions, message.failed === true); }
      else if (message.type === "north") { if (message.id === this.latestNorth) this.onNorth?.(message.facts); }
      else if (message.type === "symbols") { if (message.id === this.latestSymbols) this.onSymbols?.(message.symbols); }
      else if (message.type === "printableSymbols") { if (message.id === this.latestPrintable) this.onPrintable?.(message.symbols); }
      else if (message.type === "renderedPng") { if (message.id === this.latest && this.onRenderedPng) this.onRenderedPng(message.id, message.blob); }
      else if (message.id === this.latest && this.onRendered) this.onRendered(message.id, message.bitmap);
      else message.bitmap.close();
    };
    this.worker.onerror = event => { event.preventDefault(); this.onError("FAILED"); };
  }

  load(bytes: ArrayBuffer, fileName: string, rotation?: MapRotation) {
    this.worker.postMessage({ type: "load", bytes, fileName, ...(rotation ? { rotation } : {}) } satisfies MapRenderRequest, [bytes]);
  }

  render(request: Omit<Extract<MapRenderRequest, { type: "render" }>, "type" | "id">, onRendered: (id: number, bitmap: ImageBitmap) => void): number {
    const id = ++this.latest;
    this.onRenderedPng = undefined;
    this.onRendered = onRendered;
    this.worker.postMessage({ type: "render", id, ...request } satisfies MapRenderRequest);
    return id;
  }

  /** Ritar vyn och PNG-kodar den direkt i Workern (`asPng: true`) så huvudtråden slipper `<canvas>.toBlob`. */
  renderPng(request: Omit<Extract<MapRenderRequest, { type: "render" }>, "type" | "id" | "asPng">, onRendered: (id: number, blob: Blob) => void): number {
    const id = ++this.latest;
    this.onRendered = undefined;
    this.onRenderedPng = onRendered;
    this.worker.postMessage({ type: "render", id, ...request, asPng: true } satisfies MapRenderRequest);
    return id;
  }

  /** Detaljgapen för ringarna och hindren för numren; bara svaret på den senaste beställningen används. */
  detailGaps(circles: readonly DetailCircle[], sprint: boolean,
    onGaps: (gaps: Readonly<Record<string, readonly CircleArc[]>>, failed: boolean, obstacles: Readonly<Record<string, NumberObstaclesData>>) => void,
    points?: readonly { readonly id: string; readonly at: Point }[]): void {
    const id = ++this.latestGaps;
    this.onGaps = onGaps;
    this.worker.postMessage({ type: "detailGaps", id, circles, sprint, ...(points ? { points } : {}) } satisfies MapRenderRequest);
  }

  /** Förslag på kontrollbeskrivning för punkterna; bara svaret på den senaste beställningen används. */
  suggest(points: readonly SuggestPoint[], options: SuggestOptions, onSuggestions: (suggestions: SuggestionsByControl, failed: boolean) => void): void {
    const id = ++this.latestSuggest;
    this.onSuggestions = onSuggestions;
    this.worker.postMessage({ type: "suggest", id, points, options } satisfies MapRenderRequest);
  }

  /** ADR-0223 del 3: kartfilens nordlinjer och dagens magnetiska nord (utan vridning). */
  north(onNorth: (facts: MapNorth) => void): void {
    const id = ++this.latestNorth;
    this.onNorth = onNorth;
    this.worker.postMessage({ type: "north", id } satisfies MapRenderRequest);
  }

  /** Kartans symboler (träningslägets symbolfilter); bara svaret på den senaste beställningen används. */
  symbols(onSymbols: (symbols: readonly SymbolCatalogEntry[]) => void): void {
    const id = ++this.latestSymbols;
    this.onSymbols = onSymbols;
    this.worker.postMessage({ type: "symbols", id } satisfies MapRenderRequest);
  }

  /** Kartans symboler med mått för utskriftsprofilens symbolmått; bara svaret på den senaste beställningen används. */
  printableSymbols(onSymbols: (symbols: readonly PrintableSymbol[]) => void): void {
    const id = ++this.latestPrintable;
    this.onPrintable = onSymbols;
    this.worker.postMessage({ type: "printableSymbols", id } satisfies MapRenderRequest);
  }

  close() { this.onPrintable = undefined; this.onSymbols = undefined; this.onRendered = undefined; this.onRenderedPng = undefined; this.onGaps = undefined; this.onSuggestions = undefined; this.worker.terminate(); }
}
