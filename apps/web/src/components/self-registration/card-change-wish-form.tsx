"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import {
  CARD_CHANGE_WISH_CLUB_MAX, CARD_CHANGE_WISH_MESSAGE_MAX, CARD_CHANGE_WISH_NAME_MAX, SELF_REGISTRATION_CARD_MAX,
  cardChangeWishErrorResponseSchema, cardChangeWishResponseSchema, type CardChangeWishField, type CardChangeWishInfo
} from "@o-tid/contracts";
import { Button, Field, Notice, focusFirstError } from "../ui";
import type { FieldErrors } from "../../lib/form-validation";
import { cardChangeWishesSv } from "../../i18n/card-change-wishes-sv";
import { cardChangeWishesEn } from "../../i18n/card-change-wishes-en";
import { useTexts } from "../language-provider";
import styles from "./self-registration.module.css";

/**
 * Ägaren 2026-12-06: «Anmäl brickbyte» på tävlingssidan, utan inloggning. Visas bara när servern säger att det är öppet (valet
 * på, publicerad, till och med tävlingsdagen); servern kontrollerar samma sak när önskan skickas. Inget ändras på löparen:
 * sekretariatet ser önskan i arbetsytan. Hopfälld från början, så att tävlingssidan inte växer. Ett dolt fält är en fälla för robotar.
 */
type Form = Record<CardChangeWishField | "website", string>;
const empty: Form = { name: "", club: "", classId: "", currentCardNumber: "", newCardNumber: "", message: "", website: "" };
const card = (value: string) => value.replace(/\s/g, "");
const validCard = (value: string) => /^[1-9][0-9]{0,6}$/.test(value) && Number(value) <= SELF_REGISTRATION_CARD_MAX;

export function validateCardChangeWish(form: Form, errors: Record<CardChangeWishField, string>): FieldErrors<CardChangeWishField> {
  const current = card(form.currentCardNumber), next = card(form.newCardNumber);
  return {
    name: form.name.trim().length >= 1 && form.name.trim().length <= CARD_CHANGE_WISH_NAME_MAX && /\p{L}/u.test(form.name) ? undefined : errors.name,
    club: form.club.trim().length === 0 || (form.club.trim().length <= CARD_CHANGE_WISH_CLUB_MAX && /\p{L}/u.test(form.club)) ? undefined : errors.club,
    currentCardNumber: current === "" || validCard(current) ? undefined : errors.currentCardNumber,
    newCardNumber: validCard(next) && next !== current ? undefined : errors.newCardNumber,
    message: form.message.trim().length <= CARD_CHANGE_WISH_MESSAGE_MAX ? undefined : errors.message
  };
}

export function CardChangeWishForm({ raceId, info }: { raceId: string; info: CardChangeWishInfo }) {
  const text = useTexts(cardChangeWishesSv, cardChangeWishesEn).form;
  const [form, setForm] = useState<Form>(empty);
  const [errors, setErrors] = useState<FieldErrors<CardChangeWishField>>({});
  const [message, setMessage] = useState<string>();
  const [receipt, setReceipt] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  if (!info.open) return null;
  const change = (field: keyof Form) => (event: { target: { value: string } }) => {
    setForm(current => ({ ...current, [field]: event.target.value }));
    setMessage(undefined);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const found = validateCardChangeWish(form, text.errors);
    setErrors(found);
    if (Object.values(found).some(Boolean)) { focusFirstError(formRef.current); return; }
    setSaving(true); setMessage(undefined);
    try {
      const response = await fetch(`/api/public/races/${encodeURIComponent(raceId)}/card-change-wish`, { method: "POST", cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ formatVersion: 1, name: form.name.trim(), club: form.club.trim() || null, classId: form.classId || null,
          currentCardNumber: card(form.currentCardNumber) || null, newCardNumber: card(form.newCardNumber),
          message: form.message.trim() || null, ...(form.website ? { website: form.website } : {}) }) });
      if (response.ok) {
        const done = cardChangeWishResponseSchema.parse(await response.json());
        setReceipt(done.newCardNumber); setForm(empty); setErrors({});
        return;
      }
      const failure = cardChangeWishErrorResponseSchema.safeParse(await response.json().catch(() => null));
      const code = failure.success ? failure.data.error : "INTERNAL_ERROR";
      if (code === "INVALID_REQUEST" && failure.success && failure.data.fields?.length) {
        setErrors(Object.fromEntries(failure.data.fields.map(field => [field, text.errors[field]])));
        focusFirstError(formRef.current);
        return;
      }
      setMessage(code === "CLOSED" || code === "NOT_FOUND" ? text.errors.closed : code === "RATE_LIMITED" ? text.errors.rateLimited
        : text.errors.failed);
    } catch { setMessage(text.errors.failed); }
    finally { setSaving(false); }
  }

  // Ägaren 2026-12-06: en knapp bredvid direktanmälan på tävlingssidan; formuläret fälls ut under.
  return <div className={styles.dropdown}>
    <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={panelId}
      onClick={() => setExpanded(value => !value)}>{text.title}<span aria-hidden="true" className={styles.chevron}>▾</span></button>
    <div id={panelId} className={styles.panel} hidden={!expanded}><section className={styles.box} aria-label={text.title} data-testid="card-change-wish">
    {receipt ? <div className={styles.receipt}>
      <Notice tone="ok" role="status"><strong>{text.receipt}</strong> {text.receiptCard(receipt)}</Notice>
      <Button variant="secondary" onClick={() => setReceipt(undefined)}>{text.again}</Button>
    </div> : <form ref={formRef} noValidate onSubmit={submit} className={styles.form} aria-label={text.title}>
      <p className={styles.intro}>{text.intro}</p>
      <Field label={text.name} error={errors.name}>
        <input name="name" autoComplete="name" maxLength={CARD_CHANGE_WISH_NAME_MAX} value={form.name} onChange={change("name")} />
      </Field>
      <Field label={text.club} error={errors.club}>
        <input name="club" autoComplete="organization" maxLength={CARD_CHANGE_WISH_CLUB_MAX} value={form.club} onChange={change("club")} />
      </Field>
      {info.classes.length > 0 && <Field label={text.className} error={errors.classId}>
        <select name="classId" value={form.classId} onChange={change("classId")}>
          <option value="">{text.chooseClass}</option>
          {info.classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </Field>}
      <div className={styles.names}>
        <Field label={text.currentCard} error={errors.currentCardNumber}>
          <input name="currentCardNumber" inputMode="numeric" autoComplete="off" maxLength={9} value={form.currentCardNumber}
            onChange={change("currentCardNumber")} />
        </Field>
        <Field label={text.newCard} help={text.cardHelp} error={errors.newCardNumber}>
          <input name="newCardNumber" inputMode="numeric" autoComplete="off" maxLength={9} value={form.newCardNumber}
            onChange={change("newCardNumber")} />
        </Field>
      </div>
      <Field label={text.message} error={errors.message}>
        <textarea name="message" rows={2} maxLength={CARD_CHANGE_WISH_MESSAGE_MAX} value={form.message} onChange={change("message")} />
      </Field>
      {/* Fälla för robotar: dold för människor och skärmläsare. */}
      <div className={styles.trap} aria-hidden="true">
        <label>{text.trap}<input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={change("website")} /></label>
      </div>
      <p className={styles.privacy}>{text.privacy} <Link href="/integritet">{text.privacyLink}</Link></p>
      {message ? <Notice tone="error" role="alert">{message}</Notice> : null}
      <div><Button variant="primary" type="submit" disabled={saving}>{saving ? text.saving : text.submit}</Button></div>
    </form>}
    </section></div>
  </div>;
}
