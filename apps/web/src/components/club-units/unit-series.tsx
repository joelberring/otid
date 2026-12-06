"use client";

import { useEffect, useState } from "react";
import { MAX_ACTIVE_MINUTES, MIN_ACTIVE_MINUTES } from "@o-tid/sportident";
import { AIR_PLUS_ACTIVE_MINUTES } from "../../lib/unit-batch";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { formatActive } from "../../lib/club-device-check";
import { batchWrites, type BatchOptions } from "../../lib/unit-batch";
import { useTexts } from "../language-provider";
import { Button, Notice, Status } from "../ui";
import { ActiveInputs } from "./unit-result-card";
import styles from "./club-units.module.css";

/** Samma ändringar (för att se om valen behöver en ny bekräftelse). */
const sameSeries = (a: BatchOptions, b: BatchOptions) => a.setClock === b.setClock && a.airPlus === b.airPlus && a.activeMinutes === b.activeMinutes;

/**
 * Ägaren 2026-12-06 («göra batchar med ändringar för många enheter … utan att godkänna för mycket»): seriens ändringar (klockan,
 * AIR+ på/av för kontroller, aktiv tid; kod och läge bara per enhet) väljs och bekräftas en gång. Raden «Serie: …» visas hela tiden; «Ändra»
 * öppnar valen igen och kräver en ny bekräftelse. Val som inte bekräftats står som «Inte bekräftat – inget skrivs», och ingen enhet
 * läses förrän de bekräftats eller tagits bort (`onPaused`): i första provet var klockan ikryssad men aldrig bekräftad, så ingen
 * SET_TIME skickades.
 */
export function UnitSeries({ series, onConfirm, editing, onEditing, onPaused, busy }: { series: BatchOptions; onConfirm: (next: BatchOptions) => void;
  editing: boolean; onEditing: (editing: boolean) => void; onPaused: (paused: boolean) => void; busy: boolean }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const [setClock, setSetClock] = useState(series.setClock);
  const [air, setAir] = useState<"" | "on" | "off">(airValue(series));
  const [activeOn, setActiveOn] = useState(series.activeMinutes !== undefined);
  const [hours, setHours] = useState(String(Math.floor((series.activeMinutes ?? 240) / 60)));
  const [minutes, setMinutes] = useState(String((series.activeMinutes ?? 240) % 60));
  const activeValue = Number(hours || 0) * 60 + Number(minutes || 0);
  const activeValid = !activeOn || (activeValue >= MIN_ACTIVE_MINUTES && activeValue <= MAX_ACTIVE_MINUTES);
  const draft: BatchOptions = { setClock, ...(air !== "" ? { airPlus: air === "on" } : {}), ...(activeOn ? { activeMinutes: activeValue } : {}) };
  const changed = !sameSeries(draft, series);
  const paused = editing && (changed || !activeValid);
  useEffect(() => onPaused(paused), [paused, onPaused]);
  const pending = (differs: boolean) => editing && differs
    ? <> <Status tone="attention" testId="unit-not-confirmed">{text.start.notConfirmed}</Status></> : null;

  function reset(to: BatchOptions) {
    setSetClock(to.setClock); setAir(airValue(to)); setActiveOn(to.activeMinutes !== undefined);
    setHours(String(Math.floor((to.activeMinutes ?? 240) / 60))); setMinutes(String((to.activeMinutes ?? 240) % 60));
  }

  return <>
    <p className={styles.seriesBar} role="status" data-testid="unit-series">
      <strong>{text.start.seriesLabel}:</strong> <SeriesSummary series={series} />
      {!editing && <> <Button variant="quiet" disabled={busy} onClick={() => { reset(series); onEditing(true); }} data-testid="unit-series-change">
        {text.start.change}</Button></>}
    </p>
    {editing && <>
      <fieldset className={styles.form} disabled={busy} data-testid="unit-options">
        <label><span><input type="checkbox" checked={setClock} data-testid="unit-set-clock" onChange={event => setSetClock(event.target.checked)} />
          {" "}{text.start.setClock}{pending(setClock !== series.setClock)}</span></label>
        <span className={styles.muted}>{text.start.setClockHelp}</span>
        <label><span>{text.start.airPlus}{pending(air !== airValue(series))}</span>
          <select value={air} data-testid="unit-air-plus" onChange={event => {
            const next = event.target.value as "" | "on" | "off";
            setAir(next);
            // Ägaren 2026-12-06: AIR+ på föreslår 12 h aktiv tid (SPORTident), eftersom beröringsfria stämplingar inte förlänger den.
            if (next === "on" && !activeOn) { setActiveOn(true); setHours("12"); setMinutes("0"); }
          }}>
            <option value="">{text.start.airPlusKeep}</option>
            <option value="on">{text.start.airPlusOn}</option>
            <option value="off">{text.start.airPlusOff}</option>
          </select></label>
        <span className={styles.muted}>{text.start.airPlusHelp} {text.start.airPlusWake} {text.start.airPlusTest}</span>
        {air === "on" && (!activeOn || activeValue < AIR_PLUS_ACTIVE_MINUTES) && <p role="note" data-testid="unit-air-active-hint">
          <Status tone="attention">{text.start.airPlusActiveHint}</Status></p>}
        <label><span><input type="checkbox" checked={activeOn} data-testid="unit-active" onChange={event => setActiveOn(event.target.checked)} />
          {" "}{text.start.active}{pending((activeOn ? activeValue : undefined) !== series.activeMinutes)}</span></label>
        {activeOn && <ActiveInputs hours={hours} minutes={minutes} onHours={setHours} onMinutes={setMinutes} />}
        <span className={styles.muted}>{text.start.activeHelp}</span>
        {!activeValid && <p role="alert">{text.start.activeInvalid}</p>}
      </fieldset>
      {changed && activeValid && <Notice tone="attention" data-testid="unit-options-confirm">
        <p><strong>{batchWrites(draft) ? text.start.confirm : text.start.nothing}</strong></p>
        {batchWrites(draft) && <ul>
          {draft.airPlus !== undefined && <li>{text.start.confirmAirPlus(draft.airPlus)}</li>}
          {draft.activeMinutes !== undefined && <li>{text.start.confirmActive(formatActive(draft.activeMinutes))}</li>}
          {draft.setClock && <li>{text.start.confirmClock}</li>}
        </ul>}
        <p>{text.start.paused}</p>
        <div className={styles.actions}>
          <Button variant="primary" disabled={busy} onClick={() => { onConfirm(draft); onEditing(false); }} data-testid="unit-options-confirm-action">
            {text.start.confirmAction}</Button>
          <Button disabled={busy} onClick={() => { reset(series); onEditing(false); }}>{text.start.keep}</Button>
        </div></Notice>}
      {!changed && <p><Button variant="quiet" onClick={() => onEditing(false)}>{text.start.cancel}</Button></p>}
    </>}
  </>;
}

const airValue = (series: BatchOptions): "" | "on" | "off" => series.airPlus === undefined ? "" : series.airPlus ? "on" : "off";

/** «AIR+ på · aktiv tid 4 h · klockan ställs», eller «bara läsning, inget skrivs». */
function SeriesSummary({ series }: { series: BatchOptions }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const parts = [...(series.airPlus !== undefined ? [text.start.seriesAirPlus(series.airPlus)] : []),
    ...(series.activeMinutes !== undefined ? [text.start.seriesActive(formatActive(series.activeMinutes))] : []),
    ...(series.setClock ? [text.start.seriesClock] : [])];
  return <span data-testid="unit-series-summary">{parts.length > 0 ? parts.join(" · ") : text.start.seriesRead}</span>;
}
