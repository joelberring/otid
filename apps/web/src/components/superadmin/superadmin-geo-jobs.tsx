"use client";

import { useEffect, useState } from "react";
import { superadminGeoJobsSchema, type SuperadminGeoJob, type SuperadminGeoJobs } from "@o-tid/contracts";
import { superadminEn } from "../../i18n/superadmin-en";
import { superadminSv } from "../../i18n/superadmin-sv";
import { accountRequest } from "../../lib/account-client";
import { useLocale, useTexts } from "../language-provider";
import { Button, EmptyState, Notice, numeric, Table } from "../ui";
import styles from "../account-pages.module.css";

/** Körtiden i hela minuter: start till slut, eller till nu för en pågående. */
function runMinutes(job: SuperadminGeoJob, now: number): number | undefined {
  if (!job.startedAt) return undefined;
  const end = job.finishedAt ? Date.parse(job.finishedAt) : now;
  return Math.max(0, Math.round((end - Date.parse(job.startedAt)) / 60_000));
}

/**
 * Ägaren 2026-12-01 («servern går igång ibland och någon gör kartor – går det att se vilka?»): laserkörningarna på
 * superadminsidan. Bara läsning: körningar som pågår eller väntar med konto och kartprojekt, geo-servrarna som finns,
 * varje kontos månad och de senaste körningarna. Servern kontrollerar superadmin i varje anrop.
 */
export function SuperadminGeoJobs() {
  const all = useTexts(superadminSv, superadminEn);
  const text = all.geo;
  const locale = useLocale();
  const dateTime = (value: string) => new Date(value).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  const [data, setData] = useState<SuperadminGeoJobs>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const response = await accountRequest("/api/superadmin/geo-jobs");
      const parsed = superadminGeoJobsSchema.safeParse(response.json);
      if (response.status !== 200 || !parsed.success) { setFailed(true); return; }
      setFailed(false);
      setData(parsed.data);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);

  const now = data ? Date.parse(data.generatedAt) : Date.now();
  const who = (row: { email: string | null; displayName: string | null }) => row.email === null ? <span className={styles.muted}>{text.removedAccount}</span>
    : <>{row.displayName ? <>{row.displayName}<br /></> : null}<span className={styles.muted}>{row.email}</span></>;
  const status = (job: SuperadminGeoJob) => <span className={styles.badge} data-tone={job.status === "FAILED" ? "attention" : undefined}
    title={job.error ?? undefined}>{text.status[job.status] ?? job.status}</span>;
  const jobRow = (job: SuperadminGeoJob) => {
    const minutes = runMinutes(job, now);
    return <tr key={job.jobId}>
      <td className={styles.nowrap}>{dateTime(job.createdAt)}</td>
      <td>{who(job)}</td>
      <td>{job.projectName}</td>
      <td>{job.name ?? text.kind[job.kind] ?? job.kind}{job.kind !== "PULLAUTIN" ? ` (${text.kind[job.kind] ?? job.kind})` : null}</td>
      <td>{status(job)}{job.error ? <><br /><span className={styles.muted}>{job.error}</span></> : null}</td>
      <td className={numeric}>{job.tiles}</td>
      <td className={styles.nowrap}>{minutes === undefined ? "–" : text.minutes(minutes)}</td>
      <td className={styles.muted}>{job.worker ?? "–"}</td>
    </tr>;
  };
  const jobTable = (jobs: readonly SuperadminGeoJob[], label: string) => <Table scroll aria-label={label}>
    <thead><tr><th>{text.columns.when}</th><th>{text.columns.account}</th><th>{text.columns.project}</th><th>{text.columns.run}</th>
      <th>{text.columns.status}</th><th className={numeric}>{text.columns.tiles}</th><th>{text.columns.time}</th><th>{text.columns.server}</th></tr></thead>
    <tbody>{jobs.map(jobRow)}</tbody>
  </Table>;

  return <div className={styles.stack} data-testid="superadmin-geo-jobs">
    <div className={styles.toolbar}>
      <Button variant="secondary" disabled={busy} onClick={() => void load()}>{text.refresh}</Button>
      {data && <span className={styles.muted} role="status">{text.updated(dateTime(data.generatedAt))}</span>}
    </div>
    {!data && !failed && <p role="status">{text.loading}</p>}
    {failed && <Notice tone="error" role="alert">{text.failed}</Notice>}
    {data && <>
      {data.raceBlock && <Notice tone="info" role="status" data-testid="superadmin-geo-race-block">{text.raceBlock(data.raceBlock.clock)}</Notice>}
      <section className={styles.stack} aria-labelledby="superadmin-geo-active">
        <h3 id="superadmin-geo-active">{text.activeTitle}</h3>
        {data.servers.length === 0 ? <p className={styles.muted}>{text.serversEmpty}</p>
          : <ul aria-label={text.serversTitle}>{data.servers.map(server => <li key={server.name}>
            {text.server(server.name, server.serverType, text.serverStatus[server.status] ?? server.status)}
            {server.lastJobAt ? <span className={styles.muted}> · {text.lastJob(dateTime(server.lastJobAt))}</span> : null}
          </li>)}</ul>}
        {data.active.length === 0 ? <EmptyState title={text.activeEmpty} /> : jobTable(data.active, text.activeTitle)}
      </section>
      <section className={styles.stack} aria-labelledby="superadmin-geo-month">
        <h3 id="superadmin-geo-month">{text.monthTitle}</h3>
        {data.month.length === 0 ? <EmptyState title={text.monthEmpty} /> : <Table scroll aria-label={text.monthTitle}>
          <thead><tr><th>{text.columns.account}</th><th className={numeric}>{text.columns.jobs}</th><th className={numeric}>{text.columns.failed}</th>
            <th className={numeric}>{text.columns.tiles}</th><th>{text.columns.minutes}</th><th>{text.columns.last}</th></tr></thead>
          <tbody>{data.month.map(row => <tr key={row.accountId ?? "removed"}>
            <th scope="row">{who(row)}</th>
            <td className={numeric}>{row.jobs}</td>
            <td className={numeric}>{row.failed}</td>
            <td className={numeric}>{row.tiles}</td>
            <td className={styles.nowrap}>{text.minutes(row.minutes)}</td>
            <td className={styles.nowrap}>{dateTime(row.lastAt)}</td>
          </tr>)}</tbody>
        </Table>}
      </section>
      <section className={styles.stack} aria-labelledby="superadmin-geo-recent">
        <h3 id="superadmin-geo-recent">{text.recentTitle}</h3>
        {data.recent.length === 0 ? <EmptyState title={text.recentEmpty} /> : jobTable(data.recent, text.recentTitle)}
      </section>
    </>}
  </div>;
}
