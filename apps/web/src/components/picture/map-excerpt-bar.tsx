"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { pictureEn } from "../../i18n/picture-en";
import { pictureSv } from "../../i18n/picture-sv";
import { useTexts } from "../language-provider";
import { Button, Notice } from "../ui";
import { PictureCropForm } from "./picture-crop-form";
import styles from "./picture.module.css";

/**
 * Steg F5: ett utsnitt av kartan som kartprojektets bild. Kartredigeraren öppnas med `?bild=utsnitt`; den här raden ligger
 * ovanpå kartan. «Ta utsnittet» tar kartlagret som redigeraren redan har ritat (kartans egen bild, utan underlag och påtryck)
 * och visar beskärningen; inget ritas på nytt. Sparad bild leder tillbaka till projektets avsnitt Bild.
 */
export function MapExcerptBar({ projectId, base }: { projectId: string; base: string }) {
  const text = useTexts(pictureSv, pictureEn);
  const router = useRouter();
  const [bitmap, setBitmap] = useState<ImageBitmap>();
  const [problem, setProblem] = useState("");
  const back = `/organizer/map-projects/${encodeURIComponent(projectId)}?avsnitt=bild`;
  useEffect(() => () => bitmap?.close(), [bitmap]);

  async function take() {
    setProblem("");
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="course-setting-map"] canvas');
    if (!canvas || canvas.width === 0) { setProblem(text.excerptNotReady); return; }
    try { setBitmap(await createImageBitmap(canvas)); } catch { setProblem(text.unreadable); }
  }

  return <div className={styles.excerpt} role="region" aria-label={text.excerpt} data-testid="map-excerpt-bar">
    {!bitmap && <>
      <p className={styles.muted}>{text.excerptHelp}</p>
      {problem && <Notice tone="error" role="alert">{problem}</Notice>}
      <div className={styles.actions}>
        <Button variant="primary" onClick={() => void take()}>{text.excerptTake}</Button>
        <Link href={back}>{text.cancel}</Link>
      </div>
    </>}
    {bitmap && <PictureCropForm bitmap={bitmap} kind="map-project" endpoint={`${base}/picture`} onSaved={() => router.push(back)}
      onCancel={() => setBitmap(undefined)} />}
  </div>;
}
