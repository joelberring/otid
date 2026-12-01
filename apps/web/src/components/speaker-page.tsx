"use client";

import { workspacePath } from "../lib/race-sections";
import { rememberCurrentPageForLogin } from "../lib/after-login";
import Link from "next/link";
import { radioControlNameEn, radioEn, speakerEn } from "../i18n/workspace-more-en";
import { LiveBadge, WorkHead } from "./ui";
import { useLanguage, useTexts } from "./language-provider";
import { useCallback, useEffect, useRef, useState } from "react";
import { administratorForestWatchResponseSchema, publicRadioResponseSchema, publicResultListResponseV7Schema, relayOverviewSchema,
  speakerBoardResponseSchema, type AdministratorForestWatchResponse, type PublicRadioResponse, type PublicResultListResponseV7, type RelayOverview,
  type SpeakerBoardResponse } from "@o-tid/contracts";
import { raceDayStarted } from "@o-tid/domain";
import { speakerSv } from "../i18n/speaker-sv";
import { radioControlName, radioSv } from "../i18n/radio-sv";
import { passageTime } from "./radio/radio-live";
import { formatClockTime, formatDuration } from "../lib/clock-time";
import { STAFF_QUERY } from "../lib/public-paths";
import { PUBLIC_WAKE_UP_PACING, startPublicResultEventStream } from "../lib/public-result-event-stream-client";
import { awaitingStartCount, classLeaders, forestByClass, isOnTheWay, latestFinishers, onTheWayKeys, radioLeaders, relayLegs, type Finisher } from "../lib/speaker";
import styles from "./speaker-page.module.css";
import { inLanguage } from "../lib/in-language";

const REFRESH_MS = 10_000;

type Data = { board: SpeakerBoardResponse; results?: PublicResultListResponseV7 | undefined; forest?: AdministratorForestWatchResponse | undefined;
  relay?: RelayOverview | undefined; radio?: PublicRadioResponse | undefined; at: string };

const duration = formatDuration;

class Unauthorized extends Error {}

/**
 * Speakersidan (ADR-0170 beslut 2): senast i mål, ledare per klass, kvar i skogen per klass och stafettlag per
 * sträcka. Uppdateras av sig själv: väckningar från resultatströmmen och ett intervall som reserv.
 */
