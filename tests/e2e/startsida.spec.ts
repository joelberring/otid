import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { daysFromToday, grantSuperadmin, publishRaceViaApi, registerAccount, TIME_ZONE, unique, warmRoute } from "./helpers";

/**
 * Förstasidan efter skisserna E01/E02 (steg F9, ADR-0170 tillägg 2026-11-29): två block överst – det lila med vad O-Tid är och
 * Skapa konto/Logga in (inloggad: Till Mitt O-Tid), och det som händer (gult i dag, annars ljust «Nästa») –, Nytt, de tre delarna
 * med skärmbilder, Kommande och Genomförda; i telefonen blocken under varandra och ordningen Nytt, Kommande, delarna, Genomförda.
 * Sökningen är ett litet fält i sidhuvudet och leder till tävlingslistan (`/?q=`), där tomma avsnitt inte syns. Den inloggade ser
 * «Ditt O-Tid» med sina kartprojekt och veckans målning. Läget «inget pågår» och «inga nyheter» prövas i enhetstesterna
 * (`home-now.test.ts`, `home-start.test.tsx`), eftersom testdatabasen alltid har lopp i dag.
 * Nyheterna: superadmin skriver en allmän nyhet som syns för alla; klubbens ledare skriver en klubbnyhet som syns för klubbens
 * medlemmar, märkt med klubben, men inte för utloggade eller andra.
 */
const mapBytes = new Uint8Array(readFileSync(new URL("../../fixtures/maps/kartfil.omap", import.meta.url)));
const picture = fileURLToPath(new URL("../../apps/web/public/malningar/skym.jpg", import.meta.url));
const csrfOf = async (page: Page) => (await page.context().cookies()).find(row => /otid[-_]organizer[-_]csrf$/.test(row.name))?.value ?? "";
const headersOf = async (page: Page) => ({ origin: new URL(page.url()).origin, "x-otid-csrf": await csrfOf(page) });
const top = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!.y;
/** Nyheternas och delarnas bilder laddas först när de syns (lazy): rulla fram dem före en skärmbild av hela sidan. */
async function loadImages(page: Page): Promise<void> {
  for (const picture of await page.locator("[data-testid=home-news] img:visible, [data-testid=home-parts] img:visible").all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  }
}
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function publishedRace(page: Page, eventName: string, raceDate: string): Promise<void> {
  const response = await page.request.post("/api/organizer/events", {
    headers: { ...await headersOf(page), "idempotency-key": `organizer-event-create:${randomUUID()}` },
    data: { formatVersion: 1, eventName, raceName: "Huvudlopp", raceDate, timeZone: TIME_ZONE, raceType: "STANDARD" } });
  expect(response.status()).toBe(201);
  await publishRaceViaApi(page, (await response.json() as { raceId: string }).raceId);
}

