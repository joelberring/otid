import { expect, test } from "@playwright/test";
import { createRace, publishRaceViaApi, registerAccount, unique } from "./helpers";

/**
 * Idéerna 2026-11-08 (engelska): en webbläsare utan svenska får startsidan, sidfoten och Om O-Tid på engelska (med avsnittet
 * om klubbar utanför Sverige); länken byter språk, valet sparas och går att byta tillbaka. En svensk webbläsare får svenska.
 */
test("språk: engelska för den som inte har svenska, och språkvalet", async ({ browser }) => {
  const english = await browser.newContext({ locale: "en-US" });
  const page = await english.newPage();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Courses, maps and timing");
  await expect(page.getByRole("contentinfo")).toContainText("About O-Tid");
  expect(await page.title()).toBe("O-Tid – courses, maps and timing for orienteering");
  // De tre delarna med skärmbilder ur det engelska gränssnittet och engelska alt-texter (steg F9).
  const parts = page.getByTestId("home-parts").getByRole("img");
  await expect(parts.first()).toHaveAttribute("src", "/startsida/en/banor.webp");
  await expect(parts.first()).toHaveAttribute("alt", /^Course setting in O-Tid/);
  await expect(page.getByRole("search", { name: "Search events" })).toBeVisible();
  await page.goto("/om");
  await expect(page.getByRole("heading", { name: "Clubs outside Sweden" })).toBeVisible();
  await expect(page.locator("[data-testid=language-switch]:visible")).toHaveText("Svenska");
  await page.locator("[data-testid=language-switch]:visible").click();
  await expect(page).toHaveURL(/\/om$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Om O-Tid");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Banor, kartor och tid");
  await page.locator("[data-testid=language-switch]:visible").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Courses, maps and timing");
  await english.close();

  const swedish = await browser.newContext();
  const svPage = await swedish.newPage();
  await svPage.goto("/");
  await expect(svPage.getByRole("heading", { level: 1 })).toHaveText("Banor, kartor och tid");
  await expect(svPage.locator("[data-testid=language-switch]:visible")).toHaveText("English");
  await swedish.close();
});

/** Del 2: tävlingssidan och resultatlistan på engelska för en besökare med engelska (tävlingen skapas på svenska). */
test("språk: tävlingssidan och resultatlistan på engelska", async ({ browser }) => {
  test.setTimeout(240_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `sprak.${suffix}@exempel.se`, "Sune Språk");
  const name = `Evening training ${suffix}`;
  const raceId = await createRace(owner, name, undefined, "Träning");
  await publishRaceViaApi(owner, raceId);
  const visitor = await (await browser.newContext({ locale: "en-GB" })).newPage();
  await visitor.goto(`/?q=${suffix}`);
  await visitor.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(visitor.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(visitor.getByRole("link", { name: /^Results/ })).toContainText("After the event");
  await expect(visitor.getByText("Training", { exact: false }).first()).toBeVisible();
  await visitor.getByRole("link", { name: /^Results/ }).click();
  await expect(visitor.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(visitor.getByRole("toolbar", { name: "List tools" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: "By class" })).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Print" })).toBeVisible();
  // Del 3: Live.
  await visitor.getByRole("link", { name, exact: true }).click();
  await visitor.getByRole("link", { name: /^Live/ }).click();
  await expect(visitor.getByRole("heading", { name: "No finishers yet – the page updates by itself." })).toBeVisible();
  // Del 5: QR-sidan.
  await visitor.goto(visitor.url().replace(/\/live$/, "/qr"));
  await expect(visitor.getByRole("button", { name: "Print" })).toBeVisible();
  await expect(visitor.getByText("Results and split times")).toBeVisible();
});

/** Del 4: inloggningen och Skapa konto på engelska. */
test("språk: inloggningen på engelska", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "en-US" })).newPage();
  await page.goto("/organizer");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.getByRole("button", { name: "No account? Create one" }).click();
  await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await page.goto("/recover");
  await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();
  await page.goto("/verify");
  await expect(page.getByText("The link is missing its key. Open the link in the email again.")).toBeVisible();
});

