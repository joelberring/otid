/**
 * Magnetstämpling (prov, ägaren 2026-12-01): en neodymmagnet hänger vid kontrollen och löparen för den mot telefonen i fickan.
 * Telefonens magnetometer ger fältet (µT, tre axlar); här är detekteringen som ren funktion. Samma algoritm finns i appens
 * inbyggda modul (`MagnetDetector.kt` och `MagnetDetector.swift`) för pipet med låst skärm; den här är förlagan, och mätsidan
 * kör båda sida vid sida så att de kan jämföras på telefonen.
 *
 * - Bara fältets storlek |B| används: oberoende av hur telefonen ligger i fickan.
 * - En baslinje följer långsamma ändringar (gång, telefonen som vrids, temperatur) med tidskonstanten `baselineTauMs`.
 *   Ett MagSafe-skal eller en magnet i fodralet ger en fast förskjutning som baslinjen redan har med.
 * - Utslag när |B| avviker minst `thresholdUt` från baslinjen och kom dit snabbt (inom `riseMs` från senast det var lugnt).
 * - Spärrtid mot dubbla utslag: inget nytt utslag inom `refractoryMs`, och inte förrän fältet har gått tillbaka mot baslinjen.
 * - En avvikelse som står kvar längre än `holdMaxMs` (t.ex. ett magnetiskt fäste) blir ny baslinje.
 */

export interface MagnetOptions {
  /** Avvikelse från baslinjen som räknas som magnet (µT). Jordens fält är cirka 50 µT. */
  readonly thresholdUt: number;
  readonly baselineTauMs: number;
  readonly riseMs: number;
  readonly refractoryMs: number;
  readonly holdMaxMs: number;
}

export const MAGNET_DEFAULTS: MagnetOptions = {
  thresholdUt: 200,
  baselineTauMs: 3000,
  riseMs: 1500,
  refractoryMs: 3000,
  holdMaxMs: 5000
};

/** Ledarens tröskel får ligga här (µT); utanför gäller förvalet. */
export const MAGNET_THRESHOLD_RANGE = { min: 50, max: 2000 } as const;

export interface MagnetSample {
  /** Tiden i ms (telefonens klocka). */
  readonly t: number;
  /** Fältet i µT längs telefonens axlar. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MagnetState {
  readonly baseline: number | null;
  readonly lastT: number;
  /** Senaste tiden då avvikelsen var liten (under en fjärdedel av tröskeln). */
  readonly quietAt: number;
  /** Sant när fältet har gått tillbaka mot baslinjen efter förra utslaget. */
  readonly armed: boolean;
  readonly lastHitAt: number | null;
  /** Sedan när avvikelsen har legat över halva tröskeln (för `holdMaxMs`). */
  readonly holdSince: number | null;
}

export interface MagnetHit {
  readonly t: number;
  readonly magnitudeUt: number;
  readonly baselineUt: number;
}

export const EMPTY_MAGNET_STATE: MagnetState = { baseline: null, lastT: 0, quietAt: 0, armed: true, lastHitAt: null, holdSince: null };

export function magnetMagnitude(sample: Pick<MagnetSample, "x" | "y" | "z">): number {
  return Math.hypot(sample.x, sample.y, sample.z);
}

/** Tröskeln ur ledarens inställning: ett tal inom `MAGNET_THRESHOLD_RANGE`, annars förvalet. */
export function magnetThreshold(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value >= MAGNET_THRESHOLD_RANGE.min && value <= MAGNET_THRESHOLD_RANGE.max
    ? value : MAGNET_DEFAULTS.thresholdUt;
}

/** Ett prov in: nytt läge, och ett utslag om magneten kändes. Prov med samma eller äldre tid ändrar inget. */
export function magnetStep(state: MagnetState, sample: MagnetSample, options: MagnetOptions = MAGNET_DEFAULTS): { state: MagnetState; hit?: MagnetHit } {
  const value = magnetMagnitude(sample);
  if (!Number.isFinite(value)) return { state };
  if (state.baseline === null) return { state: { ...EMPTY_MAGNET_STATE, baseline: value, lastT: sample.t, quietAt: sample.t } };
  if (sample.t <= state.lastT) return { state };
  const dt = Math.min(sample.t - state.lastT, 1000);
  const deviation = Math.abs(value - state.baseline);
  const quiet = deviation < options.thresholdUt / 4;
  const near = deviation < options.thresholdUt / 2;
  let { baseline, quietAt, armed, lastHitAt, holdSince } = state;
  if (quiet) quietAt = sample.t;
  if (near) armed = true;
  let hit: MagnetHit | undefined;
  if (armed && deviation >= options.thresholdUt && sample.t - quietAt <= options.riseMs
    && (lastHitAt === null || sample.t - lastHitAt >= options.refractoryMs)) {
    hit = { t: sample.t, magnitudeUt: value, baselineUt: baseline };
    armed = false;
    lastHitAt = sample.t;
  }
  if (near) {
    holdSince = null;
    baseline += (value - baseline) * (1 - Math.exp(-dt / options.baselineTauMs));
  } else {
    holdSince ??= sample.t;
    if (sample.t - holdSince >= options.holdMaxMs) {
      // Ett nytt fast fält (fäste, skal): det blir baslinjen, och nästa magnet räknas mot det.
      baseline = value; holdSince = null; quietAt = sample.t; armed = true;
    }
  }
  return { state: { baseline, lastT: sample.t, quietAt, armed, lastHitAt, holdSince }, ...(hit ? { hit } : {}) };
}

/** Alla utslag i en följd av prov (för tester och mätsidan). */
export function magnetHits(samples: readonly MagnetSample[], options: MagnetOptions = MAGNET_DEFAULTS): MagnetHit[] {
  let state = EMPTY_MAGNET_STATE;
  const hits: MagnetHit[] = [];
  for (const sample of samples) {
    const step = magnetStep(state, sample, options);
    state = step.state;
    if (step.hit) hits.push(step.hit);
  }
  return hits;
}

/** En position i kartans mm med tiden (ms) och noggrannheten. */
export interface TimedMapFix { readonly x: number; readonly y: number; readonly accuracyM: number; readonly t: number }

/** Positioner som ligger längre än så från utslaget i tid räknas inte (telefonen kan ha flyttat sig). */
export const MAGNET_FIX_WINDOW_MS = 15_000;

/**
 * Positionen för ett utslag: den som ligger närmast i tid (högst `MAGNET_FIX_WINDOW_MS` från utslaget) bland dem som är
 * tillräckligt noggranna för en stämpling. Ingen sådan: undefined, och utslaget blir ingen stämpling.
 */
export function magnetFix(fixes: readonly TimedMapFix[], hitAt: number, maxAccuracyM: number): TimedMapFix | undefined {
  let best: TimedMapFix | undefined;
  for (const fix of fixes) {
    if (!(fix.accuracyM <= maxAccuracyM) || Math.abs(fix.t - hitAt) > MAGNET_FIX_WINDOW_MS) continue;
    if (!best || Math.abs(fix.t - hitAt) < Math.abs(best.t - hitAt)) best = fix;
  }
  return best;
}
