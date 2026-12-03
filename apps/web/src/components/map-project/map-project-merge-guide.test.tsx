import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MapProjectView } from "@o-tid/contracts";
import type { SeamPlan } from "@o-tid/map-revision";
import type { SymbolObject } from "../../lib/map-project-protocol";
import { MapProjectMergeGuide } from "./map-project-merge-guide";
import type { useMapProjectImport } from "./use-map-project-import";
import { isDirectionalCode, seamChanges } from "./use-map-project-seams";

(globalThis as { React?: typeof React }).React = React;

const view = { projectId: "p", viewer: { canPropose: true, canEdit: true, canDecide: true } } as unknown as MapProjectView;
const square = (x: number) => [[{ x, y: 0 }, { x: x + 10, y: 0 }, { x: x + 10, y: 10 }, { x, y: 10 }]];
const areas = [{ areaId: "a", name: "Älvsjö", polygon: square(0) }, { areaId: "b", name: "Långbro", polygon: square(10), revisedOn: "2023-01-01" }];
const importer = { file: undefined, result: undefined, canImport: true, progress: undefined, skipped: new Set(), lastPlaced: undefined } as unknown as ReturnType<typeof useMapProjectImport>;
const render = (scale: number, list = areas) => renderToStaticMarkup(<MapProjectMergeGuide view={view} scale={scale} symbols={new Map()} areas={list}
  importer={importer} seams={undefined} onAreas={() => undefined} onNorm={() => undefined} onRevise={() => undefined} defaultOpen />);

describe("guiden Slå ihop kartor på sidan", () => {
  it("säger att kartan inte är i sprintnormen och visar åtta steg", () => {
    const html = render(15000);
    expect(html).toContain('data-step="target"');
    expect(html.match(/data-testid="map-project-merge-step-/g)).toHaveLength(8);
    expect(html).toContain('data-testid="map-project-merge-target"');
  });

  it("listar etapperna med en knapp för kartfilen när målet och etapperna är klara", () => {
    const html = render(4000);
    expect(html).toContain('data-step="load"');
    expect(html.match(/data-testid="map-project-merge-area"/g)).toHaveLength(2);
    expect(html).toContain("Älvsjö");
    expect(html).toContain('accept=".ocd,.omap,.xmap"');
  });

  it("står på etapperna när kartan bara har en", () => {
    expect(render(4000, areas.slice(0, 1))).toContain('data-step="stages"');
  });
});

describe("skarvarna", () => {
  it("fogar bara branter och murar huvud mot svans", () => {
    for (const code of ["201", "201.1", "202", "104", "105.2", "513.2"]) expect(isDirectionalCode(code)).toBe(true);
    for (const code of ["501.1", "105", "513.1", "507"]) expect(isDirectionalCode(code)).toBe(false);
  });

  it("formar om det som behålls och tar bort resten i samma ändring", () => {
    const object = (key: string) => ({ key, ref: { kind: "BASE", key }, object: { symbol: "s", kind: "line", path: [{ type: "M", x: 0, y: 0 }, { type: "L", x: 1, y: 1 }] } }) as unknown as SymbolObject;
    const joined = { symbol: "s", kind: "LINE", path: [] } as never;
    const plan = { lines: [{ keep: "1", remove: ["2"], object: joined }], areas: [], points: ["3"], open: [], borders: [] } as unknown as SeamPlan;
    const changes = seamChanges(plan, [object("1"), object("2"), object("3")]);
    expect(changes.map(change => [change.key, change.kind])).toEqual([["1", "RESHAPE"], ["2", "DELETE"], ["3", "DELETE"]]);
  });
});
