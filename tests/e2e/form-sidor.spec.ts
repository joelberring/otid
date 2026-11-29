import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { addCourseAndClass, addEntry, createRace, registerAccount, sectionButton, sendReadout, today, unique, warmRoute } from "./helpers";

/**
 * Steg F8 (docs/form.md): varje sida i appen, inloggad, i arrangemanget, på tävlingsdagen, publikt och i fel- och tomlägen, i
 * telefonen (360 × 640, pekskärm) och på datorn (1280). Ingen sida rullar i sidled och ingen vy har mer än en lila huvudknapp.
 * Arbetsytans steg och tävlingsdagen (steg F7, skisserna C01–C09) har dessutom sina egna kontroller nedan.
 */
const MAP = readFileSync(fileURLToPath(new URL("../../fixtures/maps/kartfil.omap", import.meta.url)));
const STEPS = ["banor", "klasser", "anmalda", "start", "publicera", "avlasning", "resultat", "personer", "installningar"] as const;
const ACCENT = "rgb(142, 42, 128)";

async function csrf(page: Page) {
  return (await page.context().cookies()).find(cookie => /otid[-_]organizer[-_]csrf$/.test(cookie.name))?.value ?? "";
}

/** Sidledsrullning och de synliga lila huvudknapparna. */
async function form(page: Page): Promise<{ wide: number; primary: string[] }> {
  return page.evaluate(accent => ({
    wide: document.documentElement.scrollWidth - window.innerWidth,
    primary: [...document.querySelectorAll("button, a, [role=button]")].filter(element => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.backgroundColor === accent && !element.closest("svg");
    }).map(element => (element.textContent ?? "").trim())
  }), ACCENT);
}

async function phoneOrDesktop(browser: Browser, state: Awaited<ReturnType<BrowserContext["storageState"]>>, width: number) {
  const phone = width < 700;
  const context = await browser.newContext({ storageState: state, viewport: { width, height: phone ? 640 : 900 }, hasTouch: phone, isMobile: phone,
    ignoreHTTPSErrors: true });
  return context.newPage();
}

