"use client";

import { useState } from "react";
import { MAX_STATION_CODE, WRITABLE_MODES } from "@o-tid/sportident";
import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { clubDevicesEn } from "../../i18n/club-archive-more-en";
import { clubDevicesSv } from "../../i18n/club-devices-sv";
import { stationsSv } from "../../i18n/stations-sv";
import { stationsEn } from "../../i18n/workspace-small-en";
import { batteryYears } from "../../lib/club-device-check";
import { modeName } from "../../lib/station-unit";
import type { BatchItem } from "../../lib/unit-batch";
import { useTexts } from "../language-provider";
import { Button, Facts, Notice } from "../ui";
import styles from "./club-units.module.css";

type UnitItem = Extract<BatchItem, { kind: "unit" }>;
export type ConfigPlan = { code?: number | undefined; mode?: (typeof WRITABLE_MODES)[number] | undefined };

/**
 * Ägaren 2026-12-05: kortet för den senast lästa enheten i serien: koden och läget stort, sedan serienummer, modell,
 * programversion, batteriet (bytt, ålder, rått värde), klockans fel och backupminnet. «Ändra kod/läge» skriver först efter en
 * bekräftelse med före → efter, och svaret läses tillbaka.
 */
export function UnitResultCard({ item, busy, canWrite, onConfigure }: { item: UnitItem; busy: boolean; canWrite: boolean;
  onConfigure: (plan: ConfigPlan) => void }) {
  const text = useTexts(clubUnitsSv, clubUnitsEn);
  const stations = useTexts(stationsSv, stationsEn);
  const devices = useTexts(clubDevicesSv, clubDevicesEn);
  const { system, report, clockSeconds, clockWrite } = item.check;
  const modeLabel = (value: number) => stations.modes[modeName(value) ?? ""] ?? String(value);
  const years = batteryYears(system.batteryDate, item.check.readAt);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [mode, setMode] = useState("");
  const [confirming, setConfirming] = useState(false);
  const codeValue = code === "" ? undefined : Number(code);
  const codeValid = codeValue === undefined || (Number.isInteger(codeValue) && codeValue >= 1 && codeValue <= MAX_STATION_CODE);
  const plan: ConfigPlan = { ...(codeValue !== undefined && codeValue !== system.code ? { code: codeValue } : {}),
    ...(mode !== "" && Number(mode) !== system.mode ? { mode: Number(mode) as ConfigPlan["mode"] } : {}) };
  const anything = plan.code !== undefined || plan.mode !== undefined;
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
      { label: text.card.clock, value: text.card.clockSeconds(clockSeconds) },
      { label: text.card.backup, value: text.card.backupCount(report.punches.length) }]} />
    {clockWrite?.ok && <p role="status">{text.card.clockSet(text.card.clockSeconds(clockWrite.beforeSeconds), text.card.clockSeconds(clockWrite.afterSeconds))}</p>}
    {clockWrite && !clockWrite.ok && <Notice tone="error" role="alert" className={styles.big} data-testid="unit-clock-failed">
      <strong>{text.card.clockNotSet}</strong>{clockWrite.problem && <> {stations.problems[clockWrite.problem]}</>}</Notice>}
    {config && (config.ok
      ? <Notice tone="ok" data-testid="unit-config-result"><p>{text.config.ok}</p><ConfigLines config={config} modeLabel={modeLabel} /></Notice>
      : <Notice tone="error" role="alert" className={styles.big} data-testid="unit-config-result"><p><strong>{text.config.failed}</strong></p>
        {config.problem && <p>{stations.problems[config.problem]}</p>}<ConfigLines config={config} modeLabel={modeLabel} /></Notice>)}
    {canWrite && !open && <p><Button disabled={busy} onClick={() => { setOpen(true); setConfirming(false); }} data-testid="unit-config-open">{text.config.open}</Button></p>}
    {canWrite && open && <form className={styles.form} noValidate data-testid="unit-config" onSubmit={event => {
      event.preventDefault(); if (anything && codeValid) setConfirming(true); }}>
      <label>{text.config.code}<input inputMode="numeric" maxLength={3} value={code}
        onChange={event => { setCode(event.target.value.replace(/\D/g, "")); setConfirming(false); }} /></label>
      <label>{text.config.mode}<select value={mode} onChange={event => { setMode(event.target.value); setConfirming(false); }}>
        <option value="">{text.config.keep}</option>
        {WRITABLE_MODES.map(value => <option key={value} value={value}>{modeLabel(value)}</option>)}
      </select></label>
      {!codeValid && <p role="alert">{stations.problems["invalid-plan"]}</p>}
      {!confirming && <div className={styles.actions}>
        <Button type="submit" disabled={busy || !anything || !codeValid}>{text.config.submit}</Button>
        <Button variant="quiet" onClick={() => setOpen(false)}>{text.config.cancel}</Button>
        {!anything && <span className={styles.muted}>{text.config.nothing}</span>}
      </div>}
    </form>}
    {canWrite && open && confirming && anything && <Notice tone="attention" data-testid="unit-config-confirm">
      <p><strong>{text.config.confirm(system.serialNumber)}</strong></p>
      <ul>
        {plan.code !== undefined && <li>{stations.write.diffCode(system.code, plan.code)}</li>}
        {plan.mode !== undefined && <li>{stations.write.diffMode(modeLabel(system.mode), modeLabel(plan.mode))}</li>}
      </ul>
      <div className={styles.actions}>
        <Button variant="primary" disabled={busy} onClick={() => { setConfirming(false); setOpen(false); setCode(""); setMode(""); onConfigure(plan); }}>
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
  </ul>;
}
