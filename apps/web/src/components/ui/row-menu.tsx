"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import styles from "./row-menu.module.css";

export type RowMenuItem = { label: string; onSelect: () => void; danger?: boolean | undefined; disabled?: boolean | undefined;
  /** Testernas och skärmläsarens namn när etiketten inte räcker ensam (t.ex. «Redigera Kort»). */
  ariaLabel?: string | undefined };

/**
 * Översynen 2026-11-29 (B6, skiss C07): «⋯» i en rad i telefonen med radens handlingar i en meny, i stället för flera textlänkar.
 * Menyknapp enligt WAI-ARIA: Enter/mellanslag/pil ned öppnar och flyttar fokus till första valet, pilarna, Home och End flyttar,
 * Esc stänger och lämnar fokus på knappen, Tab och klick utanför stänger. «Ta bort» (`danger`) står sist, avskilt och rött.
 */
export function RowMenu({ label, items, testId }: { label: string; items: readonly RowMenuItem[]; testId?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const enabled = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
  useEffect(() => {
    if (!open) return;
    enabled()[0]?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const close = () => { setOpen(false); button.current?.focus(); };
  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const all = enabled(), at = all.indexOf(document.activeElement as HTMLButtonElement);
    const move = (index: number) => { event.preventDefault(); all[(index + all.length) % all.length]?.focus(); };
    if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(all.length - 1);
    else if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "Tab") setOpen(false);
  };
  const shown = items.filter(item => !item.danger).concat(items.filter(item => item.danger));
  if (shown.length === 0) return null;
  return <div className={styles.root} ref={root} data-testid={testId}>
    <button ref={button} type="button" className={styles.button} aria-label={label} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}
      onKeyDown={event => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); setOpen(true); } }}>
      <span aria-hidden="true">⋯</span></button>
    {open && <ul ref={list} id={id} role="menu" aria-label={label} className={styles.menu} onKeyDown={onListKey}>
      {shown.map(item => <li key={item.label} role="none" data-danger={item.danger || undefined}>
        <button type="button" role="menuitem" tabIndex={-1} disabled={item.disabled} aria-label={item.ariaLabel}
          onClick={() => { setOpen(false); item.onSelect(); }}>{item.label}</button></li>)}
    </ul>}
  </div>;
}
