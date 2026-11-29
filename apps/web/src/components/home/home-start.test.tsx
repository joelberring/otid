import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PublicRaceListItem } from "@o-tid/application";
import type { NewsItem } from "@o-tid/contracts";
import { homeNow } from "../../lib/home-now";
import { HomeNews } from "./home-news";
import { HomeParts } from "./home-parts";
import { HomeTop } from "./home-top";

(globalThis as { React?: typeof React }).React = React;

const race = (name: string, raceDate: string, extra: Partial<PublicRaceListItem> = {}): PublicRaceListItem => ({ raceId: `id-${name}`,
  shortCode: name.toLowerCase(), eventName: name, raceName: "", raceDate, raceType: "STANDARD", startListPublished: false,
  organiserName: "OK Klubben", firstStartTime: null, ...extra });
const news = (title: string, extra: Partial<NewsItem> = {}): NewsItem => ({ newsId: `n-${title}`, clubId: null, clubName: null, title, body: "En mening.",
  link: null, imageUrl: null, imageWidth: null, imageHeight: null, publishedAt: "2026-11-27T10:00:00Z", hidden: false, updatedAt: "2026-11-27T10:00:00Z",
  ...extra });

describe("förstasidan (steg F9)", () => {
  it("pågår: det gula blocket med loppet, Live och Resultat, och i kväll", () => {
    const now = homeNow({ ongoing: [race("Natt-KM", "2026-11-29"), race("Söndagsnatt", "2026-11-29", { firstStartTime: "18:00" })], upcoming: [],
      recent: [] }, "12:00");
    const html = renderToStaticMarkup(<HomeTop now={now} signedIn={false} language="sv" today="2026-11-29" />);
    expect(/<h1 id="start-rubrik">(.*?)<\/h1>/.exec(html)?.[1]?.replace(/<[^>]+>/g, "")).toBe("Banor, kartor och tid");
    expect(html).toContain('data-kind="now"');
    expect(html).toContain("Pågår nu · sön 29 nov");
    expect(html).toContain('href="/t/natt-km/live"');
    expect(html).toContain('href="/results/id-Natt-KM"');
    expect(html).toContain("I kväll: Söndagsnatt 18.00");
    expect(html).toContain('href="/organizer?konto=skapa"');
    expect(html).not.toContain("Till Mitt O-Tid");
  });
  it("inget pågår: ljust block «Nästa» och «Senaste resultat», ingen gul dag", () => {
    const now = homeNow({ ongoing: [], upcoming: [race("Vintercupen", "2026-12-05", { startListPublished: true })],
      recent: [race("Höstrusket", "2026-11-22")] }, "12:00");
    const html = renderToStaticMarkup(<HomeTop now={now} signedIn language="en" today="2026-11-29" />);
    expect(html).toContain('data-kind="next"');
    expect(html).toContain(">Next</h2>");
    expect(html).not.toContain("Ongoing");
    expect(html).toContain("Sat 5 Dec");
    expect(html).toContain('href="/starts/id-Vintercupen"');
    expect(html).toContain("Latest results");
    expect(html).toContain('href="/results/id-Höstrusket/splits"');
    expect(html).toContain("Go to My O-Tid");
    expect(html).not.toContain("Create account");
  });
  it("inga lopp alls: bara det lila blocket", () => {
    const html = renderToStaticMarkup(<HomeTop now={{ kind: "none" }} signedIn={false} language="sv" today="2026-11-29" />);
    expect(html).not.toContain("data-testid=\"home-now\"");
  });
  it("inga nyheter: avsnittet visas inte; utan bild ingen bildruta; utan länk till Alla nyheter", () => {
    expect(renderToStaticMarkup(<HomeNews items={[]} language="sv" />)).toBe("");
    const html = renderToStaticMarkup(<HomeNews items={[news("Utan bild"), news("Med bild", { link: "/om", imageUrl: "/api/public/news/x/image", imageWidth: 1280,
      imageHeight: 720 })]} language="sv" />);
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('href="/nytt#nyhet-n-Utan bild"');
    expect(html).toContain('href="/om"');
    expect(html).toContain('href="/nytt"');
  });
  it("de tre delarna: bilderna med mått och lat laddning, länk till verktyget eller till att skapa konto", () => {
    const out = renderToStaticMarkup(<HomeParts language="sv" signedIn={false} />);
    expect(out.match(/width="960" height="640"/g)).toHaveLength(3);
    expect(out.match(/loading="lazy"/g)).toHaveLength(3);
    expect(out.match(/href="\/organizer\?konto=skapa"/g)).toHaveLength(3);
    const signedIn = renderToStaticMarkup(<HomeParts language="en" signedIn />);
    for (const href of ["/organizer/banor", "/organizer/map-projects", "/organizer/arrangemang"]) expect(signedIn).toContain(`href="${href}"`);
    expect(signedIn).toContain('src="/startsida/en/tid.webp"');
  });
});
