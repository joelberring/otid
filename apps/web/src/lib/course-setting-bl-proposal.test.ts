import { describe, expect, it } from "vitest";
import { BUILT_IN_PRINT_PROFILES } from "@o-tid/course-setting";
import { approvalEdits, COMPARE_MAX_PX, compareDpi, compareFrame, cssOfCmyk, RenderQueue } from "./course-setting-bl-proposal";

describe("färgerna på skärmen, sparandet och jämförelsen", () => {
  it("CMYK som skärmfärg och ändringarna som sparar och väljer profilen", () => {
    expect(cssOfCmyk({ c: 0, m: 0, y: 0, k: 0 })).toBe("rgb(255, 255, 255)");
    const profile = BUILT_IN_PRINT_PROFILES[0]!;
    expect(approvalEdits(profile)).toEqual([{ type: "PUT_PRINT_PROFILE", profile }, { type: "SET_EVENT", changes: { printProfileId: profile.id } }]);
  });

  it("jämförelsens utsnitt: banan med marginal inom ramens kartyta, i papperets mm", () => {
    const frame = { clip: { x: 10, y: 10, width: 190, height: 277 }, transform: { scale: 1, translateX: 10, translateY: 287 },
      mapArea: { minX: 0, minY: 0, maxX: 190, maxY: 277 },
      figures: [{ kind: "circle" as const, role: "CONTROL" as const, color: "COURSE" as const, center: { x: 50, y: 60 }, diameter: 6, lineWidth: 0.35 },
        { kind: "polyline" as const, role: "LEG" as const, color: "COURSE" as const, points: [{ x: 50, y: 60 }, { x: 80, y: 100 }], width: 0.35 }] };
    const cut = compareFrame(frame, 10);
    expect(cut.mapArea).toEqual({ minX: 37, minY: 47, maxX: 90, maxY: 110 });
    expect(cut.clip).toEqual({ x: 47, y: 177, width: 53, height: 63 });
    const empty = { ...frame, figures: [] };
    expect(compareFrame(empty)).toBe(empty);
  });

  it("kön ritar en bild i taget, högst prioritet först", async () => {
    const queue = new RenderQueue();
    const order: string[] = [];
    let release!: () => void;
    const first = queue.add(() => new Promise<string>(resolve => { release = () => { order.push("ark 1"); resolve("a"); }; }), 0);
    const sheet = queue.add(async () => { order.push("ark 2"); return "b"; }, 0);
    const thumb = queue.add(async () => { order.push("kartbit"); return "c"; }, 2);
    release();
    expect(await Promise.all([first, sheet, thumb])).toEqual(["a", "b", "c"]);
    expect(order).toEqual(["ark 1", "kartbit", "ark 2"]);
  });

  it("jämförelsen ritas högst 1 400 px på längsta sidan (Högdalen: hela A4 liggande) och högst 220 dpi", () => {
    const a4 = compareDpi({ width: 282.7, height: 195.8 });
    expect(282.7 * a4 / 25.4).toBeCloseTo(COMPARE_MAX_PX, 0);
    expect(compareDpi({ width: 60, height: 40 })).toBe(220);
  });
});