export function SpeakerPage({ raceId }: { raceId: string }) {
  const radioText = useTexts(radioSv, radioEn);
  const controlName = useLanguage() === "en" ? radioControlNameEn : radioControlName;
  const text = useTexts(speakerSv, speakerEn);
  const [data, setData] = useState<Data>();
  const [problem, setProblem] = useState<"login" | "error" | "stale">();
  const [classFilter, setClassFilter] = useState("");
  const [online, setOnline] = useState(true);
  const loading = useRef(false), again = useRef(false);
  const etagCache = useRef(new Map<string, { etag: string; value: unknown }>());
  const base = `/api/admin/races/${encodeURIComponent(raceId)}/administrator`;

  const load = useCallback(async () => {
    if (loading.current) { again.current = true; return; }
    loading.current = true;
    try {
      const get = async <T,>(url: string, parse: (value: unknown) => T): Promise<T> => {
        const cached = etagCache.current.get(url);
        const response = await fetch(url, {
          credentials: "same-origin",
          cache: "no-store",
          ...(cached ? { headers: { "if-none-match": cached.etag } } : {})
        });
        if (response.status === 401 || response.status === 403) throw new Unauthorized();
        if (response.status === 304 && cached) {
          const nextEtag = response.headers.get("etag");
          if (nextEtag) etagCache.current.set(url, { etag: nextEtag, value: cached.value });
          return cached.value as T;
        }
        if (!response.ok) throw new Error(`Speakerunderlaget svarade ${response.status}`);
        const value = parse(await response.json());
        const etag = response.headers.get("etag");
        if (etag) etagCache.current.set(url, { etag, value });
        return value;
      };
      // Kontots session gäller speakern direkt (ADR-0173 beslut 4); alla fem oberoende anrop körs parallellt.
      const settled = await Promise.allSettled([
        get(`${base}/speaker-board`, value => speakerBoardResponseSchema.parse(value)),
        // ADR-0177 tillägg 2026-12-01: `STAFF_QUERY` får Caddy att skicka speakerns publika anrop till `web` (tävlingens instans).
        get(`/api/public/races/${encodeURIComponent(raceId)}/results?splits=0&${STAFF_QUERY}`, value => publicResultListResponseV7Schema.parse(value)),
        get(`${base}/forest-watch`, value => administratorForestWatchResponseSchema.parse(value)),
        get(`${base}/relay`, value => relayOverviewSchema.parse(value)),
        get(`/api/public/races/${encodeURIComponent(raceId)}/radio?${STAFF_QUERY}`, value => publicRadioResponseSchema.parse(value))
      ]);
      const rejected = settled.filter((item): item is PromiseRejectedResult => item.status === "rejected");
      if (rejected.length > 0) {
        const unauthorized = rejected.find(item => item.reason instanceof Unauthorized);
        throw unauthorized ? unauthorized.reason : rejected[0]!.reason;
      }
      const board = (settled[0] as PromiseFulfilledResult<SpeakerBoardResponse>).value;
      if (board.raceId !== raceId) throw new Error(inLanguage("Speakerunderlaget gäller en annan tävling", "The speaker data belongs to a different race"));
      const results = (settled[1] as PromiseFulfilledResult<PublicResultListResponseV7>).value;
      const forest = (settled[2] as PromiseFulfilledResult<AdministratorForestWatchResponse>).value;
      const relay = (settled[3] as PromiseFulfilledResult<RelayOverview>).value;
      const radio = (settled[4] as PromiseFulfilledResult<PublicRadioResponse>).value;
      setData({ board, results, forest, relay, radio, at: new Date().toISOString() });
      setProblem(undefined);
    } catch (error) {
      setProblem(error instanceof Unauthorized ? "login" : data ? "stale" : "error");
    } finally {
      loading.current = false;
      if (again.current) { again.current = false; void load(); }
    }
  }, [base, raceId, data]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void loadRef.current(); };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    const stop = startPublicResultEventStream(raceId, EventSource, refresh, PUBLIC_WAKE_UP_PACING, undefined, true);
    const network = () => setOnline(navigator.onLine);
    network();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", network); window.addEventListener("offline", network);
    return () => {
      window.clearInterval(timer); stop();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", network); window.removeEventListener("offline", network);
    };
  }, [raceId]);

  if (problem === "login") return <div className={styles.board}><p className={styles.notice} role="alert">{text.loginNeeded}{" "}
    <Link href="/organizer" onClick={rememberCurrentPageForLogin}>{text.login}</Link></p></div>;
  if (!data) return <div className={styles.board}><p className={styles.waiting} role="status">{problem === "error" ? text.loadError : text.loading}</p></div>;
  const timeZone = data.board.timeZone;
  const leaders = data.results ? classLeaders(data.results) : [];
  const shownLeaders = classFilter ? leaders.filter(row => row.className === classFilter) : leaders;
  const forest = data.forest ? forestByClass(data.forest) : [];
  const awaiting = data.forest ? awaitingStartCount(data.forest) : 0;
  const forestNotStarted = data.forest !== undefined && !raceDayStarted(data.forest.raceDate, data.forest.timeZone, new Date());
  const relay = data.relay && data.relay.classes.length > 0 ? relayLegs(data.relay) : [];
  const radio = data.radio?.enabled ? data.radio : undefined;
  const radioTop = radioLeaders(radio).filter(row => !classFilter || row.className === classFilter);
  const onTheWay = onTheWayKeys(radio);
  return <div className={styles.board}>
    {/* Steg F7 (C06): raden överst över hela bredden – «‹ tävlingen» till arbetsytan, funktionens namn och när tavlan uppdaterades. */}
    <WorkHead backHref={workspacePath(encodeURIComponent(raceId), "READOUT")} backName={data.board.eventName} backLabel={text.backTo(data.board.eventName)}
      title={text.title}>
      <p className={styles.state} role="status" data-problem={!online || problem ? "true" : undefined}>
        {!online ? text.offline : problem === "stale" ? text.stale
          : <LiveBadge>{text.updatedAt(formatClockTime(data.at, timeZone).slice(0, 5).replace(":", "."))}</LiveBadge>}
      </p>
    </WorkHead>
    <div className={styles.grid}>
      <section className={`${styles.block} ${styles.latest}`} aria-labelledby="speaker-latest">
        <h2 id="speaker-latest">{text.latestTitle}</h2>
        <Latest rows={latestFinishers(data.board, data.results)} timeZone={timeZone} />
      </section>
      <section className={styles.block} aria-labelledby="speaker-leaders">
        <div className={styles.blockHead}>
          <h2 id="speaker-leaders">{text.leadersTitle}</h2>
          <label className={styles.filter}><span>{text.classFilter}</span><select value={classFilter} onChange={event => setClassFilter(event.target.value)}>
            <option value="">{text.allClasses}</option>
            {leaders.map(row => <option key={row.className} value={row.className}>{row.className}</option>)}
          </select></label>
        </div>
        {shownLeaders.length === 0 ? <p className={styles.empty}>{text.leadersEmpty}</p> : shownLeaders.map(row =>
          <div key={row.className} className={styles.group}>
            <h3>{row.className}</h3>
            <ol className={styles.rows}>{row.leaders.map(leader => <li key={leader.publicResultId}>
              <span className={styles.place}>{text.place(leader.position)}</span>
              <span className={styles.name}>{leader.givenName} {leader.familyName}<small>{leader.organisationName ?? ""}</small></span>
              <span className={styles.time}>{duration(leader.elapsedMs)}</span>
            </li>)}</ol>
          </div>)}
      </section>
      <section className={styles.block} aria-labelledby="speaker-forest">
        <h2 id="speaker-forest">{text.forestTitle}</h2>
        {forestNotStarted ? <p className={styles.empty}>{text.forestNotStarted}</p>
          : forest.length === 0 ? <p className={styles.empty}>{text.forestEmpty}</p> : forest.map(row =>
          <div key={row.className} className={styles.group}>
            <h3>{row.className}<span className={styles.count}>{text.forestCount(row.runners.length)}</span></h3>
            <p className={styles.names}>{row.runners.map((runner, index) => <span key={runner.entryId}>{index > 0 && ", "}
              {runner.displayName}{isOnTheWay(onTheWay, row.className, runner.displayName) &&
                <strong className={styles.onTheWay}> ({radioText.speaker.onTheWay})</strong>}</span>)}</p>
          </div>)}
        {!forestNotStarted && awaiting > 0 && <p className={styles.empty} data-testid="speaker-awaiting-start">{text.forestAwaitingStart(awaiting)}</p>}
      </section>
      {radio && <section className={`${styles.block} ${styles.radioLatest}`} aria-labelledby="speaker-radio">
        <h2 id="speaker-radio">{radioText.speaker.latestTitle}</h2>
        <RadioLatest rows={radio.latest} timeZone={timeZone} />
      </section>}
      {radio && radioTop.length > 0 && <section className={`${styles.block} ${styles.radioLeaders}`} aria-label={radioText.live.title}>
        {radioTop.map(row => <div key={`${row.className}-${row.controlCode}`} className={styles.group}>
          <h3>{radioText.speaker.leadersTitle(controlName(row.controlCode, row.label))}<span className={styles.count}>{row.className}</span></h3>
          <ol className={styles.rows}>{row.leaders.map(leader => <li key={leader.publicResultId}>
            <span className={styles.place}>{text.place(leader.place!)}</span>
            <span className={styles.name}>{leader.givenName} {leader.familyName}<small>{leader.organisationName ?? ""}</small></span>
            <span className={styles.time}>{passageTime(leader, timeZone, radioText.live)}</span>
          </li>)}</ol>
        </div>)}
      </section>}
      {relay.length > 0 && <section className={`${styles.block} ${styles.relay}`} aria-labelledby="speaker-relay">
        <h2 id="speaker-relay">{text.relayTitle}</h2>
        {relay.map(row => <div key={row.raceClass.id} className={styles.group}>
          <h3>{row.raceClass.name}<span className={styles.count}>{text.relayFinished(row.finished.length)}</span></h3>
          {row.legs.map(leg => <p key={leg.leg} className={styles.names}><strong>{text.relayOut(leg.leg, leg.out.length)}</strong>
            {leg.out.length > 0 && <> · {leg.out.map(team => text.team(team.number, team.name)).join(", ")}</>}</p>)}
          {row.finished.length > 0 && <ol className={styles.rows}>{row.finished.slice(0, 3).map(team => <li key={team.id}>
            <span className={styles.place}>{team.position ? text.place(team.position) : ""}</span>
            <span className={styles.name}>{text.team(team.number, team.name)}<small>{team.organisationName ?? ""}</small></span>
            <span className={styles.time}>{team.elapsedMs !== null ? duration(team.elapsedMs) : text.noTime}</span>
          </li>)}</ol>}
        </div>)}
      </section>}
    </div>
  </div>;
}

