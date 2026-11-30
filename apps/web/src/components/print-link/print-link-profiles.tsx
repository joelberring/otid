"use client";

import { useId, useState } from "react";
import type { PrintLinkSavedProfile } from "@o-tid/contracts";
import { printLinkEn } from "../../i18n/print-link-en";
import { printLinkSv } from "../../i18n/print-link-sv";
import { useTexts } from "../language-provider";
import { Button, Dialog, Notice, PromptDialog } from "../ui";
import styles from "./print-link-page.module.css";

/**
 * ADR-0231, tillägg: tryckarens profiler som i OCAD:s färgdialog – «Öppna profil…» (ägarens sparade profiler med namn och datum),
 * «Spara» (skriver över den öppnade) och «Spara som…» (nytt namn). Matchningen mot kartans färger görs på servern.
 */
export function PrinterProfiles({ profiles, opened, message, onOpen, onSave }: {
  profiles: readonly PrintLinkSavedProfile[]; opened: PrintLinkSavedProfile | undefined;
  message: { tone: "ok" | "error" | "attention"; text: string } | undefined;
  onOpen: (profile: PrintLinkSavedProfile) => void; onSave: (name: string, overwrite: string | null) => void;
}) {
  const text = useTexts(printLinkSv.profiles, printLinkEn.profiles);
  const [dialog, setDialog] = useState<"open" | "save-as">();
  const titleId = useId();
  return <div className={styles.profiles} data-testid="print-link-profiles">
    <div className={styles.profileRow}>
      <span className={styles.profileName}>{opened ? text.current(opened.name) : text.none}</span>
      <Button onClick={() => setDialog("open")} data-testid="print-link-profile-open">{text.open}</Button>
      {opened && <Button onClick={() => onSave(opened.name, opened.id)} data-testid="print-link-profile-save">{text.saveProfile}</Button>}
      <Button onClick={() => setDialog("save-as")} data-testid="print-link-profile-save-as">{text.saveAs}</Button>
    </div>
    <p className={styles.muted}>{text.help}</p>
    {message && <Notice tone={message.tone}>{message.text}</Notice>}
    {dialog === "open" && <Dialog labelledBy={titleId} onClose={() => setDialog(undefined)} closeOnBackdrop className={styles.dialog}
      testId="print-link-profile-dialog">
      <div className={styles.dialogBody}>
        <h2 id={titleId}>{text.openTitle}</h2>
        {profiles.length === 0 ? <p className={styles.muted}>{text.empty}</p> : <ul className={styles.profileList}>
          {profiles.map(profile => <li key={profile.id}><button type="button" className={styles.profileChoice}
            onClick={() => { setDialog(undefined); onOpen(profile); }}>
            <span>{profile.name}</span><span className={styles.muted}>{text.updated(profile.updatedAt)}</span></button></li>)}
        </ul>}
        <div><Button onClick={() => setDialog(undefined)}>{text.cancel}</Button></div>
      </div>
    </Dialog>}
    {dialog === "save-as" && <PromptDialog title={text.saveAsTitle} label={text.nameLabel} defaultValue={opened?.name ?? ""} maxLength={80}
      confirmLabel={text.save} cancelLabel={text.cancel} testId="print-link-profile-name"
      onConfirm={name => { setDialog(undefined); onSave(name, null); }} onCancel={() => setDialog(undefined)} />}
  </div>;
}
