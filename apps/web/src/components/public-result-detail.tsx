"use client";

import { publicResultDetailResponseSchema, type PublicResultDetailResponse } from "@o-tid/contracts";
import { courseVariantsEn } from "../i18n/workspace-tools-en";
import React, { useEffect, useRef, useState } from "react";
import { courseVariantsSv } from "../i18n/course-variants-sv";
import { useListTexts } from "./lists/use-list-texts";
import { publicResultEn, publicResultSv } from "../i18n/public-en";
import { useTexts } from "./language-provider";
import { startPublicResultEventStream } from "../lib/public-result-event-stream-client";
import { anyStale, staleRetryMs } from "../lib/public-stale";
import { STALE_RETRY_MS, timerShouldFetch } from "../lib/use-public-race-data";
import { formatDuration } from "../lib/clock-time";
import { forkingSv } from "../i18n/forking-sv";
import { forkingEn } from "../i18n/forking-en";
import { RunnerForking } from "./forking/runner-forking";
import { PublicRunnerControlMap } from "./control-map/runner-control-map";
import { Facts } from "./ui";
import { PublicRouteUpload } from "./public-route-upload";

function duration(milliseconds?: number) {
  if (milliseconds === undefined) return "–";
  return formatDuration(milliseconds);
}

function resultClass(status: PublicResultDetailResponse["result"]["status"]): string {
  if (status === "OK") return "result-ok";
  if (status === "MP") return "result-mp";
  if (status === "DSQ") return "result-dsq";
  if (status === "DNF") return "result-dnf";
  if (status === "OOC") return "result-ooc";
  if (status === "NT") return "result-nt";
  return "result-dns";
}

