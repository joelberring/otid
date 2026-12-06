"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { stationsSv } from "../../i18n/stations-sv";
import { stationsEn } from "../../i18n/workspace-small-en";
import { ReadoutSound } from "../../readout/sound";
import { StationReadError } from "../../lib/station-read-runner";
import { COMPUTER_CLOCK_WARNING_S, measureComputerClock } from "../../lib/computer-clock";
import { deviceRecord, download, rawLogJson } from "../../lib/station-unit";
import {
  batchCount, batchCsv, batchList, batchReducer, batchSummary, checkUnit, configureUnit, emptyBatch, itemAttention, unitOutcome, type BatchItem,
  type BatchOptions, type UnitCheck
} from "../../lib/unit-batch";
import type { ClubDevicesRegister } from "../club-archive/use-club-devices";
import { useTexts } from "../language-provider";
import { useMasterStation } from "../use-master-station";
import { Button, Notice, Section, Status } from "../ui";
import { UnitResultCard, type ConfigPlan } from "./unit-result-card";
import { UnitSeries } from "./unit-series";
import { useAutoOption, useAutoSeries } from "./use-auto-series";
import { UnitSignal, useAttentionWords, useChangeSummary, useProblemText } from "./unit-signal";
import styles from "./club-units.module.css";


/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie. Huvudstationen ansluts en gång; för varje enhet trycker operatören «Läs nästa
 * enhet» (eller mellanslag/Enter): enheten läses, seriens ändringar (klockan, aktiv tid) skrivs i en skrivning, enheten
 * sparas i registret och sidan ger ett synligt och hörbart besked. Läsfel stoppar inte serien: «Försök igen» eller «Hoppa över».
 *
 * Ägaren 2026-12-06: i första provet med en riktig enhet skrev ingen utläsning något: valen före start gällde bara om de bekräftats
 * innan huvudstationen anslöts, låstes sedan och syntes inte (råloggarna har ingen SET_TIME, och ingen skrivning efter en
 * utläsning). Nu syns serien hela tiden («Serie: …»), kan ändras när som helst med en ny bekräftelse, och gäller från nästa enhet.
 */
