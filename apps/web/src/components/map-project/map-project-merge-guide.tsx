"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MapProjectView } from "@o-tid/contracts";
import type { Point } from "@o-tid/map-file";
import { mapNorm } from "@o-tid/map-revision";
import { mapMergeGuideEn } from "../../i18n/map-merge-guide-en";
import { mapMergeGuideSv } from "../../i18n/map-merge-guide-sv";
import type { CatalogSymbol } from "../../lib/map-project-protocol";
import { EMPTY_MERGE, MERGE_STEPS, mergeState, readMergeMemory, revisedOnOf, writeMergeMemory, type MergeMemory, type MergeStep } from "../../lib/map-project-merge-guide";
import { useTexts } from "../language-provider";
import { Button } from "../ui";
import type { useMapProjectImport } from "./use-map-project-import";
import { SEAM_DEFAULT_METRES, type useMapProjectSeams } from "./use-map-project-seams";
import styles from "./map-project-guide.module.css";

export interface MergeArea { readonly areaId: string; readonly name: string; readonly polygon: readonly (readonly Point[])[]; readonly revisedOn?: string | null | undefined }

/**
 * Guiden «Slå ihop kartor» (ägaren 2026-12-03: «kartorna kring Älvsjö, Långbro och Fruängen ska slås ihop … målet är ny
 * kartnorm … en särskild guide i steg som man kan följa»). Åtta steg; läget härleds ur kartan och det guiden minns
 * (`map-project-merge-guide.ts`). Den gör inget eget med kartan: den använder importen (kartfil, etapp, symbolöversättning),
 * skarvfogningen (`useMapProjectSeams`), laserguiden och «Rätta efter sprintnormen» i den ordning sammanslagningen kräver.
 */
