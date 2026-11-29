"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrganizerMyEventsResponse } from "@o-tid/contracts";
import { organizerEn } from "../../i18n/organizer-en";
import { organizerSv } from "../../i18n/organizer-sv";
import { rememberCurrentPageForLogin } from "../../lib/after-login";
import { parseOrganizerEvents, parseOrganizerSessionStatus } from "../../lib/organizer-client";
import { useTexts } from "../language-provider";

export type AccountSession = { accountId: string; email: string; displayName: string };
type Events = OrganizerMyEventsResponse["events"];

/**
 * Steg F4: kontots session och arrangemang för sidorna under Mitt O-Tid (Träningar och tävlingar, Banor, Ny). Utan session går
 * sidan till inloggningen i Mitt O-Tid och kommer tillbaka hit efteråt.
 */
export function useMyEvents(withEvents = true): { session?: AccountSession | undefined; events: Events; loaded: boolean; error: string;
  reload: () => Promise<void> } {
  const copy = useTexts(organizerSv, organizerEn);
  const [session, setSession] = useState<AccountSession>();
  const [events, setEvents] = useState<Events>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  // Översynen 2026-11-29 (A1): mejlet om en uppgift länkar hit med ?konto=skapa; inloggningen öppnar då «Skapa konto».
  const signedOut = () => {
    rememberCurrentPageForLogin();
    window.location.replace(new URLSearchParams(window.location.search).get("konto") === "skapa" ? "/organizer?konto=skapa" : "/organizer");
  };
  const reload = useCallback(async () => {
    if (!withEvents) return;
    try {
      const response = await fetch("/api/organizer/events", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401 || response.status === 403) { signedOut(); return; }
      if (!response.ok) throw new Error(copy.eventsLoadError(response.status));
      setEvents(parseOrganizerEvents(await response.json() as unknown).events);
      setError("");
    } catch (problem) { setError(problem instanceof Error ? problem.message : copy.genericError); }
    finally { setLoaded(true); }
  }, [withEvents]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/organizer/session", { credentials: "same-origin", cache: "no-store" });
        if (response.status === 401 || response.status === 403) { signedOut(); return; }
        if (!response.ok) throw new Error(copy.sessionCheckError(response.status));
        const current = parseOrganizerSessionStatus(await response.json() as unknown);
        if (!current) { signedOut(); return; }
        if (!active) return;
        setSession({ accountId: current.accountId, email: current.email, displayName: current.displayName });
        if (withEvents) await reload(); else setLoaded(true);
      } catch (problem) {
        if (active) { setError(problem instanceof Error ? problem.message : copy.genericError); setLoaded(true); }
      }
    })();
    return () => { active = false; };
  }, []);
  return { session, events, loaded, error, reload };
}
