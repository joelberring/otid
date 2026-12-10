"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  IOF_IMPORT_CONTENT_TYPE, IOF_IMPORT_MAX_BYTES, raceFeeApplyResponseSchema, raceFeeEventorProblemSchema, raceFeesResponseSchema,
  type RaceFeeApplyResponse, type RaceFeesResponse
} from "@o-tid/contracts";
import { raceFeesSv } from "../../i18n/race-fees-sv";
import { raceFeesEn } from "../../i18n/race-fees-en";
import { useTexts } from "../language-provider";
import { readAccountCsrfCookie } from "../../lib/organizer-account-cookies";
import { importIssues } from "../../lib/import-issues";
import styles from "../race-administrator-workspace.module.css";
import { Button, Disclosure, Field, FileInput, Notice, Table } from "../ui";
import type { Workspace } from "./workspace-state";

/**
 * Avgifter till resultatfilen (fel efter Stockholm by Night 2026-12-09, migration 0163). Eventor fakturerar klubbarna efter
 * resultatfilens AssignedFee. Inställningarna (klassens avgift för anmälningar i O-Tid, påslag, hyrbricka) står under
 * Inställningar; översikten per klubb och att hämta avgifterna i efterhand under Resultat → Efterarbete. Bara administratören
 * (servern kontrollerar det också); egna anrop, så att arbetsytans övriga hämtningar inte avbryts.
 */
const base = (raceId: string) => `/api/admin/races/${encodeURIComponent(raceId)}/administrator/fees`;
type Message = { tone: "ok" | "error" | "info"; text: string };

function csrfToken(): string | undefined {
  return readAccountCsrfCookie(document.cookie, new URL(window.location.href)) ?? undefined;
}

/** "120", "70,50", "70.50" → ören; tomt → null; annat → undefined. */
function parseKronor(value: string): number | null | undefined {
  const trimmed = value.trim().replace(/\s/g, "").replace(",", ".");
  if (trimmed === "") return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(trimmed)) return undefined;
  return Math.round(Number(trimmed) * 100);
}

const kronor = (minor: number) => minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2).replace(".", ",");

function useRaceFees(raceId: string, enabled: boolean) {
  const [fees, setFees] = useState<RaceFeesResponse>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    setFailed(false);
    try {
      const response = await fetch(base(raceId), { credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}) });
      if (!response.ok) throw new Error("Fees unavailable");
      const value = raceFeesResponseSchema.parse(await response.json());
      if (value.raceId === raceId) setFees(value);
    } catch { if (!signal?.aborted) setFailed(true); }
  }, [raceId]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [enabled, load]);
  return { fees, setFees, failed, setFailed, load };
}

/** Inställningar → Anmälningsstopp och betalning: påslag, hyrbricka och klassernas avgift för anmälningar i O-Tid. */
export function RaceFeeSettings({ ws }: { ws: Workspace }) {
  const text = useTexts(raceFeesSv, raceFeesEn);
  const { raceId, functionary, workflowLocked } = ws;
  const { fees, setFees, failed, load } = useRaceFees(raceId, !functionary);
  const [surcharge, setSurcharge] = useState("");
  const [rental, setRental] = useState("");
  const [own, setOwn] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();
  useEffect(() => {
    if (!fees) return;
    setSurcharge(kronor(fees.lateSurchargeMinor));
    setRental(kronor(fees.rentalCardFeeMinor));
    setOwn(Object.fromEntries(fees.classes.map(row => [row.classId, row.amountMinor === null ? "" : kronor(row.amountMinor)])));
  }, [fees]);
  if (functionary) return null;
  if (!fees) return <p className={styles.muted} role="status">{failed ? text.failed : text.loading}</p>;

  async function save() {
    const lateSurchargeMinor = parseKronor(surcharge), rentalCardFeeMinor = parseKronor(rental);
    const classes = fees!.classes.map(row => ({ classId: row.classId, amountMinor: parseKronor(own[row.classId] ?? "") }));
    if (lateSurchargeMinor === undefined || rentalCardFeeMinor === undefined || classes.some(row => row.amountMinor === undefined)) {
      setMessage({ tone: "error", text: text.invalidAmount }); return;
    }
    const token = csrfToken();
    if (!token) { setMessage({ tone: "error", text: text.failed }); return; }
    setBusy(true); setMessage(undefined);
    try {
      const response = await fetch(base(raceId), { method: "PUT", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json", "x-otid-csrf": token },
        body: JSON.stringify({ formatVersion: 1, lateSurchargeMinor: lateSurchargeMinor ?? 0, rentalCardFeeMinor: rentalCardFeeMinor ?? 0, classes }) });
      if (!response.ok) throw new Error("Fees not saved");
      setFees(raceFeesResponseSchema.parse(await response.json()));
      setMessage({ tone: "ok", text: text.saved });
    } catch { setMessage({ tone: "error", text: text.failed }); void load(); }
    finally { setBusy(false); }
  }

  const disabled = busy || workflowLocked;
  return <form className={styles.fieldWithHelpBlock} data-testid="race-fee-settings" onSubmit={event => { event.preventDefault(); void save(); }}>
    <p className={styles.workflowHelp}>{text.settingsHelp}</p>
    <Field label={text.surcharge} help={text.surchargeHelp}>
      <input inputMode="decimal" value={surcharge} disabled={disabled} onChange={event => setSurcharge(event.target.value)} /></Field>
    <Field label={text.rental} help={text.rentalHelp}>
      <input inputMode="decimal" value={rental} disabled={disabled} onChange={event => setRental(event.target.value)} /></Field>
    {fees.classes.length > 0 && <Table scroll>
      <thead><tr><th>{text.classHeaders.className}</th><th>{text.classHeaders.base}</th><th>{text.classHeaders.own}</th>
        <th>{text.classHeaders.applies}</th></tr></thead>
      <tbody>{fees.classes.map(row => <tr key={row.classId}>
        <td>{row.className}</td>
        <td>{row.base ? `${row.base.name}: ${text.money(row.base.amountMinor)} (${text.baseFrom[row.base.from]})` : text.noBase}</td>
        <td><input aria-label={`${text.classHeaders.own} ${row.className}`} inputMode="decimal" size={7} placeholder={text.ownPlaceholder}
          value={own[row.classId] ?? ""} disabled={disabled} onChange={event => setOwn({ ...own, [row.classId]: event.target.value })} /></td>
        <td>{text.money(row.effectiveMinor)}</td>
      </tr>)}</tbody>
    </Table>}
    <div className={styles.actions}><Button type="submit" variant="secondary" disabled={disabled}>{text.save}</Button></div>
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </form>;
}