test("alla sidor enligt docs/form.md: ingen sidledsrullning och högst en huvudknapp i 360 och 1280 px", async ({ browser }) => {
  test.setTimeout(900_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `form.${suffix}@exempel.se`, "Kim Form");
  const origin = new URL(owner.url()).origin;
  const headers = async () => ({ origin, "x-otid-csrf": await csrf(owner), "idempotency-key": `organizer-event-create:${randomUUID()}` });
  const club = await (await owner.request.post("/api/organizer/clubs", { headers: await headers(),
    data: { formatVersion: 1, requestId: randomUUID(), name: `OK Form ${suffix}` } })).json() as { club: { clubId: string } };
  const project = await owner.request.post("/api/organizer/map-projects/upload", { headers: { origin, "x-otid-csrf": await csrf(owner),
    "content-type": "application/octet-stream", "x-otid-request-id": randomUUID(), "x-otid-name": encodeURIComponent("Formskogen"),
    "x-otid-file-name": encodeURIComponent("Formskogen.omap") }, data: MAP });
  expect(project.status()).toBeLessThan(300);
  const projectId = (await project.json() as { projectId: string }).projectId;
  const party = await owner.request.post("/api/organizer/events", { headers: await headers(),
    data: { formatVersion: 1, eventName: `Formfest ${suffix}`, raceName: "", raceDate: today(), timeZone: "Europe/Stockholm", raceType: "PARTY" } });
  const partyId = (await party.json() as { raceId: string }).raceId;

  const raceId = await createRace(owner, `Formtävling ${suffix}`, today(), "Tävling");
  await addCourseAndClass(owner, "Mellan", "D21", "31 32 33 34 35 36 37 38 39 40 41 42 43 44 45");
  await addEntry(owner, { className: "D21", givenName: "Ada", familyName: "Form", club: "OK Linje", card: "7410001" });
  await addEntry(owner, { className: "D21", givenName: "Bo", familyName: "Ram", club: "OK Linje", card: "7410002" });
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  await sendReadout(owner, raceId, { cardNumber: "7410001", startPunchedAt: ago(70), finishPunchedAt: ago(10),
    punches: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45].map((code, index) => ({ code, punchedAt: ago(68 - index * 3) })) });
  const published = await owner.request.put(`/api/admin/races/${raceId}/administrator/race-publication`, { headers: { origin, "x-otid-csrf": await csrf(owner) } });
  expect(published.status()).toBe(200);
  const hub = `/t/${(await published.json() as { publication: { shortCode: string } }).publication.shortCode}`;

  // Datorn: arbetsytans stegspalt med vägen ut och stegens ringar; varje steg har sitt huvud med «Steg 1 av 7».
  await owner.goto(`/admin/${raceId}/manage?del=banor`);
  await expect(owner.getByRole("link", { name: "‹ Mitt O-Tid" })).toBeVisible();
  await expect(sectionButton(owner, "Banor")).toHaveAttribute("aria-current", "step");
  await expect(sectionButton(owner, "Banor")).toHaveAttribute("data-tone", "DONE");
  await expect(owner.locator("span:visible", { hasText: /^Steg 1 av 7$/ })).toBeVisible();
  await expect(owner.getByRole("link", { name: /Öppna speaker/ })).toBeVisible();
  await owner.getByRole("button", { name: "Vidare till Klasser" }).click();
  await expect(sectionButton(owner, "Klasser")).toHaveAttribute("aria-current", "step");
  // Tävlingsdagen: Pågår, läget i definitionsrutan, senaste avläsningen med tecken och ord.
  await owner.goto(`/admin/${raceId}/manage?del=avlasning`);
  const control = owner.getByRole("region", { name: "Tävlingsdagens kontrollvy" });
  await expect(control.getByText("Pågår", { exact: true })).toBeVisible();
  await expect(owner.getByTestId("in-forest-count")).toHaveText("1");
  await expect(control.getByRole("region", { name: "Senaste avläsningar" }).getByRole("row", { name: /Ada Form/ })).toContainText("✓ Godkänd");
  // Inställningar: avsnittsmeny med ett avsnitt i taget, valt i adressen.
  await owner.goto(`/admin/${raceId}/manage?del=installningar&avsnitt=sakerhetskopia`);
  await expect(owner.getByRole("navigation", { name: "Inställningarnas avsnitt" }).getByRole("link", { name: "Säkerhetskopia" }))
    .toHaveAttribute("aria-current", "location");
  await expect(owner.getByRole("region", { name: "Säkerhetskopia" })).toBeVisible();
  await expect(owner.getByRole("region", { name: "Eventor" })).toHaveCount(0);
  // Läs ut enheter: arbetslägets rad överst i stället för det publika sidhuvudet.
  await owner.goto(`/admin/${raceId}/stations`);
  await expect(owner.getByRole("link", { name: "Till tävlingen" })).toBeVisible();
  await expect(owner.locator("body > header.site-header")).toBeHidden();

  const pages: { path: string; who: "owner" | "anon" }[] = [
    ...["/", "/organizer", "/organizer/nytt", "/organizer/arrangemang", "/organizer/arrangemang/nytt", "/organizer/banor", "/organizer/clubs",
      `/organizer/clubs/${club.club.clubId}`, "/organizer/map-projects", "/organizer/map-projects/ny", `/organizer/map-projects/${projectId}`,
      "/konto", "/konto?avsnitt=inloggning",
      ...STEPS.map(step => `/admin/${raceId}/manage?del=${step}`), `/admin/${partyId}/manage`, `/admin/${raceId}/speaker`,
      `/admin/${raceId}/stations`, `/admin/${raceId}/imports`, `/admin/${raceId}/maps`, `/admin/${raceId}/course-setting`]
      .map(path => ({ path, who: "owner" as const })),
    // Steg F9: förstasidan (det lila blocket är formens undantag; dess knappar är vita, så sidan får högst en lila huvudknapp),
    // tävlingslistan med sökningen och Alla nyheter.
    ...["/", "/?visa=alla", "/?q=form", "/nytt", hub, `${hub}/live`, `/results/${raceId}`, `/results/${raceId}/splits`, `/starts/${raceId}`, "/kartbank", "/om", "/integritet",
      "/organizer", "/recover", "/finns-inte"].map(path => ({ path, who: "anon" as const }))
  ];
  for (const { path } of pages) await warmRoute(owner, path);
  const states = { owner: await owner.context().storageState(), anon: { cookies: [], origins: [] } };
  for (const width of [360, 1280]) {
    const pagesFor = { owner: await phoneOrDesktop(browser, states.owner, width), anon: await phoneOrDesktop(browser, states.anon, width) };
    for (const { path, who } of pages) {
      const page = pagesFor[who];
      await page.goto(path);
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
      const found = await form(page);
      expect.soft(found.wide, `${path} (${who}) rullar i sidled i ${width} px`).toBeLessThanOrEqual(0);
      expect.soft(found.primary.length, `${path} (${who}) i ${width} px: högst en lila huvudknapp (${found.primary.join(", ")})`).toBeLessThanOrEqual(1);
    }
    if (width === 360) {
      // Telefonen: arrangemangets sidhuvud med «‹» och namnet.
      await pagesFor.owner.goto(`/admin/${raceId}/manage?del=banor`);
      await expect(pagesFor.owner.getByTestId("race-top").getByRole("link", { name: "Tillbaka till Mitt O-Tid" })).toBeVisible();
      // Avläsningens fristående skal.
      await pagesFor.owner.goto(`/admin/${raceId}/readout`);
      await pagesFor.owner.waitForURL(`**/readout/index.html#${raceId}`);
      await expect(pagesFor.owner.getByTestId("package-status")).toContainText("v");
      expect.soft((await form(pagesFor.owner)).wide, "avläsningen rullar i sidled").toBeLessThanOrEqual(0);
    }
    await pagesFor.owner.context().close();
    await pagesFor.anon.context().close();
  }
});
