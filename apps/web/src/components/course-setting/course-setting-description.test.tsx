import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { testDocument } from "../../lib/course-setting-test-document";
import { DescriptionPanel } from "./course-setting-description";

// Komponenterna använder JSX utan att importera React (Next); testet ger dem React (vitest kompilerar klassiskt).
(globalThis as { React?: typeof React }).React = React;

const render = (document = testDocument(), raceTitle?: string) => renderToStaticMarkup(<DescriptionPanel document={document} view="k" variant={undefined}
  selection={undefined} settings={{ kind: "SYMBOLS", language: "sv" }} onSettings={() => undefined} onSelect={() => undefined} onEdit={() => undefined}
  onPrint={() => undefined} raceTitle={raceTitle} />);

describe("beskrivningens rubrik i banläggningen (ägaren 2026-11-30)", () => {
  it("visar tävlingens namn som på utskriften, och rubrikraden går att dubbelklicka på", () => {
    const html = render(testDocument(), "Stockholm by Night");
    expect(html).toContain(">Stockholm by Night<");
    expect(html).not.toContain(">Träning<");
    expect(html).toContain('data-ref="$title"');
    expect(html).toContain("Rubrik: Stockholm by Night. Dubbelklicka för att ändra.");
  });

  it("visar banläggningens egen rubrik när den är vald", () => {
    const document = testDocument();
    const html = render({ ...document, event: { ...document.event, title: "SBN 2026", printFileTitle: true } }, "Stockholm by Night");
    expect(html).toContain(">SBN 2026<");
  });

  it("visar filens titel utan tävlingens namn", () => {
    expect(render(testDocument(), undefined)).toContain(">Träning<");
  });
});
