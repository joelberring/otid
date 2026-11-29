import type { ReactNode } from "react";
import Link from "next/link";

import { LinkTabs } from "../ui";
import { publicRaceSv } from "../../i18n/public-race-sv";
import { publicLinksEn, racePageEn } from "../../i18n/public-en";
import { raceHubPath } from "../../lib/public-race-format";
import type { Language } from "../../lib/language";
import styles from "./public-race.module.css";

export type RacePage = "results" | "splits" | "live" | "starts";

/**
 * Steg F6 (skisserna D05, D05b, D06, D09): huvudet på tävlingens listsidor. Datorn: «Tävlingen · Resultat» överst, tävlingens namn
 * med datumet till höger och flikarna Resultat, Sträcktider, Live och Startlista (sidor, inte vyer i sidan). Telefonen: raden
 * «‹ Tävlingen» i stället för sidhuvudet (globals.css döljer det när `main` har `data-race-subpage`) och flikarna under.
 * Sträcktider saknas när typen inte har sträcktider (stafett och rogaining) och Startlista när ingen startlista är publicerad.
 */
export function RacePageHead({ raceId, shortCode, eventName, current, language, splits = true, startList = true, meta }: {
  raceId: string; shortCode: string; eventName: string; current: RacePage; language: Language; splits?: boolean; startList?: boolean;
  meta?: ReactNode }) {
  const en = language === "en";
  const text = en ? racePageEn : publicRaceSv.page, links = en ? publicLinksEn : publicRaceSv.links;
  const hub = raceHubPath(shortCode);
  const tabs = [{ id: "results", label: links.results, href: `/results/${raceId}` },
    ...(splits ? [{ id: "splits", label: links.splits, href: `/results/${raceId}/splits` }] : []),
    { id: "live", label: links.live, href: `${hub}/live` },
    ...(startList ? [{ id: "starts", label: links.startList, href: `/starts/${raceId}` }] : [])];
  const currentLabel = tabs.find(tab => tab.id === current)?.label;
  return <div className={styles.pageHead}>
    <p className={styles.crumbs}><Link href={hub}>{eventName}</Link>{currentLabel && <> · <span>{currentLabel}</span></>}</p>
    <div className={styles.pageTitle}>
      <Link className={styles.pageBack} href={hub} aria-label={text.toHub}><span aria-hidden="true">‹</span></Link>
      <h1>{eventName}</h1>
      {meta && <p className={styles.pageMeta}>{meta}</p>}
    </div>
    <LinkTabs className={styles.pageTabs} tabs={tabs} active={current} label={text.tabs} />
  </div>;
}
