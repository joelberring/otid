import { expect, test, type Locator, type Page } from "@playwright/test";
import { chooseOrganiser, openCreateRace, openStep, registerAccount, sectionButton, today, unique, warmRoute, openSettings } from "./helpers";

/**
 * Steg 24 (PLAN.md): enklare arbetsyta. "Skapa tävling" leder direkt in, tomlägen har en primär knapp,
 * tre deltagare läggs till på under tio klick, tomma formulär ger svenska fältfel (inga webbläsarrutor),
 * sparande låser inte sidopanelen och mobilens toppbalk behåller tillbakalänken och räknarna.
 * Med E2E_SCREENSHOT_DIR satt sparas skärmbilder på 1280 och 390 px (step24-*.png).
 */

/** Räknar användarens klick: varje knapp, länk eller val i en lista räknas som ett klick. Skrivande räknas inte. */
function clickCounter() {
  let count = 0;
  return {
    get count() { return count; },
    async click(locator: Locator) { count += 1; await locator.click(); },
    async choose(select: Locator, label: string) { count += 1; await select.selectOption({ label }); }
  };
}

async function screenshots(page: Page, name: string) {
  const directory = process.env.E2E_SCREENSHOT_DIR;
  if (!directory) return;
  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${directory}/step24-${name}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize(size);
}

/** Inga formulär i arbetsytan lämnar valideringen till webbläsaren. */
async function expectNoNativeValidation(page: Page) {
  expect(await page.evaluate(() => [...document.querySelectorAll("form")].filter(form => !form.noValidate &&
    form.querySelector("[required], [minlength], [pattern], input[type=email]")).length)).toBe(0);
}

