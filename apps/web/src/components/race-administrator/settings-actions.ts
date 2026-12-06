import { useState } from "react";
import { normalizeRaceType, raceDateMovePreviewResponseSchema, raceSettingsResponseSchema, type RaceDateMovePreviewResponse, type RaceSettingsRequest,
  type RaceType } from "@o-tid/contracts";
import { isIsoDate, isRaceName, type FieldErrors } from "../../lib/form-validation";
import { normalizeClock } from "../../lib/clock-time";
import type { Base } from "./workspace-state";
import type { RaceDataActions } from "./race-data";

export type SettingsForm = { eventName: string; raceName: string; raceDate: string; raceType: RaceType;
  /** Steg 33: bricka i den publika startlistan, kort info och första start (bara information). */
  publicStartListCardNumbers: boolean; info: string; firstStartTime: string };
export const RACE_INFO_MAX = 1000;

/** Formuläret som det ser ut när delen öppnas: tävlingens sparade värden. */
export function settingsFormFrom(data: { eventName: string; raceName: string; raceDate: string; raceType: RaceType;
  publicStartListCardNumbers?: boolean | undefined; info?: string | null | undefined; firstStartTime?: string | null | undefined }): SettingsForm {
  return { eventName: data.eventName, raceName: data.raceName, raceDate: data.raceDate, raceType: normalizeRaceType(data.raceType),
    publicStartListCardNumbers: data.publicStartListCardNumbers ?? true, info: data.info ?? "", firstStartTime: data.firstStartTime ?? "" };
}

/** Info som ren text: Windows-radbrytningar blir vanliga, andra styrtecken tas bort, blanksteg i början och slutet tas bort. Tom = null. */
export function normalizeRaceInfo(value: string): string | null {
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim();
  return text.length === 0 ? null : text;
}

/** Klockslag som TT:MM (domänens `normalizeClock`, utan sekunder). Godtar 1830, 18.30, 8:30 och 18. Tomt = null, ogiltigt = undefined. */
export function normalizeFirstStart(value: string): string | null | undefined {
  if (value.trim().length === 0) return null;
  const clock = normalizeClock(value);
  return clock && clock.length === 5 ? clock : undefined;
}

