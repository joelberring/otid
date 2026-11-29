import type { Metadata } from "next";
import Link from "next/link";
import { listNewsArchive } from "@o-tid/application";
import { isInternalNewsLink } from "@o-tid/domain";
import { db } from "../../lib/db";
import { accountSessionToken } from "../../lib/public-race-gate";
import { currentLanguage } from "../../lib/language-server";
import { startEn } from "../../i18n/start-en";
import { startSv } from "../../i18n/start-sv";
import { newsMeta } from "../../components/home/home-news";
import styles from "../../components/home/news-page.module.css";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const text = await currentLanguage() === "en" ? startEn : startSv;
  return { title: `${text.newsPageTitle} – O-Tid`, description: text.newsMetaDescription };
}

/**
 * Alla nyheter (steg F9): förstasidans «Alla nyheter». Samma läsare som Nytt (ADR-0230: allmänna för alla, klubbens för dess
 * inloggade medlemmar, aldrig dolda), utan åldersgränsen, nyast först. En nyhet med länk har rubriken som länk; varje nyhet har ett
 * ankare (`#nyhet-…`) som förstasidans rutor leder till när nyheten saknar egen länk. Bilden är dekor och hämtas när den syns.
 */
export default async function NewsPage() {
  const [language, token] = await Promise.all([currentLanguage(), accountSessionToken()]);
  const text = language === "en" ? startEn : startSv;
  const items = await listNewsArchive(db, token).catch((error: unknown) => { console.error("Nyheterna kunde inte läsas", error); return []; });
  return <main className={`public-page ${styles.page}`}>
    <h1>{text.newsPageTitle}</h1>
    {items.length === 0 ? <p className={styles.empty}>{text.newsPageEmpty}</p> : <ol className={styles.list} data-testid="news-archive">
      {items.map(item => <li key={item.newsId} id={`nyhet-${item.newsId}`} className={item.imageUrl ? styles.item : `${styles.item} ${styles.noImage}`}>
        {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" decoding="async" width={item.imageWidth ?? 16} height={item.imageHeight ?? 9} />}
        <span className={styles.date}>{newsMeta(item, language)}</span>
        <h2>{!item.link ? item.title : isInternalNewsLink(item.link) ? <Link href={item.link}>{item.title}</Link>
          : <a href={item.link} rel="noopener">{item.title}</a>}</h2>
        {item.body && <p>{item.body}</p>}
      </li>)}
    </ol>}
  </main>;
}
