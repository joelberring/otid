"use client";

import Link from "next/link";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { useTexts } from "../language-provider";
import styles from "./hub.module.css";

/**
 * Steg F4: «+» i telefonens sidhuvud leder hit (`/organizer/nytt`), en egen sida så att bakåtknappen stänger den: Ny karta,
 * Lägg banor och Ny träning eller tävling som rader.
 */
export function NewChoicesPage() {
  const text = useTexts(hubSv, hubEn);
  const rows = [
    { key: "event", href: "/organizer/arrangemang/nytt", title: text.newEvent, help: text.newHelp.event },
    { key: "course", href: "/organizer/banor#lagg-banor", title: text.course, help: text.newHelp.course },
    { key: "map", href: "/organizer/map-projects/ny", title: text.newMap, help: text.newHelp.map }
  ];
  return <main className={styles.page}>
    <h1 className={styles.title}>{text.newLabel}</h1>
    <ul className={styles.choiceRows} data-testid="new-choices">
      {rows.map(row => <li key={row.key}><Link href={row.href} data-testid={`new-${row.key}`}>
        <span><strong>{row.title}</strong><small>{row.help}</small></span></Link></li>)}
    </ul>
  </main>;
}
