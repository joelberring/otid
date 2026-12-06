"use client";

import { useEffect, useState } from "react";
import {
  AIR_PLUS_CONTROL, airPlusIncomplete, airPlusOf, MAX_ACTIVE_MINUTES, MAX_STATION_CODE, MIN_ACTIVE_MINUTES, PLAIN_MODE_FLAG, WRITABLE_MODES
} from "@o-tid/sportident";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { clubDevicesEn } from "../../i18n/club-archive-more-en";
import { clubDevicesSv } from "../../i18n/club-devices-sv";
import { stationsSv } from "../../i18n/stations-sv";
import { stationsEn } from "../../i18n/workspace-small-en";
import { batteryVerdict, formatActive, remainingPercent } from "../../lib/club-device-check";
import { modeName } from "../../lib/station-unit";
import { AIR_PLUS_ACTIVE_MINUTES, airPlusPlan, type BatchItem, type SettingsPlan } from "../../lib/unit-batch";
import { BatteryStatus } from "../club-archive/battery-status";
import { useTexts } from "../language-provider";
import { Button, Facts, Notice, Status } from "../ui";
import styles from "./club-units.module.css";

type UnitItem = Extract<BatchItem, { kind: "unit" }>;
/** Det som skrivs per enhet: kod, läge (inte AIR+), aktiv tid och (ägaren 2026-12-06) klockan. */
export type ConfigPlan = SettingsPlan & { readonly setClock?: boolean | undefined };

/**
 * Ägaren 2026-12-05: kortet för den senast lästa enheten i serien: koden och läget stort, sedan modell och serienummer,
 * programversion, batteriet (besked, bytt, ålder, råa värden), AIR+, aktiv tid, klockans fel och backupminnets antal. «Ändra kod, läge,
 * aktiv tid eller klocka» skriver först efter en bekräftelse med före → efter, och svaret läses tillbaka. Ägaren 2026-12-06:
 * rubriken visar modellen (eller «okänd modell 0x…»), inte serienumret som modell; batteriet får ett besked i klartext med andelen kvar;
 * ett läge utan namn visas som «Okänt läge … ställ in enheten i Config+»; AIR+ visas men ställs in i Config+ tills vidare.
 */
