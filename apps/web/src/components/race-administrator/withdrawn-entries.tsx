"use client";

import { useCallback, useEffect, useState } from "react";
import { lateWithdrawalsResponseSchema, raceSettingsResponseSchema, withdrawnBeforeRaceDecisionResponseSchema,
  withdrawnBeforeRaceResponseSchema, type LateWithdrawalsResponse, type RaceSettingsRequest, type WithdrawnBeforeRaceDecisionRequest,
  type WithdrawnBeforeRaceResponse } from "@o-tid/contracts";
import { effectiveEntryDeadline, formatZonedDateTime, lateWithdrawalsCsv, parseRaceClock, raceDayStarted, zonedDate } from "@o-tid/domain";
import { withdrawnEntriesSv } from "../../i18n/withdrawn-entries-sv";
import { withdrawnEntriesEn } from "../../i18n/withdrawn-entries-en";
import { useLanguage, useTexts } from "../language-provider";
import { readAccountCsrfCookie } from "../../lib/organizer-account-cookies";
import { humanDateTime } from "../../lib/human-date";
import { sectionForPanel } from "../../lib/race-sections";
import styles from "../race-administrator-workspace.module.css";
import { Button, DateInput, Disclosure, Field, Notice, Table } from "../ui";
import type { Workspace } from "./workspace-state";

/**
 * ADR-0170 tillägg 2026-12-05: avanmälda löpare. Panelen "Avanmälda före tävlingen" under Anmälda (och en rad under Resultat)
 * för löpare som står som ej start sedan före tävlingsdagen, listan "Återbud (ska betala)" under Resultat → Efterarbete och
 * "Ordinarie anmälningsstopp" under Inställningar. Allt är bara för administratören (servern kontrollerar det också) och läses med
 * egna anrop, så att arbetsytans övriga hämtningar inte avbryts.
 */
const base = (raceId: string) => `/api/admin/races/${encodeURIComponent(raceId)}/administrator`;
type Decision = WithdrawnBeforeRaceDecisionRequest["decision"];

/** Listan att ta ställning till, bara före tävlingsdagen. Läses om när arbetsytans data läses om. */
function useWithdrawnBeforeRace(ws: Workspace) {
  const { data, functionary, raceId } = ws;
  const active = !!data && !functionary && !raceDayStarted(data.raceDate, data.timeZone, new Date());
  const [list, setList] = useState<WithdrawnBeforeRaceResponse>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`${base(raceId)}/withdrawn-before-race`, { credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}) });
      if (!response.ok) throw new Error("Withdrawn runners unavailable");
      const value = withdrawnBeforeRaceResponseSchema.parse(await response.json());
      if (value.raceId === raceId) { setList(value); setFailed(false); }
    } catch { if (!signal?.aborted) setFailed(true); }
  }, [raceId]);
  const generatedAt = data?.generatedAt;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [active, reload, generatedAt]);
  return { list: active ? list : undefined, failed: active && failed, reload };
}

