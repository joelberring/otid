import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RegistrationForm } from "./registration-form";
import { testPackage } from "./test-support";

(globalThis as { React?: typeof React }).React = React;

/** «Ny bana från stämplingarna» (ägaren 2026-12-06): knappen bara för admin; utan klasser visas förslaget direkt. */
describe("knappen Ny bana från stämplingarna", () => {
  const payload = { punches: [41, 42, 42, 43].map((code, index) => ({ code, punchedAt: `2026-10-01T17:${String(10 + index)}:00.000Z` })) };
  const render = (admin: boolean, pkg = testPackage()) => renderToStaticMarkup(<RegistrationForm pkg={pkg} cardNumber="7999101"
    payload={payload} items={[]} registrations={[]} search={undefined} onSubmit={async () => {}} onLink={async () => {}}
    onCreateCourse={admin ? async () => {} : undefined} />);

  it("funktionären ser inte knappen; direktanmälan är som förut", () => {
    const html = render(false);
    expect(html).not.toContain("Ny bana från stämplingarna");
    expect(html).toContain("register-classId");
    expect(html).toContain(">Lägg till</button>");
  });

  it("admin ser knappen bredvid direktanmälan", () => {
    const html = render(true);
    expect(html).toContain("Ny bana från stämplingarna");
    expect(html).toContain("register-classId");
  });

  it("utan klasser visar admin förslaget: koderna (dubbelstämpling ihopslagen), «Bana 1» och «Öppen»", () => {
    const base = testPackage();
    const pkg = { ...base, raceSnapshot: { ...base.raceSnapshot, classes: [], courses: [], entries: [], cardAssignments: [] } };
    const html = render(true, pkg);
    expect(html).toContain("Kontroller: 41 – 42 – 43");
    expect(html).toContain('value="Bana 1"');
    expect(html).toContain('value="Öppen"');
    expect(html).toContain("Skapa banan och anmäl");
    expect(html).not.toContain("register-classId");
    expect(render(false, pkg)).toContain("Tävlingen har inga klasser");
  });
});
