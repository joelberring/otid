"use client";

import { takeAfterLogin } from "../lib/after-login";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { NewsItem, OrganizerMyEventsResponse } from "@o-tid/contracts";
import {
  parseOrganizerEvents,
  parseOrganizerLoginRequest,
  parseOrganizerSession,
  parseOrganizerSessionStatus,
  restoreOrganizerAttempt
} from "../lib/organizer-client";
import { organizerSv } from "../i18n/organizer-sv";
import { organizerEn } from "../i18n/organizer-en";
import { useLanguage, useTexts } from "./language-provider";
import { useRouter } from "next/navigation";
import { Logo } from "./brand/logo";
import { LanguageSwitch } from "./language-switch";
import { sv } from "../i18n/sv";
import type { Texts } from "../lib/language";
import { HelpButton } from "./help/help-panel";
import { Notice } from "./ui";
import { AccountBenefits } from "./account-benefits";
import { readInvitationHandoff, takeInvitationNext } from "../lib/invitation-handoff";
import { NewPasswordFields, PasswordInput, passwordsReady } from "./password-field";
import { HubHeading, HubPage } from "./organizer-hub/hub-page";
import hubStyles from "./organizer-hub/organizer-hub.module.css";
import pageStyles from "./organizer-hub/hub.module.css";
import styles from "./organizer-workspace.module.css";

type Copy = Texts<typeof organizerSv>;

type Session = { accountId: string; email: string; displayName: string; superadmin: boolean; expiresAt: string; emailVerified?: boolean | undefined };

async function responseJson(copy: Pick<Copy, "invalidServerResponse">, response: Response): Promise<unknown> {
  try {
    return await response.json() as unknown;
  } catch {
    throw new Error(copy.invalidServerResponse);
  }
}

export type OrganizerMountResult =
  | { kind: "signed-out" }
  | { kind: "redirect"; session: Session; next: string }
  | { kind: "signed-in"; session: Session; events: PromiseSettledResult<Response> };

/** Hämtar `/session` och `/events` parallellt vid montering (sparar 1 RTT); ignorerar `/events` om inte inloggad. */
export async function loadOrganizerSessionWithEvents(
  copy: Pick<Copy, "sessionCheckError" | "invalidServerResponse" | "genericError">,
  options: { fetchImpl?: typeof fetch; takeNext?: (email: string) => string | undefined } = {}
): Promise<OrganizerMountResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const init: RequestInit = { credentials: "same-origin", cache: "no-store" };
  const [sessionResult, eventsResult] = await Promise.allSettled([
    fetchImpl("/api/organizer/session", init),
    fetchImpl("/api/organizer/events", init)
  ]);
  if (sessionResult.status === "rejected") {
    throw sessionResult.reason instanceof Error ? sessionResult.reason : new Error(copy.genericError);
  }
  const response = sessionResult.value;
  if (response.status === 401 || response.status === 403) return { kind: "signed-out" };
  if (!response.ok) throw new Error(copy.sessionCheckError(response.status));
  const current = parseOrganizerSessionStatus(await responseJson(copy, response));
  if (!current) return { kind: "signed-out" };
  const next = options.takeNext ? options.takeNext(current.email) : (takeInvitationNext(current.email) ?? takeAfterLogin());
  if (next) return { kind: "redirect", session: current, next };
  return { kind: "signed-in", session: current, events: eventsResult };
}

function errorMessage(copy: Copy, error: unknown): string {
  return error instanceof Error ? error.message : copy.genericError;
}

/** Besked vid inloggning som är fel (läses upp direkt); övriga är lägesbesked. */
const loginProblems = (copy: Copy) => new Set<string>([copy.invalidCredentialsOrUnverified, copy.loginRateLimited, copy.accountBlocked,
  ...Object.values(copy.googleProblem)]);

/** ADR-0205: beskedet efter en misslyckad Google-inloggning (`/organizer?google=…`), som sedan tas bort ur adressen. */
function takeGoogleProblem(copy: Copy): string | undefined {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("google");
  if (code === null) return undefined;
  url.searchParams.delete("google");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  return Object.hasOwn(copy.googleProblem, code) ? copy.googleProblem[code as keyof typeof copy.googleProblem] : copy.googleProblem.fel;
}