test("startsidan: blocken, delarna, sökningen i sidhuvudet, ordningen i telefonen och den inloggade", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `start.${suffix}@exempel.se`, "Stina Start");
  const upcoming = `Höstkvällen ${suffix}`;
  await publishedRace(owner, upcoming, daysFromToday(5));
  await publishedRace(owner, `Idagloppet ${suffix}`, daysFromToday(0));

  // Sökningen i sidhuvudet leder till tävlingslistan: ett tomt avsnitt syns inte, sökordet står kvar i listans fält.
  const visitor = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await visitor.goto("/");
  await expect(visitor.getByRole("heading", { name: "Hitta din tävling" })).toHaveCount(0);
  const headerSearch = visitor.locator("[data-site-head]").getByRole("searchbox", { name: "Sök tävling" });
  await headerSearch.fill(`Höstkvällen ${suffix}`);
  await headerSearch.press("Enter");
  await visitor.waitForURL(/\?q=/);
  await expect(visitor.getByRole("heading", { name: "Tävlingar", level: 1 })).toBeVisible();
  await expect(visitor.getByRole("region", { name: "Kommande" }).getByRole("link", { name: upcoming })).toBeVisible();
  await expect(visitor.getByRole("region", { name: "Pågår nu" })).toHaveCount(0);
  await expect(visitor.getByRole("region", { name: "Genomförda" })).toHaveCount(0);
  await expect(visitor.locator("#sok").getByRole("searchbox")).toHaveValue(`Höstkvällen ${suffix}`);
  await expect(visitor.getByTestId("home-top")).toHaveCount(0);
  // Alla tävlingar: Pågår nu, Kommande och Genomförda; dagens lopp som gula rader (sökningen, eftersom listan visar högst 50 i dag).
  await visitor.goto("/?visa=alla");
  await expect(visitor.getByRole("region", { name: "Pågår nu" })).toBeVisible();
  await expect(visitor.getByRole("region", { name: "Kommande" })).toBeVisible();
  await visitor.goto(`/?q=${encodeURIComponent(`Idagloppet ${suffix}`)}`);
  await expect(visitor.getByRole("region", { name: "Pågår nu" }).getByRole("link", { name: `Idagloppet ${suffix}` })).toBeVisible();

  // Förstasidan för besökaren: h1 och titel med budskapet, det lila blocket och det gula (i dag finns lopp), ingen målning, inget
  // bildspel, högst en lila huvudknapp (ingen: blockets knappar är vita).
  await visitor.emulateMedia({ reducedMotion: "reduce" });
  await visitor.goto("/");
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Banor, kartor och tid");
  expect(await visitor.title()).toBe("O-Tid – banor, kartor och tid för orientering");
  await expect(visitor.locator('meta[name="description"]')).toHaveAttribute("content", /^Lägg banor, rita kartor och ta tid/);
  await expect(visitor.locator('meta[property="og:title"]')).toHaveAttribute("content", "O-Tid – banor, kartor och tid för orientering");
  const lead = visitor.getByTestId("home-lead");
  await expect(lead.getByRole("link", { name: "Skapa konto" })).toHaveAttribute("href", "/organizer?konto=skapa");
  await expect(lead.getByRole("link", { name: "Logga in" })).toHaveAttribute("href", "/organizer");
  await expect(lead.locator("svg")).toHaveAttribute("aria-hidden", "true");
  const colors = await lead.evaluate(element => [getComputedStyle(element).backgroundColor, getComputedStyle(element).color]);
  expect(colors).toEqual(["rgb(142, 42, 128)", "rgb(255, 255, 255)"]);
  const now = visitor.getByTestId("home-now");
  await expect(now).toHaveAttribute("data-kind", /^(now|today)$/);
  expect(await now.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(255, 217, 102)");
  await expect(now.getByRole("heading", { level: 2 })).toHaveText(/^● (Pågår nu|I dag) · [a-zåäö]{2,4} \d{1,2} [a-zåäö]{3}$/);
  await expect(now.getByRole("link", { name: "Alla tävlingar" })).toHaveAttribute("href", "/?visa=alla");
  await expect(visitor.getByTestId("home-painting")).toHaveCount(0);
  await expect(visitor.getByTestId("home-slideshow")).toHaveCount(0);
  await expect(visitor.getByRole("contentinfo").getByTestId("home-painting-credit")).toHaveCount(0);
  // De tre delarna: skärmbilderna med mått, lat laddning och alt-text; utloggad till Skapa konto.
  const parts = visitor.getByTestId("home-parts");
  await expect(parts.getByRole("heading", { level: 3 })).toHaveText(["Lägg banor", "Rita kartor", "Ta tid"]);
  for (const [index, name] of ["banor", "kartor", "tid"].entries()) {
    const image = parts.getByRole("img").nth(index);
    await expect(image).toHaveAttribute("src", `/startsida/${name}.webp`);
    await expect(image).toHaveAttribute("loading", "lazy");
    await expect(image).toHaveAttribute("width", "960");
    await expect(image).toHaveAttribute("alt", /i O-Tid/);
    const response = await visitor.request.get(`/startsida/${name}.webp`);
    expect(response.status()).toBe(200);
    expect((await response.body()).byteLength).toBeLessThan(150_000);
  }
  await expect(parts.getByRole("link").first()).toHaveAttribute("href", "/organizer?konto=skapa");
  // Datorbredd: blocken bredvid varandra över hela bredden (56/44), Kommande och Genomförda bredvid varandra under delarna.
  const [leadBox, nowBox] = [(await lead.boundingBox())!, (await now.boundingBox())!];
  expect(leadBox.x).toBe(0);
  expect(Math.round(nowBox.x + nowBox.width)).toBe(1280);
  expect(Math.abs(leadBox.width / 1280 - 0.56)).toBeLessThan(0.01);
  expect(Math.abs(leadBox.y - nowBox.y)).toBeLessThanOrEqual(1);
  const [upcomingBox, recentBox, partsBox] = [(await visitor.locator("#kommande").boundingBox())!, (await visitor.locator("#senaste").boundingBox())!,
    (await parts.boundingBox())!];
  expect(upcomingBox.y).toBeGreaterThan(partsBox.y + partsBox.height);
  expect(Math.abs(upcomingBox.y - recentBox.y)).toBeLessThanOrEqual(1);
  expect(await visitor.locator("#kommande").getByRole("listitem").count()).toBeLessThanOrEqual(5);
  expect(await noSideScroll(visitor)).toBeLessThanOrEqual(0);
  // Sidhuvudet går över hela bredden med 44 px kant; innehållet linjerar med blockets text.
  expect(Math.abs((await visitor.locator("[data-site-head] a[href='/']").boundingBox())!.x - 44)).toBeLessThanOrEqual(2);
  await loadImages(visitor);
  await visitor.screenshot({ path: "test-results/startsida-utloggad-1280.png", fullPage: true });

  // Telefonen (skissen E02): sökikonen, blocken under varandra och ordningen Nytt, Kommande, delarna (utan bild), Genomförda.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await phone.goto("/");
  await expect(phone.locator("[data-site-head]").getByRole("search")).toBeHidden();
  await expect(phone.locator("[data-site-head]").getByRole("link", { name: "Sök tävling" })).toHaveAttribute("href", "/?visa=alla#sok");
  const [phoneLead, phoneNow] = [(await phone.getByTestId("home-lead").boundingBox())!, (await phone.getByTestId("home-now").boundingBox())!];
  expect(Math.round(phoneLead.width)).toBe(390);
  expect(phoneNow.y).toBeGreaterThanOrEqual(phoneLead.y + phoneLead.height - 1);
  const order = ["#kommande", "[data-testid=home-parts]", "#senaste"];
  const tops = [];
  for (const selector of order) tops.push(await top(phone, selector));
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  if (await phone.getByTestId("home-news").count()) expect(await top(phone, "[data-testid=home-news]")).toBeLessThan(tops[0]!);
  await expect(phone.getByTestId("home-parts").locator("img").first()).toBeHidden();
  expect(await noSideScroll(phone)).toBeLessThanOrEqual(0);
  for (const link of await phone.getByTestId("home-lead").getByRole("link").all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await phone.screenshot({ path: "test-results/startsida-utloggad-390.png", fullPage: true });
  await phone.close();

  // Inloggad: Till Mitt O-Tid i blocket, delarna till verktygen, «Ditt O-Tid» med kartprojektet och veckans målning.
  await warmRoute(owner, "/api/organizer/map-projects/upload", "POST");
  const created = await owner.request.post("/api/organizer/map-projects/upload", { headers: { origin: baseURL!, "x-otid-csrf": await csrfOf(owner),
    "content-type": "application/octet-stream", "x-otid-request-id": crypto.randomUUID(), "x-otid-name": "Kungshatt", "x-otid-file-name": "Kungshatt.omap" },
    data: Buffer.from(mapBytes) });
  expect(created.status()).toBe(201);
  const projectId = (await created.json() as { projectId: string }).projectId;
  await owner.goto("/");
  await expect(owner.getByTestId("home-lead").getByRole("link", { name: "Till Mitt O-Tid" })).toHaveAttribute("href", "/organizer");
  await expect(owner.getByTestId("home-lead").getByRole("link", { name: "Skapa konto" })).toHaveCount(0);
  for (const [index, href] of ["/organizer/banor", "/organizer/map-projects", "/organizer/arrangemang"].entries()) {
    await expect(owner.getByTestId("home-parts").getByRole("link").nth(index)).toHaveAttribute("href", href);
  }
  const personal = owner.getByTestId("home-personal");
  await expect(personal.getByRole("heading", { name: "Ditt O-Tid" })).toBeVisible();
  await expect(personal.getByRole("link", { name: "Kungshatt" })).toHaveAttribute("href", `/organizer/map-projects/${projectId}`);
  await expect(owner.getByRole("navigation", { name: "Konto" }).getByRole("link", { name: "Mitt O-Tid" })).toHaveAttribute("href", "/organizer");
  const painting = owner.getByTestId("home-painting");
  await expect(painting).toHaveAttribute("alt", /^Veckans målning: .+ av Emm Berring$/);
  await expect(painting).toHaveAttribute("loading", "lazy");
  expect(await painting.getAttribute("src")).toMatch(/^\/malningar\/[a-z]+\.jpg$/);
  await expect(owner.locator("figcaption").getByRole("link", { name: "Emm Berring" })).toHaveAttribute("href", "https://berring.se/emm/");
  await expect(owner.getByRole("contentinfo").getByTestId("home-painting-credit"))
    .toHaveText(/^Veckans målning: .+ av Emm Berring, (olja|akryl och olja) på duk, \d+ × \d+ cm, \d{4}\.$/);
  await expect(owner.getByRole("contentinfo").getByRole("link", { name: "Emm Berrings portfolio" })).toHaveAttribute("href", "https://berring.se/emm/");
  await owner.setViewportSize({ width: 1280, height: 900 });
  await loadImages(owner);
  await owner.screenshot({ path: "test-results/startsida-inloggad-1280.png", fullPage: true });

  // Mitt O-Tid har sidfoten som förut, utan målningen.
  await owner.goto("/organizer");
  await expect(owner.getByRole("contentinfo").getByRole("link", { name: "Om O-Tid" })).toBeVisible();
  await expect(owner.getByTestId("home-painting")).toHaveCount(0);
  await expect(owner.getByText("Veckans målning")).toHaveCount(0);
});

