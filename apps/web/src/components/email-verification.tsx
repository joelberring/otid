"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { emailVerificationCheckResponseSchema, passwordResetTokenSchema, type EmailVerificationCheckResponse } from "@o-tid/contracts";
import { accountSv as accountSvAll } from "../i18n/account-sv";
import { accountEntryEn, type AccountEntry } from "../i18n/account-en";
import { useTexts } from "./language-provider";
import { accountRequest } from "../lib/account-client";
import { takeInvitationNext } from "../lib/invitation-handoff";
import { NewPasswordFields, passwordsReady } from "./password-field";
import { Button, Notice, Section } from "./ui";
import styles from "./account-pages.module.css";

type State = EmailVerificationCheckResponse["state"];

/** Läser engångsnyckeln ur adressens #token=… och tar bort den ur adressfältet och historiken (som återställningslänken). */
function takeTokenFromLocation(): string | undefined {
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? undefined;
  if (window.location.hash) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  return token && passwordResetTokenSchema.safeParse(token).success ? token : undefined;
}

/**
 * ADR-0186, ändrat av ADR-0205: bekräfta e-postadressen. Länken i mejlet (#token=…) bevisar adressen; personen väljer lösenordet
 * (två gånger, samma som vid registreringen eller ett nytt), och sedan är adressen bekräftad och kontot inloggat. Sidan frågar
 * först servern vad länken leder till, så att en gammal länk eller en redan bekräftad adress ger ett tydligt nästa steg.
 * Tillägg 2026-11-12: öppnas länken i webbläsaren som registrerade (inom en timme) gäller lösenordet från registreringen; en
 * knapp bekräftar, och "Välj ett annat lösenord" visar fälten som förut.
 */
export function EmailVerification() {
  const accountSv = useTexts<AccountEntry>(accountSvAll, accountEntryEn), text = accountSv.verify;
  const [token, setToken] = useState<string>();
  const [checked, setChecked] = useState(false);
  const [state, setState] = useState<State>();
  const [sameBrowser, setSameBrowser] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error" | "info"; text: string }>();

  useEffect(() => {
    // Bara en hittad nyckel sätts: effekten kan köras två gånger (React strict mode), och andra gången är adressen redan tömd.
    const found = takeTokenFromLocation();
    if (found) setToken(found);
    else setChecked(true);
    const onHash = () => {
      const found = takeTokenFromLocation();
      if (found) { setToken(found); setMessage(undefined); setState(undefined); setSameBrowser(false); }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!token) return;
    let current = true;
    void (async () => {
      try {
        const response = await accountRequest("/api/organizer/verify-email/check", { method: "POST", body: { formatVersion: 1, token } });
        const parsed = emailVerificationCheckResponseSchema.safeParse(response.json);
        if (!current) return;
        if (response.status === 200 && parsed.success) { setState(parsed.data.state); setSameBrowser(parsed.data.sameBrowser === true); }
        else setMessage({ tone: "error", text: accountSv.genericError(response.status) });
      } catch { if (current) setMessage({ tone: "error", text: accountSv.networkError }); }
      finally { if (current) setChecked(true); }
    })();
    return () => { current = false; };
  }, [token]);

  async function verify(event: FormEvent) {
    event.preventDefault();
    // I webbläsaren som registrerade skickas inget lösenord: servern använder registreringens (kakan visar att det är samma).
    const withPassword = !sameBrowser;
    if (withPassword && !passwordsReady(password, repeat)) return;
    setBusy(true);
    setMessage({ tone: "info", text: text.verifying });
    try {
      const response = await accountRequest("/api/organizer/verify-email", { method: "POST",
        body: { formatVersion: 1, token, ...(withPassword ? { password } : {}) } });
      if (response.status === 200) {
        // ADR-0206: kontot kom från en inbjudan – till klubben eller tävlingen.
        const email = (response.json as { email?: unknown } | undefined)?.email;
        window.location.assign((typeof email === "string" ? takeInvitationNext(email) : undefined) ?? "/organizer");
        return;
      }
      if (response.status === 409) { setState("already-verified"); setMessage(undefined); }
      // Kakan har gått ut sedan sidan öppnades (eller kom från en annan registrering): välj lösenordet som förut.
      else if (response.status === 403 && !withPassword) { setSameBrowser(false); setMessage({ tone: "info", text: text.choosePassword }); }
      else if (response.status === 404) { setState("invalid"); setMessage(undefined); }
      else setMessage({ tone: "error", text: accountSv.genericError(response.status) });
    } catch { setMessage({ tone: "error", text: accountSv.networkError }); }
    finally { setBusy(false); }
  }

  // Översynen 2026-11-29: sidan står i det publika skalet (ordbilden i sidhuvudet); ingen etikett «O-Tid · Konto» över rubriken.
  return <main className={`public-page ${styles.narrow}`}>
    <header className={styles.header}><div><h1>{text.title}</h1></div></header>
    {!checked && <p role="status">{accountSv.reset.checking}</p>}
    {checked && !token && <Notice tone="error" role="alert">{text.noToken}</Notice>}
    {checked && token && state === "valid" && <Section label={text.title}>
      {sameBrowser ? <form className={styles.form} onSubmit={event => void verify(event)}>
        <p>{text.sameBrowserIntro}</p>
        <div className={styles.actions}>
          <Button variant="primary" type="submit" disabled={busy}>{text.submit}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => { setSameBrowser(false); setMessage(undefined); }}>{text.otherPassword}</Button>
        </div>
      </form> : <form className={styles.form} onSubmit={event => void verify(event)}>
        <p>{text.intro}</p>
        <NewPasswordFields password={password} repeat={repeat} onPassword={setPassword} onRepeat={setRepeat} disabled={busy} />
        <Button variant="primary" type="submit" disabled={busy || !passwordsReady(password, repeat)}>{text.submit}</Button>
      </form>}
      {message && <Notice tone={message.tone} role={message.tone === "error" ? "alert" : "status"}>{message.text}</Notice>}
    </Section>}
    {checked && token && state === "already-verified" && <Section label={text.title}>
      <Notice tone="ok" role="status">{text.alreadyVerified}</Notice>
      <div className={styles.actions}><Link href="/organizer">{accountSv.logIn}</Link><Link href="/recover">{accountSv.reset.title}</Link></div>
    </Section>}
    {checked && token && state === "invalid" && <Section label={text.title}>
      <Notice tone="error" role="alert">{text.invalid}</Notice>
      <div className={styles.actions}><Link href="/recover">{text.newPassword}</Link><Link href="/organizer">{accountSv.logIn}</Link></div>
    </Section>}
    {checked && token && !state && message && <Notice tone={message.tone} role="alert">{message.text}</Notice>}
    {state !== "already-verified" && state !== "invalid" && <p><Link href="/organizer">{accountSv.reset.backToLogin}</Link></p>}
  </main>;
}
