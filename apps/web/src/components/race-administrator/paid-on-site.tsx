"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { addedEntriesResponseSchema, entryPaidOnSiteResponseSchema, raceSettingsResponseSchema, type AddedEntriesResponse,
  type EntryPaidOnSiteResponse, type RaceSettingsRequest } from "@o-tid/contracts";
import { addedEntriesCsv, formatZonedDateTime } from "@o-tid/domain";
import { paidOnSiteSv } from "../../i18n/paid-on-site-sv";
import { paidOnSiteEn } from "../../i18n/paid-on-site-en";
import { useTexts } from "../language-provider";
import { readAccountCsrfCookie } from "../../lib/organizer-account-cookies";
import styles from "../race-administrator-workspace.module.css";
import { Button, Disclosure, Notice, Table } from "../ui";
import type { Workspace } from "./workspace-state";

/**
 * ADR-0170 tillägg 2026-12-01: "Betald på plats" och "Tillagda i O-Tid" (underlag för fakturering). Avgifterna faktureras i
 * Eventor; O-Tid sparar bara kryss, tid och konto. Allt här är bara för administratören (servern kontrollerar det också) och
 * läses med egna anrop, så att deltagarkortets och arbetsytans övriga hämtningar inte avbryts.
 */
const base = (raceId: string) => `/api/admin/races/${encodeURIComponent(raceId)}/administrator`;

/** Inställningar → "Betalning på plats". Sparas direkt med tävlingens sparade inställningar, som självregistreringen. */
export function PaidOnSiteSetting({ ws }: { ws: Workspace }) {
  const text = useTexts(paidOnSiteSv, paidOnSiteEn);
  const { data, raceId, saving, workflowLocked, functionary, writingRef, pending, requireSession, begin, request, csrf, json, load,
    current, finish } = ws;
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  if (!data || functionary) return null;
  async function save(enabled: boolean) {
    if (writingRef.current || pending.current || !requireSession() || !data) return;
    const attempt: RaceSettingsRequest = { formatVersion: 1, requestId: crypto.randomUUID(), eventName: data.eventName, raceName: data.raceName,
      raceDate: data.raceDate, raceType: data.raceType, paidOnSite: enabled };
    setMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/settings", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `race-settings:${attempt.requestId}` }, body: JSON.stringify(attempt) });
      if (!response.ok) throw new Error("Paid on site setting not saved");
      const receipt = raceSettingsResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId || receipt.requestId !== attempt.requestId) throw new Error("Settings receipt mismatch");
      setMessage({ tone: "ok", text: enabled ? text.settingOn : text.settingOff });
      await load(op);
    } catch { if (current(op)) setMessage({ tone: "error", text: text.settingFailed }); }
    finally { finish(op); }
  }
  const id = `paid-on-site-${raceId}-help`;
  return <div className={styles.fieldWithHelpBlock}>
    <label className={styles.check}><input type="checkbox" checked={data.paidOnSite === true} disabled={saving || workflowLocked}
      aria-describedby={id} onChange={event => void save(event.target.checked)} />{text.settingLabel}</label>
    <p className={styles.workflowHelp} id={id}>{text.settingHelp}</p>
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </div>;
}

