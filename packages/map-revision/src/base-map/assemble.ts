import { maxOf, minOf, type MapGeoreference, type MapObject, type ParsedMap, type Point } from "@o-tid/map-file";
import { importLayers, isSprintNorm, mapNorm, parseDxf, parseGeoJson, symbolObjectKind, VectorParseError, type MapBox, type SourceData } from "../index";
import { mergeCandidates } from "./candidate-merge";
import { computeCandidates, suggestedMapping, type CandidateSymbol, type SprintCleanOutcome } from "./candidates";
import { SPRINT_BUILT_METRES } from "../sprint-clean";
import { splitLargeAreas } from "../area-split";
import { clearContours, detectBaseMapEngine, heightFieldFrom, suggestedClear, type BaseMapEngine, type ClearSettings, type HeightGrid } from "./clear-contours";
import { clearCutFeatures, type ClearCut } from "./clear-cuts";
import { tickDepressions } from "./depressions";
import { DEFAULT_HILL_LEVEL, findHills, hillLimitsAt, settleHills } from "./hill-search";
import { marshOnFloor } from "./marsh-floor";
import { choosePits, confirmEnginePits, DEFAULT_PIT_LEVEL, findPits, PIT_LAYERS, pitFeatures, pitLimitsAt, smoothedHeights } from "./pit-search";
import type { SoilArea } from "./soil";
import { landCoverFeatures, type LandCoverGrid } from "./land-cover";
import { calmFlatContours, flatLimitsAt, flatSlopeFrom, type PixelAffine, type SlopeGrid } from "./flat-contours";
import { cliffFeatures, cliffLimitsAt, defaultCliffLimits, readCliffCandidates } from "./cliff-choice";
import { alignCliffsToContours } from "./cliff-contour-fit";
import { chooseKnollCandidates, deduplicateKnollFeatures, KNOLL_DEDUP_METERS, knollFeatures, knollLimitsAt, readKnollCandidates } from "./knoll-choice";
import { mergeBaseMap } from "./merge";
import { maxSummitRingArea } from "./small-rings";
import { primaryForMerge, type PrimaryArea, type PrimaryKind, type PrimaryOutcome } from "./primary-source";
import { DEFAULT_ROCK_LEVEL, rockAreasOfJob, withRockAreas } from "./rock-choice";
import type { PhotoPixels } from "./photo-interpret";

/**
 * Ägaren 2026-11-13 («AI:n lägger in grundkartan»): hela vägen från laserjobbets filer till objekten som läggs i kartan, i
 * samma steg och med samma förval som när en människa trycker «Hämta grundkartan» och «Lägg in N objekt i kartan» i
 * webben: filerna tolkas, sätts ihop med OpenStreetMap och hyggena (`mergeBaseMap`), lagren får symbolerna som importen
 * föreslår ur namnen, och kandidaterna räknas ut (`computeCandidates`: kartans mm, klippta mot kartan och etappen, utanför
 * det bebyggda, generaliserade efter normen). Ren kod utan I/O.
 *
 * Skillnader mot webben: sparade lagerprofiler används inte (bara förslagen ur lagernamnen), och inget lager väljs bort.
 * Kurvorna på flack mark lugnas med samma förval som i webben när jobbets fuktdjup följer med (`flat`).
 */
type Ring = readonly Point[];

/** Områdets omslutande rektangel med en tiondel marginal (kartvyn för en ny tom karta). */
export function areaBounds(area: readonly Ring[]): MapBox {
  const points = area.flat();
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  const minX = minOf(xs), maxX = maxOf(xs), minY = minOf(ys), maxY = maxOf(ys);
  const margin = Math.max(maxX - minX, maxY - minY) * 0.1;
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}

/** Rutan som kandidaterna klipps mot, som i editorn: grundfilens utbredning, eller området när grundfilen är tom. */
export function editorBounds(base: Pick<ParsedMap, "bounds" | "objects">, area: readonly Ring[] | null | undefined): MapBox {
  return base.objects.length === 0 && area?.[0]?.length ? areaBounds(area) : base.bounds ?? { minX: -100, minY: -100, maxX: 100, maxY: 100 };
}

