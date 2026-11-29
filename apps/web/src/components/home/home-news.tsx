import Link from "next/link";
import type { ReactNode } from "react";
import type { NewsItem } from "@o-tid/contracts";
import { isInternalNewsLink, zonedDate } from "@o-tid/domain";
import { startEn } from "../../i18n/start-en";
import { startSv } from "../../i18n/start-sv";
import type { Language } from "../../lib/language";
import { humanDate } from "../../lib/human-date";
import { SectionHeading } from "../ui";
import styles from "./home-news.module.css";

/** Nyhetens adress: dess egen länk, annars nyheten på «Alla nyheter» (`/nytt`). */
export const newsHref = (item: NewsItem) => item.link ?? `/nytt#nyhet-${item.newsId}`;

/** Datumet som i listorna («27 nov», år när det inte är i år), med klubbens namn för en klubbnyhet. */
export function newsMeta(item: NewsItem, language: Language, now = new Date()): string {
  const today = zonedDate(now, "Europe/Stockholm");
  return [item.clubName, humanDate(zonedDate(new Date(item.publishedAt), "Europe/Stockholm"), language, today, { weekday: false })]
    .filter(Boolean).join(" · ");
}

function NewsLink({ item, className, children }: { item: NewsItem; className: string | undefined; children: ReactNode }) {
  const href = newsHref(item);
  return isInternalNewsLink(href) ? <Link className={className} href={href}>{children}</Link>
    : <a className={className} href={href} rel="noopener">{children}</a>;
}

/**
 * Nytt (steg F9, skissen E01/E02; ADR-0230): de tre senaste nyheterna som startsidan får visa (`listHomeNews`: allmänna för alla,
 * klubbens för dess medlemmar, ingen när den senaste är äldre än cirka 60 dagar) i en rad med bild, datum, rubrik och en mening;
 * hela rutan är länken. En nyhet utan bild har ingen bildruta. Inga nyheter: avsnittet visas inte. I telefonen två täta rader med
 * liten bild. Bilden är dekor (rubriken står bredvid) och hämtas först när den syns.
 */
export function HomeNews({ items, language }: { items: readonly NewsItem[]; language: Language }) {
  if (items.length === 0) return null;
  const text = language === "en" ? startEn : startSv;
  return <section className={styles.news} aria-labelledby="nytt-rubrik" data-testid="home-news">
    <SectionHeading id="nytt-rubrik" title={text.news} action={<Link className={styles.all} href="/nytt">
      <span className={styles.long}>{text.allNews}</span><span className={styles.short}>{text.all}</span></Link>} />
    <ul className={styles.list}>
      {items.map(item => <li key={item.newsId}>
        <NewsLink item={item} className={item.imageUrl ? styles.item : `${styles.item} ${styles.noImage}`}>
          {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" decoding="async" width={item.imageWidth ?? 16}
            height={item.imageHeight ?? 9} />}
          <span className={styles.date}>{newsMeta(item, language)}</span>
          <h3 className={styles.title}>{item.title}</h3>
          {item.body && <span className={styles.body}>{item.body}</span>}
          <span className={styles.arrow} aria-hidden="true">→</span>
        </NewsLink>
      </li>)}
    </ul>
  </section>;
}
