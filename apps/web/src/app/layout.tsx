import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { sv } from "../i18n/sv";
import { SiteFooter } from "../components/about/site-footer";
import { AppLinks } from "../components/app-links";
import { LanguageSwitch } from "../components/language-switch";
import { siteEn } from "../i18n/public-en";
import { currentLanguage } from "../lib/language-server";
import { Wordmark } from "../components/brand/wordmark";
import { accountSessionToken } from "../lib/public-race-gate";
import { introFilmUrl, mapFilmUrl } from "../lib/intro-film";
import "../components/ui/tokens.css";
import "./globals.css";

/** Ikonerna ligger bredvid (`favicon.ico`, `icon.svg`, `apple-icon.png`) och manifestet i `manifest.ts`. */
export const metadata: Metadata = { title: sv.appName, applicationName: sv.appName, description: `${sv.appName} – ${sv.tagline}` };

/** Steg F1: sidan ritas ut till skärmens kanter; skalen och globals.css håller innehållet innanför (`env(safe-area-inset-*)`). */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/**
 * PLAN.md steg 46: sidornas CSP har en nonce per förfrågan (`src/proxy.ts`), som Next sätter på sina skript när sidan
 * renderas. En förrenderad sida skulle sakna noncen och inte få köra sina skript, så alla sidor renderas vid förfrågan.
 */
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();
  const [language, token] = await Promise.all([currentLanguage(), accountSessionToken()]);
  const english = language === "en";
  // Hjälppanelen (en klientkomponent) visar länkarna till filmerna när adresserna finns; de läses här vid förfrågan.
  return <html lang={language}><body data-intro-film={introFilmUrl(process.env, language)} data-map-film={mapFilmUrl(process.env, language)}>
    <a className="skip-link" href="#main">{language === "en" ? "Skip to main content" : "Hoppa till huvudinnehåll"}</a>
    {/* Steg F6/F9: det publika sidhuvudet (skisserna E01/E02 och D03–D09) – ordbilden till vänster; till höger ett litet sökfält
        (datorn; telefonen en sökikon till tävlingslistan), Kartbank, språket och «Mitt O-Tid» eller «Logga in». Samma för inloggade och
        andra; skalen för inloggade döljer det. Sökningen visar träffarna på `/?q=…` (tävlingslistan). */}
    <header className="site-header" data-site-head>
      <Link className="site-header-brand" href="/" aria-label={sv.appName}><Wordmark size={38} /></Link>
      <form className="site-header-find" role="search" action="/" method="get" aria-label={english ? siteEn.search : sv.siteSearch}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg>
        <input type="search" name="q" maxLength={100} autoComplete="off" enterKeyHint="search"
          placeholder={english ? siteEn.search : sv.siteSearch} aria-label={english ? siteEn.search : sv.siteSearch} />
      </form>
      <nav className="site-header-nav" aria-label={english ? siteEn.accountNavigation : sv.siteAccountNavigation}>
        <Link className="site-header-search" href="/?visa=alla#sok" aria-label={english ? siteEn.search : sv.siteSearch}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></svg></Link>
        <Link className="site-header-mapbank" href="/kartbank">{english ? siteEn.mapBank : sv.siteMapBank}</Link>
        <LanguageSwitch language={language} className="site-header-language" />
        <Link className="site-header-account" href="/organizer">{token ? (english ? siteEn.account : sv.siteAccount)
          : english ? siteEn.login : sv.siteLogin}</Link>
      </nav>
    </header>
    <span id="main" tabIndex={-1} className="skip-target" />
    {/* ADR-0227 tillägg 2026-12-01: i appen stannar länkar till O-Tid i appen (gör inget i webbläsaren). */}
    <AppLinks language={language} />
    {children}
    <SiteFooter language={language} />
  </body></html>;
}
