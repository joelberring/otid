import type { Metadata } from "next";
import { LanguageProvider } from "../../components/language-provider";
import { printLinkSv } from "../../i18n/print-link-sv";
import { sv } from "../../i18n/sv";
import { currentLanguage } from "../../lib/language-server";
import { NO_INDEX_ROBOTS } from "../../lib/no-index";

/** ADR-0231: tryckarens sida indexeras aldrig och skickar ingen Referer (nyckeln står i fragmentet, som aldrig skickas). */
export const metadata: Metadata = { title: `${printLinkSv.page.title} – ${sv.appName}`, robots: NO_INDEX_ROBOTS, referrer: "no-referrer" };

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <LanguageProvider language={await currentLanguage()}>{children}</LanguageProvider>;
}
