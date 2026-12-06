"use client";

import { useState } from "react";
import { CLUB_DEVICE_STATUSES, type ClubDeviceStatus } from "@o-tid/contracts";
import { clubDevicesEn } from "../../i18n/club-archive-more-en";
import { useTexts, useLocale } from "../language-provider";
import { clubDevicesSv } from "../../i18n/club-devices-sv";
import {
  attentionLabel, batteryVerdict, checkedToday, clubDevicesCsv, defaultSince, deviceAirPlus, deviceBatteryRemaining, filterDevices, formatActive,
  registerAttention, remainingPercent
} from "../../lib/club-device-check";
import { BatteryStatus } from "./battery-status";
import { download } from "../../lib/station-unit";
import { Button, DateInput, LinkButton, Notice, NowBadge, SearchField, Status, type StatusTone } from "../ui";
import { useClubDevices, type ClubDevicesRegister } from "./use-club-devices";
import styles from "./club-archive.module.css";

const STATUS_TONE: Record<ClubDeviceStatus, StatusTone> = { IN_USE: "ok", SPARE: "neutral", BROKEN: "attention" };

/** Fliken Enheter i klubbarkivet: registret och, för ledare och uppåt, vägen till Kontrollera enheter (ägaren 2026-12-05). */
export function ClubDevicesTab({ clubId }: { clubId: string }) {
  const text = useTexts(clubDevicesSv, clubDevicesEn);
  const register = useClubDevices(clubId);
  return <>
    {register.list?.canRecord && <p className={styles.inline}>
      <LinkButton variant="primary" href={`/organizer/clubs/${encodeURIComponent(clubId)}/enheter`} data-testid="club-devices-check">{text.check}</LinkButton>
      <span className={styles.small}>{text.checkHelp}</span></p>}
    <ClubDevicesPanel register={register} />
  </>;
}

/**
 * Ägaren 2026-11-08: klubbens enhetsregister: batteriets ålder, klockan, senaste kontrollen och anteckningen. Ägaren 2026-12-05:
 * statusen (I bruk, Reserv, Trasig eller ska bytas), sök på kod, «Inte kontrollerade sedan», «Behöver åtgärd», «I dag» och CSV.
 */
