"use client";

import { mapProjectImportSv } from "../../i18n/map-project-import-sv";
import { mapProjectImportEn } from "../../i18n/map-project-tools-en";
import type { CatalogSymbol } from "../../lib/map-project-protocol";
import { SPRINT_BUILT_RANGE } from "@o-tid/map-revision";
import { useTexts } from "../language-provider";
import { Button } from "../ui";
import type { AcceptMode, useMapProjectImport } from "./use-map-project-import";
import { MapProjectPrimaryCheck, MapProjectPrimaryQuestion } from "./map-project-primary";
import styles from "./map-project-candidate-bar.module.css";

/**
 * Ägaren 2026-11-11 («jag förstår inte hur jag ska få in materialet i redigerbara lager», «itereringar … innan de genererade
 * lagren flyttar till de riktiga lagren»): när en inläsning visas som kandidater ligger en rad under kartan med lagren
 * (symbol och antal, var och en går att välja bort) och knapparna för att lägga in dem i kartan, lämna dem som förslag,
 * dölja dem en stund eller avbryta. Kandidaterna ur lasern generaliseras efter normen (förval, går att slå av). Samma val finns under Importera vektorer, där symbolerna också går att byta.
 */
export function MapProjectCandidateBar({ importer, symbols, onShowLayers }: { importer: ReturnType<typeof useMapProjectImport>;
  symbols: ReadonlyMap<string, CatalogSymbol>; onShowLayers: () => void }) {
  const text = useTexts(mapProjectImportSv, mapProjectImportEn);
  // K4c: sedan utkastet lagts in står frågan om OpenStreetMaps objekt inom huvudkällan här.
  if (!importer.file) return <MapProjectPrimaryQuestion importer={importer} />;
  const count = importer.result?.objects.length ?? 0;
  const rows = importer.layers.filter(layer => importer.mapping.has(layer.name));
  return <section className={styles.bar} aria-label={text.barLabel} data-testid="map-project-candidate-bar">
    <strong className={styles.title}>{text.barTitle(importer.file.name)}</strong>
    {importer.pendingReplace && <p role="alert" data-testid="map-project-candidate-replace">
      {text.replaceQuestion(importer.file.name, importer.pendingReplace)}{" "}
      <Button variant="secondary" onClick={importer.replaceAnyway} data-testid="map-project-candidate-replace-yes">{text.replaceYes}</Button>{" "}
      <Button variant="quiet" onClick={importer.keepCurrent}>{text.replaceNo}</Button>
    </p>}
    {/* Medan kandidaterna räknas om står den förra bilden kvar (ägaren 2026-11-12: fliken hängde på ett helt kartblad). */}
    {importer.computing && <small role="status" className={styles.muted} data-testid="map-project-candidate-computing">{text.barComputing}</small>}
    <span className={styles.layers}>
      {rows.map(layer => {
        const symbol = symbols.get(importer.mapping.get(layer.name)!);
        const on = !importer.skipped.has(layer.name);
        return <label key={layer.name} className={styles.layer} data-on={on || undefined} title={layer.name}>
          <input type="checkbox" checked={on} onChange={() => importer.toggleLayer(layer.name)} data-testid="map-project-candidate-layer" />
          {symbol ? `${symbol.code} ${symbol.name}` : layer.name} <small>({layer.count})</small>
        </label>;
      })}
      {importer.layers.length > rows.length && <small className={styles.muted}>{text.barUnmapped(importer.layers.length - rows.length)}</small>}
    </span>
    <label className={styles.layer} data-on={importer.normed || undefined}>
      <input type="checkbox" checked={importer.normed} onChange={() => importer.setNormed(!importer.normed)} data-testid="map-project-candidate-normed" />
      {text.barNormed}{importer.result?.generalized && <small> ({text.barNormedDone(importer.result.generalized.removed, importer.result.generalized.simplified)})</small>}
    </label>
    <label className={styles.layer} data-on={importer.maskBuiltOn || undefined}>
      <input type="checkbox" checked={importer.maskBuiltOn} onChange={() => importer.setMaskBuiltOn(!importer.maskBuiltOn)} data-testid="map-project-candidate-built" />
      {text.barBuilt}{importer.result?.builtMask && <small> ({text.barBuiltDone(importer.result.builtMask.removed, importer.result.builtMask.clipped)})</small>}
    </label>
    {/* Ägaren 2026-11-23: på sprintkartor inga kärr och bäckar nära bebyggt och inga stigar i vägar (förval på, avståndet går att ändra). */}
    {importer.sprint && <label className={styles.layer} data-on={importer.sprintCleanOn || undefined}>
      <input type="checkbox" checked={importer.sprintCleanOn} onChange={() => importer.setSprintCleanOn(!importer.sprintCleanOn)} data-testid="map-project-candidate-sprint-clean" />
      {text.barSprintClean}{importer.result?.sprintClean && <small> ({text.barSprintCleanDone(importer.result.sprintClean.water, importer.result.sprintClean.paths, importer.result.sprintClean.rings)})</small>}
    </label>}
    {importer.sprint && importer.sprintCleanOn && <label className={styles.layer}>
      {text.barSprintMetres}{" "}
      <input type="range" min={SPRINT_BUILT_RANGE.min} max={SPRINT_BUILT_RANGE.max} step={5} value={importer.builtMetres}
        onChange={event => importer.setBuiltMetres(Number(event.target.value))} data-testid="map-project-candidate-built-metres" /> {importer.builtMetres} m
    </label>}
    {/* Ägaren 2026-11-14: göra om ett tema (kurvbilden, grönt) på en befintlig karta utan dubbletter; 2026-11-18: utvidga befintliga ytor. */}
    {importer.canAccept && <label className={styles.layer} title={text.barModeHelp[importer.mode]}>
      {text.barMode}{" "}
      <select value={importer.mode} onChange={event => importer.setMode(event.target.value as AcceptMode)} data-testid="map-project-candidate-mode">
        {(["add", "extend", "replace"] as const).map(mode => <option key={mode} value={mode}>{text.barModes[mode]}</option>)}
      </select>
    </label>}
    <MapProjectPrimaryCheck importer={importer} className={styles.layer} />
    <label className={styles.layer} data-on={importer.focus || undefined}>
      <input type="checkbox" checked={importer.focus} onChange={() => importer.setFocus(!importer.focus)} data-testid="map-project-candidate-focus" />
      {text.barFocus}
    </label>
    <span className={styles.actions}>
      {importer.canAccept && <Button variant="primary" disabled={count === 0 || !!importer.progress || importer.computing} onClick={importer.accept} data-testid="map-project-candidate-accept">
        {text.accept(count)}</Button>}
      <Button variant={importer.canAccept ? "secondary" : "primary"} disabled={count === 0 || !!importer.progress || importer.computing} onClick={() => void importer.propose()}
        data-testid="map-project-candidate-propose">{importer.progress ? text.sending(importer.progress.done, importer.progress.total) : text.propose(count)}</Button>
      <Button variant="quiet" aria-pressed={importer.hideOnMap} onClick={() => importer.setHideOnMap(!importer.hideOnMap)}>
        {importer.hideOnMap ? text.showOnMap : text.hideOnMap}</Button>
      <Button variant="quiet" onClick={() => {
        onShowLayers();
        // Panelen Importera vektorer öppnas och visas när fliken Lager har ritats.
        setTimeout(() => {
          const panel = document.querySelector('[data-testid="map-project-import"]');
          if (panel instanceof HTMLDetailsElement) panel.open = true;
          panel?.scrollIntoView({ block: "start" });
        }, 60);
      }}>{text.barSymbols}</Button>
      <Button variant="quiet" onClick={importer.cancel} data-testid="map-project-candidate-cancel">{text.cancel}</Button>
    </span>
  </section>;
}
