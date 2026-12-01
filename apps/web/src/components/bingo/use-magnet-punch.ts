"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { VirtualSettings } from "@o-tid/contracts";
import { magnetFix, magnetThreshold, nextVirtualPunch, VIRTUAL_RULES, type TimedMapFix, type VirtualCourse, type VirtualPunch } from "@o-tid/domain";
import { mapPointToWgs84, type MapGeoreference } from "@o-tid/map-file";
import type { StoredBingoRun } from "../../lib/bingo-run";
import { magnetBridge, removeListener, type MagnetArea, type MagnetHitEvent } from "../../lib/otid-tracking";

export type MagnetState = "idle" | "starting" | "on" | "failed";

/** Kontrollernas områden (inte start) i WGS84 för appens pip. */
export function magnetAreas(course: VirtualCourse, georeference: MapGeoreference, radiusM: number): MagnetArea[] {
  return course.controls.filter(control => control.kind !== "START").map(control => {
    const point = mapPointToWgs84(georeference, { x: control.x, y: control.y });
    return { latitude: point.latitude, longitude: point.longitude, radiusM };
  });
}

/**
 * Magnetstämpling i O-Tids app (prov, ADR-0227 tillägg 2026-12-01). Magnetometern startas när spårningen för passet är igång
 * (första punkten efter start; godkännandet kom före), och utslagen kommer ur appens magnetjournal: direkt som händelser och
 * ikapp med `magnetRead` när sidan syns igen. Varje utslag bedöms här med reglerna i `@o-tid/domain`: positionen närmast i
 * tid (högst 15 s ifrån, noggrann nog) måste ligga inom kontrollens radie, annars blir det ingen stämpling. Appen har redan
 * pipit om positionen låg inom ett område (`signalled`); annars pingar webben vid en giltig stämpling.
 */
export interface MagnetPunches {
  readonly punches: readonly { readonly punch: VirtualPunch; readonly code: string; readonly signalled: boolean }[];
  /** Något utslag blev ingen stämpling (utanför kontrollernas område eller utan noggrann position). */
  readonly outside: boolean;
  readonly magnetSeq: number;
}

export function useMagnetPunch({ enabled, attempt, runRef, course, georeference, settings, perMm, onHits }: {
  enabled: boolean; attempt: number; runRef: MutableRefObject<StoredBingoRun | undefined>; course: VirtualCourse | undefined;
  georeference: MapGeoreference | null; settings: VirtualSettings; perMm: number;
  /** Stämplingarna som utslagen gav och det senaste bedömda utslaget; anroparen sparar loppet. */
  onHits: (result: MagnetPunches) => void;
}) {
  const [state, setState] = useState<MagnetState>("idle");
  const stateRef = useRef<MagnetState>("idle");
  const fixes = useRef<TimedMapFix[]>([]);
  const session = useRef<string | undefined>(undefined);
  const onHitsRef = useRef(onHits);
  useEffect(() => { onHitsRef.current = onHits; }, [onHits]);
  const set = useCallback((next: MagnetState) => { stateRef.current = next; setState(next); }, []);

  /** Bedömer utslagen efter loppets `magnetSeq` (ett utslag bedöms en gång). */
  const judge = useCallback((hits: readonly MagnetHitEvent[]) => {
    const run = runRef.current;
    if (!run || !course) return;
    let seq = run.magnetSeq ?? 0;
    let punches = [...(run.punches ?? [])];
    const found: { punch: VirtualPunch; code: string; signalled: boolean }[] = [];
    let outside = false;
    for (const hit of [...hits].sort((a, b) => a.seq - b.seq)) {
      if (hit.seq <= seq) continue;
      seq = hit.seq;
      const fix = magnetFix(fixes.current, hit.t, VIRTUAL_RULES.punchAccuracyM);
      const punch = fix ? nextVirtualPunch(course, punches, run.startedAt, fix, hit.t, settings.radiusM, perMm) : undefined;
      if (punch) { punches = [...punches, punch.punch]; found.push({ ...punch, signalled: hit.signalled }); } else outside = true;
    }
    if (seq !== (run.magnetSeq ?? 0)) onHitsRef.current({ punches: found, outside, magnetSeq: seq });
  }, [runRef, course, settings.radiusM, perMm]);

  // Lyssnar på utslagen och räknar ikapp när sidan syns. Stoppar magnetometern när passet slutar eller sidan lämnas.
  useEffect(() => {
    const bridge = magnetBridge();
    const run = runRef.current;
    if (!enabled || !bridge || !run) return;
    const sessionId = run.runnerId;
    if (session.current !== sessionId) { session.current = sessionId; fixes.current = []; }
    const handle = bridge.addListener("magnetHit", hit => { if (hit.sessionId === sessionId) judge([hit]); });
    const catchUp = () => {
      const current = runRef.current;
      if (!current || current.runnerId !== sessionId) return;
      bridge.magnetRead({ sessionId, afterSeq: current.magnetSeq ?? 0 }).then(page => judge(page.hits),
        (error: unknown) => console.error("Magnetjournalen i appen kunde inte läsas", error));
    };
    catchUp();
    const visibility = () => { if (document.visibilityState === "visible") catchUp(); };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      removeListener(handle);
      if (stateRef.current !== "idle") {
        void bridge.magnetStop().catch((error: unknown) => console.warn("Magnetometern i appen kunde inte stoppas", error));
      }
      set("idle");
    };
  }, [enabled, attempt, runRef, judge, set]);

  /**
   * En position under passet (kartans mm, med tid): sparas för bedömningen, och startar magnetometern första gången (då
   * spårningen säkert är igång för passet i appen).
   */
  const noteFix = useCallback((fix: TimedMapFix) => {
    if (!enabled) return;
    if (fix.accuracyM <= VIRTUAL_RULES.punchAccuracyM) fixes.current.push(fix);
    const bridge = magnetBridge();
    const run = runRef.current;
    if (stateRef.current !== "idle" || !bridge || !run || !course || !georeference) return;
    set("starting");
    bridge.magnetStart({ sessionId: run.runnerId, thresholdUt: magnetThreshold(settings.magnetThresholdUt),
      areas: magnetAreas(course, georeference, settings.radiusM), samples: false })
      .then(() => { if (stateRef.current === "starting") set("on"); }, (error: unknown) => {
        console.error("Magnetometern i appen kunde inte startas", error);
        if (stateRef.current === "starting") set("failed");
      });
  }, [enabled, runRef, course, georeference, settings.magnetThresholdUt, settings.radiusM, set]);

  return { state, noteFix };
}
