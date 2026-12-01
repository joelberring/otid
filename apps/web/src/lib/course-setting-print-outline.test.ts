/** Ägaren 2026-12-01: numrets vita kant i förhandsvisningen (`pageNodes`), som PDF:en: bara linje, 2 × kanten i papperets mm. */
import { describe, expect, it } from "vitest";
import { withNumberOutlines, type OverprintPrimitive } from "@o-tid/course-setting";
import { pageNodes } from "./course-setting-print";

const number: OverprintPrimitive = { kind: "text", role: "NUMBER", color: "COURSE", at: { x: 10, y: 10 }, text: "38", heightMm: 4, align: "center", ref: "c1" };
const page = { transform: { scale: 0.5, translateX: 0, translateY: 100 }, clip: { x: 0, y: 0, width: 100, height: 100 },
  mapArea: { minX: 0, minY: 0, maxX: 200, maxY: 200 } };

describe("pageNodes: numrets vita kant", () => {
  it("konturen är vit linje med dubbla kantens bredd före numret; utan kant ingen", () => {
    const plain = pageNodes({ ...page, figures: [number] }, new Map() as never);
    expect(plain).toHaveLength(1);
    expect(plain[0]).not.toHaveProperty("outline");
    const nodes = pageNodes({ ...page, figures: withNumberOutlines([number], 0.25) }, new Map() as never);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toMatchObject({ tag: "text", text: "38", fill: "#fff", outline: 0.5 });
    expect(nodes[1]).toMatchObject({ tag: "text", text: "38" });
    expect(nodes[1]).not.toHaveProperty("outline");
  });
});
