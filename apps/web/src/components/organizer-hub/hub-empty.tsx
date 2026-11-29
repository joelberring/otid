"use client";

import Link from "next/link";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { HelpLink } from "../help/help-panel";
import { useTexts } from "../language-provider";
import { LinkButton, RowList, SectionHeading } from "../ui";
import { ClubStep } from "../club-affiliation/club-step";
import styles from "./hub.module.css";

/**
 * Tomt konto (skissen B02b; ersätter Kom igång i navet från översynen 2026-11-17): «Kom igång på tio minuter» med tre steg (det
 * första är nu), «Lägg banor» och filmen eller guiden, och «Mer du kan göra» som rader. Klubbfrågan för nya konton står under.
 */
export function HubEmpty({ film, demoRace, hasClub }: { film?: string | undefined; demoRace?: string | undefined; hasClub: boolean }) {
  const text = useTexts(hubSv, hubEn);
  const hub = useTexts(organizerSv, organizerEn).hub;
  const more = [
    { key: "map", href: "/organizer/map-projects/ny", ...text.moreRows.map },
    ...(hasClub ? [] : [{ key: "club", href: "/organizer/clubs", ...text.moreRows.club }]),
    ...(demoRace ? [{ key: "demo", href: demoRace, ...text.moreRows.demo }] : [])
  ];
  return <div className={styles.empty} data-testid="hub-start">
    <section aria-labelledby="hub-start-title">
      <p className={styles.kicker}>{text.welcome}</p>
      <h2 id="hub-start-title" className={styles.startTitle}>{text.getStarted}</h2>
      <ol className={styles.steps}>
        {text.steps.map((step, index) => <li key={step.title} data-testid={`hub-start-step-${index + 1}`}>
          <span className={styles.stepNumber} data-state={index === 0 ? "now" : "todo"} aria-hidden="true">{index + 1}</span>
          <span><strong>{step.title}</strong><span className={styles.stepHelp}>{step.help}</span></span>
        </li>)}
      </ol>
      <div className={styles.startActions}>
        <LinkButton variant="primary" href="/organizer/banor#lagg-banor" data-testid="hub-start-course">{text.course}</LinkButton>
        {film ? <LinkButton href={film}>{text.seeFilm}</LinkButton>
          : <span className={styles.guide}><HelpLink article="kom-igang-traning" label={hub.gettingStarted} /></span>}
      </div>
    </section>
    <section aria-labelledby="hub-more-title">
      <SectionHeading id="hub-more-title" title={text.moreToDo} />
      <RowList className={styles.moreRows}>
        {more.map(row => <li key={row.key}>
          <Link href={row.href} data-testid={`hub-more-${row.key}`}><strong>{row.title}</strong><span>{row.help}</span></Link></li>)}
      </RowList>
    </section>
    <ClubStep skip={hasClub} />
  </div>;
}
