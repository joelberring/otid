/**
 * Gränserna för spårningen i telefonen (ADR-0227, ägaren 2026-12-01): dataminimering enligt regelverket. Ett ställe för
 * maxtiden och hur länge spåret sparas; appen, webbläsarens väg och servern läser härifrån.
 */
export const TRACKING_RULES = {
  /** Längsta spårningen per pass: 2,5 timmar från start. Sedan stoppas GPS och magnetometer, och inga punkter sparas. */
  maxMs: 150 * 60 * 1000,
  /** Spåret (positionerna mellan kontrollerna) tas bort så här många dagar efter passets senaste ändring. */
  trackRetentionDays: 7
} as const;

/** När spårningen senast ska stoppas för ett pass som startade `startedAt` (ms). */
export function trackingStopAt(startedAt: number): number {
  return startedAt + TRACKING_RULES.maxMs;
}

/** Får en punkt med tiden `t` (ms) sparas i passet? Bara från starten och före maxtiden. */
export function withinTrackingWindow(startedAt: number, t: number): boolean {
  return Number.isFinite(t) && t >= startedAt && t < trackingStopAt(startedAt);
}

/** Ska spårningen vara igång nu? Nej efter maxtiden, och nej när arrangemanget är avslutat eller stängt. */
export function trackingAllowed(input: { startedAt: number; now: number; closed: boolean }): boolean {
  return !input.closed && input.now < trackingStopAt(input.startedAt);
}

/** Positionerna i passet utan dem som ligger efter maxtiden (servern sparar aldrig mer än så). */
export function trimToTrackingWindow<T>(startedAt: number, rows: readonly T[], time: (row: T) => number): T[] {
  return rows.filter(row => withinTrackingWindow(startedAt, time(row)));
}
