"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { newsListSchema, type ClubMapView, type NewsItem } from "@o-tid/contracts";
import { isInternalNewsLink } from "@o-tid/domain";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { clubBase, clubRequest } from "../../lib/club-request";
import { humanDate } from "../../lib/human-date";
import { todayIn } from "../../lib/my-events-order";
import { useLanguage, useTexts } from "../language-provider";
import { SectionHeading } from "../ui";
import styles from "./club-archive.module.css";

/**
 * Steg F4 (skissen B09): sidospalten på klubbsidans flik Träningar, på datorn. Klubbens två senaste kartor (länk till fliken Kartor)
 * och den senaste klubbnyheten. Klubbens fästa text finns inte än, så den rutan står inte här. Tomma delar döljs.
 */
export function ClubSide({ clubId, maps, onMaps }: { clubId: string; maps: readonly ClubMapView[]; onMaps: () => void }) {
  const text = useTexts(hubSv, hubEn);
  const language = useLanguage();
  const [news, setNews] = useState<NewsItem>();
  useEffect(() => {
    let active = true;
    void clubRequest(`${clubBase(clubId)}/news`).then(response => {
      const parsed = newsListSchema.safeParse(response.json);
      if (active && response.status === 200 && parsed.success) setNews(parsed.data.items.find(item => !item.hidden));
    });
    return () => { active = false; };
  }, [clubId]);
  const latest = [...maps].sort((left, right) => latestDate(right).localeCompare(latestDate(left))).slice(0, 2);
  if (latest.length === 0 && !news) return null;
  return <aside className={styles.side} data-testid="club-side">
    {latest.length > 0 && <section aria-labelledby="club-side-maps">
      <SectionHeading id="club-side-maps" title={text.clubMaps} action={<button type="button" className={styles.sideLink} onClick={onMaps}>
        {text.allShort(maps.length)} <span aria-hidden="true">→</span></button>} />
      <ul className={styles.sideMaps}>{latest.map(map => <li key={map.mapId}><button type="button" onClick={onMaps}>
        <strong>{map.name}</strong>{map.years && <span>{map.years.from === map.years.to ? map.years.to : `${map.years.from}–${map.years.to}`}</span>}
      </button></li>)}</ul>
    </section>}
    {news && <section aria-labelledby="club-side-news">
      <SectionHeading id="club-side-news" title={text.clubNews} />
      <p className={styles.sideDate}>{humanDate(news.publishedAt.slice(0, 10), language, todayIn("Europe/Stockholm", new Date()), { weekday: false })}</p>
      <p className={styles.sideNews}>{!news.link ? news.title : isInternalNewsLink(news.link) ? <Link href={news.link}>{news.title}</Link>
        : <a href={news.link} rel="noopener">{news.title}</a>}</p>
    </section>}
  </aside>;
}

function latestDate(map: ClubMapView): string {
  return map.versions.map(version => version.uploadedAt).sort().at(-1) ?? "";
}
