"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { PrintLinkJob, PrintLinkSavedProfile, PrintLinkView } from "@o-tid/contracts";
import { applyPrinterChanges, numberOutlineOf, validatePrintProfile, withPaper, type Cmyk100, type PrinterChanges } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import {
  createPrinterPdf, downloadPrinterPdf, fetchPrintLinkJobs, fetchPrintLinkView, openSavedProfile, PrintLinkHttpError, savePrinterChanges,
  saveSavedProfile, type PrintLinkKey
} from "../../lib/print-link-api";
import {
  paperOf, previewAdjust, printerRows, printerSide, sameCmyk, withColorChange, withCourseChange, withCourseLineChange, withNumberOutlineChange, withPaperChange,
  withSideChange
} from "../../lib/print-link-colors";
import { paperScale } from "../../lib/print-link-symbols";
import { LanguageSwitch } from "../language-switch";
import { useLanguage, useTexts } from "../language-provider";
import { Button, Notice, Tabs, WorkHead } from "../ui";
import { PrinterCourse } from "./print-link-course";
import { PrinterPaper } from "./print-link-paper";
import { PrinterPdfs, type PdfSides } from "./print-link-pdfs";
import { PrinterPreview } from "./print-link-preview";
import { PrinterProfiles } from "./print-link-profiles";
import { PrinterSymbols } from "./print-link-symbols";
import { PrinterColorTable } from "./print-link-table";
import styles from "./print-link-page.module.css";

const CODE_KEY = "otid-print-link";
/** Stegen i tryckarens vy: färgerna och symbolernas mått. */
type Step = "colors" | "symbols";

function storedCode(token: string): string {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(CODE_KEY) ?? "null") as { token?: string; code?: string } | null;
    return saved?.token === token && saved.code ? saved.code : "";
  } catch { return ""; }
}
function storeCode(token: string, code: string | null) {
  try {
    if (code) window.sessionStorage.setItem(CODE_KEY, JSON.stringify({ token, code })); else window.sessionStorage.removeItem(CODE_KEY);
  } catch { /* bara en bekvämlighet: koden skrivs igen */ }
}

type Phase = "start" | "nokey" | "code" | "loading" | "ready" | "invalid" | "rate" | "failed";
type Save = "idle" | "saving" | "saved" | "failed";

/**
 * ADR-0231: tryckarens sida `/tryck#<nyckel>`. Koden skrivs första gången (sparas i fliken), sedan visas tävlingens namn, vad
 * som går att ändra, stegen (1 Färger), färgtabellen som i OCAD, förhandsvisningen och PDF:erna. Ändringarna sparas
 * automatiskt (~0,8 s) med «Sparat»; «Skapa PDF» sparar först, så att PDF:en får färgerna i tabellen.
 */
