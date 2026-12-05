"use client";

import { useState } from "react";
import { airPlusOf, MAX_ACTIVE_MINUTES, MAX_STATION_CODE, MIN_ACTIVE_MINUTES, withAirPlus, WRITABLE_MODES } from "@o-tid/sportident";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { clubDevicesEn } from "../../i18n/club-archive-more-en";
import { clubDevicesSv } from "../../i18n/club-devices-sv";
import { stationsSv } from "../../i18n/stations-sv";
import { stationsEn } from "../../i18n/workspace-small-en";
import { batteryYears, formatActive } from "../../lib/club-device-check";
import { modeName } from "../../lib/station-unit";
import type { BatchItem, SettingsPlan } from "../../lib/unit-batch";
import { useTexts } from "../language-provider";
import { Button, Facts, Notice } from "../ui";
import styles from "./club-units.module.css";

type UnitItem = Extract<BatchItem, { kind: "unit" }>;
export type ConfigPlan = SettingsPlan;

/**
 * Ägaren 2026-12-05: kortet för den senast lästa enheten i serien: koden och läget stort, sedan serienummer, modell,
 * programversion, batteriet (bytt, ålder, rått värde), AIR+, aktiv tid, klockans fel och backupminnet. «Ändra kod, läge, AIR+ eller
 * aktiv tid» skriver först efter en bekräftelse med före → efter, och svaret läses tillbaka.
 */
