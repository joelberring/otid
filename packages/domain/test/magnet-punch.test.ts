import { describe, expect, it } from "vitest";
import {
  EMPTY_MAGNET_STATE, MAGNET_DEFAULTS, magnetFix, magnetHits, magnetStep, magnetThreshold, type MagnetSample
} from "../src/magnet-punch";
import { nextVirtualPunch, VIRTUAL_RULES, type VirtualCourse } from "../src/virtual-controls";

const HZ = 50;
const STEP = 1000 / HZ;

/** Ett enkelt, upprepbart brus (xorshift) så att testerna blir desamma varje gång. */
function noise(seed: number) {
  let value = seed;
  return () => { value ^= value << 13; value ^= value >>> 17; value ^= value << 5; return ((value >>> 0) / 0xffffffff) * 2 - 1; };
}

/**
 * Prov i `seconds` sekunder: `field(t)` ger fältets storlek (µT) längs en riktning som vrider sig långsamt (telefonen i fickan),
 * med brus på ±`jitter` µT per axel.
 */
function samples(seconds: number, field: (t: number) => number, jitter = 3, seed = 7): MagnetSample[] {
  const random = noise(seed);
  const out: MagnetSample[] = [];
  for (let t = 0; t <= seconds * 1000; t += STEP) {
    const angle = t / 4000;
    const size = field(t);
    out.push({ t, x: size * Math.cos(angle) + jitter * random(), y: size * Math.sin(angle) * 0.6 + jitter * random(),
      z: size * Math.sin(angle) * 0.8 + jitter * random() });
  }
  return out;
}

const EARTH = 50;
/** En magnet som förs förbi fickan: upp till `peak` µT över fältet och ner igen på `ms` millisekunder. */
const pulse = (at: number, peak: number, ms = 600) => (t: number) => t >= at && t <= at + ms ? peak * Math.sin(((t - at) / ms) * Math.PI) : 0;

describe("magnetstämpling: detekteringen", () => {
  it("brus och telefonen som vrids i fickan ger inga utslag", () => {
    expect(magnetHits(samples(60, () => EARTH, 8))).toEqual([]);
  });

  it("långsam drift (100 µT på en minut) följs av baslinjen utan utslag", () => {
    expect(magnetHits(samples(60, t => EARTH + (100 * t) / 60_000))).toEqual([]);
  });

  it("en tydlig puls ger ett utslag, oavsett telefonens riktning", () => {
    const hits = magnetHits(samples(10, t => EARTH + pulse(4000, 800)(t)));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.t).toBeGreaterThan(4000);
    expect(hits[0]!.t).toBeLessThan(4600);
    expect(hits[0]!.baselineUt).toBeGreaterThan(40);
    expect(hits[0]!.baselineUt).toBeLessThan(60);
    // Samma puls längs en annan axel.
    const turned = samples(10, t => EARTH + pulse(4000, 800)(t)).map(sample => ({ t: sample.t, x: sample.z, y: sample.x, z: -sample.y }));
    expect(magnetHits(turned)).toHaveLength(1);
  });

  it("MagSafe eller magnet i skalet: en fast förskjutning mäts mot baslinjen", () => {
    expect(magnetHits(samples(30, () => 450))).toEqual([]);
    expect(magnetHits(samples(10, t => 450 + pulse(5000, 400)(t)))).toHaveLength(1);
    // En magnet som sänker fältet (motsatt riktning mot skalets) räknas också.
    expect(magnetHits(samples(10, t => 450 - pulse(5000, 400)(t)))).toHaveLength(1);
  });

  it("ett fäste som sätts på mitt i passet: ett utslag, sedan ny baslinje och nästa magnet känns", () => {
    const hits = magnetHits(samples(30, t => (t >= 5000 ? 400 : EARTH) + pulse(20_000, 600)(t)));
    expect(hits.map(hit => Math.round(hit.t / 1000))).toEqual([5, 20]);
    expect(hits[1]!.baselineUt).toBeGreaterThan(350);
  });

  it("två pulser inom spärrtiden ger ett utslag; efter spärrtiden två", () => {
    const close = magnetHits(samples(10, t => EARTH + pulse(3000, 800)(t) + pulse(4500, 800)(t)));
    expect(close).toHaveLength(1);
    const apart = magnetHits(samples(15, t => EARTH + pulse(3000, 800)(t) + pulse(8000, 800)(t)));
    expect(apart).toHaveLength(2);
  });

  it("magneten som hålls kvar mot telefonen ger bara ett utslag", () => {
    expect(magnetHits(samples(10, t => EARTH + (t >= 3000 && t < 7000 ? 900 : 0)))).toHaveLength(1);
  });

  it("en svag eller långsam magnet räknas inte; tröskeln går att ändra", () => {
    expect(magnetHits(samples(10, t => EARTH + pulse(4000, 150)(t)))).toEqual([]);
    expect(magnetHits(samples(10, t => EARTH + pulse(4000, 150)(t)), { ...MAGNET_DEFAULTS, thresholdUt: 100 })).toHaveLength(1);
    // Samma styrka men över sex sekunder: baslinjen hinner med.
    expect(magnetHits(samples(20, t => EARTH + pulse(4000, 250, 12_000)(t)))).toEqual([]);
    expect(magnetThreshold(undefined)).toBe(200);
    expect(magnetThreshold(30)).toBe(200);
    expect(magnetThreshold(300)).toBe(300);
  });

  it("prov utan ny tid eller med ogiltigt värde ändrar inget", () => {
    const first = magnetStep(EMPTY_MAGNET_STATE, { t: 1000, x: 50, y: 0, z: 0 }).state;
    expect(magnetStep(first, { t: 1000, x: 900, y: 0, z: 0 })).toEqual({ state: first });
    expect(magnetStep(first, { t: 2000, x: Number.NaN, y: 0, z: 0 })).toEqual({ state: first });
  });
});