/** Kartans symboler som importen ser dem: de som inte är gömda, i palettens ordning (efter numret). */
export function candidateSymbols(map: Pick<ParsedMap, "symbols">): CandidateSymbol[] {
  return [...map.symbols.values()].filter(symbol => !symbol.hidden)
    .map(symbol => [symbol.id, symbol.code.text, symbolObjectKind(map, symbol), symbol.name] as const)
    .sort((a, b) => a[1].localeCompare(b[1], "sv", { numeric: true }));
}

export interface BaseMapAssemblyInput {
  /** Jobbets filer i `baseMapOutputs` ordning, som text. */
  readonly parts: readonly { readonly name: string; readonly body: string }[];
  /** OpenStreetMap för jobbets ruta (longitud, latitud); utelämnat = gick inte att hämta. */
  readonly osm?: SourceData | undefined;
  /** Skogsstyrelsens hyggen för rutan; utelämnat = gick inte att hämta. */
  readonly cuts?: readonly ClearCut[] | undefined;
  /** SGU:s jordarter för rutan (ingen sankmark på sand och grus); utelämnat = gick inte att hämta. */
  readonly soil?: readonly SoilArea[] | undefined;
  /** NMD:s marktäckedata för rutan (ägaren 2026-11-17); utelämnat = gick inte att hämta. */
  readonly landCover?: LandCoverGrid | undefined;
  /** Dagens datum (ÅÅÅÅ-MM-DD) och laserskanningens, för hyggenas ålder. */
  readonly today: string;
  readonly scannedAt: string | null;
  /** Mängden små kullar och branter på skalan 1–10 med jobbets `kullar.geojson` och `brantlinjer.geojson` (reglagen i webben). */
  readonly knolls?: { readonly level: number; readonly body: string } | undefined;
  readonly cliffs?: { readonly level: number; readonly body: string } | undefined;
  /**
   * Motorn som skapade kurvorna (`"otidgeo"` eller `"pullautin"`). Utelämnat = känns igen automatiskt ur `kurvor.dxf` /
   * `formlinjer.dxf` (`999\notidgeo`) och faller annars tillbaka på `"pullautin"`. För `otidgeo` är terrängadaptiv
   * utjämning och hjälpkurveurval redan utförda, så `clearContours` får förvalet avstängt och `calmFlatContours` hoppas över
   * om det inte begärts uttryckligen.
   */
  readonly engine?: BaseMapEngine | undefined;
  /**
   * «Lugna kurvor på flack mark» (ägaren 2026-11-13): nivån 0–10 med lutningen ur jobbets fuktdjup (`slopeGridOf`) och var
   * rutnätet ligger (`worldFileAffine`, SWEREF 99 TM). Utelämnat = jobbet har inget fuktdjup, och kurvorna lämnas som de är.
   * För `otidgeo` hoppas steget över som förval om inte `explicit: true` anges.
   */
  readonly flat?: { readonly level: number; readonly grid: SlopeGrid; readonly affine: PixelAffine; readonly explicit?: boolean | undefined } | undefined;
  /**
   * Berg i dagen (ägaren 2026-11-13): jobbets bergbild (`berg.png`, `rockAreasOfJob`) och var rutnätet ligger. Med den ersätter
   * regeln med förvalets nivå laserns berg i dagen i `berg.dxf` (stenar och kullar står kvar). Utelämnat = jobbet har ingen bergbild.
   */
  readonly rock?: { readonly pixels: PhotoPixels; readonly affine: PixelAffine; readonly level?: number | undefined } | undefined;
  /**
   * Negativ kurvbild och tydligare kurvbild (ägaren 2026-11-15): markens höjd ur jobbets `hojd.png` och var rutnätet ligger.
   * Med den körs `clearContours` (förval `suggestedClear`), söks höjder (`findHills`) och sänkor (`findPits`) och sätts
   * lutningsstrecken efter höjden. Utelämnat = strecken sätts efter lagrets namn.
   */
  readonly height?: { readonly grid: HeightGrid; readonly affine: PixelAffine; readonly pits?: number | undefined;
    /** Små höjder som ring (`findHills`), nivån 1–10 med förvalet 5. */
    readonly hills?: number | undefined;
    /** Tydligare kurvbild (`clearContours`); utelämnat = terrängens förval (`suggestedClear`). */
    readonly clear?: ClearSettings | undefined } | undefined;
  readonly georeference: MapGeoreference;
  readonly symbols: readonly CandidateSymbol[];
  readonly bounds: MapBox;
  /** Kartans område och etappens gräns (kartans mm). */
  readonly area?: readonly Ring[] | undefined;
  readonly stage?: readonly Ring[] | undefined;
  /** Kartans bebyggda ytor (`builtPolygons`). */
  readonly built: readonly [number, number][][][];
  /** Kartprojektets huvudkällor (K4c, kartans mm): inom dem hoppas OpenStreetMaps objekt av källans slag över. */
  readonly primary?: readonly { readonly name: string; readonly kinds: readonly PrimaryKind[]; readonly area: PrimaryArea }[] | undefined;
  /** Kantsymbolen för husen (`autoBuildingEdge`), när kartans byggnad saknar egen kant. */
  readonly buildingEdge?: string | undefined;
  /** Sprintkartor: «bebyggt» i meter för kärr och bäckar (förval `SPRINT_BUILT_METRES`), `false` = av (`sprint-clean.ts`). */
  readonly sprintBuiltMetres?: number | false | undefined;
}

