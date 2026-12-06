"use client";

import { useEffect, useState } from "react";
import { publishEn } from "../../i18n/workspace-last-en";
import { courseSecrecyEn } from "../../i18n/workspace-small-en";
import { useTexts } from "../language-provider";
import { courseSecrecyResponseSchema, publicTimingResponseSchema, racePublicationResponseSchema, type PublicTimingRequest } from "@o-tid/contracts";
import { publicRaceSv } from "../../i18n/public-race-sv";
import { courseSecrecySv } from "../../i18n/course-secrecy-sv";
import { displayAddress, formatRaceInstant, raceHubPath, raceQrPath } from "../../lib/public-race-format";
import { PublicLinkShare } from "../public-link-share";
import { publicLinkShareSv } from "../../i18n/public-link-share-sv";
import { publicLinkShareEn } from "../../i18n/workspace-small-en";
import { startListPublicationSv } from "../../i18n/start-list-publication-sv";
import { startListPublicationEn } from "../../i18n/workspace-tools-en";
import { useStepPlace } from "./shell";
import { pictureEn } from "../../i18n/picture-en";
import { pictureSv } from "../../i18n/picture-sv";
import { PictureEditor } from "../picture/picture-editor";
import { ActionRow, Button, Facts, Notice, Section } from "../ui";
import styles from "../race-administrator-workspace.module.css";
import type { Workspace } from "./workspace-state";


/**
 * Publicera tävlingen (ADR-0172 beslut 4): läget i en mening, en åtgärd, tävlingssidans korta adress och QR-koden.
 * Finns bara som eget steg i sidopanelen; Inställningar länkar hit (PLAN.md steg 24). Sparas direkt; inget resultat ändras.
 */
function RacePublicationSection({ ws, id }: { ws: Workspace; id: string }) {
  const text = useTexts(publicRaceSv.publish, publishEn);
  const startText = useTexts(startListPublicationSv, startListPublicationEn);
  const codeText = useTexts(publicLinkShareSv, publicLinkShareEn);
  const { eyebrow } = useStepPlace(ws);
  const { begin, busy, writingRef, csrf, current, data, finish, load, pending, profile, raceId, request, json, requireSession,
    workflowLocked } = ws;
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  if (!data) return null;
  const { publication } = data;
  const published = publication.publishedAt !== null;
  const hub = raceHubPath(publication.shortCode);
  const start = profile.course.some(section => section.id === "START");

  async function change(publish: boolean) {
    if (writingRef.current || pending.current || !requireSession()) return;
    setMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/race-publication", op, { method: publish ? "PUT" : "DELETE", headers: { "x-otid-csrf": csrf() } });
      if (!response.ok) throw new Error("Publication failed");
      const receipt = racePublicationResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId) throw new Error("Publication receipt mismatch");
      await load(op);
      setMessage({ tone: "ok", text: publish ? text.publishedNow : text.unpublishedNow });
    } catch { if (current(op)) setMessage({ tone: "error", text: text.failed }); }
    finally { finish(op); }
  }

  const address = origin ? displayAddress(origin, hub) : hub;
  // Steg F7 (C03): stegets huvud; till vänster det som publiceras (en rad per sak med sin åtgärd), till höger adressen och koden.
  return <Section id={id} title={text.title} help={text.help} lead eyebrow={eyebrow}>
    {publication.hiddenBySuperadmin && <Notice tone="attention">{text.hidden}</Notice>}
    <div className={styles.publishGrid}>
      <div className={styles.publishRows}>
        <ActionRow title={text.page} help={published ? text.published(formatRaceInstant(publication.publishedAt!, data.timeZone)) : text.unpublished}
          action={published
            ? <Button disabled={busy || workflowLocked} onClick={() => void change(false)}>{text.unpublish}</Button>
            : <Button variant="primary" disabled={busy || workflowLocked} onClick={() => void change(true)}>{text.publish}</Button>} />
        {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
        {start && <ActionRow title={startText.listHeading} help={text.startListRelation}
          action={<Button onClick={() => ws.navigateStep("START")}>{text.toStart}</Button>} />}
      </div>
      <div className={styles.publishAside}>
        <Facts columns={1} items={[
          { key: "address", label: text.address, value: <a href={hub} target="_blank" rel="noopener">{address}
            <span className="visually-hidden"> ({text.newTab})</span></a> },
          { key: "code", label: codeText.appCode, value: <span translate="no" data-testid="app-code">{publication.shortCode}</span> }]} />
        <div className={styles.actions}>
          <PublicLinkShare path={hub} title={data.eventName} />
          <a className={styles.textLink} href={raceQrPath(publication.shortCode)} target="_blank" rel="noopener">{text.printQr}
            <span className="visually-hidden"> ({text.newTab})</span></a>
          <a className={styles.textLink} href={hub} target="_blank" rel="noopener">{published ? text.openPage : text.previewPage}</a>
        </div>
      </div>
    </div>
  </Section>;
}

