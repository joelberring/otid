"use client";

import { GEO_WORKER_VERSION, HEAVY_WRITE_OBJECTS } from "@o-tid/contracts";
import { swedishToday } from "@o-tid/domain";
import { mapMarkingEn } from "../../i18n/map-marking-en";
import { mapMarkingSv } from "../../i18n/map-marking-sv";
import { baseMapMarking, type BaseMapOrigin } from "../../lib/map-project-marking";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mapProjectImportEn } from "../../i18n/map-project-tools-en";
import { useTexts } from "../language-provider";
import { MAP_PROJECT_SYNC_MAX_EDITS, type MapLayerProfileView, type MapProjectDecisionRequest, type MapProjectView } from "@o-tid/contracts";
import { isSupportedEpsg, MapFileError, type MapGeoreference, type MapObject, type PathCommand } from "@o-tid/map-file";
import {
  autoBuildingEdgeOf, crosswalkMapping, crosswalkSymbol, fitClassOf, HEIGHT_TARGET_CODES, SPRINT_BUILT_METRES, guessCrs, importLayers, isSprintNorm, isStockholmLayer, mapNorm, newKey, splitLargeAreas, objectBox, samplePath, sourcePointToMap, suggestSymbol, VectorParseError, WGS84_EPSG,
  type FitPoint, type ImportLayer, type SourceData, type SourceFeature, type VectorFit
} from "@o-tid/map-revision";
import { clubRequest, csrf } from "../../lib/club-request";
import type { Bounds } from "../../lib/course-setting-viewport";
import { areaBox, type BoxArea } from "../../lib/map-project-area-box";
import { mapProjectBase } from "../../lib/map-project-client";
import type { BaseMapStep, CalmOutcome, ClearOutcome, CandidateInput, CandidateResult, HillOutcome, PitOutcome } from "../../lib/map-project-candidates";
import { CandidateSession } from "../../lib/map-project-candidates-client";
import { controlledWorker } from "../../lib/course-setting-worker";
import {
  calmFlatContours, choosePits, clearContours, deduplicateKnollFeatures, extendAreas, flatLimitsAt, KNOLL_DEDUP_METERS, maxSummitRingArea, mergeCandidates, PIT_LAYERS, pitFeatures, restoreFlatContours, settleHills, snapTicks, sprintOsm, suggestedMapping, tickDepressions, unsettleHills,
  type ClearSettings, type HeightField, type HillLimits, type PitLimits
} from "@o-tid/map-revision/base-map";
import { readVectorFiles } from "../../lib/map-project-vector-files";
import type { BuiltPaved, CatalogSymbol, MapProjectSession, SymbolObject } from "../../lib/map-project-protocol";
import type { ObjectChange } from "./use-map-project-editor";
import { mapProjectImportSv } from "../../i18n/map-project-import-sv";
import { useMapProjectPrimary } from "./use-map-project-primary";
import { heavyWritePause, storagePauseMessage } from "../../lib/storage-pause-client";

/** Hur kandidaterna läggs in: till kartan, som utvidgning av kartans ytor med samma symbol, eller i stället för kartans objekt. */
export type AcceptMode = "add" | "extend" | "replace";

const createCandidateWorker = () => controlledWorker(() => new Worker(new URL("../../lib/map-project-candidates-worker.ts", import.meta.url), { type: "module" }));
/** Ett förslag hålls under synkens gränser (antal och storlek). */
const MAX_PROPOSAL_BYTES = 3 * 1024 * 1024;
/** "unsupported", "crs", ett meddelande från läsningen eller en HTTP-status. */
type Problem = string | number;

/**
 * ADR-0219 tillägget om vektorunderlagen (K4b): en vektorfil läses i webbläsaren, lagren får symboler (förslag ur namnen),
 * kandidaterna visas på kartan och lämnas som förslag med källan IMPORT (högst 200 ändringar per förslag).
 */
/** Höjdkurvornas och hjälpkurvornas linjesymboler med sina lutningsstreck (punktsymboler), efter symbolnumret. */
const TICK_GROUPS = [{ line: /^10[12](\.0+)?$/, tick: /^10[12]\.1$/ }, { line: /^103(\.0+)?$/, tick: /^103\.1$/ }] as const;
/** Samma tomma lista varje gång, så att kartan inte ritas om i onödan när det inte finns några kandidater. */
const NO_CANDIDATES: readonly MapObject[] = [];
const NO_PAVED: BuiltPaved = { roads: [], edges: [] };
const toRing = (ring: readonly (readonly [number, number])[]) => ring.map(([x, y]) => ({ x, y }));
const toRings = (polygon: readonly (readonly (readonly [number, number])[])[]) => polygon.map(toRing);

/** Byter reglagets lager (`own`) i det som visas; punkthöjder avdubbletteras (≤ 6 m & små 101-toppringar) som i `assembleBaseMap`. */
export function mergeRefinedCandidates(bare: SourceData, data: SourceData, own: RegExp, scale?: number): SourceData {
  if (!own.test("dotknoll_laser")) return mergeCandidates(bare, data, own);
  const surviving = bare.features.filter(feature => !own.test(feature.layer));
  const deduped = deduplicateKnollFeatures(data.features, surviving, KNOLL_DEDUP_METERS, maxSummitRingArea(scale ?? 15_000));
  return mergeCandidates(bare, { ...data, features: deduped }, own);
}

