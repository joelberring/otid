"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MAGNET_DEFAULTS, MAGNET_THRESHOLD_RANGE } from "@o-tid/domain";
import { bingoEn } from "../../i18n/bingo-en";
import { bingoSv } from "../../i18n/bingo-sv";
import { magnetBridge, removeListener } from "../../lib/otid-tracking";
import { ReadoutSound } from "../../readout/sound";
import { useTexts } from "../language-provider";
import { Button, Facts, Notice } from "../ui";
import { EMPTY_METER, METER_WINDOW_MS, meterStep, type MeterState } from "./magnet-meter-state";
import { pingOk } from "./use-app-tracking";
import styles from "./bingo.module.css";

const noSubscription = () => () => undefined;
const hasMagnet = () => magnetBridge() !== undefined;
const CHART_W = 340, CHART_H = 140;

/**
 * Mätsidan för magnetstämpling (prov, ADR-0227 tillägg 2026-12-01): fältet live, webbens och appens baslinje, tröskeln och
 * pip vid utslag, så att olika magneter och telefoner kan provas. Utan pass: inget sparas och ingen position används.
 * Webbens utslag (förlagan i `@o-tid/domain`) och appens (Kotlin/Swift) räknas var för sig så att de kan jämföras.
 */
export function MagnetMeter() {
  const text = useTexts(bingoSv.meter, bingoEn.meter);
  const available = useSyncExternalStore(noSubscription, hasMagnet, () => false);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [sensor, setSensor] = useState<string>();
  const [threshold, setThreshold] = useState(MAGNET_DEFAULTS.thresholdUt);
  const [meter, setMeter] = useState<MeterState>(EMPTY_METER);
  const [appBaseline, setAppBaseline] = useState<number | null>(null);
  const [appHits, setAppHits] = useState(0);
  const thresholdRef = useRef(threshold);
  const meterRef = useRef(meter);
  const sound = useRef(new ReadoutSound());
  useEffect(() => { thresholdRef.current = threshold; }, [threshold]);

  useEffect(() => {
    const bridge = magnetBridge();
    if (!running || !bridge) return;
    const samples = bridge.addListener("magnetSamples", batch => {
      const step = meterStep(meterRef.current, batch.samples, thresholdRef.current);
      meterRef.current = step.state;
      setMeter(step.state);
      setAppBaseline(batch.baselineUt);
      if (step.newHits > 0) pingOk(sound.current);
    });
    const hits = bridge.addListener("magnetHit", hit => { if (!hit.sessionId) setAppHits(count => count + 1); });
    return () => { removeListener(samples); removeListener(hits); };
  }, [running]);

  // Appen startas om med den nya tröskeln, så att appens utslag räknas med samma tal som webbens.
  useEffect(() => {
    const bridge = magnetBridge();
    if (!running || !bridge) return;
    let cancelled = false;
    bridge.magnetStart({ thresholdUt: threshold, areas: [], samples: true })
      .then(answer => { if (!cancelled) { setSensor(answer.sensor); setProblem(undefined); } },
        (error: unknown) => { if (!cancelled) { setProblem(error instanceof Error ? error.message : String(error)); setRunning(false); } });
    return () => { cancelled = true; };
  }, [running, threshold]);

  // Stoppas när sidan lämnas.
  useEffect(() => () => {
    void magnetBridge()?.magnetStop().catch((error: unknown) => console.warn("Magnetometern kunde inte stoppas", error));
  }, []);

  const start = () => {
    void sound.current.unlock();
    meterRef.current = EMPTY_METER; setMeter(EMPTY_METER); setAppHits(0); setAppBaseline(null); setRunning(true);
  };
  const stop = () => {
    setRunning(false);
    void magnetBridge()?.magnetStop().catch((error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  };

  const now = meter.history[meter.history.length - 1];
  const baseline = meter.detector.baseline;
  const round = (value: number | null | undefined) => value === null || value === undefined ? "–" : `${Math.round(value)} ${text.unit}`;
  const thresholdOk = threshold >= MAGNET_THRESHOLD_RANGE.min && threshold <= MAGNET_THRESHOLD_RANGE.max;

  return <main className={styles.page} data-testid="magnet-meter">
    <h1>{text.title}</h1>
    <p>{text.intro}</p>
    {!available ? <Notice tone="error" role="alert">{text.needsApp}</Notice> : <>
      {problem && <Notice tone="error" role="alert">{text.failed(problem)}</Notice>}
      <label className={styles.field}>{text.threshold}
        <input type="number" min={MAGNET_THRESHOLD_RANGE.min} max={MAGNET_THRESHOLD_RANGE.max} step={10} value={threshold}
          onChange={event => { const value = Math.round(Number(event.target.value)); if (value >= MAGNET_THRESHOLD_RANGE.min && value <= MAGNET_THRESHOLD_RANGE.max) setThreshold(value); }}
          aria-invalid={!thresholdOk || undefined} />
        <span className={styles.muted}>{text.thresholdHelp}</span></label>
      {running ? <Button variant="secondary" onClick={stop}>{text.stop}</Button>
        : <Button variant="primary" className={styles.start} onClick={start} data-testid="magnet-start">{text.start}</Button>}
      <Facts columns={2} label={text.title} items={[
        { label: text.field, value: round(now?.[1]) },
        { label: text.peak, value: round(meter.peak || undefined) },
        { label: text.baselineWeb, value: round(baseline) },
        { label: text.baselineApp, value: round(appBaseline) },
        { label: text.hitsWeb, value: String(meter.hits) },
        { label: text.hitsApp, value: String(appHits) }
      ]} />
      {meter.lastHit && <p role="status">{text.lastHit(Math.round(meter.lastHit.magnitudeUt), Math.round(Math.abs(meter.lastHit.magnitudeUt - meter.lastHit.baselineUt)))}</p>}
      <MeterChart history={meter.history} threshold={threshold} label={text.chart} />
      <p className={styles.muted}>{text.compare}</p>
      {sensor && <p className={styles.muted}>{text.sensor(sensor)}</p>}
    </>}
  </main>;
}

/** Kurvan: fältet (heldragen), baslinjen (streckad) och tröskeln över baslinjen (prickad), de senaste tio sekunderna. */
function MeterChart({ history, threshold, label }: { history: MeterState["history"]; threshold: number; label: string }) {
  const end = history[history.length - 1]?.[0] ?? 0;
  const top = Math.max(200, ...history.map(([, value, base]) => Math.max(value, base + threshold))) * 1.1;
  const x = (t: number) => ((t - (end - METER_WINDOW_MS)) / METER_WINDOW_MS) * CHART_W;
  const y = (value: number) => CHART_H - (value / top) * CHART_H;
  const line = (pick: (row: MeterState["history"][number]) => number) => history.map(row => `${x(row[0]).toFixed(1)},${y(pick(row)).toFixed(1)}`).join(" ");
  return <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} width="100%" role="img" aria-label={label} className={styles.meterChart}>
    <polyline points={line(([, , base]) => base + threshold)} fill="none" stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 3" />
    <polyline points={line(([, , base]) => base)} fill="none" stroke="var(--muted)" strokeWidth={1} strokeDasharray="6 4" />
    <polyline points={line(([, value]) => value)} fill="none" stroke="var(--accent)" strokeWidth={2} />
  </svg>;
}
