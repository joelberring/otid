"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { RaceType } from "@o-tid/contracts";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { raceBackupSv } from "../../i18n/race-backup-sv";
import { raceTypeSv } from "../../i18n/race-type-sv";
import { raceBackupEn } from "../../i18n/workspace-small-en";
import { raceTypeEn } from "../../i18n/workspace-en";
import { monthHeading } from "../../lib/human-date";
import { byMonth, matchesRow, pastRows, todayRows, upcomingRows, type RaceRow } from "../../lib/hub-rows";
import { CopyRaceDialog, type CopySource } from "../copy-race-dialog";
import { useLanguage, useTexts } from "../language-provider";
import { RestoreRaceDialog } from "../restore-race-dialog";
import { Button, LinkButton, SearchField, SectionHeading } from "../ui";
import { RaceRows, TodayBar } from "./hub-parts";
import { useMyEvents } from "./use-my-events";
import styles from "./hub.module.css";

const NONE = "ingen";
const PAST_STEP = 30;

/**
 * Steg F4 (skisserna B07, B08): Träningar och tävlingar. Sök, Typ och Klubb (i adressen; i telefonen bakom «Filter»), i dag-raden,
 * Kommande och Genomförda (per månad, «Visa äldre»). Raden leder till arbetsytan; Banläggning, Resultat och Kopiera är små
 * textlänkar. «Återställ från säkerhetskopia» står under Mer.
 */