/** Anmälda: panelen som kommer upp när det finns något att avgöra. Per löpare, ingen "stryk alla" (ägaren 2026-12-05). */
export function WithdrawnBeforeRacePanel({ ws }: { ws: Workspace }) {
  const text = useTexts(withdrawnEntriesSv, withdrawnEntriesEn).panel;
  const language = useLanguage();
  const { list, failed, reload } = useWithdrawnBeforeRace(ws);
  const [confirming, setConfirming] = useState<{ entryId: string; decision: Decision }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error" | "attention"; text: string }>();
  // Begäran behålls tills servern svarat, så att ett nytt försök efter nätfel skickar samma id.
  const [attempt, setAttempt] = useState<WithdrawnBeforeRaceDecisionRequest>();
  if (failed && !list) return <Notice tone="error" role="alert">{text.loadFailed}</Notice>;
  if (!list || (list.entries.length === 0 && !message)) return null;
  const today = zonedDate(new Date(), list.timeZone);
  async function decide(entry: WithdrawnBeforeRaceResponse["entries"][number], decision: Decision) {
    const token = readAccountCsrfCookie(document.cookie, new URL(window.location.href));
    if (!token) { setMessage({ tone: "error", text: text.failed }); return; }
    const request: WithdrawnBeforeRaceDecisionRequest = attempt?.entryId === entry.entryId && attempt.decision === decision ? attempt
      : { formatVersion: 1, requestId: crypto.randomUUID(), entryId: entry.entryId, expectedEntryVersion: entry.version, decision };
    setAttempt(request); setBusy(true); setMessage(undefined);
    const name = `${entry.givenName} ${entry.familyName}`;
    try {
      const response = await fetch(`${base(ws.raceId)}/withdrawn-before-race`, { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json", "x-otid-csrf": token }, body: JSON.stringify(request) });
      if (response.status === 409) {
        setAttempt(undefined); setConfirming(undefined); setMessage({ tone: "attention", text: text.stale });
        await reload(); return;
      }
      if (!response.ok) throw new Error("Decision not saved");
      const receipt = withdrawnBeforeRaceDecisionResponseSchema.parse(await response.json());
      if (receipt.requestId !== request.requestId) throw new Error("Receipt mismatch");
      setAttempt(undefined); setConfirming(undefined);
      setMessage({ tone: "ok", text: text.done[decision](name) });
      await reload();
      void ws.reloadQuietly();
    } catch { setMessage({ tone: "error", text: text.failed }); }
    finally { setBusy(false); }
  }
  return <section className={styles.review} aria-labelledby={`withdrawn-${ws.raceId}`} data-testid="withdrawn-before-race">
    <h3 id={`withdrawn-${ws.raceId}`}>{text.title(list.entries.length)}</h3>
    {list.entries.length > 0 && <p className={styles.workflowHelp}>{text.help}</p>}
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
    <ul className={styles.changeList}>{list.entries.map(entry => {
      const name = `${entry.givenName} ${entry.familyName}`;
      const pending = confirming?.entryId === entry.entryId ? confirming.decision : undefined;
      const label = (decision: "STRIKE" | "LATE") => decision === "STRIKE" ? text.strike : text.late;
      return <li key={entry.entryId} data-testid="withdrawn-before-race-row">
        <p><strong>{name}</strong>{[entry.organisationName, entry.className].filter(Boolean).map(part => ` · ${part}`).join("")}</p>
        <p className={styles.muted}>{text.when(humanDateTime(entry.decidedAt, language, list.timeZone, today), text.sources[entry.source])}
          {" · "}{text.suggested[entry.suggested]}</p>
        <div className={styles.actions}>{pending && pending !== "KEEP" ? <>
          <Button variant="danger" disabled={busy} onClick={() => void decide(entry, pending)}>{text.confirm(label(pending))}</Button>
          <Button variant="quiet" disabled={busy} onClick={() => { setConfirming(undefined); setAttempt(undefined); }}>{text.cancel}</Button>
        </> : <>
          {(entry.suggested === "STRIKE" ? ["STRIKE", "LATE"] as const : ["LATE", "STRIKE"] as const).map((decision, index) =>
            <Button key={decision} variant={index === 0 ? undefined : "quiet"} disabled={busy}
              onClick={() => setConfirming({ entryId: entry.entryId, decision })}>{label(decision)}</Button>)}
          <Button variant="quiet" disabled={busy} onClick={() => void decide(entry, "KEEP")}>{text.keep}</Button>
        </>}</div>
      </li>;
    })}</ul>
  </section>;
}

/** Resultat: en rad med länk till Anmälda när det finns avanmälda att avgöra (före tävlingsdagen). */
export function WithdrawnBeforeRaceNotice({ ws }: { ws: Workspace }) {
  const text = useTexts(withdrawnEntriesSv, withdrawnEntriesEn).panel;
  const { list } = useWithdrawnBeforeRace(ws);
  const entries = sectionForPanel(ws.profile, "ENTRIES");
  if (!list || list.entries.length === 0) return null;
  return <Notice tone="attention" data-testid="withdrawn-before-race-notice">{text.notice(list.entries.length)}{" "}
    {entries && <Button variant="quiet" onClick={() => ws.navigateStep(entries.id)}>{text.open}</Button>}</Notice>;
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = name;
    document.body.append(anchor); anchor.click(); anchor.remove();
  } finally { URL.revokeObjectURL(url); }
}

/** Resultat → Efterarbete: "Återbud (ska betala)". Hämtas när avsnittet öppnas. */
export function LateWithdrawalsSection({ ws }: { ws: Workspace }) {
  const text = useTexts(withdrawnEntriesSv, withdrawnEntriesEn).late;
  const { functionary, raceId } = ws;
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<LateWithdrawalsResponse>();
  const [failed, setFailed] = useState(false);
  const loadList = useCallback(async (signal?: AbortSignal) => {
    setFailed(false);
    try {
      const response = await fetch(`${base(raceId)}/late-withdrawals`, { credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}) });
      if (!response.ok) throw new Error("Late withdrawals unavailable");
      const value = lateWithdrawalsResponseSchema.parse(await response.json());
      if (value.raceId === raceId) setList(value);
    } catch { if (!signal?.aborted) setFailed(true); }
  }, [raceId]);
  useEffect(() => {
    if (!open || functionary) return;
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [open, functionary, loadList]);
  if (functionary) return null;
  const showPaid = !!list && (list.paidOnSiteEnabled || list.entries.some(row => row.paidOnSite));
  const when = (instant: string) => list ? formatZonedDateTime(instant, list.timeZone) : "";
  return <Disclosure className={styles.disclosure} summary={text.title} onToggle={setOpen}>
    <div className={styles.disclosureBody} data-testid="late-withdrawals">
      <p className={styles.workflowHelp}>{text.help}</p>
      {!list ? <p className={styles.muted} role="status">{failed ? text.failed : text.loading}</p> : <>
        <div className={styles.actions}>
          <Button variant="secondary" disabled={list.entries.length === 0}
            onClick={() => download(`${text.fileName}-${list.raceDate}.csv`, lateWithdrawalsCsv(list.entries, list.timeZone))}>{text.download}</Button>
          <Button variant="quiet" onClick={() => void loadList()}>{text.refresh}</Button>
        </div>
        <p role="status"><strong>{text.count(list.entries.length)}</strong></p>
        {failed && <Notice tone="error" role="alert">{text.failed}</Notice>}
        {list.entries.length === 0 ? <p>{text.empty}</p> : <Table scroll>
          <thead><tr><th>{text.headers.name}</th><th>{text.headers.club}</th><th>{text.headers.className}</th><th>{text.headers.card}</th>
            <th>{text.headers.seen}</th><th>{text.headers.source}</th>{showPaid && <th>{text.headers.paid}</th>}</tr></thead>
          <tbody>{list.entries.map(row => <tr key={row.entryId}>
            <td>{row.givenName} {row.familyName}</td><td>{row.organisationName ?? text.unknown}</td><td>{row.className}</td>
            <td>{row.cardNumber ?? text.unknown}</td><td>{when(row.seenAt)}</td><td>{text.sources[row.source]}</td>
            {showPaid && <td>{row.paidOnSite ? `${when(row.paidOnSite.at)}${row.paidOnSite.byName ? ` · ${row.paidOnSite.byName}` : ""}` : ""}</td>}
          </tr>)}</tbody>
        </Table>}
      </>}
    </div>
  </Disclosure>;
}

