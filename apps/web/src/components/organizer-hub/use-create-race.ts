"use client";

import { useEffect, useState } from "react";
import { organizerEventCreateRequestSchema } from "@o-tid/contracts";
import { clubMapDuplicatesEn } from "../../i18n/club-space-en";
import { clubMapDuplicatesSv } from "../../i18n/club-map-duplicates-sv";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { raceMapSv } from "../../i18n/race-map-sv";
import { raceMapEn } from "../../i18n/workspace-small-en";
import { todayIn } from "../../lib/my-events-order";
import {
  clearOrganizerAttempt, createOrganizerAttempt, parseOrganizerCreateResponse, readOrganizerCsrf, restoreOrganizerAttempt,
  saveOrganizerAttempt, type OrganizerCreateAttempt
} from "../../lib/organizer-client";
import { applyClubMap, type ClubMapChoice } from "../club-archive/club-map-picker";
import { useTexts } from "../language-provider";
import type { AccountSession } from "./use-my-events";

export type RacePage = "manage" | "readout" | "course-setting" | "course-setting/map-errors";

/**
 * Att skapa ett arrangemang (formuläret «Ny träning eller tävling» och «Lägg banor»): samma anrop, samma sparade försök
 * (`Idempotency-Key`, sparat i webbläsaren tills servern har svarat) och samma väg in i arbetsytan eller banläggningen som förut
 * i Mitt O-Tid. Steg F4 flyttade det hit så att båda sidorna delar det.
 */
export function useCreateRace(session: AccountSession | undefined) {
  const copy = useTexts(organizerSv, organizerEn);
  const duplicates = useTexts(clubMapDuplicatesSv, clubMapDuplicatesEn), raceMapText = useTexts(raceMapSv, raceMapEn);
  const [attempt, setAttempt] = useState<OrganizerCreateAttempt>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [enteringRaceId, setEnteringRaceId] = useState<string>();
  useEffect(() => { setAttempt(restoreOrganizerAttempt()); }, []);

  function enterRace(raceId: string, page: RacePage = "manage") {
    setEnteringRaceId(raceId);
    setMessage(copy.openingRace);
    window.location.assign(`/admin/${encodeURIComponent(raceId)}/${page}`);
  }

  /** `quick`: Lägg banor – ingen karta ur klubbarkivet, och banläggningen öppnas. */
  async function submit(current: OrganizerCreateAttempt, quick = false, clubMap?: ClubMapChoice) {
    setBusy(true);
    setMessage(quick ? copy.quick.starting : copy.creatingEvent);
    try {
      if (!session || session.accountId !== current.accountId) throw new Error(copy.attemptBelongsToOtherAccount);
      const response = await fetch("/api/organizer/events", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", "Idempotency-Key": `organizer-event-create:${current.requestId}`,
          "x-otid-csrf": readOrganizerCsrf(document.cookie, new URL(window.location.href)) },
        body: JSON.stringify(current.request)
      });
      if (!response.ok) {
        if (response.status === 409) throw new Error(copy.requestIdConflict);
        if (response.status === 400) { clearOrganizerAttempt(); setAttempt(undefined); throw new Error(copy.invalidEvent); }
        throw new Error(response.status === 401 || response.status === 403 ? copy.sessionNeedsRenewal(response.status)
          : copy.uncertainResponse(response.status));
      }
      const result = parseOrganizerCreateResponse(await response.json() as unknown, current);
      clearOrganizerAttempt();
      setAttempt(undefined);
      // ADR-0210: kartan ur klubbarkivet blir tävlingens kartfil, och banläggningen öppnas med den.
      const map = quick ? undefined : clubMap;
      const problem = map ? await applyClubMap(map, result.raceId, stage => setMessage(duplicates.picker.working[stage]),
        duplicates.picker, raceMapText.mapFile.errors) : undefined;
      const page = map || quick ? "course-setting" : "manage";
      if (problem) { setMessage(problem); window.setTimeout(() => enterRace(result.raceId, page), 2500); return; }
      if (!map && !quick) setMessage(copy.created);
      enterRace(result.raceId, page);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : copy.genericError);
    } finally {
      setBusy(false);
    }
  }

  /** Sparar försöket och skickar det. */
  async function create(request: unknown, quick = false, clubMap?: ClubMapChoice) {
    try {
      if (!session) throw new Error(copy.sessionExpired);
      const current = createOrganizerAttempt(request, session.accountId, () => crypto.randomUUID());
      saveOrganizerAttempt(current);
      setAttempt(current);
      await submit(current, quick, clubMap);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : copy.genericError);
    }
  }

  /** Lägg banor: en Träning i dag (Stockholms tid) med namnet ur panelen; arrangörsklubben är panelens aktiva val. */
  async function createQuick(eventName: string, organisationId: string | null) {
    try {
      await create(organizerEventCreateRequestSchema.parse({ formatVersion: 1, eventName, raceName: "",
        raceDate: todayIn("Europe/Stockholm", new Date()), timeZone: "Europe/Stockholm", raceType: "TRAINING", organisationId }), true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : copy.genericError);
    }
  }

  function cancelAttempt() {
    clearOrganizerAttempt();
    setAttempt(undefined);
    setMessage(copy.attemptAbandoned);
  }

  return { attempt, busy, message, setMessage, enteringRaceId, enterRace, submit, create, createQuick, cancelAttempt };
}