/** Deltagarkortet: rutan "Betald på plats" med tid och konto när den är ikryssad. Syns bara med "Betalning på plats". */
export function PaidOnSiteField({ ws }: { ws: Workspace }) {
  const text = useTexts(paidOnSiteSv, paidOnSiteEn);
  const { data, functionary, raceId, selected } = ws;
  const entryId = selected?.id;
  const visible = !!data?.paidOnSite && !functionary && !!entryId;
  const [state, setState] = useState<EntryPaidOnSiteResponse>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!visible || !entryId) return;
    const controller = new AbortController();
    setState(undefined); setFailed(false);
    void fetch(`${base(raceId)}/entries/${encodeURIComponent(entryId)}/paid-on-site`,
      { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Paid on site unavailable");
        const value = entryPaidOnSiteResponseSchema.parse(await response.json());
        if (value.entryId === entryId) setState(value);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [visible, raceId, entryId]);
  if (!visible || !data) return null;
  async function change(paid: boolean) {
    const token = readAccountCsrfCookie(document.cookie, new URL(window.location.href));
    if (!token || !entryId) { setFailed(true); return; }
    setBusy(true); setFailed(false);
    try {
      const response = await fetch(`${base(raceId)}/entries/${encodeURIComponent(entryId)}/paid-on-site`, { method: "PUT",
        credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json", "x-otid-csrf": token },
        body: JSON.stringify({ formatVersion: 1, paid }) });
      if (!response.ok) throw new Error("Paid on site not saved");
      const value = entryPaidOnSiteResponseSchema.parse(await response.json());
      if (value.entryId === entryId) setState(value);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  const mark = state?.paidOnSite;
  return <div className={styles.fieldWithHelpBlock} data-testid="paid-on-site">
    <label className={styles.check}><input type="checkbox" checked={!!mark} disabled={busy || !state}
      onChange={event => void change(event.target.checked)} />{text.checkbox}</label>
    {mark && <p className={styles.muted}>{text.paidBy(formatZonedDateTime(mark.at, data.timeZone), mark.byName)}</p>}
    {failed && <Notice tone="error" role="alert">{text.failed}</Notice>}
  </div>;
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = name;
    document.body.append(anchor); anchor.click(); anchor.remove();
  } finally { URL.revokeObjectURL(url); }
}

/** Resultat → Efterarbete: "Tillagda i O-Tid (underlag för fakturering)". Hämtas när avsnittet öppnas. */
export function AddedEntriesSection({ ws }: { ws: Workspace }) {
  const text = useTexts(paidOnSiteSv, paidOnSiteEn).list;
  const { functionary, raceId } = ws;
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<AddedEntriesResponse>();
  const [failed, setFailed] = useState(false);
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const loadList = useCallback(async (signal?: AbortSignal) => {
    setFailed(false);
    try {
      const response = await fetch(`${base(raceId)}/added-entries`, { credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}) });
      if (!response.ok) throw new Error("Added entries unavailable");
      const value = addedEntriesResponseSchema.parse(await response.json());
      if (value.raceId === raceId) setList(value);
    } catch { if (!signal?.aborted) setFailed(true); }
  }, [raceId]);
  useEffect(() => {
    if (!open || functionary) return;
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [open, functionary, loadList]);
  const rows = useMemo(() => list ? list.entries.filter(row => !unpaidOnly || !row.paidOnSite) : [], [list, unpaidOnly]);
  if (functionary) return null;
  const showPaid = !!list && (list.paidOnSiteEnabled || list.entries.some(row => row.paidOnSite));
  const when = (instant: string) => list ? formatZonedDateTime(instant, list.timeZone) : "";
  return <Disclosure className={styles.disclosure} summary={text.title} onToggle={setOpen}>
    <div className={styles.disclosureBody} data-testid="added-entries">
      <p className={styles.workflowHelp}>{text.help}</p>
      {!list ? <p className={styles.muted} role="status">{failed ? text.failed : text.loading}</p> : <>
        {!list.eventorLinked && list.importedCount === 0 && <Notice tone="info">{text.noEventor}</Notice>}
        {list.importedCount > 0 && <p className={styles.muted}>{text.imported(list.importedCount)}</p>}
        <div className={styles.actions}>
          {showPaid && <label className={styles.check}><input type="checkbox" checked={unpaidOnly}
            onChange={event => setUnpaidOnly(event.target.checked)} />{text.unpaidOnly}</label>}
          <Button variant="secondary" disabled={rows.length === 0}
            onClick={() => download(`${text.fileName}-${list.raceDate}.csv`, addedEntriesCsv(rows, list.timeZone))}>{text.download}</Button>
          <Button variant="quiet" onClick={() => void loadList()}>{text.refresh}</Button>
        </div>
        <p role="status"><strong>{text.count(rows.length, list.entries.length)}</strong></p>
        {failed && <Notice tone="error" role="alert">{text.failed}</Notice>}
        {list.entries.length === 0 ? <p>{text.empty}</p> : <Table scroll>
          <thead><tr><th>{text.headers.name}</th><th>{text.headers.club}</th><th>{text.headers.className}</th><th>{text.headers.card}</th>
            <th>{text.headers.added}</th><th>{text.headers.how}</th><th>{text.headers.by}</th><th>{text.headers.state}</th>
            {showPaid && <th>{text.headers.paid}</th>}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.entryId}>
            <td>{row.givenName} {row.familyName}</td><td>{row.organisationName ?? text.unknown}</td><td>{row.className}</td>
            <td>{row.cardNumber ?? text.unknown}</td><td>{when(row.addedAt)}</td><td>{text.sources[row.source]}</td>
            <td>{row.source === "SELF" ? text.self : row.addedByName ?? text.unknown}</td>
            <td>{[row.struck ? text.struck : "", row.didNotStart ? text.didNotStart : ""].filter(Boolean).join(", ")}</td>
            {showPaid && <td>{row.paidOnSite ? `${when(row.paidOnSite.at)}${row.paidOnSite.byName ? ` · ${row.paidOnSite.byName}` : ""}` : ""}</td>}
          </tr>)}</tbody>
        </Table>}
      </>}
    </div>
  </Disclosure>;
}