export function ClubDevicesPanel({ register }: { register: ClubDevicesRegister }) {
  const locale = useLocale();
  const text = useTexts(clubDevicesSv, clubDevicesEn);
  const { list, failed, change } = register;
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [query, setQuery] = useState("");
  const [sinceOn, setSinceOn] = useState(false);
  const [since, setSince] = useState(() => defaultSince(Date.now()));
  const [needsAction, setNeedsAction] = useState(false);

  if (!list) return failed ? <Notice tone="error" role="alert">{text.failed}</Notice> : <p role="status">{text.loading}</p>;
  const now = Date.now();
  const words = query.trim();
  const shown = filterDevices(list.devices, { notCheckedSince: sinceOn ? since : undefined, needsAction }, now)
    .filter(device => !words || String(device.code ?? "").startsWith(words) || String(device.serialNumber).includes(words));
  const today = list.devices.filter(device => checkedToday(device.lastReadAt, now)).length;
  const csv = () => download(`${text.csvFile}-${list.clubName.replace(/[^\p{L}\p{N}]+/gu, "-")}-${new Date(now).toISOString().slice(0, 10)}.csv`,
    "text/csv;charset=utf-8", clubDevicesCsv(shown, { header: text.csvHeader, modes: text.modes, statuses: text.statuses, attention: text.attention,
      clockOff: text.clockOff, airPlus: text.airPlus }, now));
  return <section data-testid="club-devices">
    <p className={styles.muted}>{text.help} {text.batteryRule}</p>
    {failed && <Notice tone="error" role="alert">{text.failed}</Notice>}
    {list.devices.length === 0 ? <p>{text.none}</p> : <>
      <p>{text.count(list.devices.length)}{today > 0 && <> · <span data-testid="club-devices-today">{text.todayCount(today)}</span></>}</p>
      <div className={styles.inline} data-testid="club-devices-filters">
        <SearchField label={text.search} placeholder={text.search} value={query} onChange={event => setQuery(event.target.value)} />
        <label><input type="checkbox" checked={sinceOn} onChange={event => setSinceOn(event.target.checked)} /> {text.notCheckedSince}
          {" "}<DateInput aria-label={text.notCheckedSince} value={since} onChange={event => { setSince(event.target.value); setSinceOn(true); }} /></label>
        <label><input type="checkbox" checked={needsAction} onChange={event => setNeedsAction(event.target.checked)} /> {text.onlyNeedsAction}</label>
        <Button onClick={csv} data-testid="club-devices-csv">{text.csv}</Button>
      </div>
      {shown.length !== list.devices.length && <p className={styles.small} role="status">{text.shown(shown.length, list.devices.length)}</p>}
      <div className={styles.deviceWrap}><table className={styles.deviceTable}>
        <thead><tr>{Object.values(text.columns).map(name => <th key={name}>{name}</th>)}<th>{text.needsAction}</th>{list.canDelete && <th />}</tr></thead>
        <tbody>{shown.map(device => {
          const battery = batteryVerdict(device.batteryDate, device.model, now, deviceBatteryRemaining(device));
          const percent = remainingPercent(battery.remaining);
          const attention = registerAttention(device, now);
          return <tr key={device.serialNumber} data-testid="club-device" data-attention={attention.length > 0 ? "" : undefined}>
            <td>{device.code ?? "–"}</td>
            <td>{device.serialNumber}</td>
            <td>{[device.model, device.firmware].filter(Boolean).join(" ")}</td>
            <td>{device.mode !== null ? text.modes[device.mode] ?? text.unknownMode(device.mode) : "–"}</td>
            <td>{list.canRecord ? <select aria-label={text.statusLabel(device.serialNumber)} value={device.status}
              onChange={event => void change("PUT", { serialNumber: device.serialNumber, status: event.target.value })}>
              {CLUB_DEVICE_STATUSES.map(status => <option key={status} value={status}>{text.statuses[status]}</option>)}
            </select> : <Status tone={STATUS_TONE[device.status]}>{text.statuses[device.status]}</Status>}</td>
            <td><BatteryStatus battery={battery} testId="club-device-battery" />
              {percent !== null && <><br /><span className={styles.small}>{text.batteryLeft(percent)}</span></>}
              {device.batteryDate && <><br /><span className={styles.small}>{device.batteryDate}
                {battery.years !== undefined && <> ({text.batteryAge(battery.years)})</>}</span></>}</td>
            <td>{device.batteryCapacityRaw ?? "–"}</td>
            <td data-testid="club-device-air">{text.airPlus(deviceAirPlus(device.mode))}</td>
            <td>{formatActive(device.activeMinutes)}</td>
            <td>{text.clock(device.clockOffsetMs)}</td>
            <td>{device.backupCount ?? "–"}</td>
            <td>{text.read(new Date(device.lastReadAt).toLocaleDateString(locale), device.lastReadBy)}
              {checkedToday(device.lastReadAt, now) && <> <NowBadge>{text.today}</NowBadge></>}</td>
            <td>{list.canRecord ? <form className={styles.inline} onSubmit={event => { event.preventDefault(); void change("PUT", { serialNumber: device.serialNumber,
              note: notes[device.serialNumber] ?? device.note }); }}>
              <input aria-label={text.noteLabel(device.serialNumber)} maxLength={500} value={notes[device.serialNumber] ?? device.note}
                onChange={event => setNotes(current => ({ ...current, [device.serialNumber]: event.target.value }))} />
              <Button type="submit" variant="quiet">{text.save}</Button>
            </form> : device.note}</td>
            <td>{attention.length > 0 && <Status tone="attention">{attention.map(reason => attentionLabel(reason, text, device.clockOffsetMs)).join(", ")}</Status>}</td>
            {list.canDelete && <td><Button variant="quiet" onClick={() => {
              if (window.confirm(text.removeConfirm(device.serialNumber))) void change("DELETE", { serialNumber: device.serialNumber });
            }}>{text.remove}</Button></td>}
          </tr>;
        })}</tbody>
      </table></div>
    </>}
  </section>;
}
