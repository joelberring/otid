import { useState, type FormEvent } from "react";


import {
  entryStartTimeChangeRequestSchema, entryStartTimeChangeResponseSchema, entryTransferPreviewResponseSchema, entryTransferRequestSchema,
  entryTransferResponseSchema, type EntryTransferPreviewResponse, type EntryTransferRequest
} from "@o-tid/contracts";
import { parseRaceClockNear, startReference } from "../../lib/clock-time";

import type { TimeAttempt, TransferAttempt } from "./types";
import type { Base } from "./workspace-state";
import type { RaceDataActions } from "./race-data";

/** Klassbyte och starttid. Starttiden har ett granskningssteg; klassbytet har en förhandsvisning som är granskningen. */
export function useEntryClassState() {
  const [transferAttempt, setTransferAttempt] = useState<TransferAttempt>();
  const [timeAttempt, setTimeAttempt] = useState<TimeAttempt>();
  /** Ägaren 2026-12-09: förhandsvisningen av klassbytet (starttid, variant och resultat) för vald klass och inskriven tid. */
  const [transferPreview, setTransferPreview] = useState<{ key: string; value?: EntryTransferPreviewResponse; error?: boolean }>();
  return { transferAttempt, setTransferAttempt, timeAttempt, setTimeAttempt, transferPreview, setTransferPreview };
}

