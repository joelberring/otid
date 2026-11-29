"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AccountClubsResponse, OrganisationSummary } from "@o-tid/contracts";
import { CLUB_FREE_TEXT_MAX } from "@o-tid/contracts";
import { clubAffiliationSv } from "../../i18n/club-affiliation-sv";
import { clubAffiliationAccountEn, type ClubAffiliationAccount } from "../../i18n/account-en";
import { useTexts } from "../language-provider";
import { affiliationRequest as clubRequest } from "../../lib/club-affiliation-client";
import { Button, Field, Notice } from "../ui";
import { MembershipList } from "./membership-list";
import { OrganisationPicker } from "./organisation-picker";
import { clubStepSeen, markClubStepSeen } from "../../lib/hub-start";
import styles from "./club-affiliation.module.css";


/** Valda klubbar som chips med "Ta bort". */
export function ChosenClubs({ chosen, onRemove }: { chosen: readonly OrganisationSummary[]; onRemove: (id: string) => void }) {
  const text = useTexts<ClubAffiliationAccount>(clubAffiliationSv, clubAffiliationAccountEn);
  if (chosen.length === 0) return null;
  return <ul className={styles.chips} aria-label={text.account.title}>
    {chosen.map(organisation => <li key={organisation.organisationId}>{organisation.name}
      <Button variant="quiet" aria-label={text.picker.remove(organisation.name)} onClick={() => onRemove(organisation.organisationId)}>×</Button></li>)}
  </ul>;
}

/**
 * ADR-0209 beslut 2 och E: steget efter registreringen i Mina tävlingar, "Vilken klubb tillhör du?" (valfritt). Visas tills det är
 * besvarat eller överhoppat. Efter sparandet syns läget direkt: "Du är med i …" när adressen finns i klubbens medlemslista i
 * Eventor, annars väntar det, och saknar klubben klubbyta kan man starta den. Översynen 2026-11-17: bara första gången som ett
 * block; vid senare besök (sparat i webbläsaren) en enda rad med "Välj klubb" och "Hoppa över".
 */
export function ClubStep({ skip = false, onShown }: {
  /** Användartest 2026-11-12: den som redan är med i en klubbyta får inte frågan (undefined-läget väljer föräldern). */
  skip?: boolean;
  /** Säger till föräldern om frågan visas, så att remsan inte upprepar den. */
  onShown?: (shown: boolean) => void } = {}) {
  const text = useTexts<ClubAffiliationAccount>(clubAffiliationSv, clubAffiliationAccountEn);
  const [state, setState] = useState<AccountClubsResponse>();
  const [chosen, setChosen] = useState<OrganisationSummary[]>([]);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<AccountClubsResponse>();
  /** Översynen 2026-11-17: efter första besöket en rad ("Välj klubb" fäller ut frågan). Läses före första markeringen. */
  const [line, setLine] = useState<boolean>();
  useEffect(() => { setLine(clubStepSeen()); }, []);

  useEffect(() => {
    let active = true;
    void clubRequest("/api/account/clubs").then(response => { if (active && response.status === 200) setState(response.json as AccountClubsResponse); });
    return () => { active = false; };
  }, []);

  const shown = !!state && !state.promptAnswered && !skip && !result && line !== undefined;
  useEffect(() => { onShown?.(shown); }, [shown, onShown]);
  useEffect(() => { if (shown) markClubStepSeen(); }, [shown]);

  async function answer(skip: boolean, event?: FormEvent) {
    event?.preventDefault();
    setBusy(true); setFailed(false);
    const response = await clubRequest("/api/account/clubs/step", "POST", { formatVersion: 1,
      organisationIds: skip ? [] : chosen.map(organisation => organisation.organisationId), freeText: skip || !other.trim() ? null : other.trim() });
    setBusy(false);
    if (response.status !== 200) { setFailed(true); return; }
    const next = response.json as AccountClubsResponse;
    setState(next);
    if (!skip && next.memberships.length > 0) setResult(next);
  }

  if (result) return <section className={styles.panel} aria-labelledby="club-step-done">
    <h2 id="club-step-done">{text.account.title}</h2>
    <MembershipList memberships={result.memberships} />
    <p className={styles.muted}>{text.step.later}</p>
    <div className={styles.actions}><Button variant="secondary" onClick={() => setResult(undefined)}>OK</Button></div>
  </section>;
  if (!shown) return null;
  if (line) return <section className={styles.line} aria-label={text.step.title} data-testid="club-step" data-variant="line">
    <p>{text.step.line}</p>
    <div className={styles.actions}>
      <Button variant="secondary" disabled={busy} onClick={() => setLine(false)}>{text.step.answer}</Button>
      <Button variant="quiet" disabled={busy} onClick={() => void answer(true)}>{text.step.skip}</Button>
    </div>
    {failed && <Notice tone="error" role="alert">{text.step.failed}</Notice>}
  </section>;
  return <section className={styles.panel} aria-labelledby="club-step-title" data-testid="club-step">
    <h2 id="club-step-title">{text.step.title}</h2>
    <p className={styles.muted}>{text.step.intro}</p>
    <form className={styles.form} onSubmit={event => void answer(false, event)} noValidate>
      <OrganisationPicker exclude={chosen.map(organisation => organisation.organisationId)} disabled={busy}
        onPick={organisation => setChosen(value => [...value, organisation])} />
      <ChosenClubs chosen={chosen} onRemove={id => setChosen(value => value.filter(organisation => organisation.organisationId !== id))} />
      <Field label={text.picker.other} help={text.picker.otherHelp}>
        <input value={other} maxLength={CLUB_FREE_TEXT_MAX} autoComplete="off" disabled={busy} onChange={event => setOther(event.target.value)} />
      </Field>
      <div className={styles.actions}>
        <Button variant="primary" type="submit" disabled={busy || (chosen.length === 0 && !other.trim())}>{text.step.save}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => void answer(true)}>{text.step.skip}</Button>
      </div>
      <p className={styles.muted}>{text.step.later}</p>
      {failed && <Notice tone="error" role="alert">{text.step.failed}</Notice>}
    </form>
  </section>;
}
