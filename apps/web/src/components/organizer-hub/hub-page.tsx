"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ClubSummary, GroupSummary, MapProjectList, NewsItem, OrganizerMyEventsResponse } from "@o-tid/contracts";
import { isInternalNewsLink } from "@o-tid/domain";
import { clubArchiveEn } from "../../i18n/club-archive-en";
import { clubArchiveSv } from "../../i18n/club-archive-sv";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { trainingGroupEn } from "../../i18n/training-group-en";
import { trainingGroupSv } from "../../i18n/training-group-sv";
import { clubRequest } from "../../lib/club-request";
import { humanDate } from "../../lib/human-date";
import { continueTarget, recentProjects, todayRows, upcomingRows } from "../../lib/hub-rows";
import { todayIn } from "../../lib/my-events-order";
import { groupRequest } from "../../lib/training-group-client";
import { mapProjectsBase } from "../../lib/map-project-client";
import { CopyRaceDialog, type CopySource } from "../copy-race-dialog";
import { useLanguage, useTexts } from "../language-provider";
import { LinkButton, ListRow, RowList, SectionHeading } from "../ui";
import { ContinueCard } from "./continue-card";
import { HubEmpty } from "./hub-empty";
import { clubThumb, MapTiles, RaceRows, TodayBar, TodayLabel, useUsedText } from "./hub-parts";
import styles from "./hub.module.css";

type Events = OrganizerMyEventsResponse["events"];

/** Rubriken med dagens datum och, på datorn, de tre sätten att skapa något (i telefonen «+» i sidhuvudet). */
export function HubHeading({ title }: { title: string }) {
  const text = useTexts(hubSv, hubEn);
  return <header className={`${styles.head} ${styles.phoneHidden}`}>
    <div><TodayLabel /><h1 className={styles.title}>{title}</h1></div>
    <nav className={styles.headActions} aria-label={text.newLabel} data-testid="hub-actions">
      <LinkButton href="/organizer/map-projects/ny">{text.newMap}</LinkButton>
      <LinkButton href="/organizer/banor#lagg-banor">{text.course}</LinkButton>
      <LinkButton href="/organizer/arrangemang/nytt">{text.newEvent}</LinkButton>
    </nav>
  </header>;
}

/**
 * Steg F4 (skisserna B01, B02, B02b): Mitt O-Tid. I dag-raden, Fortsätt där du var, Kommande, Senaste kartorna, Mina klubbar
 * (och grupperna när kontot är med i någon) och den senaste nyheten. Ett helt tomt konto får Kom igång i stället.
 */