/** Inställningar: "Ordinarie anmälningsstopp" (tomt = en vecka före tävlingen kl 23.59). Sparas med tävlingens inställningar. */
export function EntryDeadlineSetting({ ws }: { ws: Workspace }) {
  const text = useTexts(withdrawnEntriesSv, withdrawnEntriesEn).deadline;
  const language = useLanguage();
  const { data, raceId, saving, workflowLocked, functionary, writingRef, pending, requireSession, begin, request, csrf, json, load,
    current, finish } = ws;
  const explicit = data?.entryDeadline ?? null;
  const [date, setDate] = useState(() => explicit && data ? formatZonedDateTime(explicit, data.timeZone).slice(0, 10) : "");
  const [time, setTime] = useState(() => explicit && data ? formatZonedDateTime(explicit, data.timeZone).slice(11) : "");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  if (!data || functionary) return null;
  const effective = effectiveEntryDeadline({ raceDate: data.raceDate, timeZone: data.timeZone, explicit });
  async function save(value: string | null) {
    if (writingRef.current || pending.current || !requireSession() || !data) return;
    const attempt: RaceSettingsRequest = { formatVersion: 1, requestId: crypto.randomUUID(), eventName: data.eventName, raceName: data.raceName,
      raceDate: data.raceDate, raceType: data.raceType, entryDeadline: value };
    setMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/settings", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `race-settings:${attempt.requestId}` }, body: JSON.stringify(attempt) });
      if (!response.ok) throw new Error("Entry deadline not saved");
      const receipt = raceSettingsResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId || receipt.requestId !== attempt.requestId) throw new Error("Settings receipt mismatch");
      if (value === null) { setDate(""); setTime(""); }
      setMessage({ tone: "ok", text: text.saved });
      await load(op);
    } catch { if (current(op)) setMessage({ tone: "error", text: text.failed }); }
    finally { finish(op); }
  }
  function submit() {
    const at = date ? parseRaceClock(date, time, data!.timeZone) : null;
    if (!at) { setMessage({ tone: "error", text: text.invalid }); return; }
    void save(at);
  }
  const id = `entry-deadline-${raceId}`;
  return <form className={styles.fieldWithHelpBlock} data-testid="entry-deadline" onSubmit={event => { event.preventDefault(); submit(); }}>
    <p className={styles.workflowHelp} id={`${id}-help`}>{text.help}</p>
    {effective && <p><strong>{text.inUse(humanDateTime(effective.at, language, data.timeZone, zonedDate(new Date(), data.timeZone)),
      effective.source)}</strong></p>}
    <div className={styles.actions}>
      <Field label={text.date}><DateInput value={date} disabled={saving || workflowLocked} aria-describedby={`${id}-help`}
        onChange={event => setDate(event.target.value)} /></Field>
      <Field label={text.time}><input inputMode="numeric" placeholder="23.59" value={time} disabled={saving || workflowLocked}
        onChange={event => setTime(event.target.value)} /></Field>
    </div>
    <div className={styles.actions}>
      <Button type="submit" disabled={saving || workflowLocked}>{text.save}</Button>
      {explicit && <Button variant="quiet" disabled={saving || workflowLocked} onClick={() => void save(null)}>{text.clear}</Button>}
    </div>
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </form>;
}
