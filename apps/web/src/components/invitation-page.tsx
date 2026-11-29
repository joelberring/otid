"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { invitationLinkViewSchema, passwordResetTokenSchema, type InvitationLinkView } from "@o-tid/contracts";
import { accountSv } from "../i18n/account-sv";
import { invitationRoleWord, invitationSv, invitationTargetPhrase } from "../i18n/invitation-sv";
import { invitationEn, invitationRoleWordEn, invitationTargetPhraseEn } from "../i18n/workspace-last-en";
import { accountEntryEn } from "../i18n/account-en";
import { useLanguage } from "./language-provider";
import { accountRequest } from "../lib/account-client";
import { saveInvitationHandoff } from "../lib/invitation-handoff";
import { parseOrganizerSessionStatus } from "../lib/organizer-client";
import { Button, Notice, Section } from "./ui";
import { VerifyEmailOffer } from "./verify-email-offer";
import { accessSv } from "../i18n/access-sv";
import { accessEn } from "../i18n/access-en";
import styles from "./account-pages.module.css";

type Valid = Extract<InvitationLinkView, { status: "valid" }>;

export type InvitationMountResult = {
  state: { kind: "failed" } | { kind: "invalid" } | { kind: "valid"; view: Valid };
  sessionEmail?: string | undefined;
  sessionVerified: boolean;
};

/** Kör inbjudningsuppslag och sessionskoll parallellt i `Promise.all` (sparar 1 RTT). */
export async function loadInvitationMount(
  token: string,
  options: { request?: typeof accountRequest; fetchImpl?: typeof fetch } = {}
): Promise<InvitationMountResult> {
  const request = options.request ?? accountRequest;
  const fetchImpl = options.fetchImpl ?? fetch;
  const [inviteResult, sessionResult] = await Promise.all([
    request("/api/invitation", { method: "POST", body: { formatVersion: 1, token } }).catch(() => undefined),
    fetchImpl("/api/organizer/session", { credentials: "same-origin", cache: "no-store" })
      .then(async response => response.ok ? parseOrganizerSessionStatus(await response.json() as unknown) : undefined)
      .catch(() => undefined)
  ]);
  const sessionEmail = sessionResult?.email;
  const sessionVerified = sessionResult?.emailVerified !== false;
  if (!inviteResult) return { state: { kind: "failed" }, sessionEmail, sessionVerified };
  const parsed = invitationLinkViewSchema.safeParse(inviteResult.json);
  if (inviteResult.status !== 200 || !parsed.success) return { state: { kind: "failed" }, sessionEmail, sessionVerified };
  return {
    state: parsed.data.status === "valid" ? { kind: "valid", view: parsed.data } : { kind: "invalid" },
    sessionEmail,
    sessionVerified
  };
}

/** Nyckeln ur adressens #token=… och bort ur adressfältet och historiken (som bekräftelselänken). */
function takeTokenFromLocation(): string | undefined {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? undefined;
  if (window.location.hash) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  return token && passwordResetTokenSchema.safeParse(token).success ? token : undefined;
}

/**
 * ADR-0206: länken i inbjudningsmejlet. Visar vem som bjudit in, till vad och som vad, och två knappar: "Skapa konto" (adressen
 * ifylld och låst) och "Logga in" (adressen ifylld). Sidan ger ingenting själv och ser likadan ut oavsett om adressen har ett
 * konto; behörigheten kommer när personen loggar in med adressen och har bekräftat den.
 */
