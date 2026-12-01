"use client";

import { useEffect, useState } from "react";
import { NUMBER_OUTLINE_LIMITS } from "@o-tid/course-setting";
import styles from "./course-setting-print-page.module.css";

const round2 = (value: number) => Math.round(value * 100) / 100;
/** Kantens bredd inom gränserna med högst två decimaler. */
export const clampNumberOutline = (value: number) => round2(Math.max(NUMBER_OUTLINE_LIMITS.min, Math.min(NUMBER_OUTLINE_LIMITS.max, value)));

/**
 * «Vit kant runt kontrollnumren» (ägaren 2026-12-01; utskriftsprofilens `numberOutlineMm`): en kryssruta och kantens bredd i mm på
 * papperet. Kryssas den i blir bredden 0,2 mm; `onChange(0)` = ingen kant. Bredden sparas när fältet lämnas (eller Enter).
 */
export function NumberOutlineField({ value, disabled, label, widthLabel, onChange, testId = "print-colors-number-outline" }: {
  value: number; disabled: boolean; label: string; widthLabel: string; onChange: (value: number) => void; testId?: string;
}) {
  const on = value > 0;
  const [draft, setDraft] = useState(String(on ? value : NUMBER_OUTLINE_LIMITS.initial));
  useEffect(() => { if (value > 0) setDraft(String(value)); }, [value]);
  const commit = () => {
    const next = Number(draft.replace(",", "."));
    if (Number.isFinite(next) && next > 0) {
      const fitted = clampNumberOutline(next);
      setDraft(String(fitted));
      if (fitted !== value) onChange(fitted);
    } else setDraft(String(value));
  };
  return <span className={styles.row}>
    <label className={styles.check}><input type="checkbox" checked={on} disabled={disabled} data-testid={testId}
      onChange={event => onChange(event.target.checked ? NUMBER_OUTLINE_LIMITS.initial : 0)} />{label}</label>
    {on && <label className={styles.field}>{widthLabel}
      <input type="number" inputMode="decimal" className={styles.small} value={draft} min={NUMBER_OUTLINE_LIMITS.min} max={NUMBER_OUTLINE_LIMITS.max} step={0.05}
        disabled={disabled} data-testid={`${testId}-mm`} onChange={event => setDraft(event.target.value)} onBlur={commit}
        onKeyDown={event => { if (event.key === "Enter") commit(); }} /></label>}
  </span>;
}