/** Inställningar (ADR-0170 beslut 1): namn, datum och tävlingstyp, och (steg 33) bricka i publik startlista, info och första start. Formuläret fylls från tävlingen när delen öppnas. */
export function useSettingsState() {
  const [settingsForm, setSettingsForm] = useState<SettingsForm>();
  const [settingsAttempt, setSettingsAttempt] = useState<RaceSettingsRequest>();
  const [settingsMessage, setSettingsMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const [settingsErrors, setSettingsErrors] = useState<FieldErrors<"eventName" | "raceName" | "raceDate" | "info" | "firstStartTime">>({});
  const [startListLiveMessage, setStartListLiveMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const [selfRegistrationMessage, setSelfRegistrationMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  /** ADR-0188 beslut 3: vad som händer med starttiderna när datumet ändras, visas innan det sparas. */
  const [dateMovePreview, setDateMovePreview] = useState<RaceDateMovePreviewResponse>();
  return { dateMovePreview, setDateMovePreview, selfRegistrationMessage, setSelfRegistrationMessage, startListLiveMessage, setStartListLiveMessage, settingsErrors, setSettingsErrors, settingsForm, setSettingsForm, settingsAttempt, setSettingsAttempt, settingsMessage, setSettingsMessage };
}

export function createSettingsActions(ws: Base & RaceDataActions) {
  const { raceId, data, writingRef, pending, settingsForm, settingsAttempt, requireSession, begin, finish, current, request, json, csrf, load,
    setSettingsForm, setSettingsAttempt, setSettingsMessage, setSettingsErrors, setStartListLiveMessage, setSelfRegistrationMessage,
    setDateMovePreview } = ws;
  const text = ws.settingsText;

  function changeSettings(change: Partial<SettingsForm>) {
    if (!data) return;
    setSettingsMessage(undefined); setSettingsErrors({});
    if (change.raceDate !== undefined) setDateMovePreview(undefined);
    setSettingsForm({ ...(settingsForm ?? settingsFormFrom(data)), ...change });
  }

  /**
   * ADR-0188 beslut 3: förhandsvisningen av ett nytt datum. Undefined = inga starttider att flytta (spara direkt), "blocked"
   * = tävlingen har börjat (beskedet visas), annars visas förhandsvisningen och arrangören bekräftar.
   */
  async function readDateMove(raceDate: string, op: ReturnType<typeof begin>) {
    const response = await request("/settings/date-preview", op, { method: "POST", headers: { "content-type": "application/json",
      "x-otid-csrf": csrf() }, body: JSON.stringify({ formatVersion: 1, raceDate }) });
    if (!response.ok) throw new Error("Date move preview unavailable");
    const preview = raceDateMovePreviewResponseSchema.parse(await json(response, op));
    if (preview.raceId !== raceId || preview.toDate !== raceDate) throw new Error("Date move preview mismatch");
    return preview;
  }

  /**
   * Sparas direkt (inget resultat ändras). Ett försök som inte fick svar skickas om med samma request-id;
   * 400/404/409 betyder att något ändrats under tiden och försöket släpps.
   */
  async function saveSettings(confirmedMove = false) {
    if (writingRef.current || pending.current || !requireSession() || !data) return;
    const form = settingsForm ?? settingsFormFrom(data);
    const info = normalizeRaceInfo(form.info), firstStartTime = normalizeFirstStart(form.firstStartTime);
    // Svenska fältfel i stället för webbläsarens (PLAN.md steg 24).
    const errors = { eventName: form.eventName.trim().length >= 2 ? undefined : ws.formErrorText.eventName,
      raceName: isRaceName(form.raceName) ? undefined : ws.formErrorText.stageName,
      raceDate: isIsoDate(form.raceDate) ? undefined : ws.formErrorText.raceDate,
      info: info === null || info.length <= RACE_INFO_MAX ? undefined : ws.raceInfoText.infoTooLong(RACE_INFO_MAX),
      firstStartTime: firstStartTime === undefined ? ws.raceInfoText.firstStartInvalid : undefined };
    setSettingsErrors(errors);
    if (!settingsAttempt && Object.values(errors).some(Boolean)) return;
    // Nytt datum: visa först vad som händer med starttiderna (ADR-0188 beslut 3).
    if (!settingsAttempt && !confirmedMove && form.raceDate !== data.raceDate) {
      const op = begin(true);
      try {
        const preview = await readDateMove(form.raceDate, op);
        if (preview.blocked.length > 0 || preview.startTimeCount + preview.drawClassCount + preview.relayLegCount > 0) {
          setDateMovePreview(preview);
          return;
        }
      } catch { if (current(op)) setSettingsMessage({ tone: "error", text: text.failed }); return; }
      finally { finish(op); }
    }
    const attempt: RaceSettingsRequest = settingsAttempt ?? { formatVersion: 1, requestId: crypto.randomUUID(),
      eventName: form.eventName.trim(), raceName: form.raceName.trim(),
      raceDate: form.raceDate, raceType: form.raceType, publicStartListCardNumbers: form.publicStartListCardNumbers,
      info, firstStartTime: firstStartTime ?? null, ...(confirmedMove ? { moveStartTimes: true } : {}) };
    setSettingsAttempt(attempt); setSettingsMessage(undefined); setDateMovePreview(undefined);
    const op = begin(true);
    try {
      const response = await request("/settings", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `race-settings:${attempt.requestId}` }, body: JSON.stringify(attempt) });
      if (response.status === 400 || response.status === 404 || response.status === 409) {
        setSettingsAttempt(undefined); setSettingsMessage({ tone: "error", text: text.conflict });
        setSettingsForm(undefined); await load(op);
        return;
      }
      if (!response.ok) throw new Error("Unknown settings outcome");
      const receipt = raceSettingsResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId || receipt.requestId !== attempt.requestId) throw new Error("Settings receipt mismatch");
      setSettingsAttempt(undefined); setSettingsForm(undefined);
      setSettingsMessage({ tone: "ok", text: attempt.moveStartTimes ? text.dateMove.saved(attempt.raceDate) : text.saved });
      await load(op);
    } catch { if (current(op)) setSettingsMessage({ tone: "error", text: text.failed }); }
    finally { finish(op); }
  }
  /**
   * "Uppdatera startlistan löpande" (Start → Publicera startlistan): sparas direkt med tävlingens sparade inställningar.
   * Av = besökare ser den senast publicerade listan igen.
   */
  async function saveStartListLive(live: boolean) {
    if (writingRef.current || pending.current || !requireSession() || !data) return;
    const attempt: RaceSettingsRequest = { formatVersion: 1, requestId: crypto.randomUUID(), eventName: data.eventName, raceName: data.raceName,
      raceDate: data.raceDate, raceType: data.raceType, startListLive: live };
    setStartListLiveMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/settings", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `race-settings:${attempt.requestId}` }, body: JSON.stringify(attempt) });
      if (!response.ok) throw new Error("Live start list not saved");
      const receipt = raceSettingsResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId || receipt.requestId !== attempt.requestId) throw new Error("Settings receipt mismatch");
      setStartListLiveMessage({ tone: "ok", text: live ? ws.publicationText.liveOn : ws.publicationText.liveOff });
      await load(op);
    } catch { if (current(op)) setStartListLiveMessage({ tone: "error", text: ws.publicationText.liveFailed }); }
    finally { finish(op); }
  }
  /**
   * Steg 41: "Tillåt självregistrering på tävlingsdagen" (fest-arbetsytan och Inställningar). Sparas direkt med tävlingens
   * sparade inställningar och auditpost, som "Uppdatera startlistan löpande".
   */
  async function saveSelfRegistration(enabled: boolean, field: "selfRegistration" | "selfRegistrationMapsOnly" = "selfRegistration") {
    if (writingRef.current || pending.current || !requireSession() || !data) return;
    const attempt: RaceSettingsRequest = { formatVersion: 1, requestId: crypto.randomUUID(), eventName: data.eventName, raceName: data.raceName,
      raceDate: data.raceDate, raceType: data.raceType, [field]: enabled };
    setSelfRegistrationMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/settings", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `race-settings:${attempt.requestId}` }, body: JSON.stringify(attempt) });
      if (!response.ok) throw new Error("Self registration not saved");
      const receipt = raceSettingsResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId || receipt.requestId !== attempt.requestId) throw new Error("Settings receipt mismatch");
      const setting = ws.selfRegistrationText.setting;
      // Ägaren 2026-12-06: "Direktanmälan bara så länge det finns kartor kvar" sparas på samma sätt.
      setSelfRegistrationMessage({ tone: "ok", text: field === "selfRegistrationMapsOnly" ? enabled ? setting.mapsOn : setting.mapsOff
        : enabled ? setting.on : setting.off });
      await load(op);
    } catch { if (current(op)) setSelfRegistrationMessage({ tone: "error", text: ws.selfRegistrationText.setting.failed }); }
    finally { finish(op); }
  }
  function cancelDateMove() { setDateMovePreview(undefined); }
  return { changeSettings, saveSettings, cancelDateMove, saveStartListLive, saveSelfRegistration };
}