/** Senast i mål: klockslag, namn och klubb, klass, tid eller status och placering. */
function Latest({ rows, timeZone }: { rows: Finisher[]; timeZone: string }) {
  const text = useTexts(speakerSv, speakerEn);
  if (rows.length === 0) return <p className={styles.empty}>{text.latestEmpty}</p>;
  return <table className={styles.table}>
    <thead><tr><th scope="col">{text.columns.time}</th><th scope="col">{text.columns.name}</th><th scope="col">{text.columns.className}</th>
      <th scope="col" className={styles.result}>{text.columns.result}</th><th scope="col" className={styles.place}>{text.columns.place}</th></tr></thead>
    <tbody>{rows.map(row => {
      const status = row.state === "ACTIVE_RESULT" ? row.result.status : undefined;
      const elapsed = row.state === "ACTIVE_RESULT" && "elapsedMs" in row.result ? row.result.elapsedMs : undefined;
      return <tr key={`${row.slot}-${row.selectedRevision}`} data-status={status}>
        <td className={styles.clock}>{formatClockTime(row.registeredAt, timeZone).slice(0, 5).replace(":", ".")}</td>
        <td className={styles.name}>{row.givenName} {row.familyName}<small>{row.organisationName ?? ""}</small></td>
        <td className={styles.className}>{row.className}{row.relay && <small>{text.relayLeg(row.relay.teamNumber, row.relay.teamName,
          row.relay.leg, row.relay.variantCode, row.relay.restarted)}</small>}</td>
        <td className={styles.result}>{status === "OK" && elapsed !== undefined ? <span className={styles.time}>{duration(elapsed)}</span>
          : <span className={styles.status}><span aria-hidden="true">{status === "MP" || status === "DSQ" ? "✕ " : ""}</span>
            {status ? text.statuses[status] : text.noResult}</span>}</td>
        <td className={styles.place}>{row.position ? text.place(row.position) : ""}</td>
      </tr>;
    })}</tbody>
  </table>;
}

