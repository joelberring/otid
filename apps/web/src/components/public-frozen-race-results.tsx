import type { PublicFrozenRaceResultsResponse } from "@o-tid/contracts";
import React from "react";
import { frozenResultsEn, frozenResultsSv, publicResultEn, publicResultSv } from "../i18n/public-en";
import { pickTexts, type Language } from "../lib/language";
import { formatDuration } from "../lib/clock-time";
import { formatRaceInstant } from "../lib/public-race-format";
import { Facts, Table, numeric } from "./ui";
import Link from "next/link";

function duration(milliseconds: number | null) {
  if (milliseconds === null) return "–";
  return formatDuration(milliseconds);
}

function resultClass(status: PublicFrozenRaceResultsResponse["results"][number]["status"]): string {
  if (status === "OK") return "result-ok";
  if (status === "MP") return "result-mp";
  if (status === "DSQ") return "result-dsq";
  if (status === "DNF") return "result-dnf";
  if (status === "OOC") return "result-ooc";
  return "result-dns";
}

/**
 * Fastställda resultat (översynen 2026-11-10, E). Översynen 2026-11-29 (B4): tidpunkten i definitionsrutan, datum som man säger det.
 * Slutverifieringen 2026-11-29: en tabell per klass med raderna som i resultatlistan (placering, namn med klubb, tid med efter, status),
 * också i telefonen – inga kort per löpare (docs/form.md «Tabeller»).
 */
export function PublicFrozenRaceResults({ raceId, result, language = "sv" }: { raceId: string; result: PublicFrozenRaceResultsResponse;
  language?: Language }) {
  const frozen = pickTexts(language, frozenResultsSv, frozenResultsEn), text = pickTexts(language, publicResultSv, publicResultEn);
  const classes = new Map<string, PublicFrozenRaceResultsResponse["results"]>();
  for (const row of result.results) classes.set(row.className, [...classes.get(row.className) ?? [], row]);
  return <section className="public-frozen-race-results" aria-label={frozen.heading}>
    <h2>{frozen.heading}</h2>
    <Facts items={[{ key: "at", label: frozen.finalizedAt, value: formatRaceInstant(result.finalizedAt, "Europe/Stockholm", language) },
      { key: "count", label: frozen.participant, value: String(result.results.length) }]} />
    <p><Link href={`/results/${raceId}`}>{frozen.live}</Link></p>
    {[...classes].map(([className, rows]) => <section key={className} className="public-frozen-class" aria-label={`${frozen.className} ${className}`}>
      <h3>{className}</h3>
      <Table><thead><tr>
        <th className={numeric}>{text.position}</th><th>{frozen.participant}</th><th className={numeric}>{text.time}</th><th>{text.status}</th>
      </tr></thead><tbody>{rows.map((row, index) => <tr key={`${row.familyName}:${row.givenName}:${index}`}>
        <td className={numeric}>{row.position ?? ""}</td>
        <td className="public-frozen-name">{row.givenName} {row.familyName}{row.organisationName && <small>{row.organisationName}</small>}</td>
        <td className={numeric}>{duration(row.elapsedMs)}{row.timeBehindMs !== null && row.timeBehindMs > 0 &&
          <small aria-label={`${text.behind} +${duration(row.timeBehindMs)}`}>+{duration(row.timeBehindMs)}</small>}</td>
        <td className={resultClass(row.status)}>{text.statusLabels[row.status]}</td>
      </tr>)}</tbody></Table>
    </section>)}
  </section>;
}