test("ny tävling: direkt in, tomlägen med åtgärd, svenska fältfel och tre deltagare på under tio klick", async ({ browser }) => {
  test.setTimeout(300_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `arbetsyta.${suffix}@exempel.se`, "Ada Arbetsyta");

  // Skapa tävling (steg F4: egen sida): tomt formulär ger svenska fel vid fälten, ingen webbläsarruta, och tidszonen ligger under "Mer".
  await openCreateRace(owner);
  const create = owner.locator("form").filter({ has: owner.getByTestId("create-race-submit") });
  await expect(create).toHaveAttribute("novalidate", "");
  await expect(create.getByLabel("Tidszon")).toBeHidden();
  // Översynen 2026-11-17: Träning är förvald, så knappen heter "Skapa träning".
  await create.getByRole("button", { name: "Skapa träning", exact: true }).click();
  await expect(create.getByText("Skriv tävlingens namn (minst 2 tecken).")).toBeVisible();
  await expect(create.getByText("Skriv tävlingens datum som ÅÅÅÅ-MM-DD", { exact: false })).toBeVisible();
  await expect(create.getByLabel("Tävlingens namn")).toHaveAttribute("aria-invalid", "true");
  await expect(create.getByLabel("Tävlingens namn")).toBeFocused();
  // Ägaren 2026-11-17: arrangörsklubben har inget förval; den (eller Ingen klubb) måste väljas.
  await expect(create.getByTestId("create-organiser-chosen")).toHaveText("Inte vald");
  await expect(create.getByTestId("create-organiser-error")).toHaveText("Välj arrangörsklubb, eller Ingen klubb.");
  await expect(owner).toHaveURL(/\/organizer\/arrangemang\/nytt$/);

  // Etappen är valfri. "Skapa tävling" leder direkt in i arbetsytan.
  await create.getByLabel("Tävlingens namn").fill(`Arbetsyta ${suffix}`);
  await create.getByLabel("Datum").fill(today());
  // Användartest 2026-11-12: Träning är förvald; det här flödet gäller Tävling (Banor, Klasser och startsätt).
  await expect(create.getByRole("radio", { name: "Träning", exact: true })).toBeChecked();
  await create.getByRole("radio", { name: "Tävling", exact: true }).check();
  await chooseOrganiser(owner);
  await expect(create.getByTestId("create-organiser-error")).toHaveCount(0);
  await create.getByRole("button", { name: "Skapa tävling", exact: true }).click();
  await owner.waitForURL(/\/admin\/[0-9a-f-]+\/manage$/);
  const raceId = owner.url().split("/").at(-2)!;
  await expect(owner.getByRole("heading", { name: `Arbetsyta ${suffix}` })).toBeVisible();
  // Utan etapp visar arbetsytan bara tävlingens namn: inget "Lopp 1" under rubriken.
  // Steg F7: datumet som man säger det («sön 29 nov», lib/human-date.ts).
  await expect(owner.getByText(/^(mån|tis|ons|tors?|fre|lör|sön) \d{1,2} [a-zåäö]+ · /)).toBeVisible();
  await expect(owner.getByText("Lopp 1")).toHaveCount(0);
  await warmRoute(owner, `/api/admin/races/${raceId}/administrator/course-classes`, "POST");
  await warmRoute(owner, `/api/admin/races/${raceId}/administrator/registration`, "POST");
  await warmRoute(owner, `/api/admin/races/${raceId}/administrator/registration-candidates`, "POST");

  // Banor utan banor (översynen 2026-11-17): tre jämbördiga val med en rad var – banläggningen, "Ny bana" och banfilen.
  await expect(sectionButton(owner, "Banor")).toHaveAttribute("aria-current", "step");
  const empty = owner.getByTestId("courses-empty");
  await expect(empty.getByText("Det finns inga banor ännu.")).toBeVisible();
  await expect(empty.getByRole("link", { name: "Lägg banor på kartan" })).toHaveAttribute("href", `/admin/${raceId}/course-setting`);
  await expect(empty.getByRole("button", { name: "Ny bana" })).toBeVisible();
  await expect(empty.getByRole("button", { name: "Läs in banfil" })).toBeVisible();
  await expect(empty.getByRole("listitem")).toHaveCount(3);
  await expect(empty).toContainText("Purple Pen, OCAD eller Condes");
  await screenshots(owner, "tom-arbetsyta");
  await owner.getByRole("button", { name: "Ny bana" }).click();
  const courseForm = owner.locator("form").filter({ has: owner.getByRole("button", { name: /^Spara bana( och klass)?$/ }) });
  await expect(courseForm).toHaveAttribute("novalidate", "");
  // Steg 55: klassnamnet är valfritt; utan det heter knappen "Spara bana" och startsättet visas inte.
  await expect(courseForm.getByLabel("Startsätt")).toHaveCount(0);
  await courseForm.getByRole("button", { name: "Spara bana", exact: true }).click();
  for (const error of ["Skriv banans namn.", "Skriv kontrollerna i ordning, till exempel 31 32 33."]) {
    await expect(courseForm.getByText(error)).toBeVisible();
  }
  await expect(courseForm.getByText("Skriv klassens namn.")).toHaveCount(0);
  await expectNoNativeValidation(owner);
  await courseForm.getByLabel("Bannamn").fill("Lång");
  await courseForm.getByLabel("Klassnamn").fill("H21");
  await courseForm.getByLabel("Startsätt").selectOption({ label: "Minutstart" });
  await courseForm.getByLabel("Kontrollföljd").fill("31 32 33");
  await courseForm.getByRole("button", { name: "Spara bana och klass" }).click();
  await expect(owner.getByText("Banan och klassen är sparade.")).toBeVisible();
  // Formuläret töms helt efter sparandet, även startsättet, och står kvar för nästa bana.
  await expect(courseForm.getByLabel("Bannamn")).toHaveValue("");
  await expect(courseForm.getByLabel("Startsätt")).toHaveCount(0);
  await courseForm.getByLabel("Bannamn").fill("Kort");
  await courseForm.getByLabel("Klassnamn").fill("D21");
  await expect(courseForm.getByLabel("Startsätt")).toHaveValue("PUNCH");
  await courseForm.getByLabel("Kontrollföljd").fill("31 33");
  await courseForm.getByRole("button", { name: "Spara bana och klass" }).click();
  await expect(owner.getByRole("row", { name: /^Kort/ })).toBeVisible();
  // Sparandet låser inte sidopanelen, och beskedet om pågående ändring syns bara när man försöker lämna steget.
  await expect(sectionButton(owner, "Klasser")).toBeEnabled();
  await expect(owner.getByText("Slutför eller avbryt den pågående ändringen")).toHaveCount(0);
  await screenshots(owner, "banor");
  // En ändrad rad som inte är sparad: att byta steg stannar kvar med beskedet; en orörd rad stängs bara.
  await owner.getByRole("button", { name: "Redigera Kort" }).click();
  await owner.getByLabel("Kontroller i ordning").fill("31 32 33");
  await sectionButton(owner, "Klasser").click();
  await expect(owner.getByText("Slutför eller avbryt den pågående ändringen innan du byter steg.")).toBeVisible();
  await expect(sectionButton(owner, "Banor")).toHaveAttribute("aria-current", "step");
  await owner.getByRole("button", { name: "Avbryt" }).click();
  await expect(owner.getByText("Slutför eller avbryt den pågående ändringen")).toHaveCount(0);

  // Tre deltagare: Anmälda, Ny deltagare, klass, fyll i och Lägg till; formuläret står kvar. Enter lägger också till.
  const clicks = clickCounter();
  await clicks.click(sectionButton(owner, "Anmälda"));
  await expect(owner.getByRole("region", { name: "Deltagare" }).getByText("Inga anmälda ännu.")).toBeVisible();
  await clicks.click(owner.getByRole("button", { name: "Ny deltagare" }));
  const entryForm = owner.locator("form").filter({ has: owner.getByRole("button", { name: "Lägg till", exact: true }) });
  await expect(entryForm).toHaveAttribute("novalidate", "");
  // Tomt formulär: svenska fel vid fälten.
  await entryForm.getByRole("button", { name: "Lägg till", exact: true }).click();
  for (const error of ["Välj klass.", "Skriv förnamnet.", "Skriv efternamnet."]) await expect(entryForm.getByText(error)).toBeVisible();
  const status = entryForm.getByRole("status");
  await clicks.choose(entryForm.getByRole("combobox", { name: "Klass" }), "H21");
  // Minutstart som lottas senare: starttiden är frivillig.
  await expect(entryForm.getByText("Lämna tomt – lottas senare.")).toBeVisible();
  await entryForm.getByLabel("Förnamn").fill("Anna");
  await entryForm.getByRole("textbox", { name: "Efternamn" }).fill("Ek");
  await entryForm.getByLabel("Klubb").fill("OK Ek");
  await entryForm.getByLabel("Bricka (valfritt)").fill("8240001");
  await clicks.click(entryForm.getByRole("button", { name: "Lägg till", exact: true }));
  await expect(status).toContainText("Anna Ek är anmäld i H21.");
  await expect(entryForm.getByLabel("Förnamn")).toBeFocused();
  await expect(entryForm.getByRole("combobox", { name: "Klass" })).toHaveValue(/.+/);
  await entryForm.getByLabel("Förnamn").fill("Bo");
  await entryForm.getByRole("textbox", { name: "Efternamn" }).fill("Lind");
  await entryForm.getByLabel("Bricka (valfritt)").fill("8240002");
  await entryForm.getByLabel("Bricka (valfritt)").press("Enter");
  await expect(status).toContainText("Bo Lind är anmäld i H21.");
  await expect(owner.getByText("Visar 2 av 2")).toBeVisible();
  await expect(entryForm.getByLabel("Förnamn")).toBeEnabled();
  await screenshots(owner, "ny-deltagare");
  await clicks.choose(entryForm.getByRole("combobox", { name: "Klass" }), "D21");
  await entryForm.getByLabel("Förnamn").fill("Cecilia");
  await entryForm.getByRole("textbox", { name: "Efternamn" }).fill("Holm");
  await entryForm.getByLabel("Bricka (valfritt)").fill("8240003");
  await clicks.click(entryForm.getByRole("button", { name: "Lägg till", exact: true }));
  await expect(status).toContainText("Cecilia Holm är anmäld i D21.");
  expect(clicks.count).toBeLessThan(10);
  await expect(sectionButton(owner, "Anmälda")).toHaveAccessibleDescription(/3 anmälda/);
  // Filterraden: sök och klass; resten under "Fler filter". Ingen "Bred tabell".
  await expect(owner.getByRole("button", { name: "Bred tabell" })).toHaveCount(0);
  await expect(owner.getByLabel("Status")).toHaveCount(0);
  await owner.getByRole("button", { name: "Fler filter" }).click();
  await expect(owner.getByLabel("Status")).toBeVisible();
  await expect(owner.getByText(/hyrbrickor/)).toHaveCount(0);

  // Deltagarkortet: samma ord för startsätt; Anna har minutstart utan tid än.
  await owner.getByRole("button", { name: "Anna Ek OK Ek" }).click();
  const card = owner.getByRole("region", { name: "Deltagarkort" });
  await expect(card.getByRole("heading", { name: "Anna Ek" })).toBeVisible();
  await expect(card).toContainText("Minutstart · Ingen starttid");
  await screenshots(owner, "deltagarkort");

  // Start: 1 Lottning, 2 Startlistan, 3 Publicera startlistan. Tom första start ger ett svenskt fel.
  await openStep(owner, "Start");
  const order = await Promise.all(["Lottning", "Startlistan", "Publicera startlistan"].map(async name =>
    (await owner.getByRole("heading", { name, exact: true }).boundingBox())?.y ?? -1));
  expect(order.every((y, index) => y > 0 && (index === 0 || y > order[index - 1]!))).toBe(true);
  const draw = owner.getByRole("region", { name: "Lottning" });
  await draw.getByLabel("Lotta H21").check();
  await draw.getByRole("button", { name: "Visa lottning" }).click();
  await expect(draw.getByText("Ange första start som klockslag, till exempel 10:00.")).toBeVisible();
  await screenshots(owner, "start");

  // Avläsning: läget läses in av sig självt.
  await openStep(owner, "Avläsning");
  await expect(owner.getByTestId("in-forest-count")).toHaveText("3");
  await screenshots(owner, "avlasning");

  // Inställningar: publiceringen finns bara i steget Publicera; Inställningar länkar dit.
  await openStep(owner, "Inställningar");
  await expect(owner.getByRole("button", { name: "Publicera tävlingen" })).toHaveCount(0);
  await screenshots(owner, "installningar");
  await openSettings(owner, "Andra steg");
  await owner.getByRole("button", { name: "Gå till Publicera" }).click();
  await expect(sectionButton(owner, "Publicera")).toHaveAttribute("aria-current", "step");
  await expect(owner.getByRole("button", { name: "Publicera tävlingen" })).toBeVisible();

  // Smal skärm (steg F7, skal 2): stegspalten står kvar med tillbakalänken, stegen med läget i ord och verktygen (avläsningen i
  // egen flik); inget sidled. Under 640 px tar sidhuvudet och tävlingsraden över (tavlingsrad.spec.ts).
  await owner.setViewportSize({ width: 700, height: 800 });
  await expect(owner.getByRole("link", { name: "‹ Mitt O-Tid" })).toBeVisible();
  await expect(sectionButton(owner, "Avläsning")).toHaveAccessibleDescription(/avlästa/);
  await expect(owner.getByRole("link", { name: /Öppna avläsningen/ }).first()).toBeVisible();
  // Användartest 2026-11-12: Logga ut ligger i kontomenyn, som på övriga sidor.
  await expect(owner.getByRole("button", { name: /^Konto: / })).toBeVisible();
  expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(700);
  if (process.env.E2E_SCREENSHOT_DIR) {
    await owner.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/step24-mobil-toppbalk-700.png` });
    await openStep(owner, "Anmälda");
    await owner.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/step24-mobil-anmalda-700.png`, fullPage: true });
    await owner.setViewportSize({ width: 1280, height: 900 });
    await owner.screenshot({ path: `${process.env.E2E_SCREENSHOT_DIR}/step24-toppbalk-1280.png` });
  }
  await owner.setViewportSize({ width: 1280, height: 720 });

  // Avläsningssidan: tävlingsdatan med klockslag som rubrik och versionen som liten detalj.
  await owner.goto(`/admin/${raceId}/readout`);
  await owner.waitForURL(`**/readout/index.html#${raceId}`);
  await expect(owner.getByTestId("package-status")).toHaveText(/^Uppdaterad \d\d:\d\d v\d+$/);
  await expect(owner.getByText("Underlag")).toHaveCount(0);
  await screenshots(owner, "avlasningssidan");
});

