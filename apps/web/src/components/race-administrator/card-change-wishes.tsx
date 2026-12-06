"use client";

import { useCallback, useEffect, useState } from "react";
import { cardChangeWishDoneResponseSchema, cardChangeWishesResponseSchema, raceSettingsResponseSchema, type CardChangeWish,
  type CardChangeWishDoneRequest, type CardChangeWishesResponse, type RaceSettingsRequest } from "@o-tid/contracts";
import { zonedDate } from "@o-tid/domain";
import { cardChangeWishesSv } from "../../i18n/card-change-wishes-sv";
import { cardChangeWishesEn } from "../../i18n/card-change-wishes-en";
import { useLanguage, useTexts } from "../language-provider";
import { readAccountCsrfCookie } from "../../lib/organizer-account-cookies";
import { humanDateTime } from "../../lib/human-date";
import { sectionForPanel } from "../../lib/race-sections";
import styles from "../race-administrator-workspace.module.css";
import { Button, Notice } from "../ui";
import type { Workspace } from "./workspace-state";

/**
 * Ägaren 2026-12-06: «anmäl pinnbyte» på tävlingssidan «så får sekretariatet en lista med önskningar som man sen går igenom
 * manuellt och bockar av». Inställningen, listan «Önskade brickbyten» under Anmälda och en rad på Avläsning. Bara administratören
 * (brickbytet är administratörens; servern kontrollerar det också). Listan läses med ett eget anrop, så att arbetsytans övriga
 * hämtningar inte avbryts.
 */
const base = (raceId: string) => `/api/admin/races/${encodeURIComponent(raceId)}/administrator`;

/** Inställningar → «Löpare kan anmäla brickbyte på tävlingssidan». Sparas direkt med tävlingens inställningar. */
export function CardChangeWishSetting({ ws }: { ws: Workspace }) {
  const text = useTexts(cardChangeWishesSv, cardChangeWishesEn).setting;
  const { data, raceId, saving, workflowLocked, functionary, writingRef, pending, requireSession, begin, request, csrf, json, load,
    current, finish } = ws;
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  if (!data || functionary) return null;
  async function save(enabled: boolean) {
    if (writingRef.current || pending.current || !requireSession() || !data) return;
    const attempt: RaceSettingsRequest = { formatVersion: 1, requestId: crypto.randomUUID(), eventName: data.eventName, raceName: data.raceName,
      raceDate: data.raceDate, raceType: data.raceType, cardChangeWishes: enabled };
    setMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/settings", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `race-settings:${attempt.requestId}` }, body: JSON.stringify(attempt) });
      if (!response.ok) throw new Error("Card change wish setting not saved");
      const receipt = raceSettingsResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId || receipt.requestId !== attempt.requestId) throw new Error("Settings receipt mismatch");
      setMessage({ tone: "ok", text: enabled ? text.on : text.off });
      await load(op);
    } catch { if (current(op)) setMessage({ tone: "error", text: text.failed }); }
    finally { finish(op); }
  }
  const id = `card-change-wishes-${raceId}-help`;
  return <div className={styles.fieldWithHelpBlock}>
    <label className={styles.check}><input type="checkbox" checked={data.cardChangeWishes === true} disabled={saving || workflowLocked}
      aria-describedby={id} onChange={event => void save(event.target.checked)} />{text.label}</label>
    <p className={styles.workflowHelp} id={id}>{text.help}</p>
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </div>;
}

/** Listan för administratören; läses när valet är på, och om när arbetsytans data läses om. */
function useCardChangeWishes(ws: Workspace) {
  const { data, functionary, raceId } = ws;
  // Valet av (förvalet): inget anrop alls, så att arbetsytan är som förut. Önskningarna sparas och syns igen när valet slås på.
  const active = !!data && !functionary && data.cardChangeWishes === true;
  const [list, setList] = useState<CardChangeWishesResponse>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`${base(raceId)}/card-change-wishes`, { credentials: "same-origin", cache: "no-store", ...(signal ? { signal } : {}) });
      if (!response.ok) throw new Error("Card change wishes unavailable");
      const value = cardChangeWishesResponseSchema.parse(await response.json());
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

