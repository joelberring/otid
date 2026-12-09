"use client";

import { useMemo, useState } from "react";
import { layoutOverprint, type CourseSettingDocument, type MapRect } from "@o-tid/course-setting";
import { epsgName, worldFileImageSize, type MapGeoreference } from "@o-tid/map-file";
import { worldFileEn } from "../../i18n/course-setting-world-file-en";
import { worldFileSv } from "../../i18n/course-setting-world-file-sv";
import { cachedMapFile, mapFileCache } from "../../lib/map-file-cache";
import { fetchMapSource } from "../../lib/route-choice-api";
import { controlledWorker } from "../../lib/course-setting-worker";
import {
  drawWorldFileImage, encodeCanvas, openWorldFileSession, renderTileWith, worldFileStem, worldFileZip, type WorldFileFormat
} from "../../lib/course-setting-world-file";
import { useTexts } from "../language-provider";
import { Button, Notice, Select } from "../ui";
import styles from "./course-setting.module.css";

const createMapWorker = () => controlledWorker(() => new Worker(new URL("../../lib/course-setting-map-worker.ts", import.meta.url), { type: "module" }));
const DPI_CHOICES = [150, 200, 300] as const;
const WITHOUT_COURSES = "";

export interface WorldFileMap { readonly sha256: string; readonly fileName: string; readonly locked: boolean }

/**
 * Ägaren 2026-12-09: Fil → «Exportera karta som bild med världsfil (Livelox)». Upplösning, format och (valfritt) en bana eller
 * alla kontroller ovanpå. Kartan läses i en egen Worker (banläggningens kartvy störs inte) och blir en zip med bild och världsfil.
 */
export function WorldFileExport({ raceId, document, georeference, mapBounds, mapFile }: {
  raceId: string; document: CourseSettingDocument; georeference: MapGeoreference | null | undefined;
  mapBounds: MapRect | undefined; mapFile: WorldFileMap | undefined;
}) {
  const text = useTexts(worldFileSv, worldFileEn);
  const [open, setOpen] = useState(false);
  const [dpi, setDpi] = useState<number>(200);
  const [format, setFormat] = useState<WorldFileFormat>("png");
  const [course, setCourse] = useState<string>(WITHOUT_COURSES);
  const [progress, setProgress] = useState<number>();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const size = useMemo(() => worldFileImageSize(mapBounds, dpi), [mapBounds, dpi]);
  const blocked = !mapFile ? text.noMap : mapFile.locked ? text.locked : !georeference ? text.noGeoreference : undefined;
  const crs = georeference?.crs;
  const working = progress !== undefined;

  async function exportImage() {
    if (!mapFile || !georeference || !size) return;
    setMessage(undefined); setProgress(0);
    let session: Awaited<ReturnType<typeof openWorldFileSession>> | undefined;
    try {
      const file = await cachedMapFile(mapFileCache, mapFile.sha256, known => fetchMapSource(raceId, undefined, { sha256: known }));
      session = await openWorldFileSession(createMapWorker, file, document.event.mapRotation);
      const canvas = window.document.createElement("canvas");
      canvas.width = size.width; canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Ingen canvas");
      const overprint = course === WITHOUT_COURSES ? undefined : layoutOverprint(document, { course });
      await drawWorldFileImage(context, size, renderTileWith(session), { overprint, onProgress: fraction => setProgress(fraction) });
      const image = await encodeCanvas(canvas, format);
      canvas.width = 0; canvas.height = 0;
      if (!image) throw new Error("Bilden kunde inte kodas");
      const zip = await worldFileZip({ image, format, stem: worldFileStem(mapFile.fileName, size.dpi), georeference, size });
      const url = URL.createObjectURL(new Blob([zip.bytes.slice().buffer], { type: "application/zip" }));
      const link = Object.assign(window.document.createElement("a"), { href: url, download: zip.fileName });
      window.document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage({ tone: "ok", text: text.done(zip.fileName) });
    } catch (error) {
      console.error("Kartan som bild med världsfil kunde inte göras", error);
      setMessage({ tone: "error", text: text.failed });
    } finally {
      session?.close();
      setProgress(undefined);
    }
  }

  return <>
    <div className={styles.row}>
      <Button variant="secondary" disabled={blocked !== undefined} aria-expanded={open} onClick={() => setOpen(value => !value)}
        data-testid="course-setting-world-file">{text.open}</Button>
    </div>
    <p className={styles.muted}>{blocked ?? text.help}</p>
    {open && blocked === undefined && <div role="group" aria-label={text.open}>
      {crs && <p className={styles.muted}>{crs.kind === "EPSG" ? text.crs(`EPSG:${crs.code}${epsgName(crs.code) ? ` (${epsgName(crs.code)})` : ""}`)
        : text.crsUnknown(crs.description)}</p>}
      <div className={styles.row}>
        <Select label={text.dpi} value={String(dpi)} disabled={working} onChange={event => setDpi(Number(event.target.value))}>
          {DPI_CHOICES.map(choice => <option key={choice} value={choice}>{text.dpiOption(choice)}</option>)}
        </Select>
        <Select label={text.format} value={format} disabled={working} onChange={event => setFormat(event.target.value === "jpg" ? "jpg" : "png")}>
          <option value="png">{text.formats.png}</option>
          <option value="jpg">{text.formats.jpg}</option>
        </Select>
        <Select label={text.courses} value={course} disabled={working} onChange={event => setCourse(event.target.value)}>
          <option value={WITHOUT_COURSES}>{text.withoutCourses}</option>
          <option value="ALL_CONTROLS">{text.allControls}</option>
          {document.courses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
      </div>
      {size && <p className={styles.muted}>{size.reduced ? text.reduced(dpi, size.dpi) + " " : ""}{text.size(size.width, size.height)}</p>}
      <div className={styles.row}>
        <Button variant="secondary" disabled={working || !size} onClick={() => void exportImage()} data-testid="course-setting-world-file-download">
          {working ? text.drawing(Math.round(progress * 100)) : text.download}</Button>
        <Button variant="quiet" disabled={working} onClick={() => setOpen(false)}>{text.cancel}</Button>
      </div>
      <p className={styles.muted}>{text.zipHelp}</p>
    </div>}
    {message && <Notice tone={message.tone} role={message.tone === "error" ? "alert" : "status"}>{message.text}</Notice>}
  </>;
}