export function UnitResultCard({ item, busy, canWrite, onConfigure, onFormOpen }: { item: UnitItem; busy: boolean; canWrite: boolean;
  onConfigure: (plan: ConfigPlan) => void; onFormOpen?: ((open: boolean) => void) | undefined }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const stations = useTexts(stationsSv, stationsEn);
  const devices = useTexts(clubDevicesSv, clubDevicesEn);
  const { system, report, clockSeconds } = item.check;
  const modeLabel = (value: number) => stations.modes[modeName(value) ?? ""] ?? text.card.unknownMode(value);
  const battery = batteryVerdict(system.batteryDate, system.model, item.check.readAt, system.batteryRemaining);
  const percent = remainingPercent(system.batteryRemaining);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [mode, setMode] = useState("");
  const [air, setAir] = useState<"" | "on" | "off">("");
  const [activeOn, setActiveOn] = useState(false);
  const [setClock, setSetClock] = useState(false);
  const [hours, setHours] = useState(String(Math.floor(system.activeMinutes / 60)));
  const [minutes, setMinutes] = useState(String(system.activeMinutes % 60));
  const [confirming, setConfirming] = useState(false);
  // Ägaren 2026-12-06: den automatiska serien pausas medan formuläret är öppet.
  useEffect(() => { onFormOpen?.(open); return () => onFormOpen?.(false); }, [open, onFormOpen]);
  const codeValue = code === "" ? undefined : Number(code);
  const codeValid = codeValue === undefined || (Number.isInteger(codeValue) && codeValue >= 1 && codeValue <= MAX_STATION_CODE);
  const activeValue = Number(hours || 0) * 60 + Number(minutes || 0);
  const activeValid = !activeOn || (activeValue >= MIN_ACTIVE_MINUTES && activeValue <= MAX_ACTIVE_MINUTES);
  // Ägaren 2026-12-06: AIR+ bara för kontroll (0x02 ↔ 0x32, med 0x70 som Config+); AIR+ på start och mål ändras inte här.
  const locked = airPlusOf(system.mode) === true && system.mode !== AIR_PLUS_CONTROL;
  const chosenMode = mode === "" || locked ? undefined : Number(mode) as NonNullable<ConfigPlan["mode"]>;
  const airChoice = air === "" ? undefined : airPlusPlan(chosenMode === undefined ? system : { mode: chosenMode, flags70: PLAIN_MODE_FLAG }, air === "on");
  const airSkip = airChoice && "skip" in airChoice ? airChoice.skip : undefined;
  const modeValue = airChoice && "mode" in airChoice && airChoice.mode !== null ? airChoice.mode : chosenMode;
  const plan: ConfigPlan = { ...(codeValue !== undefined && codeValue !== system.code ? { code: codeValue } : {}),
    ...(modeValue !== undefined && (modeValue !== system.mode || airPlusIncomplete(system)) ? { mode: modeValue } : {}),
    ...(activeOn && activeValue !== system.activeMinutes ? { activeMinutes: activeValue } : {}), ...(setClock ? { setClock: true } : {}) };
  const anything = plan.code !== undefined || plan.mode !== undefined || plan.activeMinutes !== undefined || setClock;
  const valid = codeValid && activeValid && !airSkip;
  const airText = (value: number) => text.card.airPlusValue(airPlusOf(value));
  const config = item.config;

  return <div className={styles.card} data-testid="unit-card">
    <p className={styles.cardHead}><span>{stations.facts.code} <strong data-testid="unit-code">{system.code}</strong></span>
      <span>{modeLabel(system.mode)}</span>
      <span className={styles.muted} data-testid="unit-heading-model">{text.card.model(system.model, system.modelId)} · {text.card.serial(system.serialNumber)}</span></p>
    {system.modeName === null && <Notice tone="attention" role="alert" data-testid="unit-unknown-mode">{text.card.unknownMode(system.mode)}</Notice>}
    {airPlusIncomplete(system) && <Notice tone="attention" role="alert" data-testid="unit-air-incomplete">{text.card.airIncomplete}</Notice>}
    <p><BatteryStatus battery={battery} testId="unit-battery" />
      {percent !== null && system.batteryCapacityMah !== null && <> {text.card.batteryLeft(percent, system.batteryCapacityMah)}</>}
      {" "}<span className={styles.muted}>{devices.batteryRule}</span></p>
    <Facts columns={3} testId="unit-facts" items={[
      { label: stations.facts.serial, value: system.serialNumber },
      { label: stations.facts.model, value: text.card.model(system.model, system.modelId) },
      { label: stations.facts.firmware, value: system.firmware },
      { label: stations.facts.battery, value: system.batteryDate ?? "–" },
      { label: text.card.batteryAge, value: battery.years !== undefined ? devices.batteryAge(battery.years) : "–" },
      { label: stations.facts.capacity, value: system.batteryCapacityRaw },
      { label: text.card.batteryUsed, value: system.batteryUsedRaw.toLocaleString("sv-SE") },
      { label: text.card.airPlus, value: airText(system.mode) },
      { label: text.card.active, value: formatActive(system.activeMinutes) },
      { label: text.card.clock, value: text.card.clockSeconds(clockSeconds) },
      { label: text.card.backup, value: text.card.backupCount(report.backupCount) },
      { label: text.card.lastModified, value: system.lastModified ?? "–" }]} />
    {config && (config.ok
      ? <Notice tone="ok" data-testid="unit-config-result"><p>{text.config.ok}</p><ConfigLines config={config} modeLabel={modeLabel} /></Notice>
      : <Notice tone="error" role="alert" className={styles.big} data-testid="unit-config-result"><p><strong>{text.config.failed}</strong></p>
        {config.problem && <p>{config.problem === "nak" ? text.nak : stations.problems[config.problem]}</p>}<ConfigLines config={config} modeLabel={modeLabel} /></Notice>)}
    {canWrite && !open && <p><Button disabled={busy} onClick={() => { setOpen(true); setConfirming(false); }} data-testid="unit-config-open">{text.config.open}</Button></p>}
    {canWrite && open && <form className={styles.form} noValidate data-testid="unit-config" onSubmit={event => {
      event.preventDefault(); if (anything && valid) setConfirming(true); }}>
      <label>{text.config.code}<input inputMode="numeric" maxLength={3} value={code}
        onChange={event => { setCode(event.target.value.replace(/\D/g, "")); setConfirming(false); }} /></label>
      {/* Ägaren 2026-12-06: från ett AIR+-läge ändras läget inte här (Config+ ändrar också 0x70, som O-Tid inte känner). */}
      {locked ? <p className={styles.muted}>{text.config.beaconModeLocked}</p>
        : <label>{text.config.mode}<select value={mode} onChange={event => { setMode(event.target.value); setConfirming(false); }}>
          <option value="">{text.config.keep}</option>
          {WRITABLE_MODES.map(value => <option key={value} value={value}>{modeLabel(value)}</option>)}
        </select></label>}
      <label>{text.config.airPlus}<select value={air} data-testid="unit-config-air" onChange={event => {
        const next = event.target.value as "" | "on" | "off";
        setAir(next); setConfirming(false);
        if (next === "on" && !activeOn && system.activeMinutes < AIR_PLUS_ACTIVE_MINUTES) { setActiveOn(true); setHours("12"); setMinutes("0"); }
      }}>
        <option value="">{text.config.keep}</option>
        <option value="on">{text.start.airPlusOn}</option>
        <option value="off">{text.start.airPlusOff}</option>
      </select></label>
      {airSkip && <p role="alert">{text.change.airPlusSkipped[airSkip]}</p>}
      {air === "on" && (activeOn ? activeValue : system.activeMinutes) < AIR_PLUS_ACTIVE_MINUTES && <p role="note" data-testid="unit-config-air-hint">
        <Status tone="attention">{text.start.airPlusActiveHint}</Status></p>}
      <label><input type="checkbox" checked={activeOn} onChange={event => { setActiveOn(event.target.checked); setConfirming(false); }} /> {text.config.activeOn}</label>
      <label><input type="checkbox" checked={setClock} data-testid="unit-config-clock" onChange={event => { setSetClock(event.target.checked); setConfirming(false); }} />
        {" "}{text.config.setClock}</label>
      {activeOn && <ActiveInputs hours={hours} minutes={minutes} onHours={value => { setHours(value); setConfirming(false); }}
        onMinutes={value => { setMinutes(value); setConfirming(false); }} />}
      {!codeValid && <p role="alert">{stations.problems["invalid-plan"]}</p>}
      {!activeValid && <p role="alert">{text.start.activeInvalid}</p>}
      {!confirming && <div className={styles.actions}>
        <Button type="submit" disabled={busy || !anything || !valid}>{text.config.submit}</Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>{text.config.cancel}</Button>
        {!anything && <span className={styles.muted}>{text.config.nothing}</span>}
      </div>}
    </form>}
    {canWrite && open && confirming && anything && <Notice tone="attention" data-testid="unit-config-confirm">
      <p><strong>{text.config.confirm(system.serialNumber)}</strong></p>
      <ul>
        {plan.code !== undefined && <li>{stations.write.diffCode(system.code, plan.code)}</li>}
        {plan.mode !== undefined && <li>{stations.write.diffMode(modeLabel(system.mode), modeLabel(plan.mode))}</li>}
        {plan.mode !== undefined && airPlusOf(plan.mode) !== airPlusOf(system.mode) && <li>{text.card.airPlus}: {airText(system.mode)} → {airText(plan.mode)}</li>}
        {plan.activeMinutes !== undefined && <li>{text.config.diffActive(formatActive(system.activeMinutes), formatActive(plan.activeMinutes))}</li>}
        {setClock && <li>{text.config.diffClock(text.card.clockSeconds(clockSeconds))}</li>}
      </ul>
      <div className={styles.actions}>
        <Button variant="primary" disabled={busy} onClick={() => { setConfirming(false); setOpen(false); setCode(""); setMode(""); setAir(""); setActiveOn(false);
          setSetClock(false); onConfigure(plan); }}>
          {text.config.confirmAction}</Button>
        <Button disabled={busy} onClick={() => setConfirming(false)}>{text.config.cancel}</Button>
      </div>
    </Notice>}
  </div>;
}

