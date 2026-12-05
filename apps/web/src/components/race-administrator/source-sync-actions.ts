import { useState } from "react";
import { sourcesEn } from "../../i18n/workspace-tools-en";
import { useTexts } from "../language-provider";
import {
  syncApplyResponseSchema, syncConsequenceResponseSchema, type SyncApplyRequest, type SyncConsequence, type SyncPreviewResponse,
  type WithdrawalChoice
} from "@o-tid/contracts";
import { sourcesSv } from "../../i18n/sources-sv";
import type { Workspace } from "./workspace-state";

export type Message = { tone: "ok" | "error" | "attention"; text: string };

/**
 * Granskning av skillnader (ADR-0170 beslut 4), gemensam för Eventor och banfil: rader kan
 * bockas ur, beskedet räknas om för urvalet och godkännandet skickas med ett request-id som
 * behålls tills kvittot kommit (samma id ger samma kvitto vid omförsök).
 */
export function useSourceReview(ws: Workspace) {
  const sources = useTexts(sourcesSv, sourcesEn), text = sources.review;
  const { writingRef, beginRequest, request, json, finish, current, csrf, requireSession, load, raceId } = ws;
  const [preview, setPreview] = useState<SyncPreviewResponse>();
  const [excluded, setExcluded] = useState<string[]>([]);
  const [consequence, setConsequence] = useState<SyncConsequence>();
  const [attempt, setAttempt] = useState<SyncApplyRequest>();
  const [message, setMessage] = useState<Message>();
  // ADR-0170 tillägg 2026-12-05: avanmälda rader där administratören valt annat än förvalet (stryk eller återbud).
  const [choices, setChoices] = useState<Record<string, WithdrawalChoice>>({});

  function show(next: SyncPreviewResponse) {
    setPreview(next); setExcluded([]); setChoices({}); setConsequence(next.consequence); setAttempt(undefined); setMessage(undefined);
  }
  function close() { setPreview(undefined); setExcluded([]); setChoices({}); setConsequence(undefined); setAttempt(undefined); }

  /** Stryk eller återbud för en avanmäld rad. Påverkar inga resultat, så beskedet räknas inte om. */
  function choose(rowId: string, choice: WithdrawalChoice) {
    if (attempt) return;
    const suggested = preview?.rows.find(row => row.id === rowId)?.withdrawal?.suggested;
    if (!suggested) return;
    setChoices(current => {
      const next = { ...current };
      if (choice === suggested) delete next[rowId]; else next[rowId] = choice;
      return next;
    });
  }

  /** Bocka ur eller i en rad; beskedet räknas om för det nya urvalet. */
  async function toggle(rowId: string) {
    if (!preview || writingRef.current || attempt || !requireSession()) return;
    const next = excluded.includes(rowId) ? excluded.filter(id => id !== rowId) : [...excluded, rowId];
    setExcluded(next); setConsequence(undefined); setMessage(undefined);
    const op = beginRequest();
    try {
      const response = await request("/source-sync/consequence", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf() }, body: JSON.stringify({ formatVersion: 1, snapshotId: preview.snapshotId,
        excludedRowIds: next }) });
      if (response.status === 404 || response.status === 409) { close(); setMessage({ tone: "error", text: text.stale }); return; }
      if (!response.ok) throw new Error("Consequence unavailable");
      const value = syncConsequenceResponseSchema.parse(await json(response, op));
      if (value.snapshotId !== preview.snapshotId) throw new Error("Consequence mismatch");
      setConsequence(value.consequence);
    } catch { if (current(op)) setMessage({ tone: "error", text: sources.eventor.failed }); }
    finally { finish(op); }
  }

  async function apply() {
    if (!preview || !consequence || writingRef.current || !requireSession()) return;
    const value: SyncApplyRequest = attempt ?? { formatVersion: 1, requestId: crypto.randomUUID(), snapshotId: preview.snapshotId,
      excludedRowIds: excluded, confirmResultChanges: consequence.requiresConfirmation,
      ...(Object.keys(choices).length > 0 ? { withdrawalChoices: Object.entries(choices).filter(([rowId]) => !excluded.includes(rowId))
        .map(([rowId, choice]) => ({ rowId, choice })) } : {}) };
    setAttempt(value); setMessage(undefined);
    const op = beginRequest(true);
    try {
      const response = await request("/source-sync", op, { method: "POST", headers: { "content-type": "application/json",
        "x-otid-csrf": csrf(), "idempotency-key": `source-sync:${value.requestId}` }, body: JSON.stringify(value) });
      if (response.status === 409 && preview) {
        // Beskedet kan ha ändrats (t.ex. en ny avläsning): visa det nya och låt administratören godkänna igen.
        setAttempt(undefined);
        const fresh = await request("/source-sync/consequence", op, { method: "POST", headers: { "content-type": "application/json",
          "x-otid-csrf": csrf() }, body: JSON.stringify({ formatVersion: 1, snapshotId: preview.snapshotId,
          excludedRowIds: excluded }) });
        if (fresh.ok) {
          setConsequence(syncConsequenceResponseSchema.parse(await json(fresh, op)).consequence);
          setMessage({ tone: "attention", text: text.consequenceChanged });
        } else { close(); setMessage({ tone: "error", text: text.stale }); }
        return;
      }
      if (response.status === 400 || response.status === 404) { setAttempt(undefined); close(); setMessage({ tone: "error", text: text.stale }); return; }
      if (!response.ok) throw new Error("Apply failed");
      const receipt = syncApplyResponseSchema.parse(await json(response, op));
      if (receipt.requestId !== value.requestId || receipt.raceId !== raceId) throw new Error("Receipt mismatch");
      close();
      setMessage({ tone: "ok", text: text.applied(receipt.appliedRows, receipt.recalculatedCount) });
      await load(op);
    } catch { if (current(op)) setMessage({ tone: "error", text: text.failed }); }
    finally { finish(op); }
  }

  return { preview, excluded, consequence, attempt, message, setMessage, show, close, toggle, apply, choices, choose,
    timeZone: ws.data?.timeZone };
}
export type SourceReview = ReturnType<typeof useSourceReview>;
/** Banläggningens överföring (banfil) har inga avanmälda och skickar inte valen (ADR-0170 tillägg 2026-12-05). */
export type SourceReviewState = Omit<SourceReview, "choices" | "choose" | "timeZone"> & Partial<Pick<SourceReview, "choices" | "choose" | "timeZone">>;