/** ADR-0205 tillägg: beskedet efter utloggningen (`/organizer?utloggad=1|alla`), som sedan tas bort ur adressen. */
function takeLoggedOut(copy: Copy): string | undefined {
  const url = new URL(window.location.href);
  const value = url.searchParams.get("utloggad");
  if (value === null) return undefined;
  url.searchParams.delete("utloggad");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  return value === "alla" ? copy.loggedOutEverywhere : copy.loggedOut;
}

/**
 * ADR-0205: "Logga in med Google" när servern har en Google-klient (en vanlig länk; servern skickar vidare till Google).
 * "Kom ihåg mig på den här datorn" följer med (`?remember=1`).
 */
function GoogleLogin({ remember, copy }: { remember: boolean; copy: Copy }) {
  return <div className={styles.googleLogin}>
    <p className={styles.googleOr}><span>{copy.googleOr}</span></p>
    <a className={styles.googleButton} href={remember ? "/api/account/google/start?remember=1" : "/api/account/google/start"}>{copy.googleLogin}</a>
    <p className={styles.muted}>{copy.googleHint}</p>
  </div>;
}

/** Steg F4: de gamla ankarna i Mitt O-Tid och sidorna de leder till nu. */
const OLD_ANCHORS: Readonly<Record<string, string>> = { "#lagg-banor": "/organizer/banor#lagg-banor", "#dina-tavlingar": "/organizer/arrangemang",
  "#mina-klubbar": "/organizer/clubs", "#mina-grupper": "/organizer/clubs", "#skapa": "/organizer/arrangemang/nytt",
  "#organizer-create-event": "/organizer/arrangemang/nytt" };