function ConfigLines({ config, modeLabel }: { config: NonNullable<UnitItem["config"]>; modeLabel: (mode: number) => string }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const stations = useTexts(stationsSv, stationsEn);
  const after = config.after;
  const clock = config.clockWrite;
  return <ul>
    {clock && <li>{text.config.clockResult(text.card.clockSeconds(clock.beforeSeconds), text.card.clockSeconds(clock.afterSeconds), clock.ok)}</li>}
    {config.planned.code !== undefined && <li>{text.config.result(stations.facts.code, String(config.before.code), after ? String(after.code) : "?",
      after?.code === config.planned.code)}</li>}
    {config.planned.mode !== undefined && <li>{text.config.result(stations.facts.mode, modeLabel(config.before.mode), after ? modeLabel(after.mode) : "?",
      config.checks?.mode ?? false)}</li>}
    {config.planned.mode !== undefined && airPlusOf(config.planned.mode) !== airPlusOf(config.before.mode) && <li>{text.config.result(text.card.airPlus,
      text.card.airPlusValue(airPlusOf(config.before.mode)), after ? text.card.airPlusValue(airPlusOf(after.mode)) : "?", config.checks?.mode ?? false)}</li>}
    {config.planned.activeMinutes !== undefined && <li>{text.config.result(text.card.active, formatActive(config.before.activeMinutes),
      after ? formatActive(after.activeMinutes) : "?", after?.activeMinutes === config.planned.activeMinutes)}</li>}
  </ul>;
}

/** Timmar och minuter för den aktiva tiden (2 minuter till 95 timmar). */
export function ActiveInputs({ hours, minutes, onHours, onMinutes }: { hours: string; minutes: string; onHours: (value: string) => void;
  onMinutes: (value: string) => void }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  return <div className={styles.actions}>
    <label>{text.start.hours}<input inputMode="numeric" maxLength={2} size={3} value={hours} onChange={event => onHours(event.target.value.replace(/\D/g, ""))} /></label>
    <label>{text.start.minutes}<input inputMode="numeric" maxLength={2} size={3} value={minutes}
      onChange={event => onMinutes(event.target.value.replace(/\D/g, "").slice(0, 2))} /></label>
  </div>;
}
