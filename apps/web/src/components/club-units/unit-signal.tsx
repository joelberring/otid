"use client";

import { clubUnitsEn } from "../../i18n/club-units-en";
import { clubUnitsSv } from "../../i18n/club-units-sv";
import { stationsSv } from "../../i18n/stations-sv";
import { stationsEn } from "../../i18n/workspace-small-en";
import { attentionLabel, formatActive } from "../../lib/club-device-check";
import type { StationReadProblem } from "../../lib/station-read-runner";
import { itemAttention, unitChanges, type BatchAttention, type BatchItem, type UnitChange, type UnitCheck } from "../../lib/unit-batch";
import { useTexts } from "../language-provider";
import { Notice } from "../ui";
import styles from "./club-units.module.css";

type Texts = ReturnType<typeof useClubTexts>;
const useClubTexts = () => ({ text: useTexts(clubUnitsSv, clubUnitsEn), stations: useTexts(stationsSv, stationsEn) });

/** En ändring i ord: «AIR+ på», «aktiv tid 4 h», «aktiv tid var redan 4 h», «klockan ställd (+0,0 s)». */
function changeText({ text }: Texts, change: UnitChange): string {
  switch (change.kind) {
    case "air":
      return change.state === "changed" ? text.change.airPlus(change.on) : change.state === "already" ? text.change.airPlusAlready(change.on)
        : change.state === "skipped" ? text.change.airPlusSkipped[change.skip ?? "no-air"] : text.change.airPlusFailed;
    case "clock": return change.state === "changed" ? text.change.clock(text.card.clockSeconds(change.afterSeconds))
      : change.state === "already" ? text.change.clockAlready(text.card.clockSeconds(change.afterSeconds)) : text.change.clockFailed;
    case "active":
      return change.state === "changed" ? text.change.active(formatActive(change.minutes))
        : change.state === "already" ? text.change.activeAlready(formatActive(change.minutes)) : text.change.activeFailed;
  }
}

/** Ändringarna som gjordes (eller redan var gjorda), i ord, för serielistan. */
export function useChangeSummary() {
  const texts = useClubTexts();
  return (check: UnitCheck) => unitChanges(check).map(change => changeText(texts, change)).join(", ");
}

/** Skälen att åtgärda en rad i ord; klockan med sitt fel («Klockan går 6 s fel»). */
export function useAttentionWords() {
  const { text } = useClubTexts();
  return (item: BatchItem, reasons: readonly BatchAttention[]) => reasons.map(reason =>
    attentionLabel(reason, text, item.kind === "unit" && item.check.clockSeconds !== null ? item.check.clockSeconds * 1000 : null)).join(", ");
}

/** Problemet i ord; ett nej från enheten (NAK) som «Enheten svarade nej – försök igen». */
export function useProblemText() {
  const { text, stations } = useClubTexts();
  return (problem: StationReadProblem) => problem === "nak" ? text.nak : stations.problems[problem];
}

/**
 * Ägaren 2026-12-06: beskedet för enheten som just lästes, stort och med tecken och ord: grönt «Klar – ändrat: aktiv tid 4 h,
 * klockan ställd» eller rött «INTE KLAR – …» med skälet.
 */
export function UnitSignal({ item }: { item: Extract<BatchItem, { kind: "unit" }> }) {
  const texts = useClubTexts();
  const { text } = texts;
  const problemText = useProblemText();
  const words = useAttentionWords();
  const { check } = item;
  const changes = unitChanges(check);
  const failed = changes.filter(change => change.state === "failed");
  const done = changes.filter(change => change.state !== "failed" && change.state !== "skipped");
  const skipped = changes.filter(change => change.state === "skipped");
  const problem = check.settings?.problem ?? check.clockWrite?.problem;
  // Det som annars behöver åtgärd (batteri, klocka, inte sparad); seriens egna fel står redan i beskedet.
  const other = itemAttention(item).filter(reason => !["clock-not-set", "settings-failed"].includes(reason));
  if (failed.length > 0) {
    return <Notice tone="error" role="alert" className={styles.big} data-testid="unit-signal" data-state="failed">
      <p><strong>{text.notDone(failed.map(change => changeText(texts, change)).join(", "))}</strong></p>
      {problem && <p>{problemText(problem)}</p>}
      {done.length > 0 && <p>{done.map(change => changeText(texts, change)).join(", ")}</p>}
      <p>{text.retryHint}</p>
      {other.length > 0 && <p>{words(item, other)}</p>}
    </Notice>;
  }
  const changed = done.filter(change => change.state === "changed");
  const head = changes.length === 0 ? (other.length > 0 ? text.doneAttention : text.done)
    : changed.length > 0 ? text.doneChanged(changed.map(change => changeText(texts, change)).join(", ")) : text.doneNothing;
  const already = done.filter(change => change.state === "already");
  return <Notice tone={other.length > 0 || skipped.length > 0 ? "attention" : "ok"} role="status" className={styles.big} data-testid="unit-signal" data-state="ok">
    <p><strong>{head}</strong></p>
    {already.length > 0 && <p>{already.map(change => changeText(texts, change)).join(", ")}</p>}
    {skipped.length > 0 && <p data-testid="unit-signal-skipped">{skipped.map(change => changeText(texts, change)).join(", ")}</p>}
    {other.length > 0 && <p>{words(item, other)}</p>}
    {item.times > 1 && <p>{text.sameAgain(item.times)}</p>}
    {item.saved === true && <p>{text.saved}</p>}
    {item.saved === false && <p><strong>{text.notSaved}</strong></p>}
  </Notice>;
}