export function useMapProjectImport(view: MapProjectView, georeference: MapGeoreference | undefined, bounds: Bounds | undefined,
  symbols: ReadonlyMap<string, CatalogSymbol>, onSent: () => void, session?: MapProjectSession,
  /** Lägger många nya objekt direkt i kartan som ett steg (editorns `commitMany`); utan den går det bara att lämna förslag. */
  commitMany?: (changes: readonly ObjectChange[]) => number) {
  const text = useTexts(mapProjectImportSv, mapProjectImportEn);
  const markingText = useTexts(mapMarkingSv, mapMarkingEn);
  const base = mapProjectBase(view.projectId);
  const [file, setFile] = useState<{ name: string; data: SourceData }>();
  /** K4c: hämtat för en etapp klipps mot etappens ruta i stället för kartans. */
  const [clip, setClip] = useState<Bounds>();
  /** Etappens gräns (kartans mm) när ett laserjobb för en etapp läses in: kandidaterna klipps mot den också. */
  const [stage, setStage] = useState<readonly (readonly { x: number; y: number }[])[]>();
  /** Etappen som en inläst fil klipps mot (ägaren 2026-12-03, sammanslagning av kartor: varje karta i sin etapp). */
  const [stageAreaId, setStageAreaId] = useState<string>();
  /**
   * Ägaren 2026-12-03 (kartritarens förslag: «en gemensam kurvbild för hela området … ignorera sprintkartornas olika
   * höjdrepresentation»): när en annan karta läses in följer kurvorna, hjälpkurvorna och lutningsstrecken inte med (förval på).
   */
  const [heightFromLaser, setHeightFromLaserOn] = useState(true);
  /** Den senaste kartfilen som lades in eller lämnades som förslag, och etappen (guiden «Slå ihop kartor» minns den). */
  /** Sprintstädningen och masken slogs av för en kartfil och slås på igen för nästa fil som inte är det. */
  const mapFileDefaults = useRef(false);
  const [lastPlaced, setLastPlaced] = useState<{ readonly fileName: string; readonly areaId: string | undefined; readonly year: number | undefined; readonly objects: number }>();
  const [fetching, setFetching] = useState(false);
  const [layers, setLayers] = useState<readonly ImportLayer[]>([]);
  const [mapping, setMapping] = useState<ReadonlyMap<string, string>>(new Map());
  const [crs, setCrs] = useState<number>();
  /** Kartans bebyggda ytor (hämtas ur Workern när en fil öppnas) och om kandidaterna ska hållas utanför dem. */
  const [built, setBuilt] = useState<readonly [number, number][][][]>([]);
  const [fields, setFields] = useState<readonly [number, number][][][]>([]);
  const [maskBuiltOn, setMaskBuiltOn] = useState(true);
  /** Kartans hårdgjorda ytor och kanter (501, 501.1), för sprintreglerna nedan. */
  const [paved, setPaved] = useState<BuiltPaved>(NO_PAVED);
  /**
   * Ägaren 2026-11-23 (sprintkartor, förval på): inga kärr och bäckar inom `builtMetres` från bebyggt, inga stigar i vägar och
   * inga små kantringar (`sprint-clean.ts` i map-revision).
   */
  const [sprintCleanOn, setSprintCleanOn] = useState(true);
  const [builtMetres, setBuiltMetres] = useState(SPRINT_BUILT_METRES);
  /** Ägaren 2026-11-10: inpassningen mot kartan (efter koordinatsystemet), "running" medan den räknas, null om den inte gick. */
  const [fit, setFit] = useState<VectorFit | "running" | null>();
  const [problem, setProblem] = useState<Problem>();
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [sent, setSent] = useState<number>();
  /** Lager som inte ska läggas in (ägaren 2026-11-11: gå igenom lagren ett och ett innan de flyttar till kartan). */
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  /** Kandidaterna gömda på kartan för en stund, för att jämföra med kartan som den är. */
  const [hideOnMap, setHideOnMap] = useState(false);
  /** Grundkartan G2b: så många objekt lades direkt i kartan senast. */
  const [accepted, setAccepted] = useState<number>();
  /** K6b: DWG-ritningen som skickats till geo-servern. */
  const [dwgSent, setDwgSent] = useState<string>();
  const mapEpsg = georeference?.crs.kind === "EPSG" ? georeference.crs.code : undefined;
  /**
   * Ägaren 2026-11-13 (sprintnormen som egen variant): kartans norm ur skalan och symbolerna. På en sprintkarta följer
   * förslagen lager → symbol sprintnormen, och OpenStreetMaps belagda vägar blir ytor med antagen bredd.
   */
  const symbolList = useMemo(() => [...symbols.values()].map(symbol => ({ id: symbol.id, code: symbol.code, kind: symbol.kind, name: symbol.name })), [symbols]);
  const norm = useMemo(() => mapNorm({ scale: georeference?.scale, symbols: symbolList }), [georeference?.scale, symbolList]);
  const sprint = isSprintNorm(norm);
  /** K4c Huvudkälla: en inläst vektorfil (inte grundkartan eller OpenStreetMap) kan markeras; förval på för Stockholms baskarta. */
  const primary = useMapProjectPrimary({ view, base, georeference, bounds, symbols, sprint, session, commitMany });
  const markPrimary = primary.mark;
  const [primaryOn, setPrimaryOn] = useState(false);
  const [primaryEligible, setPrimaryEligible] = useState(false);
  const allowPrimary = useCallback((data: SourceData) => {
    setPrimaryEligible(true); setPrimaryOn(importLayers(data).some(layer => isStockholmLayer(layer.name)));
  }, []);

  /** K6b: sparade lagermappningsprofiler (kontots och klubbens) och den som passade filen. */
  const [profiles, setProfiles] = useState<readonly MapLayerProfileView[]>([]);
  const [profile, setProfile] = useState<{ name: string; matched: number; layers: number }>();
  const loadProfiles = useCallback(async () => {
    if (!view.viewer.canPropose) return;
    const response = await clubRequest(`${base}/layer-profiles`, "GET").catch(() => undefined);
    if (response?.status === 200) setProfiles((response.json as { profiles: MapLayerProfileView[] }).profiles);
  }, [base, view.viewer.canPropose]);
  useEffect(() => { void loadProfiles(); }, [loadProfiles]);

  /** Ägaren 2026-11-11: kandidaterna ur lasern och tolkningarna generaliseras efter normen (förval); andra filer inte. */
  const [normed, setNormed] = useState(false);
  /**
   * «Lugna kurvor på flack mark» (ägaren 2026-11-13): det som reglaget har tagit bort och satt dit i kandidaterna som visas,
   * så att en annan nivå utgår från kurvorna som de var. Glöms när andra kandidater öppnas.
   */
  const [calm, setCalm] = useState<CalmOutcome>();
  /**
   * «Tydligare kurvbild» (ägaren 2026-11-14): det reglagen har bytt ut, ovanpå de lugnade kurvorna. Inställningarna och höjden
   * sparas så att de läggs på igen när «Lugna kurvor» ändras.
   */
  const [clear, setClear] = useState<ClearOutcome>();
  /** Grundkartan ur ett laserjobb (ägaren 2026-11-14, kartans märkning): jobbets inställningar, till rutan i kartans hörn. */
  const [origin, setOrigin] = useState<BaseMapOrigin>();
  const [marked, setMarked] = useState<string>();
  const clearWith = useRef<{ settings: ClearSettings; field: HeightField } | undefined>(undefined);
  /** Sänkorna som söktes ur markens höjd när grundkartan lästes in (ägaren 2026-11-15), och det senaste valet bland dem. */
  const [pits, setPits] = useState<PitOutcome>();
  const pitsWith = useRef<PitOutcome | undefined>(undefined);
  /** Små höjder som ring (ägaren 2026-11-15): höjderna som söktes, valet bland dem och punkthöjderna som ringarna ersatte. */
  const [hills, setHills] = useState<HillOutcome>();
  const hillsWith = useRef<HillOutcome | undefined>(undefined);
  const show = useCallback((fileName: string, data: SourceData, area?: Bounds, general = false, within?: readonly (readonly { x: number; y: number }[])[]) => {
    setNormed(general); setStage(within); setStageAreaId(undefined);
    // En annan orienteringskarta är redan ritad efter en norm: sprintstädningen och masken mot bebyggt gäller inte den (går att slå på).
    if (data.sourceMap) { setSprintCleanOn(false); setMaskBuiltOn(false); mapFileDefaults.current = true; }
    else if (mapFileDefaults.current) { setSprintCleanOn(true); setMaskBuiltOn(true); mapFileDefaults.current = false; } setPrimaryEligible(false); setCalm(undefined); setClear(undefined); clearWith.current = undefined; setPits(undefined); pitsWith.current = undefined; setHills(undefined); hillsWith.current = undefined; setOrigin(undefined); setMode("add"); setReplaced(undefined); setTicks(undefined);
    const found = importLayers(data);
    const list = symbolList;
    setFile({ name: fileName, data });
    setHideOnMap(false);
    setSkipped(new Set());
    setFit(undefined);
    setClip(area);
    setLayers(found);
    // Ägaren 2026-12-03: en annan orienteringskarta översätts symbol för symbol (`symbol-crosswalk.ts`), inte efter lagrens namn.
    const suggested = data.sourceMap ? crosswalkMapping(found, list, data.sourceMap.norm, { heightFromLaser }) : suggestedMapping(found, list, norm);
    // En profil vars lager täcker minst hälften av filens lager används; dess val går före förslagen ur namnen.
    const names = new Set(found.map(layer => layer.name));
    const best = profiles.map(row => ({ row, matched: row.rules.filter(rule => names.has(rule.layer)).length }))
      .sort((a, b) => b.matched - a.matched)[0];
    if (best && best.matched > 0 && best.matched * 2 >= found.length) {
      for (const rule of best.row.rules) {
        if (!names.has(rule.layer)) continue;
        const symbol = list.find(row => row.kind === rule.kind && (row.code === rule.code || row.code === `${rule.code}.0`));
        if (symbol) suggested.set(rule.layer, symbol.id);
      }
      setProfile({ name: best.row.name, matched: best.matched, layers: found.length });
    } else setProfile(undefined);
    setMapping(suggested);
    setCrs(data.crs ?? guessCrs(data, georeference) ?? mapEpsg);
  }, [symbolList, norm, mapEpsg, profiles, georeference, heightFromLaser]);

  /** Kurvorna ur kartfilen med eller utan: bara höjdlagren byts, de andra valen står kvar. */
  const setHeightFromLaser = useCallback((on: boolean) => {
    setHeightFromLaserOn(on);
    const sourceNorm = file?.data.sourceMap?.norm;
    if (!sourceNorm) return;
    setMapping(current => {
      const next = new Map(current);
      for (const layer of layers) {
        const kept = crosswalkSymbol(layer, symbolList, sourceNorm, { heightFromLaser: false });
        if (!kept || crosswalkSymbol(layer, symbolList, sourceNorm, { heightFromLaser: true }) !== null) continue;
        if (on) next.delete(layer.name); else next.set(layer.name, kept);
      }
      return next;
    });
  }, [file, layers, symbolList]);

  /**
   * Guiden «Slå ihop kartor» (ägaren 2026-12-03): i grundkartans utkast bara kurvbilden (för hela kartan, när källkartornas kurvor
   * lämnats) eller allt utom kurvbilden (i en lucka mellan kartorna, när kurvbilden redan ligger i kartan). Lagren som inte ska
   * med hoppas över; «all» tar med alla igen.
   */
  const presetHeight = useCallback((mode: "only" | "without" | "all") => {
    setSkipped(new Set(mode === "all" ? [] : layers.flatMap(layer => {
      const code = symbols.get(mapping.get(layer.name) ?? "")?.code.replace(/\.0$/, "");
      const height = !!code && HEIGHT_TARGET_CODES.has(code);
      return (mode === "only" ? !height : height) ? [layer.name] : [];
    })));
  }, [layers, mapping, symbols]);

  /** Klipp den inlästa filen mot en etapp (eller inte alls): kandidaterna räknas om. */
  const clipToArea = useCallback((area: { readonly areaId: string; readonly polygon: readonly (readonly { x: number; y: number }[])[] } | undefined) => {
    setStage(area?.polygon); setStageAreaId(area?.areaId); setFit(undefined);
  }, []);

  /** Spara lagrens val som en profil (ersätter samma namn); symbolerna sparas som nummer så att profilen gäller andra kartor. */
  const saveProfile = useCallback(async (name: string, shareWithClub: boolean): Promise<boolean> => {
    const rules = [...mapping].flatMap(([layer, id]) => {
      const symbol = symbols.get(id);
      const code = symbol?.code.replace(/\.0$/, "");
      return symbol && code && /^\d{3}(\.\d{1,2})?$/.test(code) && symbol.kind !== "text" ? [{ layer, code, kind: symbol.kind }] : [];
    });
    if (rules.length === 0 || !name.trim()) return false;
    const response = await clubRequest(`${base}/layer-profiles`, "POST", { formatVersion: 1, requestId: crypto.randomUUID(), name: name.trim(), shareWithClub, rules })
      .catch(() => ({ status: 0, json: undefined }));
    if (response.status !== 201) { setProblem(response.status); return false; }
    setProfile({ name: name.trim(), matched: rules.length, layers: layers.length });
    await loadProfiles();
    return true;
  }, [mapping, symbols, base, layers.length, loadProfiles]);

  const open = useCallback(async (files: readonly File[]) => {
    setProblem(undefined); setSent(undefined); setDwgSent(undefined);
    // K6b: en DWG-ritning görs om till DXF på geo-servern (LibreDWG) och läses in därifrån.
    const dwg = files.find(file => /\.dwg$/i.test(file.name));
    if (dwg) {
      const token = csrf();
      if (!token) { setProblem(401); return; }
      setFetching(true);
      try {
        const response = await fetch(`${base}/geo-jobs/dwg`, { method: "POST", credentials: "same-origin", cache: "no-store", body: dwg,
          headers: { "content-type": "application/octet-stream", "x-otid-csrf": token, "x-otid-request-id": crypto.randomUUID(),
            "x-otid-file-name": encodeURIComponent(dwg.name.slice(0, 200)) } }).catch(() => undefined);
        if (response?.status === 200 || response?.status === 201) { setDwgSent(dwg.name); return; }
        const body = await response?.json().catch(() => undefined) as { error?: string } | undefined;
        setProblem(body?.error ?? response?.status ?? 0);
      } finally { setFetching(false); }
      return;
    }
    try {
      const read = await readVectorFiles(files);
      if (!read) { setProblem("unsupported"); return; }
      show(read.name, read.data);
      if (!read.data.sourceMap) allowPrimary(read.data);
    } catch (error) {
      setProblem(error instanceof VectorParseError || error instanceof MapFileError ? error.message : "unsupported");
    }
  }, [show, base, allowPrimary]);

  /** K4c: OpenStreetMap för kartans område eller en etapp (delområdets polygon i kartans mm), hämtat av servern. */
  const fetchOsm = useCallback(async (area?: BoxArea) => {
    if (!georeference || !bounds) return;
    setProblem(undefined); setSent(undefined); setFetching(true);
    const { box, wgs84 } = areaBox(bounds, georeference, area);
    const request = { formatVersion: 1, box: wgs84 };
    try {
      const response = await clubRequest(`${base}/sources/osm`, "POST", request).catch(() => ({ status: 0, json: undefined }));
      const body = response.json as { data?: SourceData; error?: string } | undefined;
      if (response.status !== 200 || !body?.data) { setProblem(body?.error ?? response.status); return; }
      show(area ? text.osmName(area.name) : text.osmName(), sprint ? sprintOsm(body.data) : body.data, area ? box : undefined);
    } finally { setFetching(false); }
  }, [georeference, bounds, base, show, sprint]);

  /**
   * Ägaren 2026-11-12 («sidan svarar inte» på ett helt kartblad): kandidaterna räknas i en egen Worker
   * (`map-project-candidates-worker.ts`). Medan en ny uträkning pågår står den förra kvar (samma fil) och `computing` är sann.
   */
  const workerRef = useRef<CandidateSession | undefined>(undefined);
  const worker = useCallback(() => workerRef.current ??= new CandidateSession(createCandidateWorker), []);
  useEffect(() => () => { workerRef.current?.close(); workerRef.current = undefined; }, []);
  const fitted = fit && fit !== "running" ? fit : undefined;
  const input = useMemo((): CandidateInput | undefined => {
    if (!georeference || crs === undefined || !(crs === WGS84_EPSG || isSupportedEpsg(crs))) return undefined;
    return { georeference, crs, mapping: [...mapping], skipped: [...skipped], bounds, clip, area: view.area ?? undefined, stage, fit: fitted, normed,
      built, fields, maskBuilt: maskBuiltOn, symbols: [...symbols.values()].map(symbol => [symbol.id, symbol.code, symbol.kind] as const),
      // Ägaren 2026-11-23: kantlinjer runt de inlästa husen när kartans byggnad är en yta utan egen kant (och 521.1 finns).
      buildingEdge: autoBuildingEdgeOf([...symbols.values()]),
      // Ägaren 2026-12-03: en annan orienteringskartas trappor är redan trapplinjer.
      stairsAsDrawn: !!file?.data.sourceMap,
      sprintClean: sprint && sprintCleanOn ? { builtMetres, built: { polygons: [...built, ...paved.roads].map(toRings), lines: paved.edges.map(toRing) },
        roads: { polygons: paved.roads.map(toRings), lines: paved.edges.map(toRing) } } : undefined };
  }, [georeference, crs, mapping, symbols, bounds, clip, stage, fitted, skipped, normed, view.area, built, fields, maskBuiltOn, sprint, sprintCleanOn, builtMetres, paved, file]);
  const [computed, setComputed] = useState<{ name: string; features: readonly SourceFeature[]; input: CandidateInput; result: CandidateResult | undefined }>();
  useEffect(() => {
    if (!file || !input) return;
    const { name, data: { features } } = file;
    worker().compute(features, input, result => setComputed({ name, features, input, result }));
  }, [file, input, worker]);
  const computing = !!file && !!input && (computed?.features !== file.data.features || computed.input !== input);
  // Den förra uträkningen visas medan den nya räknas, men bara för samma fil (en annan fil visar inget förrän den är klar).
  const result = file && input && computed?.name === file.name ? computed.result : undefined;

  /** Grundkartans filer (text) tolkas och sätts ihop i samma Worker; `onStep` får var den är. */
  const readBaseMap = useCallback((request: Parameters<CandidateSession["baseMap"]>[0], onStep: (step: BaseMapStep) => void) =>
    worker().baseMap({ ...request, norm }, onStep), [worker, norm]);

  // Ytorna hämtas på nytt för varje fil, så att det som ritats sedan sist är med.
  useEffect(() => { if (file && session) session.built((polygons, areas, pavedNow) => { setBuilt(polygons); setFields(areas); setPaved(pavedNow); }); }, [file, session]);

  /**
   * "Passa in mot kartan": lagren som fått hus, vägar, vatten, murar eller järnväg som punkter i kartans mm, inpassade mot
   * kartans objekt med samma sorts symbol (i Workern). Förskjutning, vridning och skala läggs sedan på alla objekt.
   */
  const fitToMap = useCallback(() => {
    if (!file || !georeference || !session || crs === undefined || !(crs === WGS84_EPSG || isSupportedEpsg(crs))) return;
    const source: FitPoint[] = [];
    try {
      for (const { layer, geometry } of file.data.features) {
        const code = symbols.get(mapping.get(layer) ?? "")?.code;
        const kind = code ? fitClassOf(Number(code.split(".")[0])) : undefined;
        if (!kind || geometry.kind === "point") continue;
        for (const ring of geometry.kind === "line" ? [geometry.points] : geometry.rings) {
          const path: PathCommand[] = ring.map(([x, y], index) => ({ type: index ? "L" : "M", ...sourcePointToMap(georeference, crs, x, y) }));
          for (const at of samplePath(path, 1)) source.push({ at, kind });
        }
        if (source.length > 200_000) break;
      }
    } catch { setFit(null); return; }
    if (source.length < 10) { setFit(null); return; }
    setFit("running");
    session.fit(source, result => setFit(result));
  }, [file, georeference, session, crs, mapping, symbols]);

  const propose = useCallback(async () => {
    if (!file || !result || result.objects.length === 0 || computing) return;
    setProblem(undefined);
    const at = new Date().toISOString();
    // Ägaren 2026-11-23: stora markytor delas också i förslagen.
    const objects = georeference ? splitLargeAreas(result.objects, id => symbols.get(id)?.code, norm, georeference.scale) : result.objects;
    const edits = objects.map((object: MapObject) => ({ editId: crypto.randomUUID(), key: newKey(crypto.randomUUID()), ref: null, base: null,
      state: { kind: "OBJECT", object }, kind: "ADD", at }));
    // Delarna: högst 200 ändringar och 3 MB per förslag.
    const parts: (typeof edits)[] = [];
    let current: typeof edits = [], size = 0;
    for (const edit of edits) {
      const bytes = JSON.stringify(edit).length;
      if (current.length && (current.length >= MAP_PROJECT_SYNC_MAX_EDITS || size + bytes > MAX_PROPOSAL_BYTES)) { parts.push(current); current = []; size = 0; }
      current.push(edit); size += bytes;
    }
    if (current.length) parts.push(current);
    setProgress({ done: 0, total: parts.length });
    for (const [index, part] of parts.entries()) {
      const response = await clubRequest(`${base}/proposals`, "POST", { formatVersion: 1, requestId: crypto.randomUUID(), source: "IMPORT",
        note: text.note(file.name, index + 1, parts.length), edits: part }).catch(() => ({ status: 0, json: undefined }));
      if (response.status !== 200 && response.status !== 201) { setProblem(storagePauseMessage(response.json) ?? response.status); setProgress(undefined); return; }
      setProgress({ done: index + 1, total: parts.length });
    }
    setProgress(undefined); setSent(parts.length);
    if (file.data.sourceMap) setLastPlaced({ fileName: file.name, areaId: stageAreaId, year: file.data.sourceMap.year, objects: objects.length });
    setFile(undefined); setLayers([]); setMapping(new Map());
    if (primaryEligible && primaryOn) void markPrimary(file.name, objects, new Set(edits.map(edit => edit.key)));
    onSent();
  }, [file, result, computing, base, onSent, primaryEligible, primaryOn, markPrimary, georeference, symbols, norm, stageAreaId]);

  /**
   * Ägaren 2026-11-10 («godkännas i ett svep»): alla kandidater läggs i kartan som egna ändringar i ett steg (Ångra tar bort
   * alla igen). Den som bara får föreslå får dem som förslag, som med allt annat den ritar.
   */
  /**
   * Ägaren 2026-11-14 («göra om kurvbilden på en befintlig karta … utan att det blir dubbelt»): kandidaterna byter ut kartans
   * objekt med samma symboler inom kandidaternas område (kurvor mot nya kurvor, grönt mot nytt grönt) i samma steg som de läggs in.
   */
  // Ägaren 2026-11-18: tre sätt att lägga in – lägga till, utvidga kartans ytor med samma symbol (och lägga till resten), byta ut.
  const [mode, setMode] = useState<AcceptMode>("add");
  const [replaced, setReplaced] = useState<number>();
  const [extended, setExtended] = useState<number>();
  // Ägaren 2026-11-18: medan utkastet visas tonas kartan och underlagen släcks, så att tilläggen syns (går att slå av).
  const [focus, setFocus] = useState(true);
  const [ticks, setTicks] = useState<{ moved: number; dropped: number }>();
  const acceptNow = useCallback(() => {
    if (!file || !result || result.objects.length === 0 || !commitMany || computing) return;
    setProblem(undefined); setSent(undefined);
    // En karta gjord ny i O-Tid (den har märkningens symboler) får ramen, loggan och rutan med grundkartan, en gång.
    const marking = origin && georeference ? baseMapMarking({ symbols, objects: result.objects, bounds, scale: georeference.scale, text: markingText, title: view.name,
      facts: { host: window.location.host, date: swedishToday(new Date()), worker: GEO_WORKER_VERSION, scale: georeference.scale, scannedAt: origin.scannedAt ?? undefined,
        settings: Object.entries(origin.settings), calm: calm?.level, clear: clear && [clear.settings.smooth, clear.settings.formlines, clear.settings.rings] } }) : undefined;
    // Ägaren 2026-11-23: stora markytor delas i bitar under normens gräns, också efter Utvidga (`splitLargeAreas`).
    const split = (objects: readonly MapObject[]) => georeference ? splitLargeAreas(objects, id => symbols.get(id)?.code, norm, georeference.scale) : [...objects];
    const objects = split(result.objects);
    const adds = [...objects, ...(marking?.objects ?? [])].map((object: MapObject): ObjectChange => ({ key: newKey(crypto.randomUUID()), ref: null, kind: "ADD",
      after: { kind: "OBJECT", object } }));
    const finish = (removals: readonly ObjectChange[]) => {
      const count = commitMany([...removals, ...adds]);
      // Ägaren 2026-11-21 (idé 1, «lär av kartritarens egna beslut»): vad som erbjöds och lades in sparas, så att reglagen kan lära
      // av kartritarens senare ändringar (de står redan i ändringshistoriken). Misslyckas det märks inget för den som ritar.
      const decision: MapProjectDecisionRequest = { formatVersion: 1, decisionId: crypto.randomUUID(), source: file.name.slice(0, 160), geoJobId: null,
        settings: Object.fromEntries(Object.entries(origin?.settings ?? {}).filter(([, value]) => Number.isFinite(value)).slice(0, 40)),
        mode: mode === "extend" ? "EXTEND" : mode === "replace" ? "REPLACE" : "ADD",
        layers: layers.slice(0, 300).map(layer => { const symbol = mapping.get(layer.name);
          return { layer: layer.name.slice(0, 160), symbol: symbol ? (symbols.get(symbol)?.code ?? null) : null, offered: layer.count, accepted: !!symbol }; }),
        addedKeys: adds.slice(0, adds.length - (marking?.objects.length ?? 0)).slice(0, 20_000).map(change => change.key) };
      void clubRequest(`${base}/decisions`, "POST", decision).then(response => {
        if (response.status >= 400) console.warn("Utkastets beslut sparades inte", response.status);
      }, error => console.warn("Utkastets beslut sparades inte", error));
      setMarked(marking?.paper); setReplaced(mode === "replace" ? removals.length || undefined : undefined);
      // K4c: en huvudkälla sparas med området och slagen ur det som lades in, och O-Tid frågar om OpenStreetMaps objekt där.
      if (primaryEligible && primaryOn) void markPrimary(file.name, objects, new Set(adds.map(change => change.key)));
      // Antalet nya objekt: allt som lades in utom borttagningarna (lutningsstrecken som följde med räknas med).
      setAccepted(Math.max(0, count - removals.length));
      if (file.data.sourceMap && count > 0) setLastPlaced({ fileName: file.name, areaId: stageAreaId, year: file.data.sourceMap.year, objects: objects.length });
      setFile(undefined); setLayers([]); setMapping(new Map()); setMode("add");
    };
    setExtended(undefined);
    if (mode === "add" || !session) { finish([]); return; }
    if (mode === "extend") {
      // Kartans ytor med kandidaternas ytsymboler; de som överlappar en kandidat slås ihop med den.
      const areaSymbols = [...new Set(result.objects.filter(object => object.kind === "area").map(object => object.symbol))], rows: SymbolObject[] = [];
      const step = (index: number) => {
        const symbol = areaSymbols[index];
        if (symbol === undefined) {
          const merged = extendAreas(objects, rows.map(row => ({ id: row, object: row.object })));
          adds.splice(0, objects.length, ...split(merged.adds).map((object): ObjectChange => ({ key: newKey(crypto.randomUUID()), ref: null, kind: "ADD", after: { kind: "OBJECT", object } })));
          setExtended(merged.extended || undefined);
          finish(merged.removed.map((row): ObjectChange => { const box = objectBox(row.object);
            return { key: row.key, ref: row.ref, kind: "DELETE", after: { kind: "DELETED" }, point: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } }; }));
          return;
        }
        session.bySymbol(symbol, objects => { rows.push(...objects); step(index + 1); });
      };
      step(0);
      return;
    }
    // Kandidaternas område, och kartans objekt med kandidaternas symboler vars mitt ligger där (Workern svarar på en fråga i taget).
    const area = result.objects.map(objectBox).reduce((all, box) => ({ minX: Math.min(all.minX, box.minX), minY: Math.min(all.minY, box.minY),
      maxX: Math.max(all.maxX, box.maxX), maxY: Math.max(all.maxY, box.maxY) }));
    const wanted = new Set(result.objects.map(object => object.symbol));
    // Lutningsstrecken hör till kurvorna (ägaren 2026-11-14): byts höjdkurvorna eller hjälpkurvorna följer strecken med till de nya.
    const groups = TICK_GROUPS.map(group => {
      const lines = [...symbols.values()].filter(symbol => symbol.kind === "line" && group.line.test(symbol.code) && wanted.has(symbol.id)).map(symbol => symbol.id);
      const ticks = lines.length ? [...symbols.values()].filter(symbol => symbol.kind === "point" && group.tick.test(symbol.code)).map(symbol => symbol.id) : [];
      return { lines: new Set(lines), ticks: new Set(ticks) };
    });
    const asked = [...new Set([...wanted, ...groups.flatMap(group => [...group.ticks])])], found = new Map<string, SymbolObject[]>();
    const next = (index: number) => {
      const symbol = asked[index];
      if (symbol === undefined) {
        const removals = [...found.values()].flat().map((row): ObjectChange => { const box = objectBox(row.object);
          return { key: row.key, ref: row.ref, kind: "DELETE", after: { kind: "DELETED" }, point: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } }; });
        let moved = 0, dropped = 0;
        for (const group of groups) {
          if (group.ticks.size === 0) continue;
          const pathsOf = (objects: readonly MapObject[]) => objects.flatMap(object => object.kind === "line" && group.lines.has(object.symbol) ? [object.path] : []);
          const old = [...group.ticks].flatMap(id => found.get(id) ?? []).flatMap(row => row.object.kind === "point" ? [row.object] : []);
          const snapped = snapTicks(old, pathsOf([...group.lines].flatMap(id => found.get(id) ?? []).map(row => row.object)), pathsOf(result.objects));
          moved += snapped.ticks.length; dropped += snapped.dropped;
          adds.push(...snapped.ticks.map((object): ObjectChange => ({ key: newKey(crypto.randomUUID()), ref: null, kind: "ADD", after: { kind: "OBJECT", object } })));
        }
        setTicks(moved + dropped > 0 ? { moved, dropped } : undefined);
        finish(removals);
        return;
      }
      session.bySymbol(symbol, objects => {
        found.set(symbol, objects.filter(row => { const box = objectBox(row.object), x = (box.minX + box.maxX) / 2, y = (box.minY + box.maxY) / 2;
          return x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY; }));
        next(index + 1);
      });
    };
    next(0);
  }, [file, result, computing, commitMany, origin, georeference, symbols, bounds, markingText, calm, clear, mode, session, layers, mapping, base, primaryEligible, primaryOn, markPrimary, norm, stageAreaId]);

  /**
   * ADR-0232: en stor inläggning (grundkartan, en import) prövas först mot nödbromsen och ägarkontots kvot; synken som skickar den
   * nekas aldrig, så frågan görs här. Små inläggningar går direkt.
   */
  const accept = useCallback(() => {
    if (!result || result.objects.length <= HEAVY_WRITE_OBJECTS) { acceptNow(); return; }
    setProblem(undefined);
    void heavyWritePause(base).then(message => { if (message) setProblem(message); else acceptNow(); });
  }, [result, acceptNow, base]);

  const choose = useCallback((layer: string, symbolId: string) => setMapping(current => {
    const next = new Map(current);
    if (symbolId) next.set(layer, symbolId); else next.delete(layer);
    return next;
  }), []);
  const cancel = useCallback(() => { setFile(undefined); setLayers([]); setMapping(new Map()); setProblem(undefined); setPendingReplace(undefined); }, []);

  /** Nya kandidater som väntar på svar: de som visas är inte införda (frågan i kandidaternas rad). */
  const [pendingReplace, setPendingReplace] = useState<{ fileName: string; open: () => void }>();
  /** K5: geo-arbetarens kurvor (DXF) som kandidater. */
  const openData = useCallback((fileName: string, data: SourceData, general = false, within?: readonly (readonly { x: number; y: number }[])[], calmed?: CalmOutcome,
    cleared?: { outcome: ClearOutcome; field: HeightField }, from?: BaseMapOrigin, pitted?: PitOutcome, hilled?: HillOutcome,
    /** En inläst vektorfil (DWG via geo-servern), som kan bli huvudkälla. */
    vector = false) => {
    const open = () => {
      setProblem(undefined); setSent(undefined); setAccepted(undefined); show(fileName, data, undefined, general, within); setCalm(calmed); setOrigin(from);
      if (vector) allowPrimary(data);
      setClear(cleared?.outcome); clearWith.current = cleared && { settings: cleared.outcome.settings, field: cleared.field };
      setPits(pitted); pitsWith.current = pitted; setHills(hilled); hillsWith.current = hilled;
    };
    // Ägaren 2026-11-12 («försvinner kartan … om den inte är nersparad»): andra kandidater som inte är införda byts inte ut utan
    // fråga. Frågan står i kandidaternas rad under kartan (ingen dialogruta; ägaren 2026-11-13 fick den som webbläsarens ruta).
    if (file && file.name !== fileName && file.data.features.length > 0) { setPendingReplace({ fileName, open }); return; }
    setPendingReplace(undefined); open();
  }, [show, file, allowPrimary]);
  /** En panel med reglage byter sina egna lager (`own`) i det som visas; utan något som visas öppnas datan som vanligt. */
  const refine = useCallback((fileName: string, data: SourceData, own: RegExp) => {
    if (!file) { openData(fileName, data, true); return; }
    // Höjdernas ringar väljs om mot de nya objekten: en punkthöjd som en ring ersatte hör till det gamla valet i sitt lager.
    const found = hillsWith.current, bare = found ? { ...file.data, features: unsettleHills(file.data.features, found.hidden.filter(feature => !own.test(feature.layer))) } : file.data;
    const swapped = mergeRefinedCandidates(bare, data, own, georeference?.scale), settled = found && settleHills(swapped.features, found.candidates, found.limits, found.scale);
    const merged = settled ? { ...swapped, features: settled.features } : swapped;
    if (found && settled) { hillsWith.current = { ...found, rings: settled.rings, contours: settled.contours, hidden: settled.hidden }; setHills(hillsWith.current); }
    const layersNow = importLayers(merged);
    setFile({ name: file.name, data: merged });
    setLayers(layersNow);
    // Nya lager får förslag ur namnen; de som redan hade en symbol behåller den.
    setMapping(current => new Map([...layersNow.flatMap(layer => { const id = suggestSymbol(layer, symbolList, norm); return id ? [[layer.name, id] as const] : []; }),
      ...[...current].filter(([layer]) => layersNow.some(row => row.name === layer))]));
  }, [file, openData, symbolList, norm, georeference?.scale]);
  /** Det som visas utan höjdernas ringar och med punkthöjderna de ersatte, inför en omräkning av kurvorna. */
  const withoutHills = useCallback((features: readonly SourceFeature[]): readonly SourceFeature[] => {
    const found = hillsWith.current;
    if (!found) return features;
    hillsWith.current = { ...found, rings: 0, contours: 0, hidden: [] };
    return unsettleHills(features, found.hidden);
  }, []);
  /**
   * Negativ kurvbild (ägaren 2026-11-15) efter att kurvorna räknats om: sänkorna väljs på nytt mot kurvorna som de blev (en
   * sänka som en ring visade förut kan behöva sin egen symbol nu), och lutningsstrecken sätts efter höjden. Utan markens höjd
   * eller utan sökta sänkor lämnas objekten som de är. Före sänkorna får små höjder sin ring (`features` ska vara utan dem,
   * `withoutHills`).
   */
  const withPits = useCallback((features: readonly SourceFeature[], field: HeightField | undefined, limits?: PitLimits, hillLimits?: { limits: HillLimits; level: number }) => {
    const found = pitsWith.current, high = hillsWith.current;
    let next = features, chosen: { points: number; rings: number } | undefined;
    if (high) {
      const settled = settleHills(next, high.candidates, hillLimits?.limits ?? high.limits, high.scale);
      next = settled.features;
      hillsWith.current = { ...high, ...hillLimits, rings: settled.rings, contours: settled.contours, hidden: settled.hidden };
      setHills(hillsWith.current);
    }
    if (found) {
      const rest = features.filter(feature => !PIT_LAYERS.test(feature.layer)), choice = choosePits(found.candidates, limits ?? found.limits, found.scale, rest);
      next = [...rest, ...pitFeatures(choice)]; chosen = { points: choice.points.length, rings: choice.rings.length };
    }
    const ticked = field ? tickDepressions(next, field) : undefined;
    return { features: ticked?.features ?? [...next], chosen, ticks: ticked && { ticks: ticked.ticks, byHeight: ticked.byHeight } };
  }, []);
  /**
   * Reglaget «Lugna kurvor på flack mark»: kurvorna och hjälpkurvorna i det som visas byts mot de lugnade (inga dubbletter),
   * räknade från kurvorna som de var före förra nivån. `slopeAt` ger markens medellutning i kandidaternas koordinatsystem.
   */
  const calmContours = useCallback((level: number, slopeAt: (x: number, y: number) => number | undefined): CalmOutcome | undefined => {
    if (!file) return undefined;
    // «Tydligare kurvbild» ligger ovanpå: den tas bort först och läggs på igen efteråt.
    const shown = withoutHills(file.data.features), before = clear ? restoreFlatContours(shown, clear) : shown;
    const result = calmFlatContours(calm ? restoreFlatContours(before, calm) : before, slopeAt, flatLimitsAt(level));
    const outcome = { removed: result.removed, added: result.added, formlineMeters: result.formlineMeters, rings: result.rings, level };
    const again = clear && clearWith.current ? clearContours(result.features, clearWith.current.field, clearWith.current.settings) : undefined;
    const settled = withPits(again?.features ?? result.features, clearWith.current?.field);
    const data = { ...file.data, features: settled.features };
    setFile({ name: file.name, data }); setLayers(importLayers(data)); setCalm(outcome);
    setClear(again && clearWith.current ? { ...again, settings: clearWith.current.settings, suggested: clear?.suggested } : undefined);
    if (pitsWith.current && settled.chosen) { pitsWith.current = { ...pitsWith.current, ...settled.chosen, ...settled.ticks }; setPits(pitsWith.current); }
    return outcome;
  }, [file, calm, clear, withPits, withoutHills]);
  /** Reglagen «Tydligare kurvbild»: kurvorna i det som visas byts mot de utjämnade och gallrade, räknade från de lugnade. */
  const clearCurves = useCallback((settings: ClearSettings, field: HeightField): ClearOutcome | undefined => {
    if (!file) return undefined;
    const shown = withoutHills(file.data.features);
    const result = clearContours(clear ? restoreFlatContours(shown, clear) : shown, field, settings);
    const outcome = { ...result, settings, suggested: clear?.suggested };
    const settled = withPits(result.features, field);
    const data = { ...file.data, features: settled.features };
    clearWith.current = { settings, field };
    setFile({ name: file.name, data }); setLayers(importLayers(data)); setClear(outcome);
    if (pitsWith.current && settled.chosen) { pitsWith.current = { ...pitsWith.current, ...settled.chosen, ...settled.ticks }; setPits(pitsWith.current); }
    return outcome;
  }, [file, clear, withPits, withoutHills]);
  /** Det som visas efter ett nytt val: nya lager (förvalet gav kanske inga) får förslag ur namnen, de andra behåller sina symboler. */
  const showSettled = useCallback((shown: { name: string; data: SourceData }, features: SourceFeature[]) => {
    const data = { ...shown.data, features }, layersNow = importLayers(data);
    setFile({ name: shown.name, data }); setLayers(layersNow);
    setMapping(current => new Map([...layersNow.flatMap(layer => { const id = suggestSymbol(layer, symbolList, norm); return id ? [[layer.name, id] as const] : []; }),
      ...[...current].filter(([layer]) => layersNow.some(row => row.name === layer))]));
  }, [symbolList, norm]);
  /** Reglaget «Gropar och sänkor»: sänkornas egna lager i det som visas byts mot valet med de nya gränserna (`level` är mängden 1–10). */
  const choosePitLimits = useCallback((limits: PitLimits, level: number): PitOutcome | undefined => {
    const found = pitsWith.current;
    if (!file || !found) return undefined;
    const settled = withPits(withoutHills(file.data.features), clearWith.current?.field, limits);
    const outcome: PitOutcome = { ...found, limits, level, ...settled.chosen, ...settled.ticks };
    pitsWith.current = outcome;
    setPits(outcome); showSettled(file, settled.features);
    return outcome;
  }, [file, withPits, withoutHills, showSettled]);
  /** Reglaget «Små höjder som ring»: höjdernas ringar i det som visas byts mot valet med den nya gränsen, och punkthöjderna följer med. */
  const chooseHillLimits = useCallback((limits: HillLimits, level: number): HillOutcome | undefined => {
    if (!file || !hillsWith.current) return undefined;
    const settled = withPits(withoutHills(file.data.features), clearWith.current?.field, undefined, { limits, level });
    if (pitsWith.current && settled.chosen) { pitsWith.current = { ...pitsWith.current, ...settled.chosen, ...settled.ticks }; setPits(pitsWith.current); }
    showSettled(file, settled.features);
    return hillsWith.current;
  }, [file, withPits, withoutHills, showSettled]);
  return { file, calm, calmContours, clear, clearCurves, /** Sänkorna som söktes när grundkartan lästes in, och reglagets val bland dem. */ pits, choosePitLimits, /** Små höjder som fick en ring när grundkartan lästes in, och reglagets val bland dem. */ hills, chooseHillLimits, focus, setFocus, mode, setMode, /** Så många kandidater som slogs ihop med kartans ytor. */ extended, /** Så många av kartans objekt som byttes ut när kandidaterna lades in, och lutningsstrecken som följde med. */ replaced, ticks, /** Pappret som märkningens ram gjordes för när grundkartan lades in. */ marked, /** Höjden som «Tydligare kurvbild» senast räknades med. */ clearField: () => clearWith.current?.field,
    /** Nya kandidater väntar på svar (de som visas är inte införda): läs in dem ändå, eller behåll de som visas. */
    pendingReplace: pendingReplace?.fileName,
    replaceAnyway: () => { const pending = pendingReplace; setPendingReplace(undefined); pending?.open(); },
    keepCurrent: () => setPendingReplace(undefined), sprint, layers, mapping, choose, crs, setCrs: (value: number | undefined) => { setCrs(value); setFit(undefined); }, result, computing, readBaseMap,
    fit, fitToMap, clearFit: () => setFit(undefined), canFit: !!session,
    /** Meter i terrängen per mm på kartan (för att visa inpassningen i meter). */
    metersPerMm: georeference ? georeference.scale / 1000 : 1, problem, setProblem, progress, sent, dwgSent, open, openData, refine, fetchOsm, fetching, propose, cancel,
    accept, accepted, canAccept: !!commitMany && view.viewer.canEdit,
    profile, saveProfile, canShareProfile: !!view.club,
    /** Sammanslagning av kartor (ägaren 2026-12-03): etappen filen klipps mot, kurvorna ur lasern och den senast inlagda kartfilen. */
    stage, stageAreaId, clipToArea, heightFromLaser, setHeightFromLaser, lastPlaced, presetHeight,
    hideOnMap, setHideOnMap, skipped,
    toggleLayer: (layer: string) => setSkipped(current => { const next = new Set(current); if (next.has(layer)) next.delete(layer); else next.add(layer); return next; }),
    normed, setNormed, maskBuiltOn, setMaskBuiltOn, sprintCleanOn, setSprintCleanOn, builtMetres, setBuiltMetres, candidates: hideOnMap ? NO_CANDIDATES : result?.objects ?? primary.question?.objects ?? NO_CANDIDATES, canImport: view.viewer.canPropose,
    /** K4c Huvudkälla: projektets huvudkällor och frågan om OpenStreetMaps objekt; kryssrutan för filen som visas. */
    primary, primaryEligible: primaryEligible && primary.canMark, primaryOn, setPrimaryOn };
}
