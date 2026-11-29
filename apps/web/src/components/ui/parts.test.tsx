import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Button, Facts, LiveBadge, NowBadge, SearchField, SectionHeading, SectionMenu, Status, StepRing, Tabs, nextTab, shownFacts } from "./index";

(globalThis as { React?: typeof React }).React = React;

describe("Button (steg F3)", () => {
  it("är en linjeknapp utan angiven sort och lila bara uttryckligen", () => {
    const plain = renderToStaticMarkup(<Button>Spara</Button>);
    expect(plain).not.toContain("primary");
    expect(renderToStaticMarkup(<Button variant="primary">Spara</Button>)).toContain("primary");
    expect(renderToStaticMarkup(<Button variant="selected">Rita</Button>)).toContain("selected");
  });
});

describe("Facts", () => {
  it("visar inte fakta utan värde och har två eller fyra spalter", () => {
    expect(shownFacts([{ label: "A", value: "1" }, { label: "B", value: "" }, { label: "C", value: null }, { label: "D", value: 0 }])
      .map(item => item.label)).toEqual(["A", "D"]);
    const html = renderToStaticMarkup(<Facts columns={4} items={[{ label: "Datum", value: "ons 9 dec" }, { label: "Karta", value: undefined }]} />);
    expect(html).toContain('data-columns="4"');
    expect(html).toContain("<dt>Datum</dt><dd>ons 9 dec</dd>");
    expect(html).not.toContain("Karta");
    expect(renderToStaticMarkup(<Facts items={[{ label: "Karta", value: "" }]} />)).toBe("");
  });
});

describe("Tabs", () => {
  it("går runt med piltangenterna och till kanterna med Home och End", () => {
    const ids = ["a", "b", "c"] as const;
    expect(nextTab(ids, "a", "ArrowRight")).toBe("b");
    expect(nextTab(ids, "c", "ArrowRight")).toBe("a");
    expect(nextTab(ids, "a", "ArrowLeft")).toBe("c");
    expect(nextTab(ids, "b", "End")).toBe("c");
    expect(nextTab(ids, "b", "Home")).toBe("a");
    expect(nextTab(ids, "b", "Enter")).toBeUndefined();
  });

  it("markerar den aktiva fliken och kopplar den till panelen", () => {
    const html = renderToStaticMarkup(<Tabs label="Klubben" active="b" onChange={vi.fn()} tabs={[{ id: "a", label: "A" }, { id: "b", label: "B" }]} />);
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/id="tab-b" aria-selected="true" aria-controls="panel-b" tabindex="0"/);
    expect(html).toMatch(/id="tab-a" aria-selected="false" aria-controls="panel-a" tabindex="-1"/);
  });
});

describe("SectionMenu", () => {
  it("markerar avsnittet man står i", () => {
    const html = renderToStaticMarkup(<SectionMenu label="Avsnitt" active="b" items={[{ id: "a", label: "A", href: "/a" }, { id: "b", label: "B" }]} />);
    expect(html).toContain('aria-label="Avsnitt"');
    expect(html).toContain('href="/a"');
    expect(html).toMatch(/aria-current="location"[^>]*>B</);
  });
});

describe("märken, status och ringen", () => {
  it("bär alltid ord och tecken, inte bara färg", () => {
    expect(renderToStaticMarkup(<Status tone="ok">Godkänd</Status>)).toContain('<span aria-hidden="true">✓ </span>Godkänd');
    expect(renderToStaticMarkup(<Status tone="error">Felstämplad</Status>)).toContain("✕");
    expect(renderToStaticMarkup(<Status tone="attention">Karta saknas</Status>)).toContain("▲");
    expect(renderToStaticMarkup(<Status tone="neutral">Ej start</Status>)).not.toContain("aria-hidden");
    expect(renderToStaticMarkup(<NowBadge>I dag 18.00</NowBadge>)).toContain("I dag 18.00");
    expect(renderToStaticMarkup(<LiveBadge>uppdaterad 19.42</LiveBadge>)).toContain('<span aria-hidden="true">● </span>uppdaterad 19.42');
    expect(renderToStaticMarkup(<StepRing state="now" />)).toContain('data-state="now"');
  });
});

describe("avsnittsrubriken och sökfältet", () => {
  it("har rubrik med länk till höger och ett sökfält med etikett för skärmläsare", () => {
    const heading = renderToStaticMarkup(<SectionHeading title="Kommande" id="kommande" link={{ href: "/alla", label: "Alla" }} />);
    expect(heading).toContain('<h2 id="kommande">Kommande</h2>');
    expect(heading).toContain('href="/alla"');
    expect(renderToStaticMarkup(<SectionHeading title="Del" level={3} />)).toContain("<h3>Del</h3>");
    const search = renderToStaticMarkup(<SearchField label="Sök bland träningar" placeholder="Sök" />);
    expect(search).toContain('<span class="visually-hidden">Sök bland träningar</span>');
    expect(search).toContain('type="search"');
  });
});