export function InvitationPage() {
  const en = useLanguage() === "en";
  const text = en ? invitationEn.page : invitationSv.page, back = en ? accountEntryEn.reset.backToLogin : accountSv.reset.backToLogin;
  const access = en ? accessEn : accessSv;
  const target = en ? invitationTargetPhraseEn : invitationTargetPhrase, roleWord = en ? invitationRoleWordEn : invitationRoleWord;
  const [state, setState] = useState<{ kind: "checking" } | { kind: "no-token" } | { kind: "failed" } | { kind: "invalid" }
    | { kind: "valid"; view: Valid }>({ kind: "checking" });
  const [sessionEmail, setSessionEmail] = useState<string>();
  const [sessionVerified, setSessionVerified] = useState(true);

  useEffect(() => {
    const token = takeTokenFromLocation();
    if (!token) {
      // Effekten kan köras två gånger (React strict mode); då är adressen redan tömd och första körningen har hämtat.
      setState(current => current.kind === "checking" ? { kind: "no-token" } : current);
      return;
    }
    void loadInvitationMount(token).then(result => {
      setState(result.state);
      setSessionEmail(result.sessionEmail);
      setSessionVerified(result.sessionVerified);
    });
  }, []);

  function go(view: Valid, mode: "register" | "login") {
    saveInvitationHandoff({ email: view.email, next: view.next, mode });
    window.location.assign("/organizer");
  }

  const view = state.kind === "valid" ? state.view : undefined;
  const until = view ? new Intl.DateTimeFormat(en ? "en-GB" : "sv-SE", { dateStyle: "long", timeZone: "Europe/Stockholm" }).format(new Date(view.expiresAt)) : "";
  const signedInAsInvited = view && sessionEmail && sessionEmail.toLowerCase() === view.email.toLowerCase();
  const signedInAsOther = view && sessionEmail && !signedInAsInvited;
  const unverifiedEmail = signedInAsInvited && !sessionVerified ? sessionEmail : undefined;
  // Översynen 2026-11-29: sidan står i det publika skalet (ordbilden i sidhuvudet); ingen etikett «O-Tid · Konto» över rubriken.
  return <main className={`public-page ${styles.narrow}`}>
    <header className={styles.header}><div>
      <h1>{state.kind === "invalid" ? text.invalidTitle : text.title}</h1></div></header>
    {state.kind === "checking" && <p role="status">{text.checking}</p>}
    {state.kind === "no-token" && <Notice tone="error" role="alert">{text.noToken}</Notice>}
    {state.kind === "failed" && <Notice tone="error" role="alert">{text.failed}</Notice>}
    {state.kind === "invalid" && <Notice tone="error" role="alert">{text.invalid}</Notice>}
    {view && <Section label={text.title}>
      <div className={styles.form} data-testid="invitation">
        <p><strong>{text.invited(view.inviterName, target(view.kind, view.targetName, view.raceDate),
          roleWord(view.kind, view.role))}</strong></p>
        <p>{text.address(view.email)}</p>
        <p>{text.howItWorks} {text.validUntil(until)}</p>
        {signedInAsInvited && sessionVerified && <div className={styles.actions}>
          <Button variant="primary" onClick={() => window.location.assign(view.next)}>{text.open}</Button></div>}
        {/* Användartestet 2026-11-12: med obekräftad adress gäller inbjudan inte än; erbjud bekräftelsemejlet i stället för
            en knapp till en sida som nekar. Länken bekräftar inte adressen själv (ADR-0206 beslut 4, tillägget 2026-11-12). */}
        {unverifiedEmail && <Notice tone="attention" role="status">
          <strong>{access.confirmHeading}</strong> {access.confirmInvitation(unverifiedEmail)}</Notice>}
        {unverifiedEmail && <VerifyEmailOffer email={unverifiedEmail} />}
        {signedInAsOther && <Notice tone="info" role="status">{text.otherAccount(sessionEmail)}</Notice>}
        {!sessionEmail && <div className={styles.actions}>
          <Button variant="primary" onClick={() => go(view, "register")}>{text.register}</Button>
          <Button variant="secondary" onClick={() => go(view, "login")}>{text.login}</Button>
        </div>}
      </div>
    </Section>}
    <p><Link href="/organizer">{back}</Link></p>
  </main>;
}