export function UnitBatchPanel({ register }: { register: ClubDevicesRegister }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const stations = useTexts(stationsSv, stationsEn);
  const station = useMasterStation();
  const { transport, traffic } = station;
  // Seriens ändringar: bekräftade en gång och kvar hela serien (ägaren 2026-12-06). Förval: bara läsning.
  const [series, setSeries] = useState<BatchOptions>({ setClock: false });
  const seriesRef = useRef(series);
  const [editing, setEditing] = useState(true);
  const [paused, setPaused] = useState(false);
  const onPaused = useCallback((value: boolean) => setPaused(value), []);
  const [state, dispatch] = useReducer(batchReducer, emptyBatch);
  const [busy, setBusy] = useState<"reading" | "writing">();
  const busyRef = useRef(false);
  const sound = useRef(new ReadoutSound());
  // Ägaren 2026-12-06: datorns klocka mot O-Tids server, mätt några gånger (kortaste svarstiden) när sidan öppnas.
  const [computerClock, setComputerClock] = useState<number | null>();
  useEffect(() => {
    let alive = true;
    void measureComputerClock(async () => {
      const response = await fetch("/api/time", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      return ((await response.json()) as { serverTimeMs: number }).serverTimeMs;
    }).then(offset => { if (alive) setComputerClock(offset ?? null); });
    return () => { alive = false; };
  }, []);
  const summary = useChangeSummary();
  const words = useAttentionWords();
  const problemText = useProblemText();

  function confirmSeries(next: BatchOptions) { seriesRef.current = next; setSeries(next); }

  async function save(check: UnitCheck, clockSeconds: number | null): Promise<boolean> {
    return register.change("POST", deviceRecord(check.system, { backupCount: check.report.backupCount,
      clockOffsetMs: clockSeconds === null ? null : clockSeconds * 1000 }));
  }

  // Ägaren 2026-12-06: en sak i taget på porten (knappen, skrivningar och de automatiska frågorna).
  const lineRef = useRef<Promise<unknown>>(Promise.resolve());
  const exclusive = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = lineRef.current.then(work, work);
    lineRef.current = next.catch(() => undefined);
    return next;
  }, []);
  const [autoOn, setAutoOn] = useAutoOption();
  const [formOpen, setFormOpen] = useState(false);
  const pausedRef = useRef(false);
  useEffect(() => { pausedRef.current = paused || formOpen; });
  const auto = useAutoSeries({ transport, enabled: autoOn, paused: () => pausedRef.current, process: serial => processUnit(serial),
    traffic: traffic.current, exclusive });

  function readNext() {
    return exclusive(async () => { await processUnit(); auto.masterChanged(); });
  }

  /** Samma flöde för knappen och den automatiska serien (`serial` = upptäckt automatiskt). */
  async function processUnit(serial?: number): Promise<"processed" | "read-error"> {
    if (!transport || busyRef.current) return "read-error";
    busyRef.current = true; setBusy("reading");
    void sound.current.unlock();
    try {
      // Seriens ändringar ur referensen: det som senast bekräftades gäller, också från tangentbordet.
      const check = await checkUnit(transport, { ...seriesRef.current, traffic: traffic.current });
      dispatch({ type: "checked", check });
      const ok = await save(check, check.clockSeconds);
      dispatch({ type: "saved", serial: check.system.serialNumber, ok });
      const item: BatchItem = { kind: "unit", serial: check.system.serialNumber, check, times: 1, saved: ok, at: check.readAt };
      const outcome = unitOutcome(check);
      sound.current.play(outcome === "failed" ? "fail" : outcome === "already" ? "neutral" : itemAttention(item).length > 0 ? "unknown" : "ok");
      setLastAuto(serial !== undefined);
      return "processed";
    } catch (error) {
      dispatch({ type: "failed", problem: error instanceof StationReadError ? error.problem : "transport", at: Date.now() });
      sound.current.play("fail");
      return "read-error";
    } finally { busyRef.current = false; setBusy(undefined); }
  }
  const [lastAuto, setLastAuto] = useState(false);

  function configure(item: Extract<BatchItem, { kind: "unit" }>, plan: ConfigPlan) {
    return exclusive(async () => { await configureNow(item, plan); auto.masterChanged(); });
  }

  async function configureNow(item: Extract<BatchItem, { kind: "unit" }>, plan: ConfigPlan) {
    if (!transport || busyRef.current) return;
    busyRef.current = true; setBusy("writing");
    try {
      const { setClock, ...settings } = plan;
      const write = await configureUnit(transport, item.serial, { code: item.check.system.code, mode: item.check.system.mode,
        activeMinutes: item.check.system.activeMinutes }, settings, { traffic: traffic.current, setClock, clockBefore: item.check.clockSeconds });
      dispatch({ type: "configured", serial: item.serial, write });
      if (write.system) {
        const clockSeconds = write.clockWrite?.afterSeconds ?? item.check.clockSeconds;
        const ok = await save({ ...item.check, system: write.system }, clockSeconds);
        dispatch({ type: "saved", serial: item.serial, ok });
      }
      sound.current.play(write.ok ? "ok" : "fail");
    } finally { busyRef.current = false; setBusy(undefined); }
  }

  // Mellanslag eller Enter läser nästa enhet, utom när ett fält, en lista eller en knapp har fokus (de har egna tangenter).
  const readRef = useRef(readNext);
  useEffect(() => { readRef.current = readNext; });
  const ready = Boolean(transport) && !busy && !paused && state.current?.kind !== "failed";
  useEffect(() => {
    if (!ready) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== " " && event.key !== "Enter") return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, select, textarea, button, a, summary, [contenteditable]")) return;
      event.preventDefault();
      void readRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready]);

  const current = state.current?.kind === "unit" ? state.items.find(item => item.kind === "unit" && item.serial === (state.current as { serial: number }).serial)
    : state.current?.kind === "failed" ? state.items.find(item => item.kind === "failed" && item.id === (state.current as { id: number }).id) : undefined;
  const count = batchCount(state);
  const totals = batchSummary(state);
  const time = (at: number) => new Date(at).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");

  return <>
    <Section id="enheter-fore-start" title={text.start.title} help={text.start.help}>
      <UnitSeries series={series} onConfirm={confirmSeries} editing={editing} onEditing={setEditing} onPaused={onPaused} busy={Boolean(busy)} />
      {computerClock !== undefined && (computerClock !== null && Math.abs(computerClock) > COMPUTER_CLOCK_WARNING_S
        ? <Notice tone="attention" data-testid="unit-clock-skew"><p><strong>{text.start.computerClock(computerClock)}</strong></p>
          <p>{text.start.computerClockWarning}</p></Notice>
        : <p className={styles.muted} data-testid="unit-computer-clock">{computerClock === null ? text.start.computerClockUnknown
          : text.start.computerClock(computerClock)} {text.start.clockSource}</p>)}
    </Section>
    <Section id="enheter-serie" title={stations.connect} help={text.connectHelp}>
      {!transport ? <>
        <Button variant="primary" disabled={station.connecting} onClick={() => void station.connect()}>
          {station.connecting ? stations.connecting : stations.connect}</Button>
        {station.problem && <Notice tone="error" role="alert">{station.problem === "serial" ? text.noSerial : stations.problems.open}</Notice>}
      </> : <>
        <p role="status">{stations.connected} <Button variant="quiet" disabled={Boolean(busy)} onClick={() => station.disconnect()}>{stations.disconnect}</Button></p>
        {paused && <Notice tone="attention" data-testid="unit-series-paused">{text.start.paused}</Notice>}
        <p className={styles.next}>
          <Button variant="primary" className={styles.nextButton} disabled={!ready} onClick={() => void readNext()} data-testid="unit-read-next">
            {text.readNext}</Button>
          <span className={styles.muted}>{text.keyHint}</span></p>
        <label className={styles.auto}><input type="checkbox" checked={autoOn} data-testid="unit-auto" onChange={event => setAutoOn(event.target.checked)} />
          {" "}{text.auto.option} {text.experimentalTag}</label>
        <span className={styles.muted}>{text.auto.help}</span>
        {autoOn && <p role="status" data-testid="unit-auto-status">{auto.tick === "paused" ? text.auto.paused : auto.tick === "no-master" ? text.auto.noMaster
          : text.auto.waiting}</p>}
        <p className={styles.tally} role="status" data-testid="unit-tally">{text.tally(count)}</p>
        {busy && <p role="status" className={styles.big}>{busy === "reading" ? text.reading : text.writing}</p>}
        {!busy && current?.kind === "unit" && <UnitSignal item={current} />}
        {autoOn && lastAuto && auto.removal !== false && <p className={styles.big} role="status" data-testid="unit-remove"><strong>{text.auto.remove}</strong></p>}
        {current?.kind === "failed" && <Notice tone="error" role="alert" className={styles.big} data-testid="unit-failed">
          <p><strong>{text.failed}</strong></p><p>{problemText(current.problem)}</p>
          <div className={styles.actions}>
            <Button variant="primary" disabled={Boolean(busy) || paused} onClick={() => void readNext()}>{text.retry}</Button>
            <Button disabled={Boolean(busy)} onClick={() => dispatch({ type: "skip" })}>{text.skip}</Button>
          </div></Notice>}
        {current?.kind === "unit" && <UnitResultCard key={`${current.serial}-${current.times}`} item={current} busy={Boolean(busy)} canWrite
          onConfigure={plan => void configure(current, plan)} onFormOpen={setFormOpen} />}
      </>}
      {traffic.current.length > 0 && !busy && <p><Button variant="quiet" onClick={() => download(`ra-logg-enheter-${Date.now()}.json`, "application/json",
        rawLogJson(traffic.current, auto.stats()))}>{stations.rawLog}</Button></p>}
    </Section>
    {state.items.length > 0 && <Section id="enheter-nu" title={text.session} help={text.sessionHelp}>
      <p className={styles.tally} role="status" data-testid="unit-summary">{text.summary(totals.done, totals.already, totals.failed, totals.failedCodes)}
        {" "}<Button variant="quiet" onClick={() => download(`kontrollerade-enheter-${Date.now()}.csv`, "text/csv;charset=utf-8",
          batchCsv(state, { header: text.csvHeader, outcome: text.outcome, changes: item => item.kind === "unit" ? summary(item.check) : "", attention: item => words(item, itemAttention(item)) }))}>
          {text.csv}</Button></p>
      <ul className={styles.session} data-testid="unit-session">{batchList(state).map(item => {
        const attention = itemAttention(item);
        const changed = item.kind === "unit" ? summary(item.check) : "";
        return <li key={item.kind === "unit" ? `u${item.serial}` : `f${item.id}`} data-testid="unit-session-row">
          {item.kind === "unit" ? <span>{stations.facts.code} <strong>{item.check.system.code}</strong> · {item.serial} · {time(item.at)}
            {changed && <> · <span data-testid="unit-session-changes">{changed}</span></>}</span>
            : <span>{text.failedRow(time(item.at))}</span>}
          {attention.length > 0 ? <Status tone="attention">{words(item, attention)}</Status>
            : <Status tone="ok">{text.saved}</Status>}
        </li>;
      })}</ul>
    </Section>}
  </>;
}