export function MapProjectMergeGuide({ view, scale, symbols, areas, importer, seams, onAreas, onNorm, onRevise, defaultOpen = false }: {
  view: MapProjectView; scale: number; symbols: ReadonlyMap<string, CatalogSymbol>; areas: readonly MergeArea[];
  importer: ReturnType<typeof useMapProjectImport>; seams: ReturnType<typeof useMapProjectSeams> | undefined;
  onAreas: () => void; onNorm: (() => void) | undefined;
  /** Sätter etappens revideringsdatum (för den som får ändra etapperna). */
  onRevise: ((areaId: string, revisedOn: string) => void) | undefined;
  defaultOpen?: boolean;
}) {
  const text = useTexts(mapMergeGuideSv, mapMergeGuideEn);
  const [memory, setMemory] = useState<MergeMemory>(EMPTY_MERGE);
  useEffect(() => { setMemory(readMergeMemory(view.projectId)); }, [view.projectId]);
  const remember = (change: (current: MergeMemory) => MergeMemory) => setMemory(current => { const next = change(current); writeMergeMemory(view.projectId, next); return next; });
  // En kartfil som lades in för en etapp (i guiden eller i importen) minns guiden.
  const placed = importer.lastPlaced;
  useEffect(() => {
    if (!placed?.areaId) return;
    const areaId = placed.areaId;
    remember(current => ({ ...current, placed: { ...current.placed, [areaId]: { fileName: placed.fileName, year: placed.year, objects: placed.objects, at: new Date().toISOString() } },
      gaps: current.gaps.filter(id => id !== areaId) }));
  }, [placed]);
  useEffect(() => {
    if (seams?.applied === undefined) return;
    const changes = seams.applied;
    remember(current => ({ ...current, seams: { at: new Date().toISOString(), changes } }));
  }, [seams?.applied]);

  const sprintNorm = useMemo(() => mapNorm({ scale, symbols: [...symbols.values()] }) === "ISSPROM", [scale, symbols]);
  const state = mergeState({ sprintNorm, areaIds: areas.map(area => area.areaId), memory });
  const [open, setOpen] = useState(defaultOpen);
  const [shown, setShown] = useState<MergeStep>();
  const step = shown ?? state.step;
  const [metres, setMetres] = useState(SEAM_DEFAULT_METRES);
  const input = useRef<HTMLInputElement>(null);
  const [loadFor, setLoadFor] = useState<MergeArea>();
  const sourceOpen = importer.file?.data.sourceMap ? importer.file.name : undefined;
  const draft = !!importer.file && !importer.file.data.sourceMap;
  const markDone = (name: MergeStep, done: boolean) => remember(current => ({ ...current, done: done ? [...new Set([...current.done, name])] : current.done.filter(row => row !== name) }));
  const doneButton = (name: MergeStep) => <span className={styles.actions}>
    {state.marks[name] === "done" && memory.done.includes(name)
      ? <Button variant="quiet" onClick={() => markDone(name, false)}>{text.markUndo}</Button>
      : <Button variant="secondary" onClick={() => markDone(name, true)} data-testid={`map-project-merge-done-${name}`}>{text.markDone}</Button>}
  </span>;
  const gapNames = areas.filter(area => memory.gaps.includes(area.areaId)).map(area => area.name);

  const choose = async (files: readonly File[]) => {
    const area = loadFor;
    if (!files.length || !area) return;
    await importer.open(files);
    importer.clipToArea(area);
  };

  const showImport = () => {
    const panel = document.querySelector<HTMLDetailsElement>('[data-testid="map-project-import"]');
    if (!panel) return;
    panel.open = true; panel.scrollIntoView({ block: "start" });
  };

  const bodies: Record<MergeStep, React.ReactNode> = {
    target: <>
      <p data-testid="map-project-merge-target">{sprintNorm ? text.target.ok(scale) : text.target.wrong}</p>
      <p className={styles.muted}>{text.target.why}</p>
    </>,
    stages: <>
      <p>{text.stages.help}</p>
      <p className={styles.muted} data-testid="map-project-merge-stages">{text.stages.count(areas.length)}</p>
      <span className={styles.actions}><Button variant="secondary" onClick={onAreas}>{text.stages.areas}</Button></span>
      <p className={styles.muted}>{text.stages.tip}</p>
    </>,
    load: <>
      <p>{text.load.help}</p>
      <input ref={input} type="file" hidden accept=".ocd,.omap,.xmap" data-testid="map-project-merge-file"
        onChange={event => { const chosen = [...event.target.files ?? []]; event.target.value = ""; void choose(chosen); }} />
      <ul className={styles.steps} data-testid="map-project-merge-areas">
        {areas.map(area => {
          const row = memory.placed[area.areaId], gap = memory.gaps.includes(area.areaId);
          return <li key={area.areaId} data-testid="map-project-merge-area">
            <strong>{area.name}</strong>{" "}
            {row ? <span className={styles.muted}>{text.load.placed(row.fileName, row.year, row.objects)}</span>
              : gap ? <span className={styles.muted}>{text.load.isGap}</span> : null}
            {area.revisedOn && <span className={styles.muted}> · {text.load.revised(area.revisedOn)}</span>}
            <span className={styles.actions}>
              {!row && !gap && importer.canImport && <Button variant="secondary" disabled={!!importer.progress}
                onClick={() => { setLoadFor(area); input.current?.click(); }}>{text.load.choose}</Button>}
              {!row && <Button variant="quiet" onClick={() => remember(current => ({ ...current,
                gaps: gap ? current.gaps.filter(id => id !== area.areaId) : [...current.gaps, area.areaId] }))}>{gap ? text.load.notGap : text.load.gap}</Button>}
              {row?.year && onRevise && area.revisedOn !== revisedOnOf(row.year) && <Button variant="quiet" onClick={() => onRevise(area.areaId, revisedOnOf(row.year!))}>
                {text.load.revise(row.year)}</Button>}
              {row && <Button variant="quiet" onClick={() => remember(current => {
                const rest = { ...current.placed }; delete rest[area.areaId]; return { ...current, placed: rest }; })}>{text.load.forget}</Button>}
            </span>
          </li>;
        })}
      </ul>
      {state.unplaced.length > 0 && <p className={styles.muted}>{text.load.left(state.unplaced.length)}</p>}
      {sourceOpen && <>
        <p role="status" data-testid="map-project-merge-open">{text.load.open(sourceOpen)}</p>
        <span className={styles.actions}><Button variant="secondary" onClick={showImport}>{text.load.show}</Button></span>
      </>}
    </>,
    seams: !seams?.canSeam ? <p className={styles.muted}>{text.seams.needStages}</p> : <>
      <p>{text.seams.help}</p>
      <label>{text.seams.tolerance(metres)}
        <input type="range" min={1} max={10} step={1} value={metres} onChange={event => setMetres(Number(event.target.value))} data-testid="map-project-merge-tolerance" /></label>
      <span className={styles.actions}>
        <Button variant="secondary" disabled={seams.busy} onClick={() => void seams.find(metres)} data-testid="map-project-merge-seams-find">
          {seams.busy ? text.seams.finding : text.seams.find}</Button>
        {seams.found && seams.found.changes.length > 0 && <Button variant="primary" onClick={seams.apply} data-testid="map-project-merge-seams-apply">
          {text.seams.apply(seams.found.changes.length)}</Button>}
      </span>
      {seams.found && <p role="status" data-testid="map-project-merge-seams-found">
        {seams.found.changes.length ? text.seams.found(seams.found.lines, seams.found.areas, seams.found.points) : text.seams.nothing} {text.seams.open(seams.found.open.length)}</p>}
      {seams.applied !== undefined && <p role="status" className={styles.muted}>{text.seams.applied(seams.applied)}</p>}
    </>,
    height: <>
      <p>{text.height.help}</p>
      <span className={styles.actions}>
        <Button variant="secondary" disabled={!draft} onClick={() => importer.presetHeight("only")} data-testid="map-project-merge-height-only">{text.height.only}</Button>
        {draft && importer.skipped.size > 0 && <Button variant="quiet" onClick={() => importer.presetHeight("all")}>{text.height.all}</Button>}
      </span>
      {!draft && <p className={styles.muted}>{text.height.noDraft}</p>}
      {doneButton("height")}
    </>,
    gaps: <>
      <p>{text.gaps.help}</p>
      <p className={styles.muted}>{gapNames.length ? text.gaps.list(gapNames.join(", ")) : text.gaps.none}</p>
      <span className={styles.actions}>
        <Button variant="secondary" disabled={!draft} onClick={() => importer.presetHeight("without")} data-testid="map-project-merge-gaps-without">{text.gaps.without}</Button>
        {draft && importer.skipped.size > 0 && <Button variant="quiet" onClick={() => importer.presetHeight("all")}>{text.height.all}</Button>}
      </span>
      {doneButton("gaps")}
    </>,
    norm: <>
      <p>{text.norm.help}</p>
      {onNorm && <span className={styles.actions}><Button variant="secondary" onClick={onNorm}>{text.norm.go}</Button></span>}
      {doneButton("norm")}
    </>,
    review: <>
      <p>{text.review.help}</p>
      {doneButton("review")}
    </>
  };

  return <section className={styles.guide} aria-labelledby="map-project-merge-heading" data-testid="map-project-merge-guide" data-step={state.finished ? "finished" : state.step}>
    <div className={styles.head}>
      <h4 id="map-project-merge-heading">{text.heading}</h4>
      <Button variant="quiet" aria-expanded={open} aria-controls="map-project-merge-steps" onClick={() => setOpen(!open)} data-testid="map-project-merge-toggle">
        {open ? text.hide : text.show}</Button>
    </div>
    {!open && <p className={styles.muted}>{state.finished ? text.finished
      : text.stepLabel(MERGE_STEPS.indexOf(state.step) + 1, text.stepNames[state.step], text.marks.current)}</p>}
    {open && <>
      <p className={styles.muted}>{text.intro}</p>
      {state.finished && <p data-testid="map-project-merge-finished">{text.finished}</p>}
      <ol className={styles.steps} id="map-project-merge-steps">
        {MERGE_STEPS.map((name, index) => <li key={name} className={styles.step} data-state={state.marks[name]} data-testid={`map-project-merge-step-${name}`}
          aria-current={state.marks[name] === "current" ? "step" : undefined}>
          <span className={styles.mark} aria-hidden="true">{state.marks[name] === "done" ? "✓" : index + 1}</span>
          <div className={styles.body}>
            <Button variant="quiet" aria-expanded={step === name} onClick={() => setShown(step === name ? undefined : name)}>
              <span className={styles.name}>{text.stepNames[name]}<span className={styles.srOnly}> ({text.marks[state.marks[name]]})</span></span></Button>
            {step === name && bodies[name]}
          </div>
        </li>)}
      </ol>
      {(state.finished || memory !== EMPTY_MERGE) && <span className={styles.actions}>
        <Button variant="quiet" onClick={() => { remember(() => EMPTY_MERGE); setShown(undefined); }} data-testid="map-project-merge-restart">{text.restart}</Button></span>}
    </>}
  </section>;
}