/** Anmälda: «Önskade brickbyten (N nya)». Nya överst, klara nedtonade sist (servern sorterar). */
export function CardChangeWishesPanel({ ws }: { ws: Workspace }) {
  const text = useTexts(cardChangeWishesSv, cardChangeWishesEn).list;
  const language = useLanguage();
  const { list, failed, reload } = useCardChangeWishes(ws);
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  if (failed && !list) return <Notice tone="error" role="alert">{text.loadFailed}</Notice>;
  if (!list || list.wishes.length === 0) return null;
  const today = zonedDate(new Date(), list.timeZone);
  const fresh = list.wishes.filter(wish => !wish.done).length;
  async function mark(wish: CardChangeWish, done: boolean) {
    const token = readAccountCsrfCookie(document.cookie, new URL(window.location.href));
    if (!token || !list) { setMessage(text.failed); return; }
    const body: CardChangeWishDoneRequest = { formatVersion: 1, wishId: wish.id, done };
    setBusy(wish.id); setMessage(undefined);
    try {
      const response = await fetch(`${base(ws.raceId)}/card-change-wishes`, { method: "PUT", credentials: "same-origin", cache: "no-store",
        headers: { "content-type": "application/json", "x-otid-csrf": token }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error("Wish not saved");
      const receipt = cardChangeWishDoneResponseSchema.parse(await response.json());
      if (receipt.wishId !== wish.id) throw new Error("Receipt mismatch");
      await reload();
    } catch { setMessage(text.failed); }
    finally { setBusy(undefined); }
  }
  function open(wish: CardChangeWish, entryId: string) {
    // Deltagarkortet med «Byt bricka» och den önskade brickan ifylld; bytet görs med den vanliga funktionen.
    ws.select(entryId, false, false, "CARD");
    ws.setNewCard(wish.newCardNumber);
  }
  return <section className={styles.review} aria-labelledby={`card-change-wishes-${ws.raceId}`} data-testid="card-change-wishes">
    <h3 id={`card-change-wishes-${ws.raceId}`}>{text.title(fresh)}</h3>
    <p className={styles.workflowHelp}>{text.help}</p>
    {message && <Notice tone="error" role="alert">{message}</Notice>}
    <ul className={styles.changeList}>{list.wishes.map(wish => <li key={wish.id} data-testid="card-change-wish-row"
      data-done={wish.done ? "" : undefined} className={wish.done ? styles.muted : undefined}>
      <p><strong>{wish.name}</strong>{[wish.club, wish.className].filter(Boolean).map(part => ` · ${part}`).join("")}
        {" · "}<strong>{text.card(wish.currentCardNumber, wish.newCardNumber)}</strong></p>
      <p className={styles.muted}>{humanDateTime(wish.createdAt, language, list.timeZone, today)}
        {wish.done ? ` · ${text.doneBy(humanDateTime(wish.done.at, language, list.timeZone, today), wish.done.byName)}` : ""}</p>
      {wish.message && <p>{wish.message}</p>}
      <div className={styles.actions}>
        {!wish.done && wish.matches.map(match => <Button key={match.entryId} variant="secondary" disabled={!!busy}
          onClick={() => open(wish, match.entryId)}>
          {text.open(match.name)}{match.className ? ` · ${match.className}` : ""}{match.cardNumber ? ` · ${match.cardNumber}` : ""}
          {` (${match.by === "CARD" ? text.byCard : text.byName})`}</Button>)}
        {!wish.done && wish.matches.length === 0 && <span className={styles.muted}>{text.noMatch}</span>}
        <Button variant={wish.done ? "quiet" : undefined} disabled={busy === wish.id}
          onClick={() => void mark(wish, !wish.done)}>{wish.done ? text.undo : text.done}</Button>
      </div>
    </li>)}</ul>
    <div><Button variant="quiet" disabled={!!busy} onClick={() => void reload()}>{text.refresh}</Button></div>
  </section>;
}

/** Avläsning (tävlingsdagen): en rad med länk till Anmälda när det finns nya önskningar. */
export function CardChangeWishesNotice({ ws }: { ws: Workspace }) {
  const text = useTexts(cardChangeWishesSv, cardChangeWishesEn).list;
  const { list } = useCardChangeWishes(ws);
  const entries = sectionForPanel(ws.profile, "ENTRIES");
  const fresh = list?.wishes.filter(wish => !wish.done).length ?? 0;
  if (fresh === 0) return null;
  return <Notice tone="attention" data-testid="card-change-wishes-notice">{text.notice(fresh)}{" "}
    {entries && <Button variant="quiet" onClick={() => ws.navigateStep(entries.id)}>{text.show}</Button>}</Notice>;
}