export function UnitResultCard({ item, busy, canWrite, onConfigure }: { item: UnitItem; busy: boolean; canWrite: boolean;
  onConfigure: (plan: ConfigPlan) => void }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const stations = useTexts(stationsSv, stationsEn);
  const devices = useTexts(clubDevicesSv, clubDevicesEn);
  const { system, report, clockSeconds, clockWrite, settings } = item.check;
  const modeLabel = (value: number) => stations.modes[modeName(value) ?? ""] ?? `0x${value.toString(16).padStart(2, "0")}`;
  const years = batteryYears(system.batteryDate, item.check.readAt);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [mode, setMode] = useState("");
  const [air, setAir] = useState<"" | "on" | "off">("");
  const [activeOn, setActiveOn] = useState(false);
  const [hours, setHours] = useState(String(Math.floor(system.activeMinutes / 60)));
  const [minutes, setMinutes] = useState(String(system.activeMinutes % 60));
  const [confirming, setConfirming] = useState(false);
  const codeValue = code === "" ? undefined : Number(code);
  const codeValid = codeValue === undefined || (Number.isInteger(codeValue) && codeValue >= 1 && codeValue <= MAX_STATION_CODE);
  const activeValue = Number(hours || 0) * 60 + Number(minutes || 0);
  const activeValid = !activeOn || (activeValue >= MIN_ACTIVE_MINUTES && activeValue <= MAX_ACTIVE_MINUTES);
  // Läget: det valda läget, sedan AIR+ på eller av för det (kontroll, start och mål).
  const baseMode = mode !== "" ? Number(mode) : system.mode;
  const finalMode = air === "" ? baseMode : withAirPlus(baseMode, air === "on") ?? baseMode;
  const airApplies = air === "" || withAirPlus(baseMode, air === "on") !== undefined;
  const plan: ConfigPlan = { ...(codeValue !== undefined && codeValue !== system.code ? { code: codeValue } : {}),
    ...(finalMode !== system.mode ? { mode: finalMode as ConfigPlan["mode"] } : {}),
    ...(activeOn && activeValue !== system.activeMinutes ? { activeMinutes: activeValue } : {}) };
  const anything = plan.code !== undefined || plan.mode !== undefined || plan.activeMinutes !== undefined;
  const valid = codeValid && activeValid && airApplies;
  const airText = (value: number) => text.card.airPlusValue(airPlusOf(value));
  const config = item.config;

  return <div className={styles.card} data-testid="unit-card">
    <p className={styles.cardHead}><span>{stations.facts.code} <strong data-testid="unit-code">{system.code}</strong></span>
      <span>{modeLabel(system.mode)}</span><span className={styles.muted}>{system.model ?? stations.facts.model} {system.serialNumber}</span></p>
    <Facts columns={3} testId="unit-facts" items={[
      { label: stations.facts.serial, value: system.serialNumber },
      { label: stations.facts.model, value: system.model ?? `0x${system.modelId.toString(16)}` },
      { label: stations.facts.firmware, value: system.firmware },
      { label: stations.facts.battery, value: system.batteryDate ?? "–" },
      { label: text.card.batteryAge, value: years !== undefined ? devices.batteryAge(years) : "–" },
      { label: stations.facts.capacity, value: `${system.batteryCapacityRaw} (${system.batteryStateHex})` },
      { label: text.card.airPlus, value: airText(system.mode) },
      { label: text.card.active, value: formatActive(system.activeMinutes) },
      { label: text.card.clock, value: text.card.clockSeconds(clockSeconds) },
      { label: text.card.backup, value: text.card.backupCount(report.punches.length) }]} />
    {clockWrite?.ok && <p role="status">{text.card.clockSet(text.card.clockSeconds(clockWrite.beforeSeconds), text.card.clockSeconds(clockWrite.afterSeconds))}</p>}
    {clockWrite && !clockWrite.ok && <Notice tone="error" role="alert" className={styles.big} data-testid="unit-clock-failed">
      <strong>{text.card.clockNotSet}</strong>{clockWrite.problem && <> {stations.problems[clockWrite.problem]}</>}</Notice>}
    {settings && (settings.ok
      ? <Notice tone="ok" data-testid="unit-settings-result"><p>{text.card.settingsOk}</p><ConfigLines config={settings} modeLabel={modeLabel} /></Notice>
      : <Notice tone="error" role="alert" className={styles.big} data-testid="unit-settings-result"><p><strong>{text.card.settingsFailed}</strong></p>
        {settings.problem && <p>{stations.problems[settings.problem]}</p>}<ConfigLines config={settings} modeLabel={modeLabel} /></Notice>)}
    {config && (config.ok
      ? <Notice tone="ok" data-testid="unit-config-result"><p>{text.config.ok}</p><ConfigLines config={config} modeLabel={modeLabel} /></Notice>
      : <Notice tone="error" role="alert" className={styles.big} data-testid="unit-config-result"><p><strong>{text.config.failed}</strong></p>
        {config.problem && <p>{stations.problems[config.problem]}</p>}<ConfigLines config={config} modeLabel={modeLabel} /></Notice>)}
    {canWrite && !open && <p><Button disabled={busy} onClick={() => { setOpen(true); setConfirming(false); }} data-testid="unit-config-open">{text.config.open}</Button></p>}
    {canWrite && open && <form className={styles.form} noValidate data-testid="unit-config" onSubmit={event => {
      event.preventDefault(); if (anything && valid) setConfirming(true); }}>
      <label>{text.config.code}<input inputMode="numeric" maxLength={3} value={code}
        onChange={event => { setCode(event.target.value.replace(/\D/g, "")); setConfirming(false); }} /></label>
      <label>{text.config.mode}<select value={mode} onChange={event => { setMode(event.target.value); setConfirming(false); }}>
        <option value="">{text.config.keep}</option>
        {WRITABLE_MODES.map(value => <option key={value} value={value}>{modeLabel(value)}</option>)}
      </select></label>
      <label>{text.config.airPlus}<select value={air} onChange={event => { setAir(event.target.value as "" | "on" | "off"); setConfirming(false); }}>
        <option value="">{text.config.keep}</option>
        <option value="on">{text.start.airPlusOn}</option>
        <option value="off">{text.start.airPlusOff}</option>
      </select></label>
      <label><input type="checkbox" checked={activeOn} onChange={event => { setActiveOn(event.target.checked); setConfirming(false); }} /> {text.config.activeOn}</label>
      {activeOn && <ActiveInputs hours={hours} minutes={minutes} onHours={value => { setHours(value); setConfirming(false); }}
        onMinutes={value => { setMinutes(value); setConfirming(false); }} />}
      {!codeValid && <p role="alert">{stations.problems["invalid-plan"]}</p>}
      {!activeValid && <p role="alert">{text.start.activeInvalid}</p>}
      {!airApplies && <p role="alert">{text.attention["air-plus-skipped"]}</p>}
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
        {plan.mode !== undefined && airPlusOf(plan.mode) !== airPlusOf(system.mode) && <li>{text.config.diffAirPlus(airText(system.mode), airText(plan.mode))}</li>}
        {plan.activeMinutes !== undefined && <li>{text.config.diffActive(formatActive(system.activeMinutes), formatActive(plan.activeMinutes))}</li>}
      </ul>
      <div className={styles.actions}>
        <Button variant="primary" disabled={busy} onClick={() => { setConfirming(false); setOpen(false); setCode(""); setMode(""); setAir(""); setActiveOn(false);
          onConfigure(plan); }}>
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
  return <ul>
    {config.planned.code !== undefined && <li>{text.config.result(stations.facts.code, String(config.before.code), after ? String(after.code) : "?",
      after?.code === config.planned.code)}</li>}
    {config.planned.mode !== undefined && <li>{text.config.result(stations.facts.mode, modeLabel(config.before.mode), after ? modeLabel(after.mode) : "?",
      after?.mode === config.planned.mode)}</li>}
    {config.planned.mode !== undefined && <li>{text.config.result(text.card.airPlus, text.card.airPlusValue(airPlusOf(config.before.mode)),
      after ? text.card.airPlusValue(airPlusOf(after.mode)) : "?", after?.mode === config.planned.mode)}</li>}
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