describe("magnetstämpling: bara inom kontrollens område", () => {
  // 1:10 000: 10 m per mm. Kontroll 31 i (100, 100), mål i (200, 100).
  const course: VirtualCourse = { order: "ORDERED", controls: [
    { id: "s", kind: "START", code: "S", x: 0, y: 0, points: 0 },
    { id: "c1", kind: "CONTROL", code: "31", x: 100, y: 100, points: 10 },
    { id: "f", kind: "FINISH", code: "M", x: 200, y: 100, points: 0 }] };
  const radius = VIRTUAL_RULES.defaultRadiusM;

  it("utslaget får positionen närmast i tid och blir en stämpling inom radien", () => {
    const fixes = [{ x: 90, y: 90, accuracyM: 5, t: 9000 }, { x: 101, y: 100, accuracyM: 6, t: 10_400 }, { x: 110, y: 100, accuracyM: 5, t: 13_000 }];
    const fix = magnetFix(fixes, 10_000, VIRTUAL_RULES.punchAccuracyM);
    expect(fix).toEqual(fixes[1]);
    expect(nextVirtualPunch(course, [], 0, fix!, 10_000, radius, 10)).toMatchObject({ code: "31", punch: { control: "c1", at: 10_000 } });
  });

  it("utanför GPS-området, med för dålig position eller utan färsk position blir det ingen stämpling", () => {
    const outside = magnetFix([{ x: 150, y: 100, accuracyM: 5, t: 10_000 }], 10_000, VIRTUAL_RULES.punchAccuracyM)!;
    expect(nextVirtualPunch(course, [], 0, outside, 10_000, radius, 10)).toBeUndefined();
    expect(magnetFix([{ x: 100, y: 100, accuracyM: 35, t: 10_000 }], 10_000, VIRTUAL_RULES.punchAccuracyM)).toBeUndefined();
    expect(magnetFix([{ x: 100, y: 100, accuracyM: 5, t: 40_000 }], 10_000, VIRTUAL_RULES.punchAccuracyM)).toBeUndefined();
  });
});