export function PrintLinkPage() {
  const all = useTexts(printLinkSv, printLinkEn);
  const text = all.page;
  const language = useLanguage();
  const [phase, setPhase] = useState<Phase>("start");
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [codeWrong, setCodeWrong] = useState(false);
  const [key, setKey] = useState<PrintLinkKey>();
  const [view, setView] = useState<PrintLinkView>();
  const [changes, setChanges] = useState<PrinterChanges>({ course: null, colors: [], symbols: [] });
  const [save, setSave] = useState<Save>("idle");
  const [jobs, setJobs] = useState<PrintLinkJob[]>([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMessage, setPdfMessage] = useState<string>();
  const [step, setStep] = useState<Step>("colors");
  const [profiles, setProfiles] = useState<PrintLinkSavedProfile[]>([]);
  const [opened, setOpened] = useState<PrintLinkSavedProfile>();
  const [profileMessage, setProfileMessage] = useState<{ tone: "ok" | "error" | "attention"; text: string }>();
  const pending = useRef<PrinterChanges | undefined>(undefined);
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));

  const failedWith = useCallback((error: unknown, wanted: PrintLinkKey) => {
    const status = error instanceof PrintLinkHttpError ? error.status : 0;
    if (status === 401) { storeCode(wanted.token, null); setKey(undefined); setCodeWrong(true); setPhase("code"); }
    else if (status === 404 && (error as PrintLinkHttpError).code === "LINK_INVALID") { storeCode(wanted.token, null); setPhase("invalid"); }
    else if (status === 429) setPhase("rate");
    else return false;
    return true;
  }, []);

  const open = useCallback(async (wanted: PrintLinkKey) => {
    setPhase("loading");
    try {
      const loaded = await fetchPrintLinkView(wanted);
      storeCode(wanted.token, wanted.code);
      setKey(wanted); setView(loaded); setChanges(loaded.changes); setJobs(loaded.jobs); setProfiles(loaded.profiles); setCodeWrong(false); setPhase("ready");
    } catch (error) { if (!failedWith(error, wanted)) setPhase("failed"); }
  }, [failedWith]);

  useEffect(() => {
    const value = window.location.hash.replace(/^#/, "");
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) { setPhase("nokey"); return; }
    setToken(value);
    const saved = storedCode(value);
    if (saved) void open({ token: value, code: saved }); else setPhase("code");
  }, [open]);

  // Sparar automatiskt ~0,8 s efter den senaste ändringen; en ny ändring under tiden sparas efteråt.
  const flush = useCallback((): Promise<boolean> => {
    if (!key || !pending.current) return saving.current;
    const next = pending.current;
    pending.current = undefined;
    setSave("saving");
    saving.current = saving.current.then(() => savePrinterChanges(key, next).then(() => true, error => {
      console.error("Tryckarens färger sparades inte", error);
      if (!failedWith(error, key)) pending.current = pending.current ?? next;
      return false;
    })).then(ok => { setSave(pending.current ? "saving" : ok ? "saved" : "failed"); return ok; });
    return saving.current;
  }, [key, failedWith]);
  useEffect(() => {
    if (!pending.current) return;
    const timer = window.setTimeout(() => void flush(), 800);
    return () => window.clearTimeout(timer);
  }, [changes, flush]);
  const change = (next: PrinterChanges) => { pending.current = next; setChanges(next); setSave("saving"); };

  // PDF:erna medan någon skapas.
  const running = jobs.some(job => job.status === "QUEUED" || job.status === "RUNNING");
  useEffect(() => {
    if (!running || !key) return;
    const timer = window.setInterval(() => { fetchPrintLinkJobs(key).then(setJobs, error => { failedWith(error, key); }); }, 5_000);
    return () => window.clearInterval(timer);
  }, [running, key, failedWith]);

  const base = useMemo(() => view ? validatePrintProfile(view.baseProfile) : undefined, [view]);
  const rows = useMemo(() => base && view ? printerRows(base, view.colors, changes) : [], [base, view, changes]);
  const before = useMemo(() => base && view ? previewAdjust(base, view.colors, null) : {}, [base, view]);
  const after = useMemo(() => base && view ? previewAdjust(base, view.colors, changes) : {}, [base, view, changes]);
  const drawnSymbols = useMemo(() => base ? applyPrinterChanges(base, changes).symbols ?? [] : [], [base, changes]);
  const baseSymbols = useMemo(() => base?.symbols ?? [], [base]);

  const submitCode = (event: FormEvent) => {
    event.preventDefault();
    if (/^\d{6}$/.test(code.trim())) void open({ token, code: code.trim() }); else setCodeWrong(true);
  };
  async function createPdf(item: string, sides: PdfSides) {
    if (!key) return;
    setPdfBusy(true); setPdfMessage(undefined);
    try {
      if (!await flush()) { setPdfMessage(all.table.saveFailed); return; }
      const job = await createPrinterPdf(key, item, sides === "ALL" ? undefined : sides);
      setJobs(current => [job, ...current.filter(row => row.id !== job.id)]);
    } catch (error) {
      if (!failedWith(error, key)) setPdfMessage(error instanceof PrintLinkHttpError && error.code === "BUSY" ? all.pdf.busy
        : error instanceof PrintLinkHttpError && error.code === "VARIANT_DIFFERS" ? all.pdf.variantDiffers : all.pdf.failed);
    } finally { setPdfBusy(false); }
  }
  /** «Öppna profil…»: en väntande ändring sparas inte (profilen ersätter den); servern lägger profilen på kartans färger. */
  async function openProfile(profile: PrintLinkSavedProfile) {
    if (!key) return;
    pending.current = undefined;
    await saving.current;
    setProfileMessage(undefined);
    try {
      const result = await openSavedProfile(key, profile.id);
      setChanges(result.changes); setOpened(profile); setSave("saved");
      const missing = [result.skipped.length > 0 ? all.profiles.skipped(result.skipped.length, result.skipped.join(", ")) : "",
        result.skippedSymbols.length > 0 ? all.profiles.skippedSymbols(result.skippedSymbols.length, result.skippedSymbols.join(", ")) : ""].filter(Boolean);
      setProfileMessage(missing.length > 0 ? { tone: "attention", text: `${all.profiles.opened(profile.name)} ${missing.join(" ")}` }
        : { tone: "ok", text: all.profiles.opened(profile.name) });
    } catch (error) { if (!failedWith(error, key)) setProfileMessage({ tone: "error", text: all.profiles.failed }); }
  }
  /** «Spara» och «Spara som…»: tabellens färger sparas först, sedan profilen (servern läser färgerna ur länken). */
  async function saveProfile(name: string, overwrite: string | null) {
    if (!key) return;
    setProfileMessage(undefined);
    try {
      if (!await flush()) { setProfileMessage({ tone: "error", text: all.table.saveFailed }); return; }
      const result = await saveSavedProfile(key, name, overwrite);
      setProfiles(result.profiles); setOpened(result.saved);
      setProfileMessage({ tone: "ok", text: all.profiles.saved(result.saved.name) });
    } catch (error) {
      if (!failedWith(error, key)) setProfileMessage({ tone: "error",
        text: error instanceof PrintLinkHttpError && error.code === "NAME_TAKEN" ? all.profiles.nameTaken : all.profiles.failed });
    }
  }
  async function download(job: string) {
    if (!key) return;
    try { await downloadPrinterPdf(key, job); } catch (error) { if (!failedWith(error, key)) setPdfMessage(all.pdf.failed); }
  }

  const head = <WorkHead backHref="/" backName={text.back} backLabel={text.backLabel} title={text.title}>
    {phase === "ready" && save !== "idle" && <span className={styles.saveState} data-state={save} role="status" data-testid="print-link-save">
      {save === "saving" ? all.table.saving : save === "saved" ? all.table.saved : all.table.saveFailed}</span>}
    {save === "failed" && <Button onClick={() => { pending.current = pending.current ?? changes; void flush(); }}>{all.table.retry}</Button>}
    <LanguageSwitch language={language} />
  </WorkHead>;

  if (phase !== "ready" || !view || !base || !key) {
    const message = phase === "nokey" ? text.noKey : phase === "invalid" ? text.invalid : phase === "rate" ? text.rateLimited : phase === "failed" ? text.failed : undefined;
    return <main className={`work-page ${styles.page}`} data-work-page>{head}
      <div className={styles.gate}>
        {phase === "code" && <form className={styles.codeForm} onSubmit={submitCode} data-testid="print-link-code-form">
          <h1>{text.codeHeading}</h1>
          <p className={styles.muted}>{text.codeHelp}</p>
          <label>{text.codeLabel}<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" value={code}
            onChange={event => { setCode(event.target.value.replace(/\D/g, "")); setCodeWrong(false); }} autoFocus aria-invalid={codeWrong || undefined}
            data-testid="print-link-code-input" /></label>
          {codeWrong && <Notice tone="error">{text.codeWrong}</Notice>}
          <div><Button variant="primary" type="submit" disabled={code.length !== 6}>{text.openButton}</Button></div>
        </form>}
        {(phase === "loading" || phase === "start") && <p role="status" className={styles.muted}>{text.loading}</p>}
        {message && <section className={styles.codeForm}><h1>{text.title}</h1><Notice tone="error">{message}</Notice>
          {phase === "failed" && <div><Button onClick={() => void open({ token, code: storedCode(token) || code })}>{text.retry}</Button></div>}</section>}
      </div>
    </main>;
  }

  const courseChanged = changes.course !== null && !sameCmyk(changes.course, base.course.cmyk);
  const steps = [{ id: "colors" as const, label: text.stepColors }, { id: "symbols" as const, label: text.stepSymbols }];
  const colorById = new Map(view.colors.map(color => [color.ocadId, color]));
  const colorOf = (id: number): Cmyk100 | undefined => rows.find(row => row.ocadId === id)?.after;
  const paper = paperOf(base, changes);
  const courseCmyk = changes.course ?? base.course.cmyk;
  // Banans linjebredd på papperet: utskrifternas mått (samma i alla, annars procent).
  const lineMms = new Set(view.items.map(item => item.courseLineMm ?? null));
  const baseLineMm = lineMms.size === 1 ? [...lineMms][0] ?? null : null;
  return <main className={`work-page ${styles.page}`} data-work-page data-testid="print-link-page">
    {head}
    <div className={styles.body}>
      <header className={styles.intro}>
        <h1>{view.raceName}</h1>
        <p>{text.intro}</p>
        <p className={styles.muted}>{text.validUntil(view.expiresAt)}</p>
      </header>
      <PrinterProfiles profiles={profiles} opened={opened} message={profileMessage} onOpen={profile => void openProfile(profile)}
        onSave={(name, overwrite) => void saveProfile(name, overwrite)} />
      <Tabs tabs={steps} active={step} onChange={setStep} label={text.steps} idPrefix="print-link-" />
      <div className={styles.work}>
        <div className={styles.main} role="tabpanel" id={`print-link-panel-${step}`} aria-labelledby={`print-link-tab-${step}`}>
        {step === "colors" ? <>
          <PrinterPaper paper={paper ?? { c: 0, m: 0, y: 0, k: 0 }} changed={changes.paper != null}
            onChange={next => change(withPaperChange(changes, base, next))} />
          <p className={styles.muted} data-testid="print-link-live-base">{text.liveBase}</p>
          <PrinterColorTable course={{ before: base.course.cmyk, beforeShown: withPaper(base.course.cmyk, base.paper), cmyk: courseCmyk,
            after: withPaper(courseCmyk, paper), changed: courseChanged }} rows={rows}
            onCourse={cmyk => change(withCourseChange(changes, base.course.cmyk, cmyk))}
            onColor={(row, cmyk: Cmyk100 | null, lighten?: number) => change(withColorChange(changes, row.before, row.ocadId, cmyk, lighten ?? 0))}
            onResetAll={() => change({ ...changes, course: null, colors: [] })}
            sides={base.courseLayer === "REFERENCE" ? {
              of: row => { const color = colorById.get(row.ocadId); return color ? printerSide(base, changes, color) : { value: undefined, defaultSide: undefined }; },
              onChange: (row, side) => { const color = colorById.get(row.ocadId); if (color) change(withSideChange(changes, base, color, side)); }
            } : undefined} />
        </> : <>
          <PrinterCourse baseMm={baseLineMm} mixed={lineMms.size > 1} scale={changes.courseLineScale ?? base.courseLineScale ?? 1}
            changed={changes.courseLineScale != null} color={withPaper(courseCmyk, paper)}
            onChange={value => change(withCourseLineChange(changes, base.courseLineScale, value))}
            outline={{ value: numberOutlineOf({ numberOutlineMm: changes.numberOutlineMm ?? base.numberOutlineMm }), changed: changes.numberOutlineMm != null,
              onChange: value => change(withNumberOutlineChange(changes, base.numberOutlineMm, value)) }} />
          <PrinterSymbols symbols={view.symbols} changes={changes} colorOf={colorOf} onChange={change}
            scale={paperScale(view.mapScale, view.items.map(item => item.printScale))} />
        </>}
        </div>
        <div className={styles.side}>
          <PrinterPreview linkKey={key} hasMap={view.map !== null} before={before} after={after} beforeSymbols={baseSymbols} symbols={drawnSymbols} />
          <PrinterPdfs items={view.items} jobs={jobs} busy={pdfBusy} message={pdfMessage} onCreate={(item, sides) => void createPdf(item, sides)}
            onDownload={job => void download(job)} />
        </div>
      </div>
    </div>
  </main>;
}