export function PublicResultDetail({ raceId, publicResultId, initial, routeUpload = false }: {
  raceId: string; publicResultId: string; initial: PublicResultDetailResponse;
  /** Ägaren 2026-12-06: «Ladda upp GPS-spår (GPX)» utan inloggning; bara när tävlingen är publicerad (inte i förhandsvisningen). */
  routeUpload?: boolean;
}) {
  const variantText = useTexts(courseVariantsSv, courseVariantsEn);
  const text = useTexts(publicResultSv, publicResultEn), listTexts = useListTexts(), forking = useTexts(forkingSv, forkingEn);
  const [response, setResponse] = useState(initial);
  const [unavailable, setUnavailable] = useState(false);
  const [showForking, setShowForking] = useState(false);
  const refreshInFlight = useRef(false);
  useEffect(() => {
    let disposed = false;
    let cached: { url: string; etag: string; value: PublicResultDetailResponse } | undefined;
    const url = `/api/public/races/${raceId}/results/${publicResultId}`;
    const refresh = async () => {
      if (disposed || refreshInFlight.current) return;
      refreshInFlight.current = true;
      lastFetch = Date.now();
      try {
        const result = await fetch(url, cached && cached.url === url
          ? { cache: "no-store", headers: { "if-none-match": cached.etag } }
          : { cache: "no-store" });
        // Steg 54: många besökare (503) – raden som visas ligger kvar, nytt försök efter Retry-After.
        const busy = result.status === 503 ? (Number(result.headers.get("retry-after")) || 3) * 1_000 : undefined;
        const notModified = result.status === 304 && cached !== undefined && cached.url === url;
        if (busy === undefined && !notModified && !result.ok) { cached = undefined; if (!disposed) setUnavailable(true); return; }
        if ((busy !== undefined || anyStale(result)) && retry === undefined) {
          retry = window.setTimeout(() => { retry = undefined; if (document.visibilityState === "visible") void refresh(); },
            (busy ?? staleRetryMs(result) ?? STALE_RETRY_MS.minMs) + Math.random() * STALE_RETRY_MS.spreadMs);
        }
        if (busy !== undefined) return;
        if (notModified) {
          const nextEtag = result.headers.get("etag");
          if (nextEtag && cached) cached = { ...cached, etag: nextEtag };
          if (!disposed) setUnavailable(false);
          return;
        }
        const parsed = publicResultDetailResponseSchema.safeParse(await result.json());
        if (!parsed.success) { cached = undefined; if (!disposed) setUnavailable(true); return; }
        const etag = result.headers.get("etag");
        cached = etag ? { url, etag, value: parsed.data } : undefined;
        if (disposed) return;
        setResponse(parsed.data); setUnavailable(false);
      } catch {
        // Keep the last verified public result visible until the next poll.
      } finally {
        refreshInFlight.current = false;
      }
    };
    // Steg 51: med öppen resultatström hämtar sidan av sig själv bara som reserv (`timerShouldFetch`).
    let streamOpen = false, lastFetch = 0, retry: number | undefined;
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (timerShouldFetch(streamOpen, lastFetch, Date.now(), 5_000)) void refresh();
    }, 5_000);
    const stopEventStream = typeof window.EventSource === "function"
      ? startPublicResultEventStream(raceId, window.EventSource, onVisible, undefined, (open) => { streamOpen = open; })
      : undefined;
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      window.clearInterval(timer); window.clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      stopEventStream?.();
    };
  }, [raceId, publicResultId]);
  if (unavailable) return <p role="alert">{text.unavailable}</p>;
  const { result } = response;
  const hasTimeBehind = "timeBehindMs" in result && result.timeBehindMs !== undefined;
  // Rogaining (ADR-0170 beslut 5): summan i stället för tid efter, och de räknade kontrollerna.
  const rogaining = "rogaining" in result ? result.rogaining : undefined;
  return <article className="public-result-detail">
    <header><p className="muted">{result.className}{"courseVariantCode" in result && result.courseVariantCode && ` · ${variantText.variantShort(result.courseVariantCode)}`}</p><h2>{result.givenName} {result.familyName}</h2>{result.organisationName && <p>{result.organisationName}</p>}</header>
    {/* Översynen 2026-11-29 (B4): placering, status, tid och efter i definitionsrutan (docs/form.md). */}
    <Facts columns={4} testId="public-result-facts" items={[
      { key: "position", label: text.position, value: "position" in result ? String(result.position ?? "–") : "–" },
      { key: "status", label: text.status, value: <span className={resultClass(result.status)}>{text.statusLabels[result.status]}<br />
        <small>{text.reasonLabels[result.reason]}</small></span> },
      { key: "time", label: text.time, value: "elapsedMs" in result ? duration(result.elapsedMs) : "–" },
      rogaining ? { key: "total", label: listTexts.results.total, value: <>{listTexts.results.pointsShort(rogaining.total)}<br />
        <small>{listTexts.results.points} {rogaining.controlPoints} · {listTexts.results.penalty} {rogaining.penalty}</small></> }
        : { key: "behind", label: text.behind, value: hasTimeBehind ? `+${duration(result.timeBehindMs)}` : "–" }]} />
    {rogaining && rogaining.controls.length > 0 && <p><strong>{listTexts.results.scoredControls}:</strong> {rogaining.controls
      .map(control => listTexts.results.scoredControl(control.controlCode, control.points)).join(", ")}</p>}
    {"missingControls" in result && result.missingControls.length > 0 && <p><strong>{text.missing}:</strong> {result.missingControls.join(", ")}</p>}
    {"extraPunches" in result && result.extraPunches.length > 0 && <p><strong>{text.extra}:</strong> {result.extraPunches.join(", ")}</p>}
    {/* Steg 49: gafflad klass: banbilden med löparens variant ("Visa gafflingar"). */}
    {response.classCourse?.forking && "courseVariantCode" in result && result.courseVariantCode && <section className="public-result-forking">
      <button type="button" className="secondary" aria-pressed={showForking} onClick={() => setShowForking(!showForking)}>{forking.showForking}</button>
      {showForking && <RunnerForking view={response.classCourse.forking} code={result.courseVariantCode}
        name={`${result.givenName} ${result.familyName}`} compact={false} />}
    </section>}
    {/* Steg 52: löparens bana på kartan, bara när banorna är publika (ADR-0176). */}
    {response.controlMap && <PublicRunnerControlMap raceId={raceId} publicResultId={publicResultId} />}
    {"splits" in result && result.splits && result.splits.length > 0 && <details><summary>{text.showSplits}</summary><ol>
      {result.splits.map((split) => <li key={`${split.controlCode}:${split.occurrence}`}>
        <span><strong>{text.control}</strong> {split.controlCode}{split.occurrence > 1 ? ` (${split.occurrence})` : ""}</span>
        <span><strong>{text.leg}</strong> {duration(split.legMs)}</span>
        <span><strong>{text.total}</strong> {duration(split.elapsedMs)}</span>
      </li>)}
    </ol></details>}
    {routeUpload && <PublicRouteUpload raceId={raceId} publicResultId={publicResultId} className={result.className} />}
  </article>;
}
