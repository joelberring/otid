import { describe, expect, it } from "vitest";
import { computerClockOffset, measureComputerClock } from "./computer-clock";

/** Ägaren 2026-12-06: datorns klocka mot O-Tids server, provet med kortast svarstid, mitt i frågan. */
describe("datorns klocka mot servern", () => {
  it("väljer provet med kortast svarstid och jämför mitt i frågan", () => {
    expect(computerClockOffset([
      { sentAt: 10_000, receivedAt: 10_400, serverTimeMs: 9_000 },
      { sentAt: 20_000, receivedAt: 20_040, serverTimeMs: 19_720 }
    ])).toBeCloseTo(0.3, 3);
    expect(computerClockOffset([{ sentAt: 0, receivedAt: 5_000, serverTimeMs: 0 }])).toBeUndefined();
    expect(computerClockOffset([])).toBeUndefined();
  });

  it("mäter med flera frågor; en fråga som inte går hoppas över", async () => {
    let t = 1_000;
    const now = () => (t += 10);
    let calls = 0;
    const offset = await measureComputerClock(async () => { calls += 1; if (calls === 1) throw new Error("nät"); return t - 300; }, 3, now);
    expect(calls).toBe(3);
    expect(offset).toBeCloseTo(0.305, 3);
  });
});
