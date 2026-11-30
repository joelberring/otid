"use client";

import { useEffect, useState } from "react";
import type { MapColorAdjust, PrintSymbolOverride } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import type { Bounds } from "../../lib/course-setting-viewport";
import { MapRenderSession } from "../../lib/course-setting-map-protocol";
import { controlledWorker } from "../../lib/course-setting-worker";
import { fetchPrintLinkMap, type PrintLinkKey } from "../../lib/print-link-api";
import { renderPrintView, startPrintMapSession } from "../course-setting/use-print-map";
import { useTexts } from "../language-provider";
import { Button } from "../ui";
import styles from "./print-link-page.module.css";

const createMapWorker = () => controlledWorker(() => new Worker(new URL("../../lib/course-setting-map-worker.ts", import.meta.url), { type: "module" }));
const WIDTH = 720, HEIGHT = 480;
const ZOOMS = [1.5, 3, 6, 12] as const;

/**
 * ADR-0231: ett utsnitt av kartan i tryckarens färger, ritat av samma Worker som banläggningen och med samma justering som
 * PDF:en (`mapColorAdjust`). «Före» och «Efter» växlar; ritas om ~250 ms efter en ändring. Utan kartfil (eller om den är
 * nedladdningsspärrad) visas bara en rad: färgrutorna i tabellen visar ändringen.
 */
export function PrinterPreview({ linkKey, hasMap, before, after, beforeSymbols, symbols }: { linkKey: PrintLinkKey; hasMap: boolean;
  before: Readonly<Record<number, MapColorAdjust>>; after: Readonly<Record<number, MapColorAdjust>>;
  /** Symbolernas mått «Före»: arrangörens profil (som arrangörens PDF), oftast inga. */
  beforeSymbols: readonly PrintSymbolOverride[];
  /** Symbolernas mått «Efter»: arrangörens med tryckarens ovanpå (som tryckarens PDF). */
  symbols: readonly PrintSymbolOverride[] }) {
  const text = useTexts(printLinkSv.preview, printLinkEn.preview);
  const [session, setSession] = useState<MapRenderSession>();
  const [bounds, setBounds] = useState<Bounds>();
  const [state, setState] = useState<"reading" | "ready" | "failed">("reading");
  const [mode, setMode] = useState<"BEFORE" | "AFTER">("AFTER");
  const [zoom, setZoom] = useState(1);
  const [image, setImage] = useState<string>();

  useEffect(() => {
    if (!hasMap) return;
    return startPrintMapSession({
      createSession: (onLoaded, onError) => new MapRenderSession(createMapWorker, onLoaded, onError),
      fetchFile: signal => fetchPrintLinkMap(linkKey, signal),
      onReady: (created, loaded) => { setBounds(loaded.bounds); setSession(created); setState("ready"); },
      onFailed: () => setState("failed")
    });
  }, [hasMap, linkKey]);

  const adjust = mode === "BEFORE" ? before : after;
  const shown = mode === "BEFORE" ? beforeSymbols : symbols;
  const drawn = shown.length === 0 ? undefined : shown;
  useEffect(() => {
    if (!session || !bounds) return;
    let stopped = false;
    const timer = window.setTimeout(() => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const pxPerMm = ZOOMS[zoom]! * ratio;
      const center = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
      const width = Math.round(WIDTH * ratio), height = Math.round(HEIGHT * ratio);
      void renderPrintView(session, { width, height, pxPerMm, origin: { x: center.x - width / 2 / pxPerMm, y: center.y + height / 2 / pxPerMm },
        colorAdjust: adjust, background: true, ...(drawn ? { symbols: drawn } : {}) }).then(url => {
        if (stopped) { URL.revokeObjectURL(url); return; }
        setImage(previous => { if (previous) URL.revokeObjectURL(previous); return url; });
      }, () => { if (!stopped) setState("failed"); });
    }, 250);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [session, bounds, adjust, drawn, zoom]);

  if (!hasMap || state === "failed") return <section className={styles.preview} aria-labelledby="print-link-preview">
    <h2 id="print-link-preview">{text.heading}</h2><p className={styles.muted}>{hasMap ? text.failed : text.noMap}</p></section>;
  return <section className={styles.preview} aria-labelledby="print-link-preview" data-testid="print-link-preview">
    <div className={styles.previewHead}>
      <h2 id="print-link-preview">{text.heading}</h2>
      <div className={styles.segment} role="group" aria-label={text.heading}>
        <Button variant={mode === "BEFORE" ? "selected" : undefined} aria-pressed={mode === "BEFORE"} onClick={() => setMode("BEFORE")}>{text.before}</Button>
        <Button variant={mode === "AFTER" ? "selected" : undefined} aria-pressed={mode === "AFTER"} onClick={() => setMode("AFTER")}>{text.after}</Button>
      </div>
      <div className={styles.segment}>
        <Button aria-label={text.zoomOut} disabled={zoom === 0} onClick={() => setZoom(value => Math.max(0, value - 1))}>−</Button>
        <Button aria-label={text.zoomIn} disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(value => Math.min(ZOOMS.length - 1, value + 1))}>+</Button>
      </div>
    </div>
    <div className={styles.mapFrame}>
      {image ? <img src={image} alt={`${text.alt} (${mode === "BEFORE" ? text.before : text.after})`} width={WIDTH} height={HEIGHT} />
        : <p className={styles.muted} role="status">{text.loading}</p>}
    </div>
  </section>;
}
