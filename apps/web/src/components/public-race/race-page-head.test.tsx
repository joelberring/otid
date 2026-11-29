import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RacePageHead } from "./race-page-head";

(globalThis as { React?: typeof React }).React = React;
const raceId = "10000000-0000-4000-8000-000000000001";

describe("listsidornas huvud (steg F6)", () => {
  it("brödsmulan till tävlingssidan, namnet och flikarna med den aktiva markerad", () => {
    const html = renderToStaticMarkup(<RacePageHead raceId={raceId} shortCode="k7m2qx" eventName="Natt-KM" current="results" language="sv" />);
    expect(html).toContain('href="/t/k7m2qx"');
    expect(html).toContain("<h1>Natt-KM</h1>");
    expect(html).toContain('aria-label="Tävlingens sidor"');
    expect(/<a [^>]*aria-current="page"[^>]*>/.exec(html)?.[0]).toContain(`href="/results/${raceId}"`);
    expect(html).toContain(`href="/results/${raceId}/splits"`);
    expect(html).toContain('href="/t/k7m2qx/live"');
    expect(html).toContain(`href="/starts/${raceId}"`);
  });

  it("utan sträcktider och utan publicerad startlista saknas de flikarna", () => {
    const html = renderToStaticMarkup(<RacePageHead raceId={raceId} shortCode="k7m2qx" eventName="Stafetten" current="live" language="en"
      splits={false} startList={false} />);
    expect(html).not.toContain("/splits");
    expect(html).not.toContain(`/starts/${raceId}`);
    expect(/<a [^>]*aria-current="page"[^>]*>/.exec(html)?.[0]).toContain('href="/t/k7m2qx/live"');
    expect(html).toContain("Results");
  });
});