export function HubPage({ events, eventsLoaded, eventsError, onReload, news, film, demoRace }: { events: Events; eventsLoaded: boolean;
  eventsError: string; onReload: () => void; news?: NewsItem | undefined; film?: string | undefined; demoRace?: string | undefined }) {
  const text = useTexts(hubSv, hubEn);
  const copy = useTexts(organizerSv, organizerEn);
  const groupText = useTexts(trainingGroupSv, trainingGroupEn);
  const clubText = useTexts(clubArchiveSv, clubArchiveEn);
  const language = useLanguage();
  const used = useUsedText();
  const [clubs, setClubs] = useState<ClubSummary[]>();
  const [groups, setGroups] = useState<GroupSummary[]>();
  const [projects, setProjects] = useState<MapProjectList["projects"]>();
  const [copySource, setCopySource] = useState<CopySource>();

  useEffect(() => {
    let active = true;
    void clubRequest("/api/organizer/clubs").then(result => {
      if (active) setClubs(result.status === 200 ? (result.json as { clubs: ClubSummary[] }).clubs : []);
    });
    void groupRequest("/api/organizer/groups").then(result => {
      if (active) setGroups(result.status === 200 ? (result.json as { groups: GroupSummary[] }).groups : []);
    });
    void clubRequest(mapProjectsBase).then(result => {
      if (active) setProjects(result.status === 200 ? (result.json as MapProjectList).projects : []);
    });
    return () => { active = false; };
  }, []);

  const now = useMemo(() => new Date(), [events]);
  const today = todayRows(events, now);
  const upcoming = upcomingRows(events, now, today, 5);
  const target = projects ? continueTarget(events, projects, now) : undefined;
  const recent = recentProjects(projects ?? []);
  const loaded = eventsLoaded && clubs !== undefined && projects !== undefined;
  const empty = loaded && !eventsError && events.length === 0 && projects.length === 0 && clubs.length === 0;
  const stockholmToday = todayIn("Europe/Stockholm", now);
  const freshNews = news && Date.parse(news.publishedAt) > now.getTime() - 61 * 86_400_000 ? news : undefined;

  if (empty) return <HubEmpty film={film} demoRace={demoRace} hasClub={false} />;
  return <>
    {!loaded && <p className={styles.muted} role="status">{text.loading}</p>}
    {eventsError && <p role="alert">{eventsError} <button type="button" className={styles.textLink} onClick={onReload}>{copy.refresh}</button></p>}
    <TodayBar rows={today} />
    {target && <ContinueCard target={target} />}
    <div className={styles.columns}>
      <div className={styles.main}>
        {upcoming.length > 0 && <section aria-labelledby="hub-upcoming" className={styles.phoneThree} data-testid="hub-upcoming">
          <SectionHeading id="hub-upcoming" title={text.upcoming} link={{ href: "/organizer/arrangemang",
            label: <><span className={styles.wide}>{text.allEvents}</span><span className={styles.narrow}>{text.all}</span></> }} />
          <RaceRows rows={upcoming} onCopy={setCopySource} withClub={false} label={text.upcoming} />
        </section>}
        {upcoming.length === 0 && events.length > 0 && <p className={styles.allLink}><Link href="/organizer/arrangemang">{text.allEvents} →</Link></p>}
        {recent.length > 0 && <section aria-labelledby="hub-maps" data-testid="hub-maps">
          <SectionHeading id="hub-maps" title={text.recentMaps} link={{ href: "/organizer/map-projects",
            label: <><span className={styles.wide}>{text.allMaps(projects?.length ?? 0)}</span><span className={styles.narrow}>
              {text.allShort(projects?.length ?? 0)}</span></> }} />
          <MapTiles projects={recent} compact meta={project => [project.club?.name ?? "", used(project.lastActiveAt)].filter(Boolean).join(" · ")} />
        </section>}
      </div>
      <aside className={styles.side}>
        {clubs && <section aria-labelledby="hub-clubs" data-testid="hub-clubs">
          <SectionHeading id="hub-clubs" title={text.myClubs} action={<Link className={styles.textLink} href="/organizer/clubs?ny=klubb"
            data-testid="hub-new-club">{text.newClub}</Link>} />
          {clubs.length > 0 && <RowList label={text.myClubs} className={styles.rows}>
            {clubs.map(club => <ListRow key={club.clubId} href={`/organizer/clubs/${encodeURIComponent(club.clubId)}`} title={club.name}
              thumb={clubThumb(clubs, club)} meta={[clubText.roles[club.role], text.clubLine(club.entries, club.maps ?? 0), club.pending ? text.pending(club.pending) : ""].filter(Boolean).join(" · ")} />)}
          </RowList>}
          {(!groups || groups.length === 0) && <p className={styles.small}><Link className={styles.textLink} href="/organizer/clubs?ny=grupp"
            data-testid="hub-new-group">{text.newGroup}</Link></p>}
        </section>}
        {groups && groups.length > 0 && <section aria-labelledby="hub-groups" data-testid="hub-groups">
          <SectionHeading id="hub-groups" title={text.myGroups} action={<Link className={styles.textLink} href="/organizer/clubs?ny=grupp"
            data-testid="hub-new-group">{text.newGroup}</Link>} />
          <RowList label={text.myGroups} className={styles.rows}>
            {groups.map(group => <ListRow key={group.groupId} title={group.name}
              href={group.role === "LEADER" ? `/organizer/groups/${encodeURIComponent(group.groupId)}` : `/g/${group.code}`}
              meta={`${groupText.myGroups.role[group.role]} · ${groupText.myGroups.sessions(group.sessions)}`} />)}
          </RowList>
        </section>}
        {freshNews && <section aria-labelledby="hub-news" className={styles.news} data-testid="hub-news">
          <SectionHeading id="hub-news" title={text.news} />
          <p className={styles.kicker}>{humanDate(freshNews.publishedAt.slice(0, 10), language, stockholmToday, { weekday: false })}</p>
          <p className={styles.newsTitle}>{!freshNews.link ? <Link href="/">{freshNews.title}</Link> : isInternalNewsLink(freshNews.link)
            ? <Link href={freshNews.link}>{freshNews.title}</Link> : <a href={freshNews.link} rel="noopener">{freshNews.title}</a>}</p>
        </section>}
      </aside>
    </div>
    <CopyRaceDialog source={copySource} onClose={() => setCopySource(undefined)} onCopied={onReload} />
  </>;
}
