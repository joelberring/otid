import { expect, test, type Page } from "@playwright/test";
import { addCourseAndClass, addEntry, createRace, registerAccount, sectionButton, sendReadout, today, unique } from "./helpers";

/**
 * Steg F7 (docs/form.md skal 2, skisserna C01–C09): arbetsytans steg och tävlingsdagens vyer. På datorn ersätter stegspalten menyn
 * («‹ Mitt O-Tid», ringarna, verktygen); varje steg har sitt huvud med «Steg n av m» och högst en lila huvudknapp; tävlingsdagen
 * visar läget i en definitionsruta. I telefonen (360 och 390 px) rullar ingen av sidorna i sidled.
 */
const STEPS = ["banor", "klasser", "anmalda", "start", "publicera", "avlasning", "resultat", "personer", "installningar"] as const;

async function noSideways(page: Page, what: string) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect.soft(wide, `${what} rullar i sidled`).toBeLessThanOrEqual(0);
}

async function primaryButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll("main :is(button, a)")].filter(element => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.backgroundColor === "rgb(142, 42, 128)";
  }).map(element => element.textContent ?? ""));
}

test("arbetsytans steg och tävlingsdagen enligt skisserna, utan sidledsrullning i telefonen", async ({ browser }) => {
  test.setTimeout(420_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `f7.${suffix}@exempel.se`, "Kim Form");
  const raceId = await createRace(owner, `Formtävling ${suffix}`, today(), "Tävling");
  await addCourseAndClass(owner, "Mellan", "D21", "31 32 33 34 35 36 37 38 39 40 41 42 43 44 45");
  await addEntry(owner, { className: "D21", givenName: "Ada", familyName: "Form", club: "OK Linje", card: "7410001" });
  await addEntry(owner, { className: "D21", givenName: "Bo", familyName: "Ram", club: "OK Linje", card: "7410002" });
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  await sendReadout(owner, raceId, { cardNumber: "7410001", startPunchedAt: ago(70), finishPunchedAt: ago(10),
    punches: [31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45].map((code, index) => ({ code, punchedAt: ago(68 - index * 3) })) });

  // Datorn: stegspalten med vägen ut, stegens ringar och verktygen; stegets huvud med «Steg 1 av 7» och knappen till nästa steg.
  await owner.goto(`/admin/${raceId}/manage?del=banor`);
  await expect(owner.getByRole("link", { name: "‹ Mitt O-Tid" })).toBeVisible();
  await expect(sectionButton(owner, "Banor")).toHaveAttribute("aria-current", "step");
  await expect(sectionButton(owner, "Banor")).toHaveAttribute("data-tone", "DONE");
  await expect(owner.locator("span:visible", { hasText: /^Steg 1 av 7$/ })).toBeVisible();
  await expect(owner.getByRole("link", { name: /Öppna speaker/ })).toBeVisible();
  await owner.getByRole("button", { name: "Vidare till Klasser" }).click();
  await expect(sectionButton(owner, "Klasser")).toHaveAttribute("aria-current", "step");
  for (const slug of STEPS) {
    await owner.goto(`/admin/${raceId}/manage?del=${slug}`);
    await expect(owner.locator('[data-authenticated="true"]')).toBeVisible();
    await owner.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
    const primary = await primaryButtons(owner);
    expect.soft(primary.length, `${slug}: högst en lila huvudknapp (${primary.join(", ")})`).toBeLessThanOrEqual(1);
  }

  // Tävlingsdagen: Pågår, läget i definitionsrutan, senaste avläsningen med tecken och ord.
  await owner.goto(`/admin/${raceId}/manage?del=avlasning`);
  const control = owner.getByRole("region", { name: "Tävlingsdagens kontrollvy" });
  await expect(control.getByRole("heading", { name: "Tävlingsdagen" })).toBeVisible();
  await expect(control.getByText("Pågår", { exact: true })).toBeVisible();
  await expect(owner.getByTestId("in-forest-count")).toHaveText("1");
  await expect(control.getByRole("region", { name: "Senaste avläsningar" }).getByRole("row", { name: /Ada Form/ })).toContainText("✓ Godkänd");

  // Telefonen: sidhuvudet med «‹» och namnet, och ingen sida rullar i sidled.
  for (const width of [390, 360]) {
    await owner.setViewportSize({ width, height: width === 360 ? 640 : 844 });
    for (const slug of STEPS) {
      await owner.goto(`/admin/${raceId}/manage?del=${slug}`);
      await expect(owner.locator('[data-authenticated="true"]')).toBeVisible();
      await expect(owner.getByTestId("race-top").getByRole("link", { name: "Tillbaka till Mitt O-Tid" })).toBeVisible();
      await owner.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => undefined);
      await noSideways(owner, `${slug} ${width}`);
    }
    await owner.goto(`/admin/${raceId}/speaker`);
    await expect(owner.getByRole("region", { name: "Senast i mål" })).toContainText("Ada Form");
    await noSideways(owner, `speaker ${width}`);
    await owner.goto(`/admin/${raceId}/readout`);
    await owner.waitForURL(`**/readout/index.html#${raceId}`);
    await expect(owner.getByTestId("package-status")).toContainText("v");
    await noSideways(owner, `avläsning ${width}`);
  }
});
