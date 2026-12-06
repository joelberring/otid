"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import {
  PARTICIPANT_ROUTE_CONTENT_TYPE, PARTICIPANT_ROUTE_MAX_BYTES, publicRouteUploadErrorResponseSchema, publicRouteUploadResponseSchema
} from "@o-tid/contracts";
import { Button, Field, FileInput, Notice } from "./ui";
import { useTexts } from "./language-provider";
import { publicRouteUploadSv } from "../i18n/public-route-upload-sv";
import { publicRouteUploadEn } from "../i18n/public-route-upload-en";
import { routeCoversNothing, timeSpan } from "../lib/route-coverage";
import styles from "./public-route-upload.module.css";

type Message = { tone: "ok" | "attention" | "error"; text: string; routes?: boolean };

/**
 * Ägaren 2026-12-06: «under resultat i oinloggat läge gå att ladda upp gps-spår och koppla till en löpare», fritt för alla.
 * Ett utfällbart formulär på löparens resultatsida. Servern ersätter aldrig ett spår som redan finns.
 */
export function PublicRouteUpload({ raceId, publicResultId, className }: { raceId: string; publicResultId: string; className: string }) {
  const text = useTexts(publicRouteUploadSv, publicRouteUploadEn);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | undefined>();
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) { setMessage({ tone: "error", text: text.chooseFile }); return; }
    if (file.size > PARTICIPANT_ROUTE_MAX_BYTES) { setMessage({ tone: "error", text: text.errors.tooLarge }); return; }
    setBusy(true); setMessage(undefined);
    try {
      const response = await fetch(`/api/public/races/${encodeURIComponent(raceId)}/results/${encodeURIComponent(publicResultId)}/gps-route`, {
        method: "POST", cache: "no-store", headers: { "content-type": PARTICIPANT_ROUTE_CONTENT_TYPE,
          "x-otid-file-name": encodeURIComponent(file.name.slice(0, 200)) }, body: await file.arrayBuffer() });
      const body: unknown = await response.json().catch(() => undefined);
      if (response.ok) {
        const saved = publicRouteUploadResponseSchema.parse(body);
        setDone(true);
        if (routeCoversNothing(saved)) {
          setMessage({ tone: "attention", text: text.coversNothing(timeSpan(saved.routeStartsAt, saved.routeEndsAt, saved.timeZone),
            timeSpan(saved.runStartsAt, saved.runEndsAt, saved.timeZone)) });
        } else setMessage({ tone: "ok", text: text.saved(saved.coveredLegs, saved.legs), routes: saved.coveredLegs > 0 });
        return;
      }
      const error = publicRouteUploadErrorResponseSchema.safeParse(body);
      const code = error.success ? error.data.error : undefined;
      const known = { ROUTE_EXISTS: text.errors.exists, INVALID_GPX: text.errors.invalid, ROUTE_WITHOUT_TIMES: text.errors.noTimes,
        TOO_LARGE: text.errors.tooLarge, RATE_LIMITED: text.errors.rateLimited, NOT_FOUND: text.errors.notFound } as Record<string, string>;
      if (response.status === 503) setMessage({ tone: "error", text: text.errors.rateLimited });
      else setMessage({ tone: "error", text: (code && known[code]) || text.errors.failed });
    } catch {
      setMessage({ tone: "error", text: text.errors.failed });
    } finally { setBusy(false); }
  }

  const notice = message && <Notice tone={message.tone}>{message.text}{message.routes && <> <Link
    href={`/results/${encodeURIComponent(raceId)}/splits?class=${encodeURIComponent(className)}`}>{text.showRoutes}</Link></>}</Notice>;
  return <details className={styles.box} data-testid="public-route-upload">
    <summary><strong>{text.open}</strong></summary>
    {done ? notice : <form className={styles.form} onSubmit={event => void submit(event)} aria-label={text.open}>
      <p className={styles.help}>{text.help}</p>
      <Field label={text.file} help={text.fileHelp}><FileInput ref={fileRef} accept=".gpx,application/gpx+xml" disabled={busy} /></Field>
      <Button type="submit" variant="primary" disabled={busy}>{busy ? text.saving : text.upload}</Button>
      {notice}
    </form>}
  </details>;
}