export function createEntryClassActions(ws: Base & RaceDataActions) {
  const text = ws.adminText;
  const { raceId, data, entryId, classId, startClock, writingRef, pending, sent, requireSession, begin, beginRequest, finish, current, request,
    json, csrf, load, setMessage, setUnknown, setTransferAttempt, setTransferPreview, setData, setEntryId, setClassId, setNewCard,
    setStartClock, setTimeAttempt } = ws;
  /**
   * Begäran för bytet. Ägaren 2026-12-09: starttiden skrivs bara in när den inte går att härleda; tom = servern tar den ur
   * nya klassens startsätt (klassens gemensamma start, löparens tilldelade tid eller startstämplingen).
   */
  function transferRequest(targetClassId: string, clock: string): { request: EntryTransferRequest; key: string } | "invalid-time" | undefined {
    const entry = data?.entries.find((row) => row.id === entryId);
    const target = data?.classes.find((row) => row.id === targetClassId);
    if (!data || !entry || !target || entry.classId === target.id) return undefined;
    const fixedStartTime = target.startRule === "FIXED" && clock.trim()
      ? parseRaceClockNear(data.raceDate, clock, data.timeZone, entry.fixedStartTime ?? startReference(data.entries, target.id)) : null;
    if (target.startRule === "FIXED" && clock.trim() && fixedStartTime === null) return "invalid-time";
    const parsed = entryTransferRequestSchema.safeParse({ formatVersion: 1, targetClassId: target.id,
      expectedEntryVersion: entry.version, expectedClassId: entry.classId, expectedFixedStartTime: entry.fixedStartTime,
      expectedTargetCourseVersionId: target.courseVersionId, expectedTargetStartRule: target.startRule, fixedStartTime });
    return parsed.success ? { request: parsed.data, key: `${entry.id}:${entry.version}:${target.id}:${fixedStartTime ?? ""}` } : undefined;
  }
  /** Förhandsvisningen läses när klassen väljs (och när en tid skrivs in); den ändrar inget. */
  async function previewTransfer(targetClassId: string, clock = "") {
    if (writingRef.current || pending.current || !requireSession()) return;
    const built = transferRequest(targetClassId, clock);
    if (built === "invalid-time") { setMessage(text.invalidTime); return; }
    if (!built) { setTransferPreview(undefined); return; }
    setTransferPreview({ key: built.key });
    const op = beginRequest();
    try {
      const response = await request(`/entries/${entryId}/transfer-preview`, op, { method: "POST",
        headers: { "content-type": "application/json", "x-otid-csrf": csrf() }, body: JSON.stringify(built.request) });
      if (!response.ok) throw new Error("Transfer preview unavailable");
      const value = entryTransferPreviewResponseSchema.parse(await json(response, op));
      if (value.raceId !== raceId || value.entryId !== entryId || value.targetClassId !== targetClassId) throw new Error("Preview mismatch");
      setTransferPreview({ key: built.key, value });
    } catch { if (current(op)) setTransferPreview({ key: built.key, error: true }); }
    finally { finish(op); }
  }
  /** Ett steg: förhandsvisningen är granskningen, så bytet sparas direkt (ägaren 2026-12-09). */
  async function confirmTransfer(event: FormEvent) {
    event.preventDefault(); if (writingRef.current || pending.current || !requireSession()) return;
    const entry = data?.entries.find((row) => row.id === entryId);
    const target = data?.classes.find((row) => row.id === classId);
    const previous = data?.classes.find((row) => row.id === entry?.classId);
    if (!data || !entry || !target || !previous) { setMessage(text.invalid); return; }
    if (target.maxEntries !== null && target.entryCount >= target.maxEntries) { setMessage(text.classFull); return; }
    const built = transferRequest(target.id, startClock);
    if (built === "invalid-time") { setMessage(text.invalidTime); return; }
    if (!built) { setMessage(text.invalid); return; }
    const value: TransferAttempt = { kind: "TRANSFER", id: crypto.randomUUID(), entryId: entry.id, displayName: entry.displayName,
      previousClassId: entry.classId, previousClassName: previous.name, className: target.name, request: built.request };
    pending.current = value; sent.current = false; setTransferAttempt(value); setUnknown(false); setMessage("");
    await submitTransfer(value);
  }
  async function submitTransfer(value: TransferAttempt) {
    if (writingRef.current || pending.current !== value || !requireSession()) return;
    const op = begin(); const wasUnknown = sent.current;
    let committed = false;
    try {
      const token = csrf(); sent.current = true;
      const response = await request(`/entries/${value.entryId}/transfer`, op, { method: "PATCH",
        headers: { "content-type": "application/json", "x-otid-csrf": token, "idempotency-key": `entry-transfer:${value.id}` },
        body: JSON.stringify(value.request) });
      if ([400, 404, 409].includes(response.status)) {
        if (wasUnknown) { setUnknown(true); setMessage(text.unreachable); return; }
        pending.current = undefined; sent.current = false; setTransferAttempt(undefined); setUnknown(false);
        setData(undefined); setEntryId(""); setClassId(""); setTransferPreview(undefined); setMessage(text.conflict); return;
      }
      if (!response.ok) throw new Error("Unknown outcome");
      const receipt = entryTransferResponseSchema.parse(await json(response, op));
      if (receipt.requestId !== value.id || receipt.raceId !== raceId || receipt.entryId !== value.entryId ||
        JSON.stringify(receipt.request) !== JSON.stringify(value.request)) throw new Error("Receipt mismatch");
      committed = true; pending.current = undefined; sent.current = false; setTransferAttempt(undefined); setUnknown(false);
      setData(undefined); setClassId(""); setMessage(text.saved); setNewCard("");
      setStartClock(""); setTransferPreview(undefined);
      await load(op, value.entryId); setEntryId(value.entryId);
    } catch {
      if (current(op)) { setUnknown(!committed); setMessage(committed ? text.savedLoadError : text.unreachable); }
    } finally { finish(op); }
  }
  function prepareTime(event: FormEvent) {
    event.preventDefault(); if (writingRef.current || pending.current || !requireSession()) return;
    const entry = data?.entries.find((row) => row.id === entryId);
    const currentClass = data?.classes.find((row) => row.id === entry?.classId);
    const fixedStartTime = data ? parseRaceClockNear(data.raceDate, startClock, data.timeZone,
      entry?.fixedStartTime ?? startReference(data.entries, entry?.classId)) : null;
    if (!data || !entry || currentClass?.startRule !== "FIXED" || fixedStartTime === null || fixedStartTime === entry.fixedStartTime) {
      setMessage(text.timeInvalid); return;
    }
    const value: TimeAttempt = { kind: "TIME", id: crypto.randomUUID(), entryId: entry.id,
      displayName: entry.displayName, timeZone: data.timeZone,
      request: entryStartTimeChangeRequestSchema.parse({ formatVersion: 1, expectedEntryVersion: entry.version,
        expectedClassId: entry.classId, expectedFixedStartTime: entry.fixedStartTime, fixedStartTime }) };
    pending.current = value; sent.current = false; setTimeAttempt(value); setUnknown(false); setMessage("");
  }
  async function submitTime(value: TimeAttempt) {
    if (writingRef.current || pending.current !== value || !requireSession()) return;
    const op = begin(); const wasUnknown = sent.current;
    let committed = false;
    try {
      const token = csrf(); sent.current = true;
      const response = await request(`/entries/${value.entryId}/start-time`, op, { method: "PATCH",
        headers: { "content-type": "application/json", "x-otid-csrf": token, "idempotency-key": `entry-start-time-change:${value.id}` },
        body: JSON.stringify(value.request) });
      if ([400, 404, 409].includes(response.status)) {
        if (wasUnknown) { setUnknown(true); setMessage(text.unreachable); return; }
        pending.current = undefined; sent.current = false; setTimeAttempt(undefined); setUnknown(false);
        setData(undefined); setEntryId(""); setClassId(""); setMessage(text.timeConflict); return;
      }
      if (!response.ok) throw new Error("Unknown start time outcome");
      const receipt = entryStartTimeChangeResponseSchema.parse(await json(response, op));
      if (receipt.requestId !== value.id || receipt.raceId !== raceId || receipt.entryId !== value.entryId ||
        receipt.classId !== value.request.expectedClassId || receipt.previousFixedStartTime !== value.request.expectedFixedStartTime ||
        receipt.fixedStartTime !== value.request.fixedStartTime || receipt.entryVersionBefore !== value.request.expectedEntryVersion) throw new Error("Start time receipt mismatch");
      committed = true; pending.current = undefined; sent.current = false; setTimeAttempt(undefined); setUnknown(false);
      setData(undefined); setStartClock(""); setMessage(text.timeSaved);
      await load(op, value.entryId); setEntryId(value.entryId);
    } catch {
      if (current(op)) { setUnknown(!committed); setMessage(committed ? text.timeSavedLoadError : text.unreachable); }
    } finally { finish(op); }
  }
  return { previewTransfer, confirmTransfer, submitTransfer, prepareTime, submitTime };
}
