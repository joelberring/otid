"use client";

import { useEffect, useMemo, useState } from "react";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { raceTypeEn } from "../../i18n/workspace-en";
import { COURSE_TAB_HASH } from "../../lib/app-tabs";
import { canSetCourses, courseSettingHref, mapStem, pastRows, upcomingRows, type RaceRow } from "../../lib/hub-rows";
import { useTexts } from "../language-provider";
import { Button, DateTile, ListHeading, ListRow, RowList } from "../ui";
import { rowName } from "./hub-parts";
import { QuickCourse } from "./quick-course";
import { useCreateRace } from "./use-create-race";
import { useMyEvents } from "./use-my-events";
import styles from "./hub.module.css";

/**
 * Steg F4: Banor (`/organizer/banor`). Loppen där kontot lägger banor under «Kommande» (närmast först) och «Tidigare» (senaste
 * först), med året i datumbrickan när loppet inte är i år; raden öppnar banläggningen. «Lägg banor»
 * överst öppnar panelen som skapar en träning i dag och går direkt till banläggningen (som förut i Mitt O-Tid, `#lagg-banor`).
 */
export function CoursesPage() {
  const text = useTexts(hubSv, hubEn);
  const copy = useTexts(organizerSv, organizerEn);
  const types = useTexts(raceTypeSv, raceTypeEn).types;
  const { session, events, loaded, error } = useMyEvents();
  const creating = useCreateRace(session);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const follow = () => { if (window.location.hash === COURSE_TAB_HASH) setOpen(true); };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  const now = useMemo(() => new Date(), [events]);
  const upcoming = upcomingRows(events, now).filter(canSetCourses);
  const past = pastRows(events, now).filter(canSetCourses);
  const list = (rows: readonly RaceRow[], id: string, title: string) => rows.length > 0 && <section aria-labelledby={id}>
    <ListHeading id={id}>{title}</ListHeading>
    <RowList testId={`${id}-list`} label={title}>
      {rows.map(row => <ListRow key={row.race.raceId} href={courseSettingHref(row)} date={<DateTile date={row.race.raceDate} />}
        title={rowName(row, copy.raceNumber)} testId="course-row"
        meta={[types[row.race.raceType].name, row.race.mapName ? mapStem(row.race.mapName) : "",
          row.race.courseCount ? text.courseCount(row.race.courseCount) : "", row.race.courseSetting === "MAP" ? text.mapErrors : ""]
          .filter(Boolean).join(" · ")} />)}
    </RowList>
  </section>;
  return <main className={styles.page}>
    <header className={styles.head}>
      <div><h1 className={styles.title}>{text.coursesTitle}</h1><p className={styles.lead}>{text.coursesHint}</p></div>
      <Button variant="primary" aria-expanded={open} aria-controls="lagg-banor" onClick={() => setOpen(value => !value)}
        data-testid="hub-course">{text.course}</Button>
    </header>
    {open && session && !creating.attempt && <QuickCourse events={events} busy={creating.busy || creating.enteringRaceId !== undefined}
      onOpen={raceId => creating.enterRace(raceId, "course-setting")} onCreate={(name, organisationId) => void creating.createQuick(name, organisationId)}
      onClose={() => setOpen(false)} />}
    {creating.attempt && <p role="alert">{copy.createUnconfirmed} <a href="/organizer/arrangemang/nytt">{text.createTitle}</a></p>}
    <p className={styles.message} role="status" aria-live="polite">{creating.message}</p>
    {error && <p role="alert">{error}</p>}
    {!loaded && <p className={styles.muted} role="status">{text.loading}</p>}
    {loaded && !error && upcoming.length + past.length === 0 && <p className={styles.muted}>{text.noCourses}</p>}
    {list(upcoming, "courses-upcoming", text.upcoming)}
    {list(past, "courses-earlier", text.earlier)}
  </main>;
}
