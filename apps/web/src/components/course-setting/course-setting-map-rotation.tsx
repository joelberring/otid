"use client";

import { useEffect, useState } from "react";
import type { CourseSettingDocument, CourseSettingEdit } from "@o-tid/course-setting";
import { MAP_ROTATION_MAX_DEGREES } from "@o-tid/map-file";
import { mapRotationEn } from "../../i18n/course-setting-map-rotation-en";
import { mapRotationSv } from "../../i18n/course-setting-map-rotation-sv";
import type { MapNorth, MapRenderSession } from "../../lib/course-setting-map-protocol";
import { useTexts } from "../language-provider";
import { Button, Field, Notice } from "../ui";
import styles from "./course-setting.module.css";

/** Vinkeln ur fältet (komma eller punkt, en decimal), eller undefined om den inte går. */
export function parseRotationDegrees(value: string): number | undefined {
  const number = Number(value.trim().replace(",", ".").replace("−", "-"));
  if (value.trim() === "" || !Number.isFinite(number) || Math.abs(number) > MAP_ROTATION_MAX_DEGREES) return undefined;
  return Math.round(number * 10) / 10;
}

/** Förslaget: nordlinjernas lutning, annars dagens magnetiska nord ur georeferensen (avrundat till en decimal). */
export function suggestedRotation(north: MapNorth | undefined): number | undefined {
  const value = north?.lines?.degrees ?? north?.magnetic;
  if (value === undefined || Math.abs(value) > MAP_ROTATION_MAX_DEGREES) return undefined;
  return Math.round(value * 10) / 10;
}

const format = (value: number) => value.toLocaleString("sv-SE", { maximumFractionDigits: 1 });

/**
 * ADR-0223 del 3 (ägaren 2026-11-30): «Räta upp kartan». Mäter kartfilens nordlinjer (601) i kartans Worker och föreslår
 * vinkeln; knappen sätter vinkeln i banläggningen (`SET_MAP_ROTATION`, ett steg som kan ångras), så att kartan visas vriden
 * och banorna vrids med. Kartfilen ändras aldrig. Bara admin (dialogen Byt kartfil).
 */
export function MapRotationPanel({ document, session, locked, readOnly, onEdits }: {
  document: CourseSettingDocument;
  /** Kartans Worker (undefined medan kartfilen läses eller när den saknas). */
  session: MapRenderSession | undefined;
  locked: boolean;
  readOnly: boolean;
  onEdits: (edits: CourseSettingEdit[]) => void;
}) {
  const text = useTexts(mapRotationSv, mapRotationEn);
  const current = document.event.mapRotation;
  const [north, setNorth] = useState<MapNorth>();
  const [draft, setDraft] = useState<string>();
  const [message, setMessage] = useState<string>();
  useEffect(() => {
    if (!session || locked) return;
    let stopped = false;
    session.north(facts => { if (!stopped) setNorth(facts); });
    return () => { stopped = true; };
  }, [session, locked]);
  const suggestion = suggestedRotation(north);
  const shown = draft ?? (current ? format(current.degrees) : suggestion !== undefined ? format(suggestion) : "");
  const degrees = parseRotationDegrees(shown);
  const error = shown.trim() !== "" && degrees === undefined ? text.invalid : undefined;
  const pivot = current?.pivot ?? north?.center;
  function run() {
    if (degrees === undefined || !pivot) return;
    onEdits([{ type: "SET_MAP_ROTATION", rotation: degrees === 0 ? null : { degrees, pivot } }]);
    setDraft(undefined);
    setMessage(degrees === 0 ? text.removed : text.done(degrees));
  }
  function remove() {
    onEdits([{ type: "SET_MAP_ROTATION", rotation: null }]);
    setDraft(undefined);
    setMessage(text.removed);
  }
  return <section className={styles.panel} aria-labelledby="course-setting-map-rotation" data-testid="course-setting-map-rotation">
    <h3 id="course-setting-map-rotation">{text.heading}</h3>
    <p className={styles.muted}>{text.help}</p>
    {locked ? <p>{text.locked}</p> : !session ? <p>{text.noMap}</p> : <>
      <p data-testid="map-rotation-lines">{!north ? text.measuring : north.lines ? text.lines(north.lines.degrees) : text.noLines}</p>
      {north && !north.lines && <p>{north.magnetic !== undefined ? text.magnetic(north.magnetic) : text.noSuggestion}</p>}
      {current && <p data-testid="map-rotation-current">{text.rotated(current.degrees)}</p>}
      <Field label={text.angle} help={text.angleHelp} error={error}>
        <input type="text" inputMode="decimal" value={shown} disabled={readOnly} data-testid="map-rotation-degrees"
          onChange={event => { setDraft(event.target.value); setMessage(undefined); }} />
      </Field>
      <div className={styles.row}>
        <Button variant="primary" disabled={readOnly || degrees === undefined || !pivot || (current !== undefined && degrees === current.degrees)}
          onClick={run} data-testid="map-rotation-run">{text.run}</Button>
        {current && <Button disabled={readOnly} onClick={remove} data-testid="map-rotation-remove">{text.remove}</Button>}
      </div>
    </>}
    {message && <Notice tone="ok" role="status">{message}</Notice>}
  </section>;
}