/** Senaste radiostämplingarna (ADR-0172 beslut 5): klockslag, löpare, klass, kontroll, tid sedan start och placering där. */
function RadioLatest({ rows, timeZone }: { rows: PublicRadioResponse["latest"]; timeZone: string }) {
  const radioText = useTexts(radioSv, radioEn);
  const controlName = useLanguage() === "en" ? radioControlNameEn : radioControlName;
  const text = useTexts(speakerSv, speakerEn);
  if (rows.length === 0) return <p className={styles.empty}>{radioText.speaker.latestEmpty}</p>;
  return <table className={`${styles.table} ${styles.radioTable}`}>
    <tbody>{rows.slice(0, 12).map(row => <tr key={`${row.publicResultId}-${row.controlCode}`}>
      <td className={styles.clock}>{row.passedAt ? formatClockTime(row.passedAt, timeZone) : ""}</td>
      <td className={styles.name}>{row.givenName} {row.familyName}<small>{radioText.live.passed(controlName(row.controlCode, row.label))}
        {row.organisationName ? ` · ${row.organisationName}` : ""}</small></td>
      <td className={styles.className}>{row.className}</td>
      <td className={styles.result}><span className={styles.time}>{passageTime(row, timeZone, radioText.live)}</span></td>
      <td className={styles.place}>{row.place ? text.place(row.place) : ""}</td>
    </tr>)}</tbody>
  </table>;
}