/**
 * Steg 52 (ADR-0176): banorna publikt. Läget i en mening och "Visa banorna publikt nu" (eller ångra valet). Sparas direkt;
 * inget resultat ändras.
 */
function CourseSecrecySection({ ws, id }: { ws: Workspace; id: string }) {
  const secrecyText = useTexts(courseSecrecySv, courseSecrecyEn);
  const { begin, busy, writingRef, csrf, current, data, finish, load, pending, raceId, request, json, requireSession, workflowLocked } = ws;
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const secrecy = data?.courseSecrecy;
  const scheduledAt = secrecy?.revealScheduledAt ? new Date(secrecy.revealScheduledAt) : null;
  const scheduledIso = secrecy?.revealScheduledAt ?? null;
  const [when, setWhen] = useState<string>("");
  // Fältet följer den sparade tiden när arbetsytan läses in eller tiden ändras.
  useEffect(() => { setWhen(scheduledIso ? localInputValue(new Date(scheduledIso)) : ""); }, [scheduledIso]);
  if (!secrecy) return null;

  /** reveal: "now" = visa nu, en Date = publika från tiden, false = ångra valet eller tiden. */
  async function change(reveal: "now" | Date | false) {
    if (writingRef.current || pending.current || !requireSession()) return;
    setMessage(undefined);
    const op = begin(true);
    try {
      const init: RequestInit = reveal instanceof Date
        ? { method: "PUT", headers: { "content-type": "application/json", "x-otid-csrf": csrf() },
          body: JSON.stringify({ formatVersion: 1, at: reveal.toISOString() }) }
        : { method: reveal ? "PUT" : "DELETE", headers: { "x-otid-csrf": csrf() } };
      const response = await request("/course-secrecy", op, init);
      if (!response.ok) throw new Error("Course secrecy failed");
      const receipt = courseSecrecyResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId) throw new Error("Course secrecy receipt mismatch");
      await load(op);
      const saved = receipt.courseSecrecy.revealScheduledAt;
      setMessage({ tone: "ok", text: reveal instanceof Date ? (saved ? secrecyText.scheduledNow(new Date(saved)) : secrecyText.revealedNow)
        : reveal ? secrecyText.revealedNow : secrecyText.withdrawnNow });
    } catch { if (current(op)) setMessage({ tone: "error", text: secrecyText.failed }); }
    finally { finish(op); }
  }

  const disabled = busy || workflowLocked;
  const chosen = when ? new Date(when) : null;
  const validChoice = chosen !== null && Number.isFinite(chosen.getTime());
  return <Section id={id} title={secrecyText.title} help={secrecyText.help}>
    <Notice tone={secrecy.public ? "ok" : "info"}>{secrecy.reason ? secrecyText.reason[secrecy.reason]
      : scheduledAt ? secrecyText.scheduled(scheduledAt)
      : data.entries.length === 0 ? secrecyText.secretEmpty : secrecyText.secret(secrecy.remaining)}</Notice>
    <div className={styles.actions}>
      {secrecy.revealedAt
        ? <Button variant="secondary" disabled={disabled} onClick={() => void change(false)}>{secrecyText.withdraw}</Button>
        : !secrecy.public && <Button variant="secondary" disabled={disabled} onClick={() => void change("now")}>{secrecyText.reveal}</Button>}
    </div>
    {secrecy.revealedAt && <p className={styles.muted}>{secrecyText.withdrawNote}</p>}
    {!secrecy.revealedAt && <div className={styles.actions} data-testid="course-reveal-schedule">
      <label>{secrecyText.scheduleLabel}{" "}
        <input type="datetime-local" value={when} disabled={disabled} onChange={event => setWhen(event.target.value)} /></label>
      <Button variant="secondary" disabled={disabled || !validChoice} onClick={() => { if (validChoice) void change(chosen); }}>
        {secrecyText.scheduleSave}</Button>
      {scheduledAt && <Button variant="secondary" disabled={disabled} onClick={() => void change(false)}>{secrecyText.scheduleRemove}</Button>}
    </div>}
    {!secrecy.revealedAt && <p className={styles.muted}>{secrecyText.scheduleNote}</p>}
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </Section>;
}