test("rogaining och stafett: ett tomläge och en väg vidare", async ({ browser }) => {
  test.setTimeout(180_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `tomlagen.${suffix}@exempel.se`, "Tom Läge");
  const create = async (name: string, type: string) => {
    await openCreateRace(owner);
    await owner.getByLabel("Tävlingens namn").fill(name);
    await owner.getByLabel("Datum").fill(today());
    await owner.getByRole("radio", { name: type, exact: true }).check();
    await chooseOrganiser(owner);
    await owner.getByTestId("create-race-submit").click();
    await owner.waitForURL(/\/admin\/[0-9a-f-]+\/manage$/);
  };

  // Rogaining: kontrollerna med poäng först och ett enda tomläge, inga motstridiga texter om banor och klasser.
  await create(`Poäng ${suffix}`, "Rogaining");
  // Tomläget i delen (sidopanelens status kan visa samma text).
  await expect(owner.getByRole("region", { name: "Kontroller & poäng" }).getByText("Inga kontroller ännu")).toBeVisible();
  await expect(owner.getByText("Det finns inga banor ännu.")).toHaveCount(0);
  await expect(owner.getByText("Det finns inga klasser ännu.")).toHaveCount(0);
  await screenshots(owner, "rogaining-tom");
  await owner.getByRole("button", { name: "Lägg till kontroller och klass" }).click();
  await expect(owner.getByRole("form", { name: "Kontroller och klass" })).toBeVisible();

  // Stafett utan stafettklass: Lag säger vad som behövs och leder dit.
  await create(`Stafett ${suffix}`, "Stafett");
  await openStep(owner, "Lag");
  await expect(owner.getByText("Det finns ingen stafettklass ännu.")).toBeVisible();
  await expect(owner.getByRole("button", { name: "Ny deltagare" })).toHaveCount(0);
  await screenshots(owner, "stafett-lag-tom");
  await owner.getByRole("button", { name: "Gå till Klasser & sträckor" }).click();
  await expect(sectionButton(owner, "Klasser & sträckor")).toHaveAttribute("aria-current", "step");
});
