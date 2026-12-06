import { randomUUID } from "node:crypto";
import type { Database } from "@o-tid/database";
import type { ArchiveStore } from "./map-archive-store";
import { raceDayNow } from "./map-archive";
import {
  releaseArchiveLease, saveArchiveSummary, takeArchiveLease, type MapProjectArchiveSettings, type MapProjectArchiveSummary
} from "./map-project-archive-settings";
import { archiveHistoryRound, pendingHistory, StoreUnavailable } from "./map-project-history-archive";
import { sleepCandidates, sleepMapProject } from "./map-project-sleep";

/**
 * ADR-0233: ett varv av kartprojektens arkiv (förrådets löpare, en gång i timmen, och `map-store archive-now`). Aldrig på
 * tävlingsdygnet (ADR-0178, samma stopp som flytten till förrådet), ett varv i taget (`map_project_archive_lease`) och i små
 * omgångar: högst `HISTORY_ROWS_PER_ROUND` rader historik och fem projekt som söver. Med läget `log` räknas bara vad som
 * skulle ha flyttats. Svarar inte förrådet slutar varvet utan att något tagits bort och prövas nästa gång.
 */
export const HISTORY_ROWS_PER_ROUND = 50_000;
const HOUR = 60 * 60_000, DAY = 24 * HOUR;

export async function runMapProjectArchive(db: Database, store: ArchiveStore | null, settings: MapProjectArchiveSettings,
  options: { trigger?: MapProjectArchiveSummary["trigger"]; now?: () => Date; historyRows?: number } = {}): Promise<MapProjectArchiveSummary | null> {
  if (settings.mode === "off") return null;
  const clock = options.now ?? (() => new Date());
  const now = clock();
  const summary = { at: now.toISOString(), trigger: options.trigger ?? "RUNNER", mode: settings.mode, stopped: null as MapProjectArchiveSummary["stopped"],
    chunks: 0, rows: 0, stateBytes: 0, uploadedBytes: 0, slept: 0, sleptObjects: 0, failed: 0, errors: [] as string[] };
  const fail = (error: unknown) => {
    summary.failed += 1;
    if (summary.errors.length < 5) summary.errors.push(error instanceof Error ? error.message : String(error));
  };
  if (settings.mode === "on" && !store) return { ...summary, stopped: "NO_STORE" };
  const holder = randomUUID();
  if (!await takeArchiveLease(db, holder, now)) return { ...summary, stopped: "BUSY" };
  try {
    if (await raceDayNow(db, now)) {
      summary.stopped = "RACE_DAY";
    } else {
      const historyCutoff = new Date(now.getTime() - settings.historyHours * HOUR);
      const sleepCutoff = new Date(now.getTime() - settings.sleepDays * DAY);
      if (settings.mode === "log" || !store) {
        const pending = await pendingHistory(db, historyCutoff);
        const candidates = await sleepCandidates(db, sleepCutoff, 1000);
        summary.rows = pending.rows; summary.stateBytes = pending.stateBytes;
        summary.slept = candidates.length; summary.sleptObjects = candidates.reduce((sum, row) => sum + row.objects, 0);
      } else {
        const history = await archiveHistoryRound(db, store, historyCutoff, clock(), options.historyRows ?? HISTORY_ROWS_PER_ROUND);
        summary.chunks = history.chunks; summary.rows = history.rows; summary.stateBytes = history.stateBytes; summary.uploadedBytes = history.uploadedBytes;
        summary.failed += history.failed; summary.errors.push(...history.errors.slice(0, 5 - summary.errors.length));
        if (!history.storeDown) {
          for (const candidate of await sleepCandidates(db, sleepCutoff)) {
            try {
              const outcome = await sleepMapProject(db, store, candidate.id, sleepCutoff, clock());
              if (outcome.status === "slept") { summary.slept += 1; summary.sleptObjects += outcome.objects; summary.uploadedBytes += outcome.bytes; }
            } catch (error) {
              fail(error);
              if (error instanceof StoreUnavailable) break;
            }
          }
        }
      }
    }
    await saveArchiveSummary(db, summary, now);
    return summary;
  } finally {
    await releaseArchiveLease(db, holder);
  }
}

const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

/** Loggen för ett varv: bara antal och storlek. Tyst när ingenting hände. */
export function logMapProjectArchive(result: MapProjectArchiveSummary | null): void {
  if (!result) return;
  if (result.stopped === "NO_STORE") { console.warn("Kartprojektens arkiv: på men förrådet är inte i bruk; ingenting flyttas"); return; }
  if (result.mode === "log" && result.rows + result.slept > 0) {
    console.info(`Kartprojektens arkiv (log): skulle flytta ${result.rows} rader historik (${mb(result.stateBytes)} MB) och söva ${result.slept} projekt ` +
      `(${result.sleptObjects} objekt)`);
  } else if (result.rows + result.slept > 0) {
    console.info(`Kartprojektens arkiv: ${result.rows} rader historik i ${result.chunks} bitar (${mb(result.stateBytes)} MB ur databasen), ` +
      `${result.slept} projekt sövda (${result.sleptObjects} objekt), ${mb(result.uploadedBytes)} MB uppladdat`);
  }
  if (result.failed > 0) console.error(`Kartprojektens arkiv: ${result.failed} fel (prövas igen nästa varv): ${result.errors.join("; ")}`);
}