/** Ett datum som värde i `<input type="datetime-local">` (webbläsarens lokala tid, minuter). */
function localInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * ADR-0186: före start. Variantens bokstav och kartan publikt efter start (standard) eller direkt. Sparas direkt när ett val
 * ändras; inget resultat ändras.
 */
function PublicTimingSection({ ws, id }: { ws: Workspace; id: string }) {
  const secrecyText = useTexts(courseSecrecySv, courseSecrecyEn);
  const { begin, busy, writingRef, csrf, current, data, finish, load, pending, raceId, request, json, requireSession, workflowLocked } = ws;
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const timing = data?.courseSecrecy?.publicTiming;
  if (!timing) return null;
  const text = secrecyText.timing;

  async function change(choice: Omit<PublicTimingRequest, "formatVersion">) {
    if (writingRef.current || pending.current || !requireSession()) return;
    setMessage(undefined);
    const op = begin(true);
    try {
      const response = await request("/course-secrecy", op, { method: "PATCH", headers: { "content-type": "application/json", "x-otid-csrf": csrf() },
        body: JSON.stringify({ formatVersion: 1, ...choice }) });
      if (!response.ok) throw new Error("Public timing failed");
      const receipt = publicTimingResponseSchema.parse(await json(response, op));
      if (receipt.raceId !== raceId) throw new Error("Public timing receipt mismatch");
      await load(op);
      setMessage({ tone: "ok", text: text.saved });
    } catch { if (current(op)) setMessage({ tone: "error", text: text.failed }); }
    finally { finish(op); }
  }

  const disabled = busy || workflowLocked;
  return <Section id={id} title={text.title} help={text.help}>
    <fieldset className={styles.choiceGroup} data-testid="public-variant-timing"><legend>{text.variant}</legend>
      <label className={styles.check}><input type="radio" name={`${id}-variant`} checked={timing.variant === "AFTER_START"} disabled={disabled}
        onChange={() => void change({ variant: "AFTER_START" })} /> {text.variantAfterStart}</label>
      <label className={styles.check}><input type="radio" name={`${id}-variant`} checked={timing.variant === "ALWAYS"} disabled={disabled}
        onChange={() => void change({ variant: "ALWAYS" })} /> {text.variantAlways}</label>
    </fieldset>
    <fieldset className={styles.choiceGroup} data-testid="public-map-timing"><legend>{text.map}</legend>
      <label className={styles.check}><input type="radio" name={`${id}-map`} checked={timing.map === "AFTER_START"} disabled={disabled}
        onChange={() => void change({ map: "AFTER_START" })} /> {text.mapAfterStart}</label>
      <label className={styles.check}><input type="radio" name={`${id}-map`} checked={timing.map === "ON_PUBLISH"} disabled={disabled}
        onChange={() => void change({ map: "ON_PUBLISH" })} /> {text.mapOnPublish}</label>
    </fieldset>
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
  </Section>;
}

/**
 * Steg F5 (skissen C03): «Bild på tävlingssidan». Arrangemangets valfria bild; valet «Bilden visar tävlingskartan» döljer den för
 * andra än arrangörerna tills tävlingen är över. Sparas direkt; inget resultat ändras.
 */
function PictureSection({ ws, id }: { ws: Workspace; id: string }) {
  const text = useTexts(pictureSv, pictureEn);
  if (!ws.data) return null;
  return <Section id={id} title={text.title.event} help={text.help.event}>
    <PictureEditor kind="event" endpoint={`/api/admin/races/${encodeURIComponent(ws.raceId)}/picture`} name={ws.data.eventName} />
  </Section>;
}

/** Steget Publicera i sidopanelen. */
export function PublishPanel({ ws }: { ws: Workspace }) {
  if (!ws.shows("PUBLISH") || !ws.data) return null;
  return <div className={styles.workflowGroup}><RacePublicationSection ws={ws} id={`publish-${ws.raceId}`} />
    <CourseSecrecySection ws={ws} id={`course-secrecy-${ws.raceId}`} />
    <PublicTimingSection ws={ws} id={`public-timing-${ws.raceId}`} />
    <PictureSection ws={ws} id={`picture-${ws.raceId}`} /></div>;
}