export function OrganizerWorkspace({ googleEnabled = false, signedIn = false, news, film, demoRace }: { googleEnabled?: boolean;
  /** Steg F4: den senaste allmänna nyheten, filmen och demotävlingen (servern läser dem). */
  news?: NewsItem | undefined; film?: string | undefined; demoRace?: string | undefined;
  /** Sessionskakan finns (servern): sidan ritas som inloggad tills sessionen är kontrollerad, så att toppraden inte blinkar. */
  signedIn?: boolean }) {
  const copy = useTexts(organizerSv, organizerEn);
  const language = useLanguage();
  const router = useRouter();
  const [session, setSession] = useState<Session>();
  const [sessionChecked, setSessionChecked] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  /** ADR-0205 tillägg: "Kom ihåg mig på den här datorn", av som förval (en kort inloggning och en sessionskaka). */
  const [remember, setRemember] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [mode, setMode] = useState<"login" | "register">("login");
  /** ADR-0206: "Skapa konto" från en inbjudan låser adressen till inbjudans. */
  const [lockedEmail, setLockedEmail] = useState(false);
  const [events, setEvents] = useState<OrganizerMyEventsResponse["events"]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [eventsError, setEventsError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingAttempt, setPendingAttempt] = useState(false);
  const [message, setMessage] = useState("");

  async function loadEvents(prefetched?: PromiseSettledResult<Response>) {
    setEventsLoaded(false);
    setEventsError("");
    try {
      let response: Response;
      if (prefetched) {
        if (prefetched.status === "rejected") {
          throw prefetched.reason instanceof Error ? prefetched.reason : new Error(copy.genericError);
        }
        response = prefetched.value;
      } else {
        response = await fetch("/api/organizer/events", { credentials: "same-origin", cache: "no-store" });
      }
      if (response.status === 401 || response.status === 403) {
        setSession(undefined);
        setEvents([]);
        throw new Error(copy.sessionExpired);
      }
      if (!response.ok) throw new Error(copy.eventsLoadError(response.status));
      const parsed = parseOrganizerEvents(await responseJson(copy, response));
      setEvents(parsed.events);
    } catch (error) {
      setEventsError(errorMessage(copy, error));
      throw error;
    } finally {
      setEventsLoaded(true);
    }
  }

  async function checkSession() {
    try {
      const mount = await loadOrganizerSessionWithEvents(copy);
      if (mount.kind === "signed-out") {
        setSession(undefined);
        return;
      }
      setSession(mount.session);
      // ADR-0206: redan inloggad med inbjudans adress – direkt till klubben eller tävlingen.
      if (mount.kind === "redirect") { window.location.assign(mount.next); return; }
      await loadEvents(mount.events);
    } catch (error) {
      setMessage(errorMessage(copy, error));
    } finally {
      setSessionChecked(true);
    }
  }

  useEffect(() => {
    const invitation = readInvitationHandoff();
    if (invitation) { setMode(invitation.mode); setEmail(invitation.email); setLockedEmail(invitation.mode === "register"); }
    // Användartestet 2026-11-12 (D): mejlet om en uppgift till en adress utan konto länkar hit med ?konto=skapa.
    else if (new URL(window.location.href).searchParams.get("konto") === "skapa") setMode("register");
    const googleProblem = takeGoogleProblem(copy);
    if (googleProblem) setMessage(googleProblem);
    const loggedOut = takeLoggedOut(copy);
    if (loggedOut) setMessage(loggedOut);
    void checkSession();
  }, []);

  /**
   * Steg F4: ankarna som flikraden använde förut (`#lagg-banor`, `#dina-tavlingar`, `#mina-klubbar`, `#skapa`) leder till de
   * egna sidorna, så att gamla länkar och bokmärken fungerar.
   */
  useEffect(() => {
    const target = OLD_ANCHORS[window.location.hash];
    if (target) window.location.replace(target);
    setPendingAttempt(restoreOrganizerAttempt() !== undefined);
  }, []);

  /** ADR-0206: efter inloggningen till sidan i inbjudan (om kontot har dess adress). */
  function followInvitation(accountEmail: string): boolean {
    const next = takeInvitationNext(accountEmail) ?? takeAfterLogin();
    if (next) window.location.assign(next);
    return next !== undefined;
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordsReady(password, repeat)) return;
    setBusy(true);
    setMessage(copy.registering);
    try {
      const response = await fetch("/api/organizer/register", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ formatVersion: 1, email: email.trim(), displayName: displayName.trim(), password })
      });
      if (!response.ok) throw new Error(response.status === 409 ? copy.emailTaken : response.status === 429 ? copy.registerRateLimited
        : response.status === 400 ? copy.registerInvalid : copy.registerError(response.status));
      // ADR-0186: med e-post på servern kommer länken med e-post (samma besked oavsett om adressen redan hade ett konto).
      if (response.status === 202) {
        setMode("login");
        setMessage(copy.checkEmail(email.trim()));
        return;
      }
      const signedIn = parseOrganizerSession(await responseJson(copy, response));
      if (followInvitation(signedIn.email)) return;
      setSession(signedIn);
      setMessage("");
      // Förslag B: layouten ritas om så att flikraden kommer med efter inloggningen.
      router.refresh();
      try {
        await loadEvents();
      } catch (error) {
        setMessage(errorMessage(copy, error));
      }
    } catch (error) {
      setMessage(errorMessage(copy, error));
    } finally {
      setPassword("");
      setRepeat("");
      setBusy(false);
    }
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(copy.loggingIn);
    try {
      const request = parseOrganizerLoginRequest(email, password);
      const response = await fetch("/api/organizer/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...request, remember })
      });
      if (!response.ok) throw new Error(response.status === 401 ? copy.invalidCredentialsOrUnverified
        : response.status === 429 ? copy.loginRateLimited : response.status === 403 ? copy.accountBlocked
          : copy.loginError(response.status));
      const signedIn = parseOrganizerSession(await responseJson(copy, response));
      if (followInvitation(signedIn.email)) return;
      setSession(signedIn);
      setMessage("");
      // Förslag B: layouten ritas om så att flikraden kommer med efter inloggningen.
      router.refresh();
      try {
        await loadEvents();
      } catch (error) {
        setMessage(errorMessage(copy, error));
      }
    } catch (error) {
      setMessage(errorMessage(copy, error));
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  // Steg F1: inloggad har sidan skalets vänstermeny och sidhuvud (hjälpen, språket och kontot står där). Inloggningssidan har
  // kvar sin låga topprad i telefonbredd (förslag B): loggan, sidnamnet, språket och hjälpen i stället för sidhuvudet.
  const loginView = sessionChecked ? !session : !signedIn;
  return <main className={loginView ? styles.main : pageStyles.page} data-compact-hub={loginView ? "" : undefined}>
    {loginView ? <header className={styles.header}>
      <div className={styles.title}><Link className={styles.phoneLogo} href="/" aria-label={sv.appName}><Logo size={30} /></Link>
        <div><p className={styles.kicker}>{copy.kicker}</p><h1>{copy.yourEvents}</h1></div></div>
      <div className={styles.account}><LanguageSwitch language={language} className={styles.phoneLanguage} />
        <HelpButton view="EVENTS" /></div>
    </header> : <HubHeading title={copy.yourEvents} />}

    {!sessionChecked && <section className={styles.panel} aria-live="polite"><p>{copy.checkSession}</p></section>}
    {session?.emailVerified === false && <section className={styles.panel} data-testid="unverified-email"><p>{copy.unverifiedNotice}</p></section>}

    {/* Ägaren 2026-11-22: rutan om vad ett konto ger står bredvid formuläret (under det i mobilen). */}
    {sessionChecked && !session && <div className={styles.loginLayout}>
    <section className={`${styles.panel} ${styles.narrow} ${styles.loginPanel}`}>
      <div className={hubStyles.authTabs} role="tablist" aria-label={copy.accountHelp}>
        <button type="button" role="tab" aria-selected={mode === "login"} onClick={() => { setMode("login"); setMessage(""); setRepeat(""); }}>
          {copy.login}</button>
        <button type="button" role="tab" aria-selected={mode === "register"} onClick={() => { setMode("register"); setMessage(""); setRepeat(""); }}>
          {copy.register}</button>
      </div>
      {mode === "login" && <>
        <h2>{copy.login}</h2>
        <p className={styles.muted}>{copy.loginHint}</p>
        <form className={styles.form} onSubmit={(event) => void login(event)}>
          <label>{copy.email}
            <input type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email}
              onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <PasswordInput label={copy.password} value={password} onChange={setPassword} autoComplete="current-password" />
          <div className={styles.remember}>
            <label><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> {copy.remember}</label>
            <p className={styles.muted}>{copy.rememberHint}</p>
          </div>
          <button className="primary" type="submit" disabled={busy || !email || !password} aria-busy={busy}>{copy.login}</button>
          {message && <p className={styles.loginMessage} role={loginProblems(copy).has(message) ? "alert" : "status"} aria-live="polite">{message}</p>}
        </form>
        {googleEnabled && <GoogleLogin remember={remember} copy={copy} />}
        <nav className={styles.loginLinks} aria-label={copy.accountHelp}>
          <button type="button" className={styles.secondary} onClick={() => { setMode("register"); setMessage(""); setRepeat(""); }}>{copy.toRegister}</button>
          <Link href="/recover">{copy.forgotPassword}</Link>
        </nav>
      </>}
      {mode === "register" && <>
        <h2>{copy.register}</h2>
        <p className={styles.muted}>{copy.registerHint}</p>
        <form className={styles.form} onSubmit={(event) => void register(event)}>
          <label>{copy.displayName}
            <input autoComplete="name" value={displayName} maxLength={120}
              onChange={(event) => setDisplayName(event.target.value)} required />
          </label>
          <label>{copy.email}
            <input type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} maxLength={254}
              readOnly={lockedEmail} onChange={(event) => setEmail(event.target.value)} required aria-describedby="register-eventor-email" />
          </label>
          <p id="register-eventor-email" className={styles.muted}>{copy.registerEventorEmail}</p>
          <NewPasswordFields password={password} repeat={repeat} onPassword={setPassword} onRepeat={setRepeat} />
          <p className={styles.muted}>{copy.registerPrivacy} <Link href="/integritet">{copy.privacyLink}</Link></p>
          <button className="primary" type="submit" disabled={busy || !email || !displayName.trim() || !passwordsReady(password, repeat)} aria-busy={busy}>{copy.register}</button>
          {message && <p className={styles.loginMessage} role={message === copy.registering ? "status" : "alert"} aria-live="polite">{message}</p>}
        </form>
        {googleEnabled && <GoogleLogin remember={false} copy={copy} />}
        <nav className={styles.loginLinks} aria-label={copy.accountHelp}>
          <button type="button" className={styles.secondary} onClick={() => { setMode("login"); setMessage(""); setRepeat(""); }}>{copy.toLogin}</button>
        </nav>
      </>}
    </section>
    <AccountBenefits />
    </div>}

    {session && pendingAttempt && <Notice tone="attention" role="status"><Link href="/organizer/arrangemang/nytt">{copy.createUnconfirmed}</Link></Notice>}
    {session && <HubPage events={events} eventsLoaded={eventsLoaded} eventsError={eventsError} news={news} film={film} demoRace={demoRace}
      onReload={() => void loadEvents().catch((error) => setMessage(errorMessage(copy, error)))} />}
    {session && message && <p className={styles.message} role="status" aria-live="polite">{message}</p>}
  </main>;
}