export interface BaseMapSummary {
  /** Lagren i grundkartan: antal objekt i underlaget och symbolen de fick (null = inget förslag, lagret hoppades över). */
  readonly layers: { readonly layer: string; readonly features: number; readonly symbol: string | null }[];
  /** Objekten som läggs in, per symbolnummer. */
  readonly symbols: { readonly symbol: string; readonly objects: number }[];
  readonly objects: number;
  readonly skipped: {
    /** Lager utan symbolförslag och hur många objekt de hade. */
    readonly unmappedLayers: number; readonly unmappedFeatures: number;
    /** Det som filernas tolkning hoppade över (okända slag av objekt). */
    readonly unreadable: number;
    readonly outside: number; readonly duplicates: number; readonly short: number; readonly mismatched: number;
    /** Borttaget i det bebyggda och av normens generalisering. */
    readonly inBuilt: number; readonly belowNorm: number;
  };
  readonly clipped: number; readonly joined: number; readonly simplified: number;
  /** Kartans objekt som byttes ut (apply_base_map med symbols och replace). */
  readonly replaced?: number | undefined;
  /** OpenStreetMaps objekt som hoppades över inom huvudkällorna (K4c). */
  readonly primary?: readonly PrimaryOutcome[] | undefined;
  /** Sankmark som togs bort på sand och grus ur jordartskartan (när den gick att hämta), i hektar. */
  readonly soil?: { readonly removedHa: number } | undefined;
  /** Hyggena efter ålder (när de gick att hämta). */
  readonly clearCuts?: { readonly fresh: number; readonly scrub: number; readonly young: number } | undefined;
  /** Valen bland kullar och branter (när en nivå angavs): så många valdes bland jobbets sparade. */
  readonly knolls?: { readonly level: number; readonly chosen: number; readonly candidates: number } | undefined;
  readonly cliffs?: { readonly level: number; readonly impassable: number; readonly passable: number; readonly candidates: number } | undefined;
  /** Berg i dagen ur bergbilden (när jobbet har den): nivån, antal ytor och hektar. */
  readonly rock?: { readonly level: number; readonly areas: number; readonly hectares: number } | undefined;
  /** Sänkorna ur höjdrastret (när jobbet har markens höjd): nivån, gropsymboler och ringar som valdes bland kandidaterna. */
  readonly pits?: { readonly level: number; readonly points: number; readonly rings: number; readonly candidates: number;
    /** Motorns egna gropar som togs bort för att höjdrastret inte har någon sänka där (`confirmEnginePits`). */
    readonly engineRemoved?: number | undefined } | undefined;
  /** Laserns kärr som klipptes där marken ligger över kärrets botten (antal kärr och hektar som togs bort). */
  readonly marshFloor?: { readonly changed: number; readonly removedHa: number } | undefined;
  /** Små höjder som fick en ring efter formen: ringarna, hur många som är höjdkurvor och punkthöjderna de ersatte. */
  readonly hills?: { readonly level: number; readonly rings: number; readonly contours: number; readonly dots: number; readonly candidates: number } | undefined;
  /** Lutningsstrecken efter höjden: ringar med streck, och hur många av dem som bara höjden visade vara sänkor. */
  readonly slopeTicks?: { readonly ticks: number; readonly byHeight: number } | undefined;
  /** Sprintkartor: kärr och vattendrag i bebyggt, stigar i vägar och små kantringar som togs bort eller klipptes. */
  readonly sprintClean?: SprintCleanOutcome | undefined;
  /** Hjälpkurvor (meter) och små ringar som togs bort på flack mark (när jobbet har fuktdjupet). */
  readonly flatContours?: { readonly level: number; readonly formlineMeters: number; readonly rings: number } | undefined;
  /** Tydligare kurvbild (`clearContours`, när jobbet har markens höjd): inställningar, utjämnade och borttagna meter samt små ringar. */
  readonly clearContours?: { readonly settings: ClearSettings; readonly smoothedMeters: number; readonly formlineMeters: number; readonly rings: number } | undefined;
}

