"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pictureStateSchema, type PictureOwnerKind, type PictureState } from "@o-tid/contracts";
import { pictureEn } from "../../i18n/picture-en";
import { pictureSv } from "../../i18n/picture-sv";
import { clubRequest } from "../../lib/club-request";
import { useTexts } from "../language-provider";
import { Button, LinkButton, Notice } from "../ui";
import { PictureCropForm } from "./picture-crop-form";
import styles from "./picture.module.css";

/**
 * Steg F5 (docs/form.md «Bilder», ADR-0230 tillägg 2026-11-29): välja, beskära, byta och ta bort klubbens, arrangemangets eller
 * kartprojektets bild. `endpoint` är bildens anrop (GET läget, PUT, DELETE); servern prövar behörigheten. `excerptHref`
 * (kartprojektet): länken till kartan, där ett utsnitt av den kan bli bilden. `onChanged` får det nya läget.
 * ADR-0230 tillägg 2026-11-30: ett kartprojekt utan egen bild visar den automatiska bilden ur kartan med en rad om det; «Välj egen
 * bild» byter, och den egna tas bort med «Använd automatisk bild» (inte röd: projektet har fortfarande en bild).
 */
export function PictureEditor({ kind, endpoint, name, excerptHref, onChanged }: { kind: PictureOwnerKind; endpoint: string; name: string;
  excerptHref?: string | undefined; onChanged?: ((state: PictureState) => void) | undefined }) {
  const text = useTexts(pictureSv, pictureEn);
  const [state, setState] = useState<PictureState>();
  const [bitmap, setBitmap] = useState<ImageBitmap>();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    void clubRequest(endpoint).then(response => {
      const parsed = pictureStateSchema.safeParse(response.json);
      if (!active) return;
      if (response.status === 200 && parsed.success) setState(parsed.data);
      else setMessage({ tone: "error", text: response.status === 403 ? text.forbidden : text.failed });
    }).catch(() => { if (active) setMessage({ tone: "error", text: text.failed }); });
    return () => { active = false; };
  }, [endpoint, text]);
  useEffect(() => () => bitmap?.close(), [bitmap]);

  const changed = useCallback((next: PictureState, note: string) => {
    setState(next); setBitmap(undefined); setMessage({ tone: "ok", text: note });
    if (file.current) file.current.value = "";
    onChanged?.(next);
  }, [onChanged]);

  async function choose(selected: File | undefined) {
    if (!selected) return;
    setMessage(undefined);
    try { setBitmap(await createImageBitmap(selected)); }
    catch { setMessage({ tone: "error", text: text.unreadable }); if (file.current) file.current.value = ""; }
  }

  const mapProject = kind === "map-project";
  async function remove() {
    if (!window.confirm(mapProject ? text.confirmAutomatic : text.confirmRemove)) return;
    setBusy(true); setMessage(undefined);
    try {
      const response = await clubRequest(endpoint, "DELETE");
      const parsed = pictureStateSchema.safeParse(response.json);
      if (response.status !== 200 || !parsed.success) { setMessage({ tone: "error", text: response.status === 403 ? text.forbidden : text.failed }); return; }
      changed(parsed.data, mapProject ? text.automaticChosen : text.removed);
    } catch { setMessage({ tone: "error", text: text.failed }); }
    finally { setBusy(false); }
  }

  return <div className={styles.editor} data-testid={`picture-editor-${kind}`}>
    {message && <Notice tone={message.tone} role={message.tone === "error" ? "alert" : "status"}>{message.text}</Notice>}
    {!state && !message && <p className={styles.muted} role="status">{text.loading}</p>}
    {state && !bitmap && <>
      <div className={styles.current}>
        {state.pictureUrl ? <img className={styles.image} src={state.pictureUrl} alt={text.alt(name)} data-testid="picture-current" />
          : <span className={styles.none} data-testid="picture-none">{text.noImage}</span>}
      </div>
      {mapProject && (state.automatic || !state.pictureUrl) && <p className={styles.muted} data-testid="picture-automatic">
        {state.automatic ? text.automatic : text.automaticPending}</p>}
      {state.showsFullMap && <Notice tone={state.hiddenUntilOver ? "attention" : "info"}>{state.hiddenUntilOver ? text.hiddenNow : text.shownNow}</Notice>}
      <div className={styles.actions}>
        <input ref={file} className={styles.file} type="file" accept="image/jpeg,image/png,image/webp" tabIndex={-1} aria-hidden="true"
          data-testid="picture-file" onChange={event => void choose(event.target.files?.[0])} />
        <Button disabled={busy} onClick={() => file.current?.click()}>
          {mapProject ? state.automatic || !state.pictureUrl ? text.chooseOwn : text.change : state.pictureUrl ? text.change : text.choose}</Button>
        {excerptHref && <LinkButton href={excerptHref}>{text.excerpt}</LinkButton>}
        {state.pictureUrl && !state.automatic && (mapProject
          ? <Button disabled={busy} onClick={() => void remove()} data-testid="picture-use-automatic">{text.useAutomatic}</Button>
          : <Button variant="danger" disabled={busy} onClick={() => void remove()}>{text.remove}</Button>)}
      </div>
    </>}
    {bitmap && <PictureCropForm bitmap={bitmap} kind={kind} endpoint={endpoint} onSaved={next => changed(next, text.saved)}
      onCancel={() => { setBitmap(undefined); if (file.current) file.current.value = ""; }} />}
  </div>;
}
