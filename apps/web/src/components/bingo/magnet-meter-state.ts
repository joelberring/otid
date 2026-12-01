import { EMPTY_MAGNET_STATE, MAGNET_DEFAULTS, magnetMagnitude, magnetStep, type MagnetHit, type MagnetState } from "@o-tid/domain";

/** Så lång historik visar mätsidan (ms). */
export const METER_WINDOW_MS = 10_000;

/** Mätsidans läge: webbens detektering (förlagan i `@o-tid/domain`), historiken för kurvan och räknarna. */
export interface MeterState {
  readonly detector: MagnetState;
  /** `[t, |B|, baslinje]` för de senaste tio sekunderna. */
  readonly history: readonly (readonly [number, number, number])[];
  readonly hits: number;
  readonly peak: number;
  readonly lastHit: MagnetHit | undefined;
}

export const EMPTY_METER: MeterState = { detector: EMPTY_MAGNET_STATE, history: [], hits: 0, peak: 0, lastHit: undefined };

/** En bit prov från appen (`[t, x, y, z]`) in: nytt läge och hur många nya utslag webben såg. */
export function meterStep(state: MeterState, samples: readonly (readonly [number, number, number, number])[], thresholdUt: number):
  { state: MeterState; newHits: number } {
  let detector = state.detector;
  const added: [number, number, number][] = [];
  let hits = state.hits, peak = state.peak, lastHit = state.lastHit, newHits = 0;
  for (const [t, x, y, z] of samples) {
    const step = magnetStep(detector, { t, x, y, z }, { ...MAGNET_DEFAULTS, thresholdUt });
    detector = step.state;
    const value = magnetMagnitude({ x, y, z });
    if (Number.isFinite(value)) { added.push([t, value, detector.baseline ?? value]); peak = Math.max(peak, value); }
    if (step.hit) { hits += 1; newHits += 1; lastHit = step.hit; }
  }
  const latest = added.length > 0 ? added[added.length - 1]![0] : state.history[state.history.length - 1]?.[0] ?? 0;
  const history = [...state.history, ...added].filter(([t]) => t > latest - METER_WINDOW_MS);
  return { state: { detector, history, hits, peak, lastHit }, newHits };
}
