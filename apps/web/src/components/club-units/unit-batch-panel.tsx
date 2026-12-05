"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { stationsSv } from "../../i18n/stations-sv";
import { stationsEn } from "../../i18n/workspace-small-en";
import { ReadoutSound } from "../../readout/sound";
import { StationReadError } from "../../lib/station-read-runner";
import { MAX_ACTIVE_MINUTES, MIN_ACTIVE_MINUTES } from "@o-tid/sportident";
import { formatActive } from "../../lib/club-device-check";
import { deviceRecord, download, rawLogJson } from "../../lib/station-unit";
import {
  batchCount, batchList, batchReducer, checkUnit, configureUnit, emptyBatch, itemAttention, type BatchItem, type BatchOptions, type UnitCheck
} from "../../lib/unit-batch";
import type { ClubDevicesRegister } from "../club-archive/use-club-devices";
import { useTexts } from "../language-provider";
import { useMasterStation } from "../use-master-station";
import { Button, Notice, Section, Status } from "../ui";
import { ActiveInputs, UnitResultCard, type ConfigPlan } from "./unit-result-card";
import styles from "./club-units.module.css";

/** Datorns klocka räknas som fel mot serverns över så här många sekunder. */
const SKEW_WARNING_S = 30;

/**
 * Ägaren 2026-12-05: Kontrollera enheter i serie. Huvudstationen ansluts en gång; för varje enhet trycker operatören «Läs nästa
 * enhet» (eller mellanslag/Enter): enheten läses, valen före start (klockan, AIR+, aktiv tid) skrivs om de valts och bekräftats,
 * enheten sparas i registret och sidan ger ett
 * synligt och hörbart «Klar – lägg nästa enhet». Läsfel stoppar inte serien: «Försök igen» eller «Hoppa över».
 */
