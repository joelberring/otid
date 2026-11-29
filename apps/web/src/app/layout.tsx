import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { sv } from "../i18n/sv";
import { SiteFooter } from "../components/about/site-footer";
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
    {/* Steg F3: det publika sidhuvudet – ordbilden, underraden på datorn, språket och «Mitt O-Tid» eller «Logga in» till höger. */}
    <header className="site-header">
      <Link href="/" aria-label={sv.appName}><Wordmark size={32} /></Link>
      <span className="site-header-tagline">{english ? siteEn.tagline : sv.tagline}</span>
      <nav className="site-header-nav" aria-label={english ? siteEn.accountNavigation : sv.siteAccountNavigation}>
        <LanguageSwitch language={language} className="site-header-language" />
        <Link className="site-header-account" href="/organizer">{token ? (english ? siteEn.account : sv.siteAccount)
          : english ? siteEn.login : sv.siteLogin}</Link>
      </nav>
    </header>
    <span id="main" tabIndex={-1} className="skip-target" />
    {children}
    <SiteFooter language={language} />
  </body></html>;
}
