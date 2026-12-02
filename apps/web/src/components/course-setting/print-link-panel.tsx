"use client";

import { useCallback, useEffect, useState } from "react";
import type { PrintJob, PrintLinkJob, PrintLinkState } from "@o-tid/contracts";
import {
  applyPrinterChanges, isSavedPrinterColors, matchSavedPrinterColors, validatePrintProfile, type PressNorm, type PrintableSymbol, type PrintProfile
} from "@o-tid/course-setting";
import type { ColorUsage, MapColor } from "@o-tid/map-file";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { downloadText } from "../../lib/course-setting-api";
import { courseSideCells } from "../../lib/course-setting-color-table";
import { fetchPrintJobs, printJobPdfUrl } from "../../lib/course-setting-print-jobs";
import {
  createPrintLink, deleteSavedPrintProfile, fetchPrintLinkState, PrintLinkHttpError, printLinkUrl, revokePrintLink
} from "../../lib/print-link-api";
import { linkColors } from "../../lib/print-link-colors";
import { HelpLink } from "../help/help-panel";
import { useTexts } from "../language-provider";
import { Button, CopyButton, DateInput, Notice } from "../ui";
import styles from "./print-link-panel.module.css";

/** Datumet `days` dagar från `date` (ÅÅÅÅ-MM-DD). */
function plusDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
/** Förslaget till sista dag: dagen före tävlingen, men aldrig före i dag (då en vecka från i dag). */
function suggestedPrintLinkLastDay(raceDate: string, today: string): string {
  const before = plusDays(raceDate, -1);
  return before >= today ? before : plusDays(today, 7);
}

function JobLine({ raceId, job }: { raceId: string; job: PrintLinkJob }) {
  const text = useTexts(printLinkSv, printLinkEn);
  return <li data-testid="print-link-admin-job" data-status={job.status}>
    <span>{job.label.replace(/^Tryckaren: /, "")}</span>
    <span className={styles.muted}>{text.pdf.created(job.createdAt)} · {text.status[job.status]}</span>
    {job.status === "DONE" && <a href={printJobPdfUrl(raceId, job.id)} download>{text.share.download}</a>}
  </li>;
}

/**
 * ADR-0231: «Skicka till tryck» på utskriftssidan (bara ägare och administratörer). Arrangören väljer klara PDF:er för tryck,
 * mottagaren och sista dagen; länken och koden visas en gång med kopiera-knappar och «Öppna e-post». Sedan visas läget,
 * tryckarens ändringar och PDF:er, «Använd tryckarens ändringar i tävlingen», «Skapa ny länk» och «Stäng av länken».
 */
