import Link from "next/link";
import { errorPageEn } from "../i18n/error-page-en";
import { errorPageSv } from "../i18n/error-page-sv";
import { pickTexts } from "../lib/language";
import { currentLanguage } from "../lib/language-server";

/** Steg F8: sidan som inte finns, i det publika skalet (docs/form.md skal 3) med vägarna till startsidan och Mitt O-Tid. */
export default async function NotFound() {
  const text = pickTexts(await currentLanguage(), errorPageSv, errorPageEn);
  return <main className="public-page not-found-page">
    <h1>{text.notFoundTitle}</h1>
    <p className="muted">{text.notFoundBody}</p>
    <p className="not-found-links"><Link href="/">{text.home}</Link><Link href="/organizer">{text.myOtid}</Link></p>
  </main>;
}