export function UnitBatchPanel({ register }: { register: ClubDevicesRegister }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const stations = useTexts(stationsSv, stationsEn);
  const station = useMasterStation();
  const { transport, traffic } = station;
  // Valen före start: allt av; det som skrivs till varje enhet kräver en bekräftelse (och nollställs när ett val ändras).
  const [setClock, setSetClock] = useState(false);
  const [air, setAir] = useState<"" | "on" | "off">("");
  const [activeOn, setActiveOn] = useState(false);
  const [hours, setHours] = useState("12");
  const [minutes, setMinutes] = useState("0");
  const [confirmed, setConfirmed] = useState<BatchOptions>();
  const activeValue = Number(hours || 0) * 60 + Number(minutes || 0);
  const activeValid = !activeOn || (activeValue >= MIN_ACTIVE_MINUTES && activeValue <= MAX_ACTIVE_MINUTES);
  const draft: BatchOptions = { setClock, ...(air !== "" ? { airPlus: air === "on" } : {}), ...(activeOn ? { activeMinutes: activeValue } : {}) };
  const writes = setClock || air !== "" || activeOn;
  const needsConfirm = writes && !confirmed;
  const change = (apply: () => void) => { apply(); setConfirmed(undefined); };
  const [state, dispatch] = useReducer(batchReducer, emptyBatch);
  const [busy, setBusy] = useState<"reading" | "writing">();
  const busyRef = useRef(false);
  const sound = useRef(new ReadoutSound());
  const skewSeconds = register.skewMs === undefined ? undefined : register.skewMs / 1000;

  async function save(check: UnitCheck, clockSeconds: number | null): Promise<boolean> {
    return register.change("POST", deviceRecord(check.system, { backupCount: check.report.punches.length,
      clockOffsetMs: clockSeconds === null ? null : clockSeconds * 1000 }));
  }

  async function readNext() {
    if (!transport || busyRef.current) return;
    busyRef.current = true; setBusy("reading");
    void sound.current.unlock();
    try {
      const check = await checkUnit(transport, { ...(confirmed ?? { setClock: false }), traffic: traffic.current });
      dispatch({ type: "checked", check });
      const ok = await save(check, check.clockSeconds);
      dispatch({ type: "saved", serial: check.system.serialNumber, ok });
      const item: BatchItem = { kind: "unit", serial: check.system.serialNumber, check, times: 1, saved: ok, at: check.readAt };
      sound.current.play(itemAttention(item).length > 0 ? "unknown" : "ok");
    } catch (error) {
      dispatch({ type: "failed", problem: error instanceof StationReadError ? error.problem : "transport", at: Date.now() });
      sound.current.play("fail");
    } finally { busyRef.current = false; setBusy(undefined); }
  }

  async function configure(item: Extract<BatchItem, { kind: "unit" }>, plan: ConfigPlan) {
    if (!transport || busyRef.current) return;
    busyRef.current = true; setBusy("writing");
    try {
      const write = await configureUnit(transport, item.serial, { code: item.check.system.code, mode: item.check.system.mode,
        activeMinutes: item.check.system.activeMinutes }, plan,
        { traffic: traffic.current });
      dispatch({ type: "configured", serial: item.serial, write });
      if (write.system) {
        const ok = await save({ ...item.check, system: write.system }, item.check.clockSeconds);
        dispatch({ type: "saved", serial: item.serial, ok });
      }
      sound.current.play(write.ok ? "ok" : "fail");
    } finally { busyRef.current = false; setBusy(undefined); }
  }

  // Mellanslag eller Enter läser nästa enhet, utom när ett fält, en lista eller en knapp har fokus (de har egna tangenter).
  const readRef = useRef(readNext);
  useEffect(() => { readRef.current = readNext; });
  const ready = Boolean(transport) && !busy && state.current?.kind !== "failed";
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
  const time = (at: number) => new Date(at).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");

  return <>
    <Section id="enheter-fore-start" title={text.start.title} help={text.start.help}>
      <fieldset className={styles.form} disabled={Boolean(transport)} data-testid="unit-options">
        <label><input type="checkbox" checked={setClock} data-testid="unit-set-clock" onChange={event => change(() => setSetClock(event.target.checked))} />
          {" "}{text.start.setClock}</label>
        <span className={styles.muted}>{text.start.setClockHelp}</span>
        <label>{text.start.airPlus}<select value={air} data-testid="unit-air-plus" onChange={event => change(() => setAir(event.target.value as "" | "on" | "off"))}>
          <option value="">{text.start.airPlusKeep}</option>
          <option value="on">{text.start.airPlusOn}</option>
          <option value="off">{text.start.airPlusOff}</option>
        </select></label>
        <span className={styles.muted}>{text.start.airPlusHelp}</span>
        <label><input type="checkbox" checked={activeOn} data-testid="unit-active" onChange={event => change(() => setActiveOn(event.target.checked))} />
          {" "}{text.start.active}</label>
        {activeOn && <ActiveInputs hours={hours} minutes={minutes} onHours={value => change(() => setHours(value))}
          onMinutes={value => change(() => setMinutes(value))} />}
        <span className={styles.muted}>{text.start.activeHelp}</span>
        {!activeValid && <p role="alert">{text.start.activeInvalid}</p>}
      </fieldset>
      {needsConfirm && activeValid && <Notice tone="attention" data-testid="unit-options-confirm"><p><strong>{text.start.confirm}</strong></p>
        <OptionList options={draft} />
        <div className={styles.actions}>
          <Button variant="primary" onClick={() => setConfirmed(draft)}>{text.start.confirmAction}</Button>
          <Button onClick={() => { setSetClock(false); setAir(""); setActiveOn(false); setConfirmed(undefined); }}>{text.start.cancel}</Button>
        </div></Notice>}
      {confirmed && writes && <Notice tone="info" data-testid="unit-options-chosen"><p>{text.start.chosen}</p><OptionList options={confirmed} /></Notice>}
      {skewSeconds !== undefined && Math.abs(skewSeconds) > SKEW_WARNING_S
        ? <Notice tone="attention" data-testid="unit-clock-skew">{text.start.clockSkew(skewSeconds)}</Notice>
        : <p className={styles.muted}>{text.start.clockSource}</p>}
    </Section>
    <Section id="enheter-serie" title={stations.connect} help={text.connectHelp}>
      {!transport ? <>
        <Button variant="primary" disabled={station.connecting || needsConfirm || !activeValid} onClick={() => void station.connect()}>
          {station.connecting ? stations.connecting : stations.connect}</Button>
        {station.problem && <Notice tone="error" role="alert">{station.problem === "serial" ? text.noSerial : stations.problems.open}</Notice>}
      </> : <>
        <p role="status">{stations.connected} <Button variant="quiet" disabled={Boolean(busy)} onClick={() => station.disconnect()}>{stations.disconnect}</Button></p>
        <p className={styles.next}>
          <Button variant="primary" className={styles.nextButton} disabled={!ready} onClick={() => void readNext()} data-testid="unit-read-next">
            {text.readNext}</Button>
          <span className={styles.muted}>{text.keyHint}</span></p>
        <p className={styles.tally} role="status" data-testid="unit-tally">{text.tally(count)}</p>
        {busy && <p role="status" className={styles.big}>{busy === "reading" ? text.reading : text.writing}</p>}
        {!busy && current?.kind === "unit" && <Signal item={current} />}
        {current?.kind === "failed" && <Notice tone="error" role="alert" className={styles.big} data-testid="unit-failed">
          <p><strong>{text.failed}</strong></p><p>{stations.problems[current.problem]}</p>
          <div className={styles.actions}>
            <Button variant="primary" disabled={Boolean(busy)} onClick={() => void readNext()}>{text.retry}</Button>
            <Button disabled={Boolean(busy)} onClick={() => dispatch({ type: "skip" })}>{text.skip}</Button>
          </div></Notice>}
        {current?.kind === "unit" && <UnitResultCard key={`${current.serial}-${current.times}`} item={current} busy={Boolean(busy)} canWrite
          onConfigure={plan => void configure(current, plan)} />}
      </>}
      {traffic.current.length > 0 && !busy && <p><Button variant="quiet" onClick={() => download(`ra-logg-enheter-${Date.now()}.json`, "application/json",
        rawLogJson(traffic.current))}>{stations.rawLog}</Button></p>}
    </Section>
    {state.items.length > 0 && <Section id="enheter-nu" title={text.session} help={text.sessionHelp}>
      <ul className={styles.session} data-testid="unit-session">{batchList(state).map(item => {
        const attention = itemAttention(item);
        return <li key={item.kind === "unit" ? `u${item.serial}` : `f${item.id}`} data-testid="unit-session-row">
          {item.kind === "unit" ? <span>{stations.facts.code} <strong>{item.check.system.code}</strong> · {item.serial} · {time(item.at)}</span>
            : <span>{text.failedRow(time(item.at))}</span>}
          {attention.length > 0 ? <Status tone="attention">{attention.map(reason => text.attention[reason]).join(", ")}</Status>
            : <Status tone="ok">{text.saved}</Status>}
        </li>;
      })}</ul>
    </Section>}
  </>;
}

/** «Klar – lägg nästa enhet»: tecken och ord, inte bara färg. */
function Signal({ item }: { item: Extract<BatchItem, { kind: "unit" }> }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const attention = itemAttention(item);
  return <Notice tone={attention.length > 0 ? "attention" : "ok"} className={styles.big} data-testid="unit-signal">
    <p><strong>{attention.length > 0 ? text.doneAttention : text.done}</strong></p>
    {attention.length > 0 && <p>{attention.map(reason => text.attention[reason]).join(", ")}</p>}
    {item.times > 1 && <p>{text.sameAgain(item.times)}</p>}
    {item.saved === true && <p>{text.saved}</p>}
    {item.saved === false && <p><strong>{text.notSaved}</strong></p>}
  </Notice>;
}

/** Det som skrivs till varje enhet i serien. */
function OptionList({ options }: { options: BatchOptions }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  return <ul>
    {options.setClock && <li>{text.start.confirmClock}</li>}
    {options.airPlus !== undefined && <li>{text.start.confirmAirPlus(options.airPlus)}</li>}
    {options.activeMinutes !== undefined && <li>{text.start.confirmActive(formatActive(options.activeMinutes))}</li>}
  </ul>;
}