/** Del 7: Mitt konto och kontomenyn på engelska för den som valt engelska. */
test("språk: Mitt konto på engelska", async ({ browser }) => {
  const owner = await registerAccount(browser, `konto.${unique()}@exempel.se`, "Kim Konto");
  await owner.goto(`/sprak?till=en&tillbaka=${encodeURIComponent("/konto")}`);
  await expect(owner.getByRole("heading", { name: "My account", level: 1 })).toBeVisible();
  // Steg F4: ett avsnitt i taget (`?avsnitt=`).
  await owner.goto("/konto?avsnitt=inloggning");
  await expect(owner.getByRole("button", { name: "Sign out from all devices" })).toBeVisible();
  // Del 9: AI-kopplingarna och Lantmäteriet.
  await owner.goto("/konto?avsnitt=kopplingar");
  await expect(owner.getByRole("heading", { name: "AI connections" })).toBeVisible();
  await expect(owner.getByText("No AI connections.", { exact: false })).toBeVisible();
  await expect(owner.getByRole("heading", { name: "Lantmäteriet (Swedish mapping authority)" })).toBeVisible();
  await expect(owner.getByRole("button", { name: "Save the credentials" })).toBeVisible();
  // Del 10: Mina klubbar.
  await owner.goto("/konto?avsnitt=klubbar");
  await expect(owner.getByRole("heading", { name: "My clubs" })).toBeVisible();
  await expect(owner.getByRole("combobox", { name: "Search club" })).toBeVisible();
  await owner.getByRole("button", { name: "Account: Kim Konto" }).click();
  await expect(owner.getByRole("link", { name: "My O-Tid" }).first()).toBeVisible();
  await owner.goto(`/sprak?till=sv&tillbaka=${encodeURIComponent("/konto")}`);
  await expect(owner.getByRole("heading", { name: "Mitt konto", level: 1 })).toBeVisible();
});

/** Del 8: festens sida och QR-skylt på engelska. */
test("språk: festen på engelska", async ({ browser }) => {
  test.setTimeout(240_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `sprakfest.${suffix}@exempel.se`, "Fia Fest");
  const raceId = await createRace(owner, `Party ${suffix}`, undefined, "Fest");
  const origin = new URL(owner.url()).origin;
  const csrf = (await owner.context().cookies()).find(row => /otid[-_]organizer[-_]csrf$/.test(row.name))?.value ?? "";
  const published = await owner.request.put(`/api/admin/races/${raceId}/administrator/race-publication`, {
    headers: { origin, "x-otid-csrf": csrf } });
  expect(published.status()).toBe(200);
  const shortCode = (await published.json() as { publication: { shortCode: string } }).publication.shortCode;
  const visitor = await (await browser.newContext({ locale: "en-GB" })).newPage();
  await visitor.goto(`/fest/${shortCode}`);
  await expect(visitor.getByRole("heading", { name: "Best sellers" })).toBeVisible({ timeout: 30_000 });
  await expect(visitor.getByRole("heading", { name: "Tonight's split times" })).toBeVisible();
  await expect(visitor.getByRole("list", { name: "How to pay" })).toContainText("Clear your card first");
  await visitor.goto(`/fest/${shortCode}/qr`);
  await expect(visitor.getByRole("button", { name: "Print" })).toBeVisible();
  await expect(visitor.getByText("Follow the evening here")).toBeVisible();
});