const SWEREF99TM = 3006;

/** Grundkartans objekt i kartans mm och en sammanfattning, eller varför det inte gick. */
export function assembleBaseMap(input: BaseMapAssemblyInput): { objects: MapObject[]; summary: BaseMapSummary } | { problem: string } {
  const scale = input.georeference.scale;
  let read: { name: string; data: SourceData }[];
  let knollJson: unknown, cliffJson: unknown;
  try {
    read = input.parts.map(part => ({ name: part.name, data: part.name.endsWith(".geojson") ? parseGeoJson(part.body) : parseDxf(part.body) }));
    knollJson = input.knolls ? JSON.parse(input.knolls.body) : undefined;
    cliffJson = input.cliffs ? JSON.parse(input.cliffs.body) : undefined;
  } catch (error) {
    return { problem: error instanceof VectorParseError ? error.message : "En av laserjobbets filer gick inte att läsa." };
  }
  const engine: BaseMapEngine = input.engine ?? detectBaseMapEngine(input.parts) ?? "pullautin";
  const knollCandidates = input.knolls ? readKnollCandidates(knollJson) : undefined;
  const knollSelection = input.knolls && knollCandidates ? chooseKnollCandidates(knollCandidates, knollLimitsAt(input.knolls.level, scale), scale) : undefined;
  const knollsHaveShape = !!knollCandidates?.some(candidate => candidate.aspect !== undefined && candidate.angle !== undefined);
  // När `kullar.geojson` bär egen formklassning (`aspect`/`angle`) och ger minst en kulle ersätter den både `dotknoll` och
  // `dotknoll_avlang` från `knollar.dxf` (groparna behålls), så att 109 och 110 kommer ur en enda konfliktfri källa.
  if (knollsHaveShape && knollSelection && knollSelection.length > 0) {
    read = read.map(part => part.name !== "knollar.dxf" ? part
      : { ...part, data: { ...part.data, features: part.data.features.filter(feature => !(feature.geometry.kind === "point" && /^dotknoll(_avlang)?$/i.test(feature.layer))) } });
  }
  // Berg i dagen ur bergbilden i stället för berg.dxf:s (som webben när grundkartan läses in).
  let rock: BaseMapSummary["rock"];
  if (input.rock) {
    const found = rockAreasOfJob(input.rock.pixels, input.rock.affine, input.rock.level);
    read = withRockAreas(read, found.data);
    rock = { level: input.rock.level ?? DEFAULT_ROCK_LEVEL, areas: found.areas, hectares: found.hectares };
  }
  const cuts = input.cuts ? clearCutFeatures(input.cuts, input.today, input.scannedAt) : undefined;
  // Sprintkartor (ägaren 2026-11-13) får sprintnormens symboler och OpenStreetMaps vägar som belagda ytor.
  const symbols = input.symbols.map(([id, code, kind, name]) => ({ id, code, kind, name }));
  const norm = mapNorm({ scale, symbols });
  let soil: BaseMapSummary["soil"];
  let data = mergeBaseMap(read, input.osm, scale, cuts && { features: cuts.features, afterScan: cuts.afterScan }, norm,
    input.soil && { areas: input.soil, report: outcome => { soil = outcome; } }, input.landCover ? landCoverFeatures(input.landCover, scale) : [],
    (input.primary ?? []).flatMap(source => primaryForMerge(source, input.georeference) ?? []), engine === "otidgeo" ? (scale <= 5000 ? 1.15 : 1) : undefined);
  const primary = data.primary;
  read = [];
  // Hjälpkurvor och små ringar på flack mark tas bort, som när grundkartan läses in i webben (hoppas över för `otidgeo` om ej explicit).
  let flatContours: BaseMapSummary["flatContours"];
  if (input.flat && (engine !== "otidgeo" || input.flat.explicit)) {
    const calmed = calmFlatContours(data.features, flatSlopeFrom(input.flat.grid, input.flat.affine), flatLimitsAt(input.flat.level));
    data = { ...data, features: calmed.features };
    flatContours = { level: input.flat.level, formlineMeters: calmed.formlineMeters, rings: calmed.rings };
  }
  // Reglagen för punkthöjder och branter: bara de egna lagren byts, som i panelerna (ett val utan något objekt ändrar inget).
  // Re-injicerade punkthöjder avdubbletteras alltid inom 6 m mot kvarvarande `dotknoll`/`dotknoll_avlang` och små 101-toppringar.
  let knolls: BaseMapSummary["knolls"], cliffs: BaseMapSummary["cliffs"];
  if (input.knolls && knollCandidates && knollSelection) {
    let keptCount = 0;
    if (knollSelection.length > 0) {
      const own = knollsHaveShape ? /^dotknoll_(laser|avlang)$/ : /^dotknoll_laser$/;
      const surviving = data.features.filter(feature => !own.test(feature.layer));
      const incoming = deduplicateKnollFeatures(knollFeatures(knollSelection), surviving, KNOLL_DEDUP_METERS, maxSummitRingArea(scale));
      keptCount = incoming.length;
      if (incoming.length > 0 || knollsHaveShape) {
        data = mergeCandidates(data, { features: incoming, skipped: 0, crs: SWEREF99TM }, own);
      }
    }
    knolls = { level: input.knolls.level, chosen: keptCount, candidates: knollCandidates.length };
  }
  if (input.cliffs) {
    const candidates = readCliffCandidates(cliffJson);
    const chosen = cliffFeatures(candidates, cliffLimitsAt(input.cliffs.level, defaultCliffLimits(scale), scale));
    if (chosen.features.length > 0) data = mergeCandidates(data, { features: chosen.features, skipped: 0, crs: SWEREF99TM }, /^brant_/);
    cliffs = { level: input.cliffs.level, impassable: chosen.impassable, passable: chosen.passable, candidates: candidates.length };
  }
  // Tydligare kurvbild, kärrens botten, små höjder som ring, sedan negativ kurvbild: sänkorna som grundkartan inte redan visar,
  // och lutningsstreck på allt som är en sänka enligt höjden (samma ordning och förval som webben i `map-project-candidates.ts`).
  let pits: BaseMapSummary["pits"], slopeTicks: BaseMapSummary["slopeTicks"], hills: BaseMapSummary["hills"], marshFloor: BaseMapSummary["marshFloor"];
  let clearedContours: BaseMapSummary["clearContours"];
  if (input.height) {
    const field = heightFieldFrom([input.height]);
    const clearSettings = input.height.clear ?? suggestedClear(data.features, field, engine);
    const cleared = clearContours(data.features, field, clearSettings);
    data = { ...data, features: cleared.features };
    clearedContours = { settings: clearSettings, smoothedMeters: cleared.smoothedMeters, formlineMeters: cleared.formlineMeters, rings: cleared.rings };
    // Kärren följer kurvbilden: laserns kärr klipps där marken ligger över kärrets botten (`marsh-floor.ts`).
    const floored = marshOnFloor(data.features, [input.height], { scale });
    data = { ...data, features: floored.features };
    marshFloor = { changed: floored.changed, removedHa: Math.round(floored.removedM2 / 1000) / 10 };
    // Ett enda utjämnat höjdraster delas mellan `findHills` och `findPits`.
    const smoothed = smoothedHeights(input.height.grid);
    const hillLevel = input.height.hills ?? DEFAULT_HILL_LEVEL, hillCandidates = findHills(input.height.grid, input.height.affine, smoothed);
    const settled = settleHills(data.features, hillCandidates, hillLimitsAt(hillLevel), scale, isSprintNorm(norm) ? 2.5 : undefined);
    data = { ...data, features: settled.features };
    hills = { level: hillLevel, rings: settled.rings, contours: settled.contours, dots: settled.hidden.length, candidates: hillCandidates.length };
    const level = input.height.pits ?? DEFAULT_PIT_LEVEL, candidates = findPits(input.height.grid, input.height.affine, smoothed);
    const limits = pitLimitsAt(level, scale);
    // Bara otidgeos egna gropar prövas mot höjdrastret: Karttapullautins små sänkekurvor träffade kartritarens gropar i Tyresta
    // (10 av 16) där sänksökningen inte ser dem.
    const confirmed = engine === "otidgeo" ? confirmEnginePits(data.features, candidates, limits.minDepth) : { features: data.features, removed: 0 };
    data = { ...data, features: confirmed.features };
    const choice = choosePits(candidates, limits, scale, data.features);
    if (choice.points.length + choice.rings.length > 0) data = mergeCandidates(data, { features: pitFeatures(choice), skipped: 0, crs: SWEREF99TM }, PIT_LAYERS);
    pits = { level, points: choice.points.length, rings: choice.rings.length, candidates: candidates.length, ...(confirmed.removed ? { engineRemoved: confirmed.removed } : {}) };
    // Koppla 201/202-branter till slutliga flyttade kurvor, klipp 103 på 201 och säkra nedförstaggar mot höjdrastret.
    const fittedCliffs = alignCliffsToContours(data.features, field, { scale });
    data = { ...data, features: fittedCliffs.features };
    const ticked = tickDepressions(data.features, field);
    data = { ...data, features: ticked.features };
    slopeTicks = { ticks: ticked.ticks, byHeight: ticked.byHeight };
  }
  const layers = importLayers(data);
  const mapping = suggestedMapping(layers, symbols, norm);
  const result = computeCandidates(data.features, { georeference: input.georeference, crs: data.crs ?? SWEREF99TM, mapping: [...mapping], skipped: [],
    symbols: input.symbols, bounds: input.bounds, clip: undefined, area: input.area, stage: input.stage, fit: undefined, normed: true,
    built: input.built, maskBuilt: true, buildingEdge: input.buildingEdge,
    // Ägaren 2026-11-23: på sprintkartor inga kärr och bäckar i bebyggt och inga stigar i vägar (förval på).
    sprintClean: isSprintNorm(norm) && input.sprintBuiltMetres !== false ? { builtMetres: input.sprintBuiltMetres ?? SPRINT_BUILT_METRES,
      built: { polygons: input.built.map(polygon => polygon.map(ring => ring.map(([x, y]) => ({ x, y })))), lines: [] } } : undefined });
  if (!result) return { problem: "Grundkartans objekt gick inte att räkna om till kartan." };
  const codes = new Map(input.symbols.map(([id, code]) => [id, code.replace(/\.0$/, "")]));
  // Ägaren 2026-11-23: stora markytor delas i bitar under normens gräns (som i webbens «Lägg in»).
  const objects = splitLargeAreas(result.objects, id => codes.get(id), norm, scale);
  const counts = new Map<string, number>();
  for (const object of objects) { const code = codes.get(object.symbol) ?? object.symbol; counts.set(code, (counts.get(code) ?? 0) + 1); }
  const unmapped = layers.filter(layer => !mapping.has(layer.name));
  return { objects, summary: {
    layers: layers.map(layer => ({ layer: layer.name, features: layer.count, symbol: codes.get(mapping.get(layer.name) ?? "") ?? null })),
    symbols: [...counts].map(([symbol, objects]) => ({ symbol, objects })).sort((a, b) => a.symbol.localeCompare(b.symbol, "sv", { numeric: true })),
    objects: objects.length,
    skipped: { unmappedLayers: unmapped.length, unmappedFeatures: unmapped.reduce((sum, layer) => sum + layer.count, 0), unreadable: data.skipped,
      outside: result.outside, duplicates: result.duplicates, short: result.short, mismatched: result.mismatched,
      inBuilt: result.builtMask?.removed ?? 0, belowNorm: result.generalized?.removed ?? 0 },
    clipped: result.clipped, joined: result.joined, simplified: result.generalized?.simplified ?? 0,
    ...(cuts ? { clearCuts: cuts.counts } : {}), ...(soil ? { soil } : {}), ...(rock ? { rock } : {}), ...(knolls ? { knolls } : {}), ...(cliffs ? { cliffs } : {}),
    ...(flatContours ? { flatContours } : {}), ...(clearedContours ? { clearContours: clearedContours } : {}), ...(hills ? { hills } : {}), ...(marshFloor ? { marshFloor } : {}), ...(pits ? { pits } : {}), ...(slopeTicks ? { slopeTicks } : {}),
    ...(primary ? { primary } : {}), ...(result.sprintClean ? { sprintClean: result.sprintClean } : {})
  } };
}
