"use client";

import { useEffect, useState } from "react";
import type { PaperAdjust } from "@o-tid/course-setting";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { parsePaper, percentText } from "../../lib/print-link-colors";
import { useLanguage, useTexts } from "../language-provider";
import { Button } from "../ui";
import styles from "./print-link-page.module.css";

const CHANNELS = ["c", "m", "y", "k"] as const;

/** Ett fält för papperet: procentenheter −30…30 (komma eller punkt, minus), pil upp och ner ±1. */
function PaperField({ value, label, channel, onChange }: { value: number; label: string; channel: string; onChange: (value: number) => void }) {
  const language = useLanguage();
  const text = useTexts(printLinkSv.paper, printLinkEn.paper);
  const shownOf = (number: number) => `${number > 0 ? "+" : ""}${percentText(number, language)}`;
  const [shown, setShown] = useState(shownOf(value));
  useEffect(() => { if (parsePaper(shown) !== value) setShown(shownOf(value)); }, [value]);
  const invalid = parsePaper(shown) === undefined;
  const change = (next: string) => { setShown(next); const parsed = parsePaper(next); if (parsed !== undefined) onChange(parsed); };
  return <label className={styles.paperField}><span>{channel}</span>
    <input className={styles.percent} type="text" inputMode="decimal" value={shown} aria-label={label} aria-invalid={invalid || undefined}
      title={invalid ? text.invalid : undefined} onChange={event => change(event.target.value)} data-testid={`print-link-paper-${channel.toLowerCase()}`}
      onKeyDown={event => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const next = Math.max(-30, Math.min(30, Math.round(((parsePaper(shown) ?? value) + (event.key === "ArrowUp" ? 1 : -1)) * 10) / 10));
        change(shownOf(next));
      }} onBlur={() => { if (!invalid) setShown(shownOf(value)); }} />
    <span className={styles.muted}>%</span></label>;
}

/**
 * Tryckläget steg 2b: rutan «Papper» i färgfliken. Procentenheter per kanal som läggs på alla färger och banan när de trycks;
 * färgtabellens Efter-rutor visar resultatet, fälten i tabellen behåller sina värden.
 */
export function PrinterPaper({ paper, changed, onChange }: { paper: PaperAdjust; changed: boolean; onChange: (paper: PaperAdjust | null) => void }) {
  const text = useTexts(printLinkSv.paper, printLinkEn.paper);
  return <section className={styles.paperBox} aria-labelledby="print-link-paper" data-changed={changed || undefined} data-testid="print-link-paper">
    <h2 id="print-link-paper">{text.heading}</h2>
    <p className={styles.muted}>{text.help}</p>
    <div className={styles.paperFields}>
      {CHANNELS.map(channel => <PaperField key={channel} channel={channel.toUpperCase()} value={paper[channel]} label={text.field(channel.toUpperCase())}
        onChange={value => onChange({ ...paper, [channel]: value })} />)}
      {changed && <Button variant="quiet" onClick={() => onChange(null)}>{text.reset}</Button>}
    </div>
    {changed && <p className={styles.muted}>{text.note}</p>}
  </section>;
}
