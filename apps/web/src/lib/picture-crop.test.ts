import { describe, expect, it } from "vitest";
import { cropOf, initialCropView, outputSize, panned } from "./picture-crop";

/** Steg F5: beskärningen till 4:3 vid uppladdning. */
describe("bildens beskärning", () => {
  it("tar största 4:3 ur mitten av en bred och en hög bild", () => {
    expect(cropOf(1600, 900, initialCropView(1600, 900))).toEqual({ x: 200, y: 0, width: 1200, height: 900 });
    expect(cropOf(900, 1600, initialCropView(900, 1600))).toEqual({ x: 0, y: 462.5, width: 900, height: 675 });
  });

  it("zoomar mot mittpunkten och håller utsnittet inne i bilden", () => {
    expect(cropOf(1600, 900, { zoom: 2, centerX: 800, centerY: 450 })).toEqual({ x: 500, y: 225, width: 600, height: 450 });
    expect(cropOf(1600, 900, { zoom: 2, centerX: 0, centerY: 0 })).toEqual({ x: 0, y: 0, width: 600, height: 450 });
    expect(cropOf(1600, 900, { zoom: 0.5, centerX: 800, centerY: 450 }).width).toBe(1200);
  });

  it("drar bilden åt höger: utsnittet flyttas åt vänster, aldrig utanför", () => {
    const view = { zoom: 2, centerX: 800, centerY: 450 };
    const moved = panned(1600, 900, view, 100, 0, 300);
    expect(moved.centerX).toBe(600);
    expect(cropOf(1600, 900, panned(1600, 900, view, 10_000, 10_000, 300))).toMatchObject({ x: 0, y: 0 });
  });

  it("sparar 4:3 i hela pixlar, högst 960 bred och aldrig uppskalad", () => {
    expect(outputSize({ x: 0, y: 0, width: 1200, height: 900 })).toEqual({ width: 960, height: 720 });
    expect(outputSize({ x: 0, y: 0, width: 403, height: 302.25 })).toEqual({ width: 400, height: 300 });
    expect(outputSize({ x: 0, y: 0, width: 2, height: 1.5 })).toEqual({ width: 4, height: 3 });
  });
});
