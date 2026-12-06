"use client";

import { useMapProjectFailure } from "./use-map-project-failure";
import { useEffect, useState, type FormEvent } from "react";
import { mapProjectEn } from "../../i18n/map-project-en";
import { mapProjectSv } from "../../i18n/map-project-sv";
import { csrf } from "../../lib/club-request";
import { mapProjectsBase } from "../../lib/map-project-client";
import { useTexts } from "../language-provider";
import { Button, Field, FileInput, Notice, panelId, tabId, Tabs } from "../ui";
import { NewMapProject } from "./new-map-project";
import hub from "../organizer-hub/hub.module.css";
import styles from "./map-project.module.css";
import { storagePauseMessage } from "../../lib/storage-pause-client";

type Way = "new" | "file";

/**
 * Steg F4: «Ny karta» som egen sida (`/organizer/map-projects/ny`), nådd från Kartor, Mitt O-Tid och «+»: en ny karta (normen,
 * området) eller ett eget kartprojekt från en kartfil, som två flikar. Förut stod båda formulären längst ned i listan.
 */
export function NewMapPage() {
  const text = useTexts(mapProjectSv.list, mapProjectEn.list);
  const newMap = useTexts(mapProjectSv.newMap, mapProjectEn.newMap);
  const upload = useTexts(mapProjectSv.upload, mapProjectEn.upload);
  const [way, setWay] = useState<Way>("new");
  useEffect(() => { if (window.location.hash === "#fil") setWay("file"); }, []);
  return <main className={hub.page}>
    <header className={hub.head}><div><h1 className={hub.title}>{text.newTitle}</h1><p className={hub.lead}>{text.newLead}</p></div></header>
    <Tabs label={text.newTitle} active={way} onChange={setWay} tabs={[{ id: "new", label: newMap.title }, { id: "file", label: upload.title }]} />
    <div role="tabpanel" id={panelId(way)} aria-labelledby={tabId(way)} className={styles.sections}>
      {way === "new" ? <NewMapProject /> : <UploadProject />}
    </div>
  </main>;
}

/** Nytt eget projekt (ingen klubb) från en kartfil; filen strömmas som kroppen och uppgifterna står i rubrikerna. */
function UploadProject() {
  const failure = useMapProjectFailure();
  const upload = useTexts(mapProjectSv.upload, mapProjectEn.upload);
  const [typedName, setName] = useState("");
  const [chosenFile, setFile] = useState<File>();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function start(event: FormEvent) {
    event.preventDefault();
    // Ägaren 2026-11-13 («det verkar inte gå att starta ett kartprojekt från fil»): webbläsaren kan fylla i formuläret själv
    // (tillbaka-knappen, omladdning) utan att sidan får veta det, och då stod knappen grå med fil och namn ifyllda. Filen och
    // namnet läses därför ur formuläret när det skickas.
    const form = event.currentTarget as HTMLFormElement;
    const file = chosenFile ?? form.querySelector<HTMLInputElement>("input[type=file]")?.files?.[0];
    const name = (typedName.trim() || form.querySelector<HTMLInputElement>("input:not([type=file])")?.value.trim() || file?.name.replace(/\.[A-Za-z0-9]{2,5}$/, "") || "").slice(0, 120);
    if (!file || !name) { setMessage(upload.missing); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`${mapProjectsBase}/upload`, { method: "POST", credentials: "same-origin", body: file,
        headers: { "content-type": "application/octet-stream", "x-otid-csrf": csrf() ?? "", "x-otid-request-id": requestId,
          "x-otid-name": encodeURIComponent(name), "x-otid-file-name": encodeURIComponent(file.name.slice(0, 200)) } });
      if (response.status === 200 || response.status === 201) {
        const body = await response.json() as { projectId: string };
        window.location.assign(`/organizer/map-projects/${encodeURIComponent(body.projectId)}`);
        return;
      }
      setRequestId(crypto.randomUUID());
      const body = response.status === 422 || response.status === 507 ? await response.json().catch(() => ({})) as { error?: string } : undefined;
      const error = response.status === 422 ? body?.error : undefined;
      // ADR-0232: nödbromsen eller full kvot.
      setMessage(storagePauseMessage(body) ?? (error === "MAP_FILE_TOO_LARGE" ? upload.tooLarge : error === "UNSUPPORTED_MAP_FILE" ? upload.unsupported
        : error === "STORAGE_QUOTA_EXCEEDED" ? upload.quota : failure(response.status)));
    } catch { setMessage(upload.network); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="map-project-upload">
    <h2 id="map-project-upload">{upload.title}</h2>
    <p className={styles.muted}>{upload.help}</p>
    <form className={styles.form} onSubmit={event => void start(event)} aria-label={upload.title}>
      <Field label={upload.name}><input value={typedName} maxLength={120} required onChange={event => setName(event.target.value)} /></Field>
      <Field label={upload.file}><FileInput accept=".omap,.xmap,.ocd" required
        onChange={event => {
          const chosen = event.target.files?.[0];
          setFile(chosen);
          if (chosen && !typedName.trim()) setName(chosen.name.replace(/\.[A-Za-z0-9]{2,5}$/, "").slice(0, 120));
        }} /></Field>
      <div className={styles.actions}><Button variant="primary" type="submit" disabled={busy} aria-busy={busy}>{busy ? upload.working : upload.button}</Button></div>
      {message && <Notice tone="error" role="alert">{message}</Notice>}
    </form>
  </section>;
}