test("nyheter: superadmin skriver för alla, klubbens ledare för klubbens medlemmar", async ({ browser }) => {
  test.setTimeout(300_000);
  const suffix = unique();

  // Superadmin skriver en allmän nyhet med bild och länk på /superadmin.
  const bossEmail = `nyhet.boss.${suffix}@exempel.se`;
  const boss = await registerAccount(browser, bossEmail, "Bo Boss");
  grantSuperadmin(bossEmail);
  for (const path of ["/superadmin", "/api/superadmin/news"]) await warmRoute(boss, path);
  await boss.goto("/superadmin?avsnitt=nyheter");
  const general = `Egen meny för tävlingsdagen ${suffix}`;
  const form = boss.getByTestId("news-form");
  await form.getByLabel("Rubrik").fill(general);
  await form.getByLabel("Kort text").fill("Växla mellan avläsning, sekretariat och resultat");
  await form.getByLabel("Länk (valfri)").fill("/om");
  await form.getByLabel("Bild (valfri)").setInputFiles(picture);
  await expect(form.locator("img")).toBeVisible();
  await form.screenshot({ path: "test-results/nyheter-superadmin-skriv.png" });
  await form.getByRole("button", { name: "Publicera" }).click();
  await expect(boss.getByText("Sparat.")).toBeVisible();
  await expect(boss.getByRole("list", { name: "Nyheter" }).getByText(general)).toBeVisible();
  await boss.locator("#nyheter").screenshot({ path: "test-results/nyheter-superadmin-lista.png" });

  // Utloggad: nyheten under Nytt (steg F9) med bilden (16:9, dekor bredvid rubriken, laddas när den syns); hela rutan är länken.
  const visitor = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await visitor.goto("/");
  const news = visitor.getByTestId("home-news");
  await expect(news.getByRole("heading", { name: "Nytt", level: 2 })).toBeVisible();
  await expect(news.getByRole("link", { name: "Alla nyheter" })).toHaveAttribute("href", "/nytt");
  await expect(news.getByRole("link", { name: general })).toHaveAttribute("href", "/om");
  const image = news.getByRole("link", { name: general }).locator("img");
  await expect(image).toHaveAttribute("alt", "");
  await expect(image).toHaveAttribute("loading", "lazy");
  const imageBox = await image.boundingBox();
  expect(Math.abs(imageBox!.width / imageBox!.height - 16 / 9)).toBeLessThan(0.05);
  expect((await visitor.request.get((await image.getAttribute("src"))!)).headers()["content-type"]).toMatch(/^image\/(webp|jpeg)$/);
  expect(await news.getByRole("listitem").count()).toBeLessThanOrEqual(3);
  // Alla nyheter (`/nytt`): samma nyhet med rubriken som länk och ett ankare.
  await visitor.goto("/nytt");
  await expect(visitor.getByRole("heading", { name: "Nytt i O-Tid", level: 1 })).toBeVisible();
  await expect(visitor.getByTestId("news-archive").getByRole("link", { name: general })).toHaveAttribute("href", "/om");
  await expect(visitor.getByTestId("news-archive").locator("li[id^=nyhet-]").first()).toBeVisible();

  // En klubb: ägaren bjuder in en ledare och en medlem.
  const owner = await registerAccount(browser, `nyhet.agare.${suffix}@exempel.se`, "Åsa Ägare");
  const none = "00000000-0000-4000-8000-000000000000";
  for (const [path, method] of [["/api/organizer/clubs", "POST"], [`/organizer/clubs/${none}`, "GET"], [`/api/organizer/clubs/${none}`, "GET"],
    [`/api/organizer/clubs/${none}/archive`, "GET"], [`/api/organizer/clubs/${none}/news`, "GET"], [`/api/organizer/clubs/${none}/news`, "POST"]] as const) {
    await warmRoute(owner, path, method);
  }
  const clubName = `Nyhetsklubben ${suffix}`;
  const club = await owner.request.post("/api/organizer/clubs", { headers: await headersOf(owner),
    data: { formatVersion: 1, requestId: randomUUID(), name: clubName } });
  expect(club.status()).toBe(201);
  const clubId = (await club.json() as { club: { clubId: string } }).club.clubId;
  const leaderEmail = `nyhet.ledare.${suffix}@exempel.se`, memberEmail = `nyhet.medlem.${suffix}@exempel.se`;
  for (const [email, role] of [[leaderEmail, "LEADER"], [memberEmail, "READER"]] as const) {
    const invited = await owner.request.post(`/api/organizer/clubs/${clubId}/members`, { headers: await headersOf(owner),
      data: { formatVersion: 1, requestId: randomUUID(), email, role } });
    expect(invited.status()).toBeLessThan(300);
  }

  // Ledaren skriver klubbens nyhet under klubbytans flik Nyheter.
  const leader = await registerAccount(browser, leaderEmail, "Leo Ledare");
  await leader.goto(`/organizer/clubs/${clubId}#news`);
  await expect(leader.getByRole("tab", { name: "Nyheter" })).toHaveAttribute("aria-selected", "true", { timeout: 60_000 });
  const clubNews = `Natt-KM på torsdag ${suffix}`;
  const clubForm = leader.getByTestId("news-form");
  await clubForm.getByLabel("Rubrik").fill(clubNews);
  await clubForm.getByLabel("Kort text").fill("Samling vid klubbstugan 18.30");
  await clubForm.getByRole("button", { name: "Publicera" }).click();
  await expect(leader.getByText("Sparat.")).toBeVisible();
  await leader.locator("#nyheter").screenshot({ path: "test-results/nyheter-klubb-ledare.png" });

  // Medlemmen läser den på klubbytan (utan formuläret) och på startsidan, märkt med klubben, blandad med den allmänna.
  const member = await registerAccount(browser, memberEmail, "Mia Medlem");
  await member.goto(`/organizer/clubs/${clubId}#news`);
  await expect(member.getByRole("list", { name: "Klubbens nyheter" }).getByText(clubNews)).toBeVisible();
  await expect(member.getByTestId("news-form")).toHaveCount(0);
  await member.goto("/");
  const memberNews = member.getByTestId("home-news");
  await expect(memberNews.getByRole("heading", { name: clubNews })).toBeVisible();
  await expect(memberNews.getByRole("listitem").filter({ hasText: clubNews })).toContainText(clubName);
  await expect(memberNews.getByRole("link", { name: general })).toBeVisible();
  await member.setViewportSize({ width: 1280, height: 900 });
  // Bilderna laddas först när de syns (lazy); vänta på dem före skärmbilden.
  for (const picture of await memberNews.locator("img").all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  }
  await memberNews.screenshot({ path: "test-results/nyheter-medlem-startsidan.png" });

  // Utloggad och en annan inloggad ser inte klubbens nyhet, och API:t ger den inte till någon utanför klubben.
  await visitor.goto("/");
  await expect(visitor.getByTestId("home-news").getByRole("link", { name: general })).toBeVisible();
  await expect(visitor.getByText(clubNews)).toHaveCount(0);
  await boss.goto("/");
  await expect(boss.getByText(clubNews)).toHaveCount(0);
  expect((await visitor.request.get(`/api/organizer/clubs/${clubId}/news`)).status()).toBe(401);
  expect((await owner.request.post("/api/superadmin/news", { headers: await headersOf(owner),
    data: { formatVersion: 1, requestId: randomUUID(), title: "Inte min", body: "", link: "" } })).status()).toBe(403);

  // Moderering: superadmin döljer klubbens nyhet; medlemmen ser den inte längre.
  await boss.goto("/superadmin?avsnitt=nyheter");
  await boss.getByRole("button", { name: `Dölj ${clubNews}` }).click();
  await expect(boss.getByRole("button", { name: `Visa ${clubNews}` })).toBeVisible();
  await member.goto("/");
  await expect(member.getByText(clubNews)).toHaveCount(0);
});
