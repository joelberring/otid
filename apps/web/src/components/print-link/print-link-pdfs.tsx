"use client";

import type { PrintLinkItem, PrintLinkJob } from "@o-tid/contracts";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { useTexts } from "../language-provider";
import { Button, Notice } from "../ui";
import styles from "./print-link-page.module.css";

const PREFIX = /^Tryckaren: /;

/**
 * ADR-0231: utskrifterna som tryckaren kan skapa PDF av, «Skapa PDF» per utskrift, och hans PDF:er med läget (i kö, skapas, klar,
 * fel i klartext) och «Ladda ner». En PDF åt gången.
 */
export function PrinterPdfs({ items, jobs, busy, message, onCreate, onDownload }: {
  items: readonly PrintLinkItem[]; jobs: readonly PrintLinkJob[]; busy: boolean; message: string | undefined;
  onCreate: (item: string) => void; onDownload: (job: string) => void;
}) {
  const text = useTexts(printLinkSv, printLinkEn);
  const running = jobs.some(job => job.status === "QUEUED" || job.status === "RUNNING");
  return <section className={styles.pdfs} aria-labelledby="print-link-pdfs" data-testid="print-link-pdfs">
    <h2 id="print-link-pdfs">{text.pdf.heading}</h2>
    <p className={styles.muted}>{text.pdf.help}</p>
    <ul className={styles.items}>
      {items.map((item, index) => <li key={item.id}>
        <span className={styles.itemName}>{item.label}</span>
        <Button variant={index === 0 ? "primary" : undefined} disabled={busy || running} onClick={() => onCreate(item.id)}
          data-testid="print-link-create-pdf">{text.pdf.create}</Button>
      </li>)}
    </ul>
    {running && <p className={styles.muted} role="status">{text.pdf.busy}</p>}
    {message && <Notice tone="error">{message}</Notice>}
    {jobs.length > 0 && <ul className={styles.jobs} data-testid="print-link-jobs">
      {jobs.map(job => <li key={job.id} data-status={job.status} data-testid="print-link-job">
        <span className={styles.itemName}>{job.label.replace(PREFIX, "")}</span>
        <span className={styles.muted}>{text.pdf.created(job.createdAt)}</span>
        <span className={styles.jobStatus} data-status={job.status}>{text.status[job.status]}
          {job.status === "DONE" && job.pages !== null && job.byteLength !== null ? ` · ${text.pdf.pages(job.pages, job.byteLength)}` : ""}</span>
        {job.status === "FAILED" && job.error && <span className={styles.jobError}>{job.error}</span>}
        {job.status === "DONE" && <Button onClick={() => onDownload(job.id)} data-testid="print-link-download">{text.pdf.download}</Button>}
      </li>)}
    </ul>}
  </section>;
}
