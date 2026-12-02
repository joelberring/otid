"use client";

import { useEffect, useMemo, useState } from "react";
import { printColorsEn } from "../../i18n/course-setting-print-more-en";
import { useTexts } from "../language-provider";
import { withPaper, type MapColorAdjust, type PrintProfile, type PrintSymbolOverride, type SheetFrame } from "@o-tid/course-setting";
import { printColorsSv } from "../../i18n/course-setting-print-colors-sv";
import { compareDpi, compareFrame, cssOfCmyk } from "../../lib/course-setting-bl-proposal";
import type { SymbolLookup } from "../../lib/course-setting-description-draw";
import { mapRenderRequest } from "../../lib/course-setting-print";
import type { PressLayers } from "../../lib/course-setting-press-layers";
import { FrameView, type OverBandImage } from "./course-setting-sheet";
import styles from "./course-setting-bl-compare.module.css";

/** Jämförelsen står överst i förslaget och ritas före kartbitarna (2) och arken (0). */
const COMPARE_PRIORITY = 3;

/** En kartbild ur Workern (bild-URL) för ett utsnitt, med färgerna och eventuellt bara vissa färger. */
export interface RenderView {
  readonly width: number; readonly height: number; readonly pxPerMm: number; readonly origin: { x: number; y: number };
  readonly colorAdjust?: Readonly<Record<number, MapColorAdjust>> | undefined;
  readonly onlyColors?: readonly number[] | undefined;
  readonly background?: boolean | undefined;
  /** Kartsymbolernas mått vid utskrift (tryckläget); saknas = som i kartfilen. */
  readonly symbols?: readonly PrintSymbolOverride[] | undefined;
}
export type RenderImage = (view: RenderView, priority: number) => Promise<string>;

/** Purple Pens lila, som banan ritas i "före" (som i dag). */
const PURPLE_PEN = { c: 20, m: 100, y: 0, k: 0 };

/**
 * Hela kartan före och efter på ett utsnitt av den riktiga kartan (första arkets ram): före = kartfilens färger med banan
 * överst, efter = färgerna som trycks (`adjust`, samma som förhandsvisningen och PDF:en) med banan i ordningen som gäller
 * (kartan under banan, BENEATH/LOWER, bandade OVER-bilder och UPPER).
 */
export function BlCompare({ frame: sheetFrame, profile, adjust, layers, symbols, render }: {
  frame: SheetFrame; profile: PrintProfile; adjust: Readonly<Record<number, MapColorAdjust>>; layers: PressLayers | undefined; symbols: SymbolLookup;
  render: RenderImage;
}) {
  const text = useTexts(printColorsSv, printColorsEn);
  // Samma utsnitt efter varje sparning (dokumentet läses om): nyckeln håller bilderna kvar.
  const frameKey = JSON.stringify([sheetFrame.mapArea, sheetFrame.clip, sheetFrame.transform, sheetFrame.figures.length,
    sheetFrame.mirror, sheetFrame.whiteAreas, sheetFrame.markingClip]);
  const frame = useMemo(() => compareFrame(sheetFrame), [frameKey]);
  const view = useMemo(() => mapRenderRequest(frame, compareDpi(frame.clip)), [frame]);
  const after = useMemo(() => ({ adjust, overBands: layers?.overBands ?? [] }), [adjust, layers]);
  const afterKey = JSON.stringify(after);
  const [before, setBefore] = useState<string>();
  const [images, setImages] = useState<{ key: string; under: string; bands: readonly OverBandImage[] }>();
  const [split, setSplit] = useState(50);
  useEffect(() => {
    let live = true;
    void render(view, COMPARE_PRIORITY).then(url => { if (live) setBefore(url); }, error => console.error("Kartbiten kunde inte ritas", error));
    return () => { live = false; };
  }, [view, render]);
  useEffect(() => {
    let live = true;
    void (async () => {
      // Hela kartan underst och varje OVER-band i exakt rank-ordning (som SheetView och PDF:en).
      const under = await render({ ...view, colorAdjust: after.adjust }, COMPARE_PRIORITY);
      const bands: OverBandImage[] = [];
      for (const band of after.overBands) {
        if (!live) return;
        const url = await render({ ...view, colorAdjust: after.adjust, onlyColors: band.ids, background: false }, COMPARE_PRIORITY);
        bands.push({ kind: band.kind, url });
      }
      if (live) setImages({ key: afterKey, under, bands });
    })().catch(error => console.error("Kartbiten kunde inte ritas", error));
    return () => { live = false; };
  }, [view, after, afterKey, render]);
  const { clip } = frame;
  const viewBox = `${clip.x} ${clip.y} ${clip.width} ${clip.height}`;
  const afterLayers = layers && layers.overBands.length > 0 ? { norm: layers.norm, numbersOnTop: layers.numbersOnTop, passagesOnTop: layers.passagesOnTop } : undefined;
  const ready = before && images;
  return <section className={styles.compare} aria-labelledby="bl-compare">
    <h3 id="bl-compare">{text.compare}</h3>
    <p className={styles.muted}>{text.compareHelp}</p>
    <div className={styles.stageLabels}><span>{text.showBefore}</span><span>{text.showAfter}</span></div>
    <div className={styles.stage} style={{ aspectRatio: `${clip.width} / ${clip.height}` }} data-testid="bl-compare" data-ready={ready ? "yes" : "no"}>
      <svg viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true" data-testid="bl-compare-before">
        <FrameView id="bl-before" frame={frame} symbols={symbols} image={before} courseColor={cssOfCmyk(PURPLE_PEN)} markTestIds={false} />
      </svg>
      {images && <div className={styles.after} style={{ clipPath: `inset(0 0 0 ${split}%)` }} data-testid="bl-compare-after">
        <svg viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
          <FrameView id="bl-after" frame={frame} symbols={symbols} image={images.under} overBandImages={images.bands} layers={afterLayers}
            courseColor={cssOfCmyk(withPaper(profile.course.cmyk, profile.paper))} markTestIds={false} />
        </svg>
      </div>}
      {images && <span className={styles.divider} style={{ left: `${split}%` }} title={text.compareDivider} aria-hidden="true" />}
    </div>
    {!ready && <p role="status" className={styles.muted}>{text.compareWaiting}</p>}
    <input className={styles.slider} type="range" min={0} max={100} value={split} aria-label={text.compareSlider} onChange={event => setSplit(Number(event.target.value))}
      data-testid="bl-compare-slider" />
  </section>;
}
