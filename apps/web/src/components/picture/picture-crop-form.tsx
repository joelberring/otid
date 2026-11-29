"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { pictureStateSchema, type PictureOwnerKind, type PictureState } from "@o-tid/contracts";
import { pictureEn } from "../../i18n/picture-en";
import { pictureSv } from "../../i18n/picture-sv";
import { clubRequest } from "../../lib/club-request";
import { encodeImageCanvas } from "../../lib/news-image";
import { cropOf, initialCropView, outputSize, panned, PICTURE_MAX_ZOOM, type CropView } from "../../lib/picture-crop";
import { useTexts } from "../language-provider";
import { Button, Notice } from "../ui";
import styles from "./picture.module.css";

/** Förhandsvisningens upplösning (4:3); duken skalas med CSS. */
const PREVIEW = { width: 480, height: 360 };

/**
 * Steg F5: beskärningen vid uppladdning (docs/form.md «Bilder»). Dra för att flytta, reglaget eller + och − för att zooma,
 * piltangenterna flyttar. «Spara bild» skalar utsnittet (4:3, högst 960 px) och skickar det som nyhetsbilderna (ADR-0230).
 * Ett arrangemang har valet «Bilden visar tävlingskartan».
 */
export function PictureCropForm({ bitmap, kind, endpoint, onSaved, onCancel }: { bitmap: ImageBitmap; kind: PictureOwnerKind; endpoint: string;
  onSaved: (state: PictureState) => void; onCancel: () => void }) {
  const text = useTexts(pictureSv, pictureEn);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<CropView>(() => initialCropView(bitmap.width, bitmap.height));
  const [fullMap, setFullMap] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const crop = cropOf(bitmap.width, bitmap.height, view);
    context.clearRect(0, 0, PREVIEW.width, PREVIEW.height);
    context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, PREVIEW.width, PREVIEW.height);
  }, [bitmap, view]);

  const width = () => canvas.current?.getBoundingClientRect().width ?? PREVIEW.width;
  const move = (dx: number, dy: number) => setView(current => panned(bitmap.width, bitmap.height, current, dx, dy, width()));
  const zoom = (value: number) => setView(current => ({ ...current, zoom: Math.min(PICTURE_MAX_ZOOM, Math.max(1, value)) }));
  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    drag.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moved = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    move(event.clientX - drag.current.x, event.clientY - drag.current.y);
    drag.current = { x: event.clientX, y: event.clientY };
  };
  const key = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const step = width() / 10;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[event.key]) { event.preventDefault(); move(...moves[event.key]!); }
    else if (event.key === "+" || event.key === "=") { event.preventDefault(); zoom(view.zoom * 1.25); }
    else if (event.key === "-") { event.preventDefault(); zoom(view.zoom / 1.25); }
  };

  async function save() {
    setBusy(true); setProblem("");
    try {
      const crop = cropOf(bitmap.width, bitmap.height, view);
      const size = outputSize(crop);
      const out = document.createElement("canvas");
      out.width = size.width; out.height = size.height;
      const context = out.getContext("2d");
      if (!context) { setProblem(text.unreadable); return; }
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);
      const image = await encodeImageCanvas(out);
      if (typeof image === "string") { setProblem(image === "too-large" ? text.tooLarge : text.unreadable); return; }
      const response = await clubRequest(endpoint, "PUT", { formatVersion: 1, image, ...(kind === "event" ? { showsFullMap: fullMap } : {}) });
      const parsed = pictureStateSchema.safeParse(response.json);
      if (response.status !== 200 || !parsed.success) { setProblem(response.status === 403 ? text.forbidden : text.failed); return; }
      onSaved(parsed.data);
    } catch { setProblem(text.failed); }
    finally { setBusy(false); }
  }

  return <div className={styles.crop} data-testid="picture-crop">
    <h3>{text.cropTitle}</h3>
    <p className={styles.muted}>{text.cropHelp}</p>
    <canvas ref={canvas} className={styles.canvas} width={PREVIEW.width} height={PREVIEW.height} tabIndex={0} role="img" aria-label={text.preview}
      onPointerDown={down} onPointerMove={moved} onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }}
      onKeyDown={key} />
    <label className={styles.zoom}>{text.zoom}
      <input type="range" min={1} max={PICTURE_MAX_ZOOM} step={0.05} value={view.zoom} onChange={event => zoom(Number(event.target.value))} /></label>
    {kind === "event" && <label className={styles.check}><input type="checkbox" checked={fullMap} onChange={event => setFullMap(event.target.checked)}
      data-testid="picture-full-map" /><span>{text.fullMap}<br /><span className={styles.muted}>{text.fullMapHelp}</span></span></label>}
    {problem && <Notice tone="error" role="alert">{problem}</Notice>}
    <div className={styles.actions}>
      <Button variant="primary" disabled={busy} onClick={() => void save()}>{busy ? text.saving : text.save}</Button>
      <Button disabled={busy} onClick={onCancel}>{text.cancel}</Button>
    </div>
  </div>;
}