/** Resultat → Efterarbete: "Avgifter till Eventor" med summor per klubb och totalt, och att hämta avgifterna i efterhand. */
export function RaceFeesSection({ ws }: { ws: Workspace }) {
  const text = useTexts(raceFeesSv, raceFeesEn);
  const t = text.overview;
  const { raceId, functionary } = ws;
  const [open, setOpen] = useState(false);
  const { fees, failed, load } = useRaceFees(raceId, open && !functionary);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>();
  const file = useRef<HTMLInputElement>(null);
  if (functionary) return null;

  function applied(receipt: RaceFeeApplyResponse) {
    const parts = [receipt.fees === 0 && receipt.matched === 0 ? t.noSourceFees : t.applied(receipt.matched, receipt.fees)];
    if (receipt.unmatchedCount > 0) parts.push(t.unmatched(receipt.unmatchedCount, receipt.unmatched.join(", ")));
    setMessage({ tone: receipt.fees > 0 ? "ok" : "info", text: parts.join(" ") });
  }

  async function post(path: string, init: RequestInit) {
    const token = csrfToken();
    if (!token) { setMessage({ tone: "error", text: text.failed }); return; }
    setBusy(true); setMessage(undefined);
    try {
      const response = await fetch(`${base(raceId)}${path}`, { ...init, method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { ...(init.headers as Record<string, string>), "x-otid-csrf": token } });
      if (response.status === 422) { setMessage({ tone: "error", text: `${t.invalidFile} ${await importIssues(response, "")}`.trim() }); return; }
      if (!response.ok) throw new Error("Fees not fetched");
      const body: unknown = await response.json();
      const problem = raceFeeEventorProblemSchema.safeParse(body);
      if (problem.success) { setMessage({ tone: "error", text: t.eventorProblem }); return; }
      applied(raceFeeApplyResponseSchema.parse(body));
      if (file.current) file.current.value = "";
      await load();
    } catch { setMessage({ tone: "error", text: text.failed }); }
    finally { setBusy(false); }
  }

  async function readFile() {
    const chosen = file.current?.files?.[0];
    if (!chosen) { setMessage({ tone: "error", text: t.chooseFile }); return; }
    if (chosen.size > IOF_IMPORT_MAX_BYTES) { setMessage({ tone: "error", text: t.invalidFile }); return; }
    await post("/file", { headers: { "content-type": IOF_IMPORT_CONTENT_TYPE }, body: await chosen.arrayBuffer() });
  }

  const fetchJson = (source: "STORED" | "EVENTOR") => post("", { headers: { "content-type": "application/json" },
    body: JSON.stringify({ formatVersion: 1, source }) });
  const inFile = fees?.entries.filter(row => row.inResultFile) ?? [];
  const missing = inFile.filter(row => row.origin === "MISSING_SOURCE").length;
  const none = inFile.filter(row => row.origin === "NONE").length;
  const lateWithdrawals = fees?.entries.filter(row => row.lateWithdrawal && !row.inResultFile).length ?? 0;
  const inputId = `race-fees-file-${raceId}`;
  return <Disclosure className={styles.disclosure} summary={t.title} onToggle={setOpen}>
    <div className={styles.disclosureBody} data-testid="race-fees">
      <p className={styles.workflowHelp}>{t.help}</p>
      <p className={styles.muted}>{t.settingsHint}</p>
      {!fees ? <p className={styles.muted} role="status">{failed ? text.failed : text.loading}</p> : <>
        {fees.sources.eventorFeesUnavailable && <Notice tone="error">{t.feesUnavailable}</Notice>}
        {missing > 0 && <Notice tone="error">{t.missingSource(missing)}</Notice>}
        {none > 0 && <Notice tone="error">{t.none(none)}</Notice>}
        {lateWithdrawals > 0 && <Notice tone="info">{t.lateWithdrawals(lateWithdrawals)}</Notice>}
        {fees.clubs.length === 0 ? <p>{t.empty}</p> : <Table scroll>
          <thead><tr><th>{t.clubHeaders.club}</th><th>{t.clubHeaders.count}</th><th>{t.clubHeaders.total}</th><th>{t.clubHeaders.paid}</th>
            <th>{t.clubHeaders.left}</th></tr></thead>
          <tbody>{fees.clubs.map(club => <tr key={club.club ?? ""}>
            <td>{club.club ?? t.noClub}</td><td>{club.count}</td><td>{text.money(club.totalMinor)}</td><td>{text.money(club.paidMinor)}</td>
            <td>{text.money(club.totalMinor - club.paidMinor)}</td></tr>)}
            <tr><th>{t.total}</th><th>{fees.totals.count}</th><th>{text.money(fees.totals.totalMinor)}</th><th>{text.money(fees.totals.paidMinor)}</th>
              <th>{text.money(fees.totals.totalMinor - fees.totals.paidMinor)}</th></tr>
          </tbody>
        </Table>}
        <Disclosure className={styles.disclosure} summary={t.perEntry}>
          <Table scroll>
            <thead><tr><th>{t.entryHeaders.name}</th><th>{t.entryHeaders.club}</th><th>{t.entryHeaders.className}</th><th>{t.entryHeaders.fees}</th>
              <th>{t.entryHeaders.total}</th><th>{t.entryHeaders.paid}</th><th>{t.entryHeaders.file}</th></tr></thead>
            <tbody>{fees.entries.map(row => <tr key={`${row.kind}:${row.id}`}>
              <td>{row.name}{row.kind === "TEAM" ? ` (${t.team})` : ""}{row.lateWithdrawal ? ` (${t.lateWithdrawal})` : ""}</td>
              <td>{row.club ?? t.noClub}</td><td>{row.className}</td>
              <td>{row.lines.map(line => `${line.name} ${text.money(line.amountMinor)}`).join(", ")}
                {t.origin[row.origin] && <span className={styles.muted}> · {t.origin[row.origin]}</span>}</td>
              <td>{text.money(row.totalMinor)}</td><td>{text.money(row.paidMinor)}</td><td>{row.inResultFile ? t.inFile : t.notInFile}</td>
            </tr>)}</tbody>
          </Table>
        </Disclosure>
        <h4>{t.fetchTitle}</h4>
        <p className={styles.workflowHelp}>{t.fetchHelp}</p>
        <p className={styles.muted}>{t.storedCount(fees.sources.storedEntryLists)}</p>
        <div className={styles.actions}>
          <Button variant="secondary" disabled={busy} onClick={() => void fetchJson("STORED")}>{t.fromStored}</Button>
          {fees.sources.eventorLinked && <Button variant="secondary" disabled={busy} onClick={() => void fetchJson("EVENTOR")}>{t.fromEventor}</Button>}
          <Button variant="quiet" disabled={busy} onClick={() => void load()}>{t.refresh}</Button>
        </div>
        <form className={styles.inlineForm} onSubmit={event => { event.preventDefault(); void readFile(); }}>
          <Field label={t.fileLabel} help={t.fileHelp}>
            <FileInput id={inputId} ref={file} accept=".xml,application/xml,text/xml" disabled={busy} /></Field>
          <div className={styles.actions}><Button type="submit" variant="secondary" disabled={busy}>{t.readFile}</Button></div>
        </form>
      </>}
      {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
    </div>
  </Disclosure>;
}
