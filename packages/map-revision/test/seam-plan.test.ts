import { describe, expect, it } from "vitest";
import type { MapObject, Point } from "@o-tid/map-file";
import { seamBorders, seamPlan, type SeamObject } from "../src";

// Två etapper kant i kant längs x = 0 (mm), och kartans ytterkant runt dem.
const west: Point[] = [{ x: -100, y: -50 }, { x: 0, y: -50 }, { x: 0, y: 50 }, { x: -100, y: 50 }];
const east: Point[] = [{ x: 0, y: -50 }, { x: 100, y: -50 }, { x: 100, y: 50 }, { x: 0, y: 50 }];
const stages = [[west], [east]];
const line = (key: string, symbol: string, points: [number, number][]): SeamObject =>
  ({ key, object: { kind: "line", symbol, path: points.map(([x, y], i) => ({ type: i ? "L" : "M", x, y })) } as MapObject });
const area = (key: string, symbol: string, points: [number, number][]): SeamObject =>
  ({ key, object: { kind: "area", symbol, angle: 0, rings: [[...points, points[0]!].map(([x, y], i) => ({ type: i ? "L" : "M", x, y }))] } as MapObject });
const point = (key: string, symbol: string, x: number, y: number): SeamObject => ({ key, object: { kind: "point", symbol, at: { x, y }, angle: 0 } });

describe("foga skarvarna mellan etapperna (ägaren 2026-12-03)", () => {
  it("bara kanten mellan etapperna är en skarv, inte kartans ytterkant", () => {
    const borders = seamBorders(stages, 0.5);
    expect(borders.length).toBeGreaterThan(0);
    expect(borders.every(([a, b]) => Math.abs(a.x) < 1e-9 && Math.abs(b.x) < 1e-9)).toBe(true);
  });

  it("en väg som klippts vid gränsen och ligger lite förskjuten i nästa karta blir en linje; en linje utan partner listas", () => {
    const plan = seamPlan([
      line("a", "516", [[-40, 10], [0, 10]]), line("b", "516", [[0, 10.4], [40, 10.4]]),
      line("c", "516", [[-40, -20], [0, -20]]),
      // Samma symbol men för långt bort, och en annan symbol på samma ställe: inget fogas.
      line("d", "516", [[0, -30], [40, -30]]), line("e", "505", [[0, 10], [30, 0]])
    ], stages, { toleranceMm: 0.75 });
    expect(plan.lines).toHaveLength(1);
    expect(plan.lines[0]!.keep).toBe("a");
    expect(plan.lines[0]!.remove).toEqual(["b"]);
    const path = plan.lines[0]!.object.kind === "line" ? plan.lines[0]!.object.path : [];
    expect(path.map(command => [command.x, command.y])).toEqual([[-40, 10], [0, 10], [0, 10.4], [40, 10.4]]);
    expect(plan.open.length).toBe(3);
  });

  it("en brant fogas bara huvud mot svans, så att taggarna pekar åt samma håll", () => {
    const directional = (symbol: string) => symbol === "201";
    const opposite = seamPlan([line("a", "201", [[-40, 0], [0, 0]]), line("b", "201", [[40, 0], [0, 0.2]])], stages, { toleranceMm: 0.75, directional });
    expect(opposite.lines).toHaveLength(0);
    const along = seamPlan([line("a", "201", [[0, 0.2], [40, 0]]), line("b", "201", [[-40, 0], [0, 0]])], stages, { toleranceMm: 0.75, directional });
    expect(along.lines).toHaveLength(1);
    expect(along.lines[0]!.keep).toBe("b");
  });

  it("ytor med samma symbol från var sin etapp slås ihop över ett litet glapp; ytor i samma etapp slås aldrig ihop", () => {
    const plan = seamPlan([
      area("w", "501", [[-30, 0], [-0.4, 0], [-0.4, 10], [-30, 10]]), area("e", "501", [[0.3, 0], [30, 0], [30, 10], [0.3, 10]]),
      // Två bitar i samma etapp som delar kant (kartritarens delning) och en annan symbol.
      area("w2", "406", [[-30, 20], [-0.2, 20], [-0.2, 30], [-30, 30]]), area("w3", "406", [[-30, 30], [-0.2, 30], [-0.2, 40], [-30, 40]]),
      area("x", "401", [[0.2, 20], [20, 20], [20, 30], [0.2, 30]])
    ], stages, { toleranceMm: 0.75 });
    expect(plan.areas).toHaveLength(1);
    expect(plan.areas[0]).toMatchObject({ keep: "w", remove: ["e"] });
    const object = plan.areas[0]!.object;
    const xs = object.kind === "area" ? object.rings[0]!.map(command => command.x) : [];
    expect(Math.min(...xs)).toBeCloseTo(-30); expect(Math.max(...xs)).toBeCloseTo(30);
  });

  it("samma punkt från båda kartorna vid gränsen tas en gång", () => {
    const plan = seamPlan([point("p", "417", -0.2, 5), point("q", "417", 0.3, 5.1), point("r", "417", 0.3, 25)], stages, { toleranceMm: 0.75 });
    expect(plan.points).toEqual(["q"]);
  });

  it("utan två etapper finns inga skarvar", () => {
    expect(seamPlan([line("a", "516", [[-40, 10], [0, 10]])], [[west]], { toleranceMm: 1 })).toMatchObject({ lines: [], areas: [], points: [] });
  });
});