export function EventsPage() {
  const text = useTexts(hubSv, hubEn);
  const types = useTexts(raceTypeSv, raceTypeEn).types;
  const backup = useTexts(raceBackupSv, raceBackupEn);
  const language = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { events, loaded, error, reload } = useMyEvents();
  const [copySource, setCopySource] = useState<CopySource>();
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [pastShown, setPastShown] = useState(PAST_STEP);
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const type = params.get("typ") ?? "";
  const club = params.get("klubb") ?? "";
  const filterOpen = params.get("filter") === "1";

  /** Sök och filter står i adressen (ersätts, inte ett nytt steg bakåt); «Filter» i telefonen är ett eget steg. */
  const set = (changes: Record<string, string>, push = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key); }
    const href = `${pathname}${next.size ? `?${next}` : ""}`;
    if (push) router.push(href, { scroll: false }); else router.replace(href, { scroll: false });
  };

  /** Sökningen skrivs i adressen utan att sidan ritas om för varje tecken. */
  const search = (value: string) => {
    setQuery(value);
    const next = new URLSearchParams(window.location.search);
    if (value) next.set("q", value); else next.delete("q");
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  };

  const now = useMemo(() => new Date(), [events]);
  const typeOptions = useMemo(() => [...new Set(events.flatMap(event => event.races.map(race => race.raceType === "FORKED" ? "STANDARD" : race.raceType)))],
    [events]) as RaceType[];
  const clubOptions = useMemo(() => [...new Set(events.flatMap(event => event.races.flatMap(race => race.organiser ? [race.organiser] : [])))]
    .sort((left, right) => left.localeCompare(right, "sv")), [events]);
  const keep = (row: RaceRow) => matchesRow(row, query)
    && (!type || (row.race.raceType === "FORKED" ? "STANDARD" : row.race.raceType) === type)
    && (!club || (club === NONE ? !row.race.organiser : row.race.organiser === club));
  const today = todayRows(events, now).filter(keep);
  const upcoming = upcomingRows(events, now, today).filter(keep);
  const past = pastRows(events, now).filter(keep);
  const filtered = Boolean(query || type || club);

  const filters = <>
    {typeOptions.length > 1 && <label className={styles.filterSelect}><span className="visually-hidden">{text.typeFilter}</span>
      <select value={type} onChange={event => set({ typ: event.target.value })} data-testid="events-type">
        <option value="">{`${text.typeFilter}: ${text.allValues}`}</option>
        {typeOptions.map(value => <option key={value} value={value}>{`${text.typeFilter}: ${types[value].name}`}</option>)}
      </select></label>}
    {clubOptions.length > 0 && <label className={styles.filterSelect}><span className="visually-hidden">{text.clubFilter}</span>
      <select value={club} onChange={event => set({ klubb: event.target.value })} data-testid="events-club">
        <option value="">{`${text.clubFilter}: ${text.allValues}`}</option>
        {clubOptions.map(value => <option key={value} value={value}>{`${text.clubFilter}: ${value}`}</option>)}
        <option value={NONE}>{`${text.clubFilter}: ${text.noClub}`}</option>
      </select></label>}
  </>;

  return <main className={styles.page}>
    <header className={`${styles.head} ${styles.phoneHidden}`}>
      <h1 className={styles.title}>{text.eventsTitle}</h1>
      <LinkButton variant="primary" className={styles.wideFlex} href="/organizer/arrangemang/nytt" data-testid="events-new">{text.newEvent}</LinkButton>
    </header>
    {events.length > 0 && <div className={styles.filters}>
      <SearchField label={text.searchEvents} placeholder={text.searchEvents} value={query}
        onChange={event => search(event.target.value)} data-testid="events-search" />
      <span className={styles.wideFlex}>{filters}</span>
      {(typeOptions.length > 1 || clubOptions.length > 0) && <Button className={styles.narrowFlex} aria-expanded={filterOpen}
        onClick={() => filterOpen ? router.back() : set({ filter: "1" }, true)} data-testid="events-filter">{text.filter}</Button>}
    </div>}
    {filterOpen && <div className={`${styles.filters} ${styles.narrowFlex}`} data-testid="events-filter-panel">{filters}</div>}
    {error && <p role="alert">{error}</p>}
    {!loaded && <p className={styles.muted} role="status">{text.loading}</p>}
    {loaded && !error && events.length === 0 && <p className={styles.muted}>{text.noEvents}</p>}
    {loaded && filtered && today.length + upcoming.length + past.length === 0 && events.length > 0 && <p className={styles.muted} role="status">{text.noMatches}</p>}
    <TodayBar rows={today} />
    {(upcoming.length > 0 || past.length > 0) && <div className={styles.twoColumns}>
      {upcoming.length > 0 && <section aria-labelledby="events-upcoming" data-testid="events-upcoming">
        <SectionHeading id="events-upcoming" title={text.upcoming} />
        <RaceRows rows={upcoming} onCopy={setCopySource} label={text.upcoming} />
      </section>}
      {past.length > 0 && <section aria-labelledby="events-past" data-testid="events-past">
        <SectionHeading id="events-past" title={text.past} />
        {byMonth(past.slice(0, pastShown)).map(group => <div key={group.month}>
          <h3 className={styles.monthHeading}>{monthHeading(group.month, language)}</h3>
          <RaceRows rows={group.rows} past onCopy={setCopySource} month={false} />
        </div>)}
        {past.length > pastShown && <p className={styles.small}><button type="button" className={styles.textLink}
          onClick={() => setPastShown(shown => shown + PAST_STEP)} data-testid="events-older">{text.showOlder}</button></p>}
      </section>}
    </div>}
    {/* ADR-0187: en säkerhetskopia blir en ny tävling. Sällan använd, så under Mer längst ned. */}
    <details className={styles.more} data-testid="hub-more">
      <summary>{text.more}</summary>
      <div><p className={styles.muted}>{backup.restore.openHint}</p>
        <Button onClick={() => setRestoreOpen(true)}>{backup.restore.open}</Button></div>
    </details>
    <RestoreRaceDialog open={restoreOpen} onClose={() => setRestoreOpen(false)} onRestored={() => void reload()} />
    <CopyRaceDialog source={copySource} onClose={() => setCopySource(undefined)} onCopied={() => void reload()} />
  </main>;
}