export function PrintLinkPanel({ raceId, raceName, colors, usage, norm, mapReady, readSymbols, reloadKey, activeProfile, existingProfileIds, onUseProfile }: {
  raceId: string; raceName: string; colors: readonly MapColor[]; usage: ReadonlyMap<number, ColorUsage>; mapReady: boolean; reloadKey: number;
  /** Normen som gäller, för förvalet i tryckarens kolumn «Banan» (2026-12-02). */
  norm: PressNorm;
  /** Kartans symboler med måtten i filen (Workerns `printableSymbols`), för symbolfliken och sparade profiler. */
  readSymbols: () => Promise<readonly PrintableSymbol[]>;
  activeProfile: PrintProfile; existingProfileIds: readonly string[]; onUseProfile: (profile: PrintProfile) => Promise<boolean>;
}) {
  const all = useTexts(printLinkSv, printLinkEn);
  const text = all.share;
  const [state, setState] = useState<PrintLinkState>();
  const [secrets, setSecrets] = useState<{ url: string; code: string }>();
  const [form, setForm] = useState(false);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [recipient, setRecipient] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();

  const reload = useCallback(async () => {
    try { setState(await fetchPrintLinkState(raceId)); } catch { setMessage({ tone: "error", text: text.failed }); }
  }, [raceId, text.failed]);
  useEffect(() => { void reload(); }, [reload, reloadKey]);
  // Tryckarens PDF:er medan någon skapas.
  const running = state?.link?.jobs.some(job => job.status === "QUEUED" || job.status === "RUNNING") ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void reload(), 10_000);
    return () => window.clearInterval(timer);
  }, [running, reload]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage(undefined);
    try { await action(); } catch (error) {
      console.error("Tryckarens länk sparades inte", error);
      setMessage({ tone: "error", text: error instanceof PrintLinkHttpError && error.status === 409 ? text.differ : text.failed });
    } finally { setBusy(false); }
  }
  const openForm = () => run(async () => {
    const list = (await fetchPrintJobs(raceId)).jobs.filter(job => job.status === "DONE");
    setJobs(list); setChosen(list.slice(0, 1).map(job => job.id)); setSecrets(undefined); setForm(true);
    if (state) setLastDay(suggestedPrintLinkLastDay(state.raceDate, state.today));
  });
  const create = () => run(async () => {
    const symbols = (await readSymbols()).map(symbol => ({ ...symbol, colors: symbol.colors.slice(0, 50) }));
    // Normens förval för kolumnen «Banan» i tryckarens tabell (bara när banan ligger i normens färgordning).
    const defaults = new Map([...courseSideCells(activeProfile, colors, usage, norm)].map(([id, cell]) => [id, cell.defaultSide]));
    const created = await createPrintLink(raceId, { jobIds: chosen, recipient: recipient.trim(), lastDay, colors: linkColors(colors, usage, defaults), symbols });
    const { token, code, ...next } = created;
    setState(next); setSecrets({ url: printLinkUrl(token), code }); setForm(false);
  });
  const copied = (ok: boolean) => setMessage(ok ? { tone: "ok", text: text.copied } : { tone: "error", text: text.copyFailed });
  const head = <><h3 id="print-link-title">{text.heading} <HelpLink article="skicka-till-tryck" view={["CS_PRINT_PAGE", "CS_PRINT"]} /></h3><p className={styles.muted}>{text.intro}</p></>;

  if (!state) return <section className={styles.panel} aria-labelledby="print-link-title" data-testid="print-link-panel">{head}
    {message ? <Notice tone="error">{message.text}</Notice> : <p role="status" className={styles.muted}>{text.loading}</p>}</section>;
  const link = state.link;
  const profile = link?.profile ? validatePrintProfile(link.profile) : undefined;
  const freeId = (stem: string) => {
    let id = stem;
    for (let n = 2; existingProfileIds.includes(id); n += 1) id = `${stem}-${n}`;
    return id;
  };
  const useColors = () => {
    if (!profile || !window.confirm(text.useConfirm)) return;
    void run(async () => {
      const ok = await onUseProfile({ ...profile, id: freeId("tryckaren"), name: text.profileName, basedOn: profile.basedOn ?? profile.id });
      setMessage(ok ? { tone: "ok", text: text.used } : { tone: "error", text: text.failed });
    });
  };
  /** En sparad tryckprofil på tävlingens profil och kartans färger (samma matchning som när tryckaren öppnar den). */
  const useSaved = (saved: PrintLinkState["profiles"][number]) => {
    const data: unknown = saved.data;
    if (!isSavedPrinterColors(data) || !window.confirm(text.useConfirm)) return;
    void run(async () => {
      const { changes, skipped, skippedSymbols } = matchSavedPrinterColors(data, linkColors(colors, usage), await readSymbols());
      const next = applyPrinterChanges(activeProfile, changes);
      const ok = await onUseProfile({ ...next, id: freeId("tryckprofil"), name: saved.name.slice(0, 80), basedOn: activeProfile.basedOn ?? activeProfile.id });
      setMessage(ok ? { tone: "ok", text: text.savedUsed(saved.name, skipped.length + skippedSymbols.length) } : { tone: "error", text: text.failed });
    });
  };
  const removeSaved = (saved: PrintLinkState["profiles"][number]) => {
    if (!window.confirm(text.savedDeleteConfirm(saved.name))) return;
    void run(async () => { await deleteSavedPrintProfile(raceId, saved.id); await reload(); });
  };
  return <section className={styles.panel} aria-labelledby="print-link-title" data-testid="print-link-panel">
    {head}
    {secrets && <div className={styles.created} data-testid="print-link-created">
      <label>{text.linkLabel}<input type="text" readOnly value={secrets.url} data-testid="print-link-url" onFocus={event => event.target.select()} /></label>
      <div className={styles.row}>
        <CopyButton value={secrets.url} onResult={copied}>{text.copyLink}</CopyButton>
        <a className={styles.mail} href={`mailto:?subject=${encodeURIComponent(text.mailSubject(raceName))}&body=${encodeURIComponent(text.mailBody(secrets.url))}`}>
          {text.mail}</a>
      </div>
      <label>{text.codeLabel}<input type="text" readOnly value={secrets.code} className={styles.code} data-testid="print-link-code"
        onFocus={event => event.target.select()} /></label>
      <div className={styles.row}><CopyButton value={secrets.code} onResult={copied}>{text.copyCode}</CopyButton></div>
      <p className={styles.muted}>{text.shownOnce}</p>
    </div>}
    {link && !form && <div className={styles.status} data-testid="print-link-status" data-status={link.status}>
      <p>{link.status === "EXPIRED" ? text.expired : link.status === "LOCKED" ? text.locked : text.activeUntil(link.expiresAt)}
        {link.recipient ? ` ${text.recipientIs(link.recipient)}` : ""}</p>
      <p className={styles.muted}>{link.lastOpenedAt ? text.lastOpened(link.lastOpenedAt) : text.neverOpened} {text.changes(link.changedColors, link.courseChanged)}
        {" "}{text.otherChanges(link.changedSymbols ?? 0, link.paperChanged === true, link.courseLineChanged === true)}</p>
      <p className={styles.muted}>{text.items}: {link.items.map(item => item.label).join(" · ")}</p>
      <p className={styles.muted}>{text.followsRace}</p>
      {link.jobs.length > 0 && <><h4>{text.jobsHeading}</h4>
        <ul className={styles.jobs}>{link.jobs.map(job => <JobLine key={job.id} raceId={raceId} job={job} />)}</ul></>}
      <div className={styles.row}>
        {profile && <Button onClick={useColors} disabled={busy} data-testid="print-link-use">{text.useColors}</Button>}
        {profile && <Button variant="quiet" onClick={() => downloadText("tryckarens-farger.json", JSON.stringify(profile, null, 2), "application/json")}>
          {text.downloadColors}</Button>}
      </div>
      <div className={styles.row}>
        <Button disabled={busy} onClick={() => { if (window.confirm(text.regenerateConfirm)) void openForm(); }}>{text.regenerate}</Button>
        <Button variant="danger" disabled={busy} onClick={() => {
          if (!window.confirm(text.revokeConfirm)) return;
          void run(async () => { setState(await revokePrintLink(raceId)); setSecrets(undefined); setMessage({ tone: "ok", text: text.revoked }); });
        }}>{text.revoke}</Button>
      </div>
    </div>}
    {!link && !form && <div className={styles.row}><Button onClick={() => void openForm()} disabled={busy} data-testid="print-link-open">{text.open}</Button></div>}
    {form && <form className={styles.form} aria-label={text.heading} onSubmit={event => { event.preventDefault(); if (!busy) void create(); }}>
      <fieldset>
        <legend>{text.choose}</legend>
        {jobs.length === 0 ? <p className={styles.muted}>{text.noJobs}</p> : jobs.map(job => <label key={job.id} className={styles.check}>
          <input type="checkbox" checked={chosen.includes(job.id)} data-testid="print-link-job"
            onChange={event => setChosen(current => event.target.checked ? [...current, job.id] : current.filter(id => id !== job.id))} />
          {job.label} <span className={styles.muted}>{all.pdf.created(job.createdAt)}</span></label>)}
      </fieldset>
      <label>{text.recipient}<input type="text" value={recipient} maxLength={200} onChange={event => setRecipient(event.target.value)}
        data-testid="print-link-recipient" /><span className={styles.muted}>{text.recipientHelp}</span></label>
      <label>{text.lastDay}<DateInput value={lastDay} min={state.today} required onChange={event => setLastDay(event.target.value)} /></label>
      {!mapReady && <p className={styles.muted} role="status">{text.mapLoading}</p>}
      <div className={styles.row}>
        <Button type="submit" disabled={busy || chosen.length === 0 || !lastDay || !mapReady} data-testid="print-link-create">{text.create}</Button>
        <Button variant="quiet" onClick={() => setForm(false)}>{text.cancel}</Button>
      </div>
    </form>}
    {state.profiles.length > 0 && <div className={styles.saved} data-testid="print-link-saved">
      <h4>{text.savedHeading}</h4>
      <ul className={styles.jobs}>{state.profiles.map(saved => <li key={saved.id} data-testid="print-link-saved-row">
        <span>{saved.name}</span>
        <span className={styles.muted}>{all.pdf.created(saved.updatedAt)}{saved.via ? ` · ${text.savedVia(saved.via)}` : ""}</span>
        <Button disabled={busy || !mapReady} onClick={() => useSaved(saved)}>{text.savedUse}</Button>
        <Button variant="danger" disabled={busy} onClick={() => removeSaved(saved)}>{text.savedDelete}</Button>
      </li>)}</ul>
    </div>}
    {message && <Notice tone={message.tone === "ok" ? "ok" : "error"} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </section>;
}
