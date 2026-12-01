"use client";

import type { ReactNode } from "react";
import { TRACKING_RULES } from "@o-tid/domain";
import { bingoEn } from "../../i18n/bingo-en";
import { bingoSv } from "../../i18n/bingo-sv";
import { useLanguage, useTexts } from "../language-provider";
import styles from "./bingo.module.css";

/** Maxtiden i timmar som text (2,5 eller 2.5), ur `TRACKING_RULES`. */
export function maxHoursText(language: "sv" | "en"): string {
  return (TRACKING_RULES.maxMs / 3_600_000).toLocaleString(language === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: 1 });
}

/**
 * Godkännandet före varje pass (ägaren 2026-12-01): vad som spåras, vem som ser det och hur länge det sparas. GPS:en och
 * magnetometern startar först när deltagaren trycker på `action` (Godkänn och starta); inget «ja» sparas till nästa pass.
 * Delningen följer arrangemangets nuvarande läge (ledarna ser spåret, topplistan inga positioner) tills A2–A3 finns.
 */
export function TrackingConsent({ kind, inApp, magnet, action }: { kind: "TRACK" | "SHOTS"; inApp: boolean; magnet: boolean; action: ReactNode }) {
  const text = useTexts(bingoSv.consent, bingoEn.consent);
  const hours = maxHoursText(useLanguage());
  return <section className={styles.guide} aria-labelledby="tracking-consent" data-testid="tracking-consent">
    <h2 id="tracking-consent">{text.title}</h2>
    <ul>
      <li>{kind === "TRACK" ? text.whatTrack(inApp) : text.whatShots}{magnet ? ` ${text.whatMagnet}` : ""}</li>
      <li>{text.who}</li>
      <li>{kind === "TRACK" ? text.howLong(hours, TRACKING_RULES.trackRetentionDays) : text.shotsKept}</li>
    </ul>
    <p>{text.each}</p>
    {action}
  </section>;
}