/** Arbetsytan del 1: skalet, delarnas läge, Inställningar och Personer med behörighet på engelska. */
test("språk: arbetsytans skal på engelska", async ({ browser }) => {
  test.setTimeout(180_000);
  const owner = await registerAccount(browser, `sprakyta.${unique()}@exempel.se`, "Ylva Yta");
  const raceId = await createRace(owner, `Workspace ${unique()}`, undefined, "Träning");
  await owner.goto(`/sprak?till=en&tillbaka=${encodeURIComponent(`/admin/${raceId}/manage`)}`);
  const parts = owner.getByRole("navigation", { name: "Parts of the event" });
  await expect(parts.getByRole("button", { name: "Courses & classes" })).toBeVisible({ timeout: 30_000 });
  await expect(parts.getByText("No course yet")).toBeVisible();
  await expect(owner.getByRole("link", { name: "‹ My O-Tid" })).toBeVisible();
  // Arbetsytan del 2: arbetsytans egna texter (Ny bana).
  await expect(owner.getByRole("button", { name: "New course" }).first()).toBeVisible();
  await owner.getByRole("button", { name: "New course" }).first().click();
  await expect(owner.getByLabel("Course name")).toBeVisible();
  // Översynen 2026-11-17: People with access är en egen del; Settings hänvisar dit.
  await parts.getByRole("button", { name: "People" }).click();
  await expect(owner.getByRole("heading", { name: "People with access" })).toBeVisible();
  await parts.getByRole("button", { name: "Settings" }).click();
  // Steg F8: Settings har en avsnittsmeny; ett avsnitt i taget.
  const sections = owner.getByRole("navigation", { name: "Settings sections" });
  await expect(owner.getByRole("group", { name: "Type of event" })).toContainText("Training");
  // Del 25: informationen till löparna, självregistreringen och Publicera.
  await expect(owner.getByText("Information for the runners")).toBeVisible();
  await sections.getByRole("link", { name: "Self-registration" }).click();
  await expect(owner.getByLabel("Allow self-registration on the day of the event")).toBeVisible();
  await sections.getByRole("link", { name: "Other steps" }).click();
  await expect(owner.getByRole("button", { name: "Go to People" })).toBeVisible();
  await parts.getByRole("button", { name: "Publish" }).click();
  await expect(owner.getByRole("button", { name: "Publish the event" })).toBeVisible();
  await expect(owner.getByRole("link", { name: "Preview the event page" })).toBeVisible();
  // Del 27: hjälpen på engelska, med sökning.
  // Steg F7: stegspaltens Hjälp (telefonens sidhuvud har en egen, dold på datorn).
  await owner.locator('[data-testid="help-button"]:visible').first().click();
  const help = owner.getByRole("dialog", { name: "Help" });
  await expect(help.getByRole("heading", { name: "Help for this page" })).toBeVisible();
  await expect(help.getByText("Publish the event", { exact: true }).first()).toBeVisible();
  await help.getByLabel("Search the help").fill("borrowed card");
  await expect(help.getByText("Unknown card, direct entry and borrowed card")).toBeVisible();
  await help.getByRole("button", { name: "Close" }).click();
  // Del 33: kartprojekten.
  await owner.goto("/organizer/map-projects");
  await expect(owner.getByRole("heading", { name: "Maps", level: 1 })).toBeVisible({ timeout: 30_000 });
  // Del 35: träningsgrupperna (steg F4: «New group» i Mitt O-Tid leder till Klubb med formuläret öppet).
  await owner.goto("/organizer");
  await owner.getByRole("link", { name: "New group" }).click();
  await owner.waitForURL(/\/organizer\/clubs\?ny=grupp$/);
  await expect(owner.getByLabel("Group name")).toBeVisible();
  await expect(owner.getByRole("button", { name: "Create group" })).toBeVisible();
  // Del 28: banläggningen utan kartfil.
  await owner.goto(`/admin/${raceId}/course-setting`);
  await expect(owner.getByText("Upload the map file first.", { exact: false })).toBeVisible({ timeout: 30_000 });
  // Avläsningen (eget appskal) följer språket.
  await owner.goto(`/admin/${raceId}/readout`);
  await expect(owner.getByRole("button", { name: "Start practice station" })).toBeVisible({ timeout: 30_000 });
  await owner.goto(`/sprak?till=sv&tillbaka=${encodeURIComponent(`/admin/${raceId}/manage`)}`);
  await expect(owner.getByRole("navigation", { name: "Tävlingens delar" })).toBeVisible({ timeout: 30_000 });
});
