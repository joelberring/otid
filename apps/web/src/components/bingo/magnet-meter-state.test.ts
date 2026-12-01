import { describe, expect, it } from "vitest";
import { EMPTY_METER, meterStep } from "./magnet-meter-state";

describe("mätsidan för magnetstämpling", () => {
  it("räknar utslag med samma regler som stämplingen, högsta värdet och tio sekunders historik", () => {
    const samples: [number, number, number, number][] = [];
    for (let t = 0; t <= 15_000; t += 20) {
      const pulse = t >= 12_000 && t <= 12_400 ? 800 * Math.sin(((t - 12_000) / 400) * Math.PI) : 0;
      samples.push([t, 40 + pulse, 20, 20]);
    }
    let state = EMPTY_METER;
    let hits = 0;
    for (let index = 0; index < samples.length; index += 10) {
      const step = meterStep(state, samples.slice(index, index + 10), 200);
      state = step.state; hits += step.newHits;
    }
    expect(hits).toBe(1);
    expect(state.hits).toBe(1);
    expect(state.peak).toBeGreaterThan(800);
    expect(state.history[0]![0]).toBeGreaterThan(5000);
    expect(state.lastHit!.baselineUt).toBeCloseTo(Math.hypot(40, 20, 20), 0);
    // Högre tröskel: samma puls räknas inte.
    expect(meterStep(EMPTY_METER, samples, 1000).newHits).toBe(0);
  });
});
