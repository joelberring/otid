import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { publishRaceViaApi, registerAccount, TIME_ZONE, today, unique, warmRoute } from "./helpers";

/**
 * Översynen av startsidan 2026-11-17: "Har du en kod?" överst, men bara i appen (bryggan `OTidTracking` finns, ADR-0227); i
 * en vanlig webbläsare syns fältet bara med beskedet efter en okänd kod. Deltagaren skriver koden (eller klistrar in hela
 * adressen) och hamnar på tävlingssidan. Arrangören har det lila blockets knappar (steg F9: Skapa konto, Logga in; i appen dolda).
 * Allt även på 390 px, där kodfältet i appen syns utan att rulla, över blocken. (Rutorna "Mer än tidtagning" togs bort med
 * skissen F3 2026-11-21.)
 */
const APP_BRIDGE = () => { (window as unknown as { Capacitor: unknown }).Capacitor = { Plugins: { OTidTracking: {} } }; };

async function createPublishedRace(page: Page, eventName: string): Promise<void> {
  const origin = new URL(page.url()).origin;
  const csrf = (await page.context().cookies()).find(cookie => /otid[-_]organizer[-_]csrf$/.test(cookie.name))?.value ?? "";
  const response = await page.request.post("/api/organizer/events", {
    headers: { origin, "x-otid-csrf": csrf, "idempotency-key": `organizer-event-create:${randomUUID()}` },
    data: { formatVersion: 1, eventName, raceName: "Huvudlopp", raceDate: today(), timeZone: TIME_ZONE, raceType: "TRAINING" } });
  expect(response.status()).toBe(201);
  await publishRaceViaApi(page, (await response.json() as { raceId: string }).raceId);
}

async function join(page: Page, code: string) {
  await page.getByLabel("Kod eller länk").fill(code);
  await page.getByRole("button", { name: "Gå med" }).click();
}

test("startsidan: gå med med kod eller adress, okänd kod och arrangörens väg", async ({ browser }) => {
  test.setTimeout(240_000);
  const suffix = unique();
  const name = `Kodträningen ${suffix}`;
  const owner = await registerAccount(browser, `kod.${suffix}@exempel.se`, "Kim Kod");
  for (const path of ["/", "/kod", "/t/aaaaaa"]) await warmRoute(owner, path);
  await createPublishedRace(owner, name);

  // Webben: inget kodfält, men sökikonen i sidhuvudet och det lila blockets knappar (steg F9).
  const web = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await web.goto("/");
  await expect(web.getByRole("link", { name: "Sök tävling" })).toBeVisible();
  await expect(web.getByTestId("home-join")).toBeHidden();
  await expect(web.getByRole("heading", { name: "Har du en kod?" })).toHaveCount(0);
  await expect(web.getByTestId("home-lead").getByRole("link", { name: "Skapa konto" })).toBeVisible();

  // Appen: bryggan finns innan sidan läses in.
  const visitor = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await visitor.addInitScript(APP_BRIDGE);
  await visitor.goto(`/?q=${encodeURIComponent(name)}`);
  const hubPath = await visitor.getByRole("link", { name }).getAttribute("href");
  expect(hubPath).toMatch(/^\/t\/[2-9a-hjkmnp-z]{6}$/);
  const code = hubPath!.slice(3);

  // Appen: kodfältet syns utan att rulla, med rätt tangentbord och tryckytor på minst 44 px, före blocken.
  await visitor.goto("/");
  const field = visitor.getByLabel("Kod eller länk");
  await expect(visitor.getByRole("heading", { name: "Har du en kod?" })).toBeInViewport();
  await expect(field).toBeInViewport();
  await expect(field).toHaveAttribute("autocapitalize", "none");
  await expect(field).toHaveAttribute("autocorrect", "off");
  await expect(field).toHaveAttribute("inputmode", "text");
  const [fieldBox, buttonBox] = [await field.boundingBox(), await visitor.getByRole("button", { name: "Gå med" }).boundingBox()];
  expect(fieldBox!.height).toBeGreaterThanOrEqual(44);
  expect(buttonBox!.height).toBeGreaterThanOrEqual(44);
  await expect(visitor.getByTestId("home-lead").getByRole("link", { name: "Skapa konto" })).toBeHidden();
  expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(844);
  expect((await visitor.getByTestId("home-top").boundingBox())!.y).toBeGreaterThan(fieldBox!.y);
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Koden med versaler och blanksteg leder till tävlingssidan.
  await join(visitor, ` ${code.toUpperCase()} `);
  await visitor.waitForURL(new RegExp(`/t/${code}$`));
  await expect(visitor.getByRole("heading", { name, level: 1 })).toBeVisible();

  // En hel adress, inklistrad.
  await visitor.goto("/");
  await join(visitor, `https://otid.berring.se/t/${code}`);
  await visitor.waitForURL(new RegExp(`/t/${code}$`));
  await expect(visitor.getByRole("heading", { name, level: 1 })).toBeVisible();

  // Datorbredd: samma väg med Enter.
  await visitor.setViewportSize({ width: 1280, height: 900 });
  await visitor.goto("/");
  await visitor.getByLabel("Kod eller länk").fill(`otid.berring.se/t/${code}/live`);
  await visitor.getByLabel("Kod eller länk").press("Enter");
  await visitor.waitForURL(new RegExp(`/t/${code}$`));

  // En okänd kod via /kod i en vanlig webbläsare: startsidan visar beskedet och fältet, utan koden i adressen.
  const browserVisitor = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await browserVisitor.goto("/kod?kod=zzzzzz");
  await browserVisitor.waitForURL(/\/\?kodfel=saknas#kod$/);
  await expect(browserVisitor.getByTestId("home-join").getByRole("alert")).toHaveText("Koden hittades inte. Kontrollera att du skrivit rätt.");
  await expect(browserVisitor.getByLabel("Kod eller länk")).toBeVisible();
  expect(browserVisitor.url()).not.toContain("zzzzzz");
  await browserVisitor.context().close();

  // Arrangörens väg.
  await web.setViewportSize({ width: 1280, height: 900 });
  await web.goto("/");
  const lead = web.getByTestId("home-lead");
  await expect(lead.getByRole("link", { name: "Skapa konto" })).toHaveAttribute("href", "/organizer?konto=skapa");
  await expect(lead.getByRole("link", { name: "Logga in" })).toHaveAttribute("href", "/organizer");
  await web.goto("/organizer?konto=skapa");
  await expect(web.getByRole("tab", { name: "Skapa konto" })).toHaveAttribute("aria-selected", "true");
  await web.goto("/");
  await expect(web.getByTestId("home-features")).toHaveCount(0);
  await expect(web.getByRole("heading", { name: "Så är O-Tid byggt" })).toHaveCount(0);
  await web.goto("/om");
  await expect(web.getByRole("link", { name: "O-Tid på GitHub" })).toHaveAttribute("href", "https://github.com/joelberring/otid");

  // Den inloggade har en knapp till Mitt O-Tid i stället för Skapa konto; kodfältet bara i appen.
  await owner.goto("/");
  await expect(owner.getByTestId("home-join")).toBeHidden();
  await expect(owner.getByTestId("home-lead").getByRole("link", { name: "Till Mitt O-Tid" })).toHaveAttribute("href", "/organizer");
  await expect(owner.getByTestId("home-lead").getByRole("link", { name: "Skapa konto" })).toHaveCount(0);
});
