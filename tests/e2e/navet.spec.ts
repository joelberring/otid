import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { registerAccount, reviewScreenshots, today, unique, warmRoute } from "./helpers";

/**
 * Steg F4 (skisserna B01, B02, B02b, B07, B08): Mitt O-Tid. Ett tomt konto får Kom igång (tre steg, Lägg banor, Mer du kan göra)
 * och klubbfrågan; «Lägg banor» skapar en träning i bakgrunden på sidan Banor och öppnar banläggningen, och erbjuder sedan den
 * befintliga. «Ny träning eller tävling» är en egen sida där knappen följer typen. Med ett arrangemang i dag syns i dag-raden och
 * Fortsätt där du var; Återställ från säkerhetskopia ligger under Mer på Träningar och tävlingar. I telefonen leder «+» till en
 * egen sida som bakåt stänger.
 */
async function noSidewaysScrollAt(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

/**
 * Översynen 2026-11-29 (A2): i dag-raden med ett långt namn ryms i telefonen (namnet kapas med «…», pilen syns). Orsaken förut:
 * radens li var ett rutnätsobjekt med min-width:auto i ett spår utan bredd, så den nowrap-raden drog ut spåret till sin min-content.
 */
async function todayRowFitsAt(page: Page, width: number) {
  await page.setViewportSize({ width, height: 640 });
  const row = page.getByTestId("hub-today").getByRole("link").first();
  await expect(row).toBeVisible();
  const fits = await row.evaluate(link => {
    const name = link.querySelector(":scope > span:nth-child(2)");
    if (name) name.textContent = "Järflotta demotävling med ett riktigt långt namn som inte ryms · Torsdag";
    const arrow = link.lastElementChild!.getBoundingClientRect();
    return link.getBoundingClientRect().right <= window.innerWidth && arrow.right <= window.innerWidth
      && document.documentElement.scrollWidth <= window.innerWidth;
  });
  expect(fits, `i dag-raden i ${width} px`).toBe(true);
}

test("Mitt O-Tid: tomt konto, Lägg banor, i dag-raden och Fortsätt, Ny träning eller tävling, Mer och «+»", async ({ browser }) => {
  test.setTimeout(300_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `navet.${suffix}@exempel.se`, "Nora Nav");
  await warmRoute(owner, "/admin/00000000-0000-4000-8000-000000000000/course-setting");

  // Tomt konto: Kom igång med tre steg (det första är nu), Lägg banor och Mer du kan göra; inget i dag och inget att fortsätta med.
  await expect(owner).toHaveTitle("Mitt O-Tid – O-Tid");
  await expect(owner.getByTestId("hub-date")).toBeVisible();
  const actions = owner.getByTestId("hub-actions");
  await expect(actions.getByRole("link", { name: "Ny karta" })).toHaveAttribute("href", "/organizer/map-projects/ny");
  await expect(actions.getByRole("link", { name: "Lägg banor" })).toHaveAttribute("href", "/organizer/banor#lagg-banor");
  await expect(actions.getByRole("link", { name: "Ny träning eller tävling" })).toHaveAttribute("href", "/organizer/arrangemang/nytt");
  const start = owner.getByTestId("hub-start");
  await expect(start.getByRole("heading", { name: "Kom igång på tio minuter" })).toBeVisible();
  await expect(start.getByTestId("hub-start-step-1")).toContainText("Lägg en bana");
  await expect(start.getByTestId("hub-more-map")).toHaveAttribute("href", "/organizer/map-projects/ny");
  await expect(start.getByTestId("hub-more-club")).toHaveAttribute("href", "/organizer/clubs");
  await expect(owner.getByTestId("hub-today")).toHaveCount(0);
  await expect(owner.getByTestId("hub-continue")).toHaveCount(0);
  // Första besöket: klubbfrågan som block.
  await expect(owner.getByRole("heading", { name: "Vilken klubb tillhör du?" })).toBeVisible();
  await reviewScreenshots(owner, "navet-ny");
  for (const width of [1280, 390]) await noSidewaysScrollAt(owner, width);
  await owner.setViewportSize({ width: 1280, height: 900 });

  // Ny träning eller tävling: en egen sida, knappen följer typen.
  await owner.goto("/organizer/arrangemang/nytt");
  const submit = owner.getByTestId("create-race-submit");
  await expect(submit).toHaveText("Skapa träning");
  await owner.getByRole("radio", { name: "Tävling", exact: true }).check();
  await expect(submit).toHaveText("Skapa tävling");
  await owner.getByRole("radio", { name: "Stafett", exact: true }).check();
  await expect(submit).toHaveText("Skapa stafett");

  // Lägg banor: en träning med förvalt namn (som går att byta); utan klubbar inget klubbval. Banläggningen öppnas direkt.
  await owner.goto("/organizer");
  await start.getByTestId("hub-start-course").click();
  await owner.waitForURL(/\/organizer\/banor#lagg-banor$/);
  const quick = owner.getByTestId("quick-course");
  await expect(quick.getByLabel("Namn")).toHaveValue(`Banläggning ${today()}`);
  await expect(quick.getByRole("button", { name: "Starta banläggningen" })).toBeEnabled();
  await expect(quick.getByTestId("quick-course-organiser")).toHaveCount(0);
  await expect(quick.getByTestId("quick-course-existing")).toHaveCount(0);
  await reviewScreenshots(owner, "navet-lagg-banor");
  await quick.getByLabel("Namn").fill(`Banor ${suffix}`);
  await quick.getByRole("button", { name: "Starta banläggningen" }).click();
  await owner.waitForURL(/\/admin\/[0-9a-f-]+\/course-setting$/, { timeout: 120_000 });
  const raceId = owner.url().split("/").at(-2)!;

  // Banor listar träningen, och Lägg banor erbjuder den.
  await owner.goto("/organizer/banor");
  await expect(owner.getByTestId("course-row").filter({ hasText: `Banor ${suffix}` }).getByRole("link")).toHaveAttribute("href", `/admin/${raceId}/course-setting`);
  await owner.getByTestId("hub-course").click();
  await quick.getByTestId("quick-course-existing").getByRole("button", { name: new RegExp(`Banor ${suffix}`) }).click();
  await owner.waitForURL(new RegExp(`/admin/${raceId}/course-setting$`), { timeout: 120_000 });

  // Tillbaka i Mitt O-Tid: i dag-raden och Fortsätt där du var (banläggningen öppnades nyss); Kom igång är borta.
  await owner.goto("/organizer");
  await expect(owner.getByTestId("hub-start")).toHaveCount(0);
  const todayRow = owner.getByTestId("hub-today").getByRole("link");
  await expect(todayRow).toHaveCount(1);
  await expect(todayRow).toContainText(`Banor ${suffix}`);
  await expect(todayRow).toContainText("Öppna tävlingsdagen");
  await expect(todayRow).toHaveAttribute("href", `/admin/${raceId}/manage`);
  const resume = owner.getByTestId("hub-continue");
  await expect(resume.getByRole("heading", { name: `Banor ${suffix}` })).toBeVisible();
  await expect(resume.getByRole("link", { name: "Öppna arbetsytan" })).toHaveAttribute("href", `/admin/${raceId}/manage`);
  await expect(resume.getByRole("link", { name: "Banläggning" })).toHaveAttribute("href", `/admin/${raceId}/course-setting`);
  await expect(resume.getByRole("term")).toContainText(["Datum", "Typ"]);
  // Dagens träning står inte en gång till under Kommande.
  await expect(owner.getByTestId("hub-upcoming")).toHaveCount(0);
  await reviewScreenshots(owner, "navet-med-traning");
  for (const width of [1280, 390]) await noSidewaysScrollAt(owner, width);
  await todayRowFitsAt(owner, 360);
  await owner.goto("/organizer/arrangemang");
  await todayRowFitsAt(owner, 360);

  // Träningar och tävlingar: Återställ från säkerhetskopia under Mer.
  await owner.setViewportSize({ width: 1280, height: 900 });
  await owner.goto("/organizer/arrangemang");
  const restore = owner.getByRole("button", { name: "Återställ tävling från säkerhetskopia" });
  await expect(restore).toBeHidden();
  await owner.getByTestId("hub-more").locator("summary").click();
  await expect(restore).toBeVisible();

  // Andra besöket: klubbfrågan på en rad på Klubb, som går att fälla ut.
  await owner.goto("/organizer/clubs");
  const line = owner.getByTestId("club-step");
  await expect(line).toHaveAttribute("data-variant", "line");
  await expect(line).toContainText("Vilken klubb tillhör du? Valfritt.");
  await line.getByRole("button", { name: "Välj klubb" }).click();
  await expect(owner.getByRole("heading", { name: "Vilken klubb tillhör du?" })).toBeVisible();

  // Telefonen: «+» i sidhuvudet leder till en egen sida med de tre valen, och bakåt kommer tillbaka.
  await owner.setViewportSize({ width: 390, height: 844 });
  await owner.goto("/organizer");
  await owner.getByTestId("app-top-new").click();
  await owner.waitForURL(/\/organizer\/nytt$/);
  await expect(owner.getByTestId("new-choices").getByRole("link")).toHaveCount(3);
  await expect(owner.getByTestId("new-event")).toHaveAttribute("href", "/organizer/arrangemang/nytt");
  await owner.goBack();
  await owner.waitForURL(/\/organizer$/);
  await expect(owner.getByTestId("hub-today")).toBeVisible();
  await owner.goto("/organizer/arrangemang");
  await expect(owner.getByTestId("app-top-new")).toHaveAttribute("href", "/organizer/arrangemang/nytt");
});

/**
 * Förslag B (ägaren 2026-11-18) och steg F1 (ADR-0170 tillägg 2026-11-28): det inloggade skalet. Datorn: vänstermenyn med
 * samma fem som flikraden, sidans flik markerad (aria-current och en lila linje, steg F3), Hjälp och kontot nederst; i
 * mellanbredd en ikonremsa utan sidledsrullning. Telefonen: flikraden nertill och ett sidhuvud med loggan på huvudsidorna och
 * «‹» till sidans förälder annars. Inget skal i arrangemanget, kartredigeraren, banläggningen eller på inloggningssidan.
 */
const mapBytes = new Uint8Array(readFileSync(new URL("../../fixtures/maps/kartfil.omap", import.meta.url)));

async function post(page: Page, path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find(cookie => /otid[-_]organizer[-_]csrf$/.test(cookie.name))?.value ?? "";
  const response = await page.request.post(path, { headers: { origin: new URL(page.url()).origin, "x-otid-csrf": csrf,
    "idempotency-key": `organizer-event-create:${randomUUID()}` }, data });
  expect(response.status(), path).toBeLessThan(300);
  return response.json() as Promise<Record<string, unknown>>;
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
}

test("Skalet: vänstermenyn på datorn, ikonremsan, telefonens sidhuvud och flikrad, inte i helskärmslägen", async ({ browser }) => {
  test.setTimeout(600_000);
  const suffix = unique();
  const page = await registerAccount(browser, `flikar.${suffix}@exempel.se`, "Fia Flik");
  // Utvecklingsserverns egen knapp (nere till vänster) ligger över fliken Kartor; den finns inte i drift.
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style"); style.textContent = "nextjs-portal { display: none !important; }"; document.head.append(style);
  }));
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  const none = "00000000-0000-4000-8000-000000000000";
  for (const path of ["/organizer/map-projects", `/organizer/map-projects/${none}`, `/organizer/map-projects/${none}/map`,
    `/admin/${none}/course-setting`, `/admin/${none}/manage`, "/konto", `/organizer/clubs/${none}`]) await warmRoute(page, path);
  await warmRoute(page, "/api/organizer/map-projects/upload", "POST");
  const club = (await post(page, "/api/organizer/clubs", { formatVersion: 1, requestId: randomUUID(), name: `OK Skalet ${suffix}` })).club as
    { clubId: string };
  const raceId = (await post(page, "/api/organizer/events", { formatVersion: 1, eventName: `Skalträning ${suffix}`, raceName: "",
    raceDate: today(), timeZone: "Europe/Stockholm", raceType: "TRAINING" })).raceId as string;
  await page.goto("/organizer/map-projects/ny");
  await page.getByRole("tab", { name: "Nytt kartprojekt från en kartfil" }).click();
  const form = page.getByRole("form", { name: "Nytt kartprojekt från en kartfil" });
  await form.getByLabel("Kartfil (.omap, .xmap eller .ocd)").setInputFiles({ name: "Skalet.omap", mimeType: "application/octet-stream",
    buffer: Buffer.from(mapBytes) });
  await form.getByRole("button", { name: "Starta projektet" }).click();
  await page.waitForURL(/\/organizer\/map-projects\/[0-9a-f-]+$/);
  const projectPath = new URL(page.url()).pathname;

  const rail = page.getByTestId("app-rail");
  const railLinks = rail.getByRole("navigation", { name: "Huvudmeny" }).getByRole("link");
  const tabs = page.getByTestId("app-tabs");
  const top = page.getByTestId("app-top");

  // Datorn: vänstermenyn med fem länkar och sidans flik markerad; inget globalt sidhuvud, flikraden och telefonens sidhuvud syns inte.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [path, current] of [["/organizer", "Hem"], ["/organizer/map-projects", "Kartor"], [projectPath, "Kartor"],
    ["/organizer/banor", "Banor"], ["/organizer/arrangemang", "Träningar"], ["/organizer/clubs", "Klubb"],
    [`/organizer/clubs/${club.clubId}`, "Klubb"], ["/konto", null]] as const) {
    await page.goto(path);
    await expect(rail, path).toBeVisible();
    await expect(railLinks).toHaveText(["Hem", "Kartor", "Banor", "Träningar", "Klubb"]);
    if (current) await expect(rail.locator('[aria-current="page"]'), path).toHaveText(current);
    else await expect(rail.locator("[aria-current]"), path).toHaveCount(0);
    await expect(page.locator(".site-header"), path).toBeHidden();
    await expect(tabs).toBeHidden();
    await expect(top).toBeHidden();
    // Hjälp, språket och kontot nederst i menyn, en gång; sidans rubrik står kvar.
    await expect(rail.getByRole("button", { name: "Hjälp", exact: true })).toBeVisible();
    await expect(rail.getByTestId("language-switch")).toHaveText("English");
    await expect(page.getByRole("button", { name: /^Konto: / })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Hjälp", exact: true })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Innehållet till höger om menyn.
    const menu = (await rail.boundingBox())!;
    expect(menu.width).toBe(216);
    expect((await page.locator("main").first().boundingBox())!.x).toBeGreaterThanOrEqual(menu.x + menu.width);
    await noSidewaysScroll(page);
  }
  // Steg F3: den aktiva sidan har en lila linje i vänsterkanten (ingen ring), vit rad och fetare text.
  await page.goto("/organizer");
  const active = rail.locator('[aria-current="page"]');
  expect(await active.evaluate(element => getComputedStyle(element).borderLeftColor)).toBe("rgb(142, 42, 128)");
  expect(await active.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await rail.getByRole("link", { name: "Kartor" }).evaluate(element => getComputedStyle(element).borderLeftColor))
    .toBe("rgba(0, 0, 0, 0)");
  expect(await rail.getByRole("link", { name: "Hem" }).evaluate(element => getComputedStyle(element).fontWeight)).toBe("700");
  // Menyn står kvar när sidan rullar.
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.goto("/organizer/map-projects/ny");
  await expect(page.getByRole("heading", { name: "Ny karta", level: 1 })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect((await rail.boundingBox())!.y).toBe(0);
  expect((await rail.boundingBox())!.height).toBe(500);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Banor är en egen sida (steg F4); «Lägg banor» där öppnar panelen.
  await page.goto("/organizer");
  await rail.getByRole("link", { name: "Banor" }).click();
  await page.waitForURL(/\/organizer\/banor$/);
  await expect(rail.locator('[aria-current="page"]')).toHaveText("Banor");
  await page.getByTestId("hub-course").click();
  await expect(page.getByTestId("quick-course")).toBeVisible();
  await page.goto("/organizer");
  await reviewScreenshots(page, "skal-mitt-o-tid", [1440, 900, 390]);

  // Mellanbredd: ikonremsan, namnen för skärmläsare och som title, och ingen sidledsrullning.
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`/organizer/clubs/${club.clubId}`);
  await expect(rail).toBeVisible();
  expect((await rail.boundingBox())!.width).toBe(60);
  await expect(rail.getByRole("link", { name: "Kartor" })).toHaveAttribute("title", "Kartor");
  await expect(rail.locator('[aria-current="page"]')).toHaveAccessibleName("Klubb");
  await expect(rail.getByRole("button", { name: "Hjälp", exact: true })).toBeVisible();
  await expect(rail.getByRole("button", { name: /^Konto: / })).toBeVisible();
  await noSidewaysScroll(page);
  await page.goto(projectPath);
  await noSidewaysScroll(page);

  // Telefonen: flikraden med linjen och sidhuvudet; loggan på Mitt O-Tid.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/organizer");
  await expect(rail).toBeHidden();
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("link")).toHaveText(["Hem", "Kartor", "Banor", "Träningar", "Klubb"]);
  await expect(tabs.getByRole("link", { name: "Hem" })).toHaveAttribute("aria-current", "page");
  for (const link of await tabs.getByRole("link").all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  // Inget hamnar bakom raden: högst 60 px, och sidan har lika mycket luft nertill.
  const bar = (await tabs.boundingBox())!;
  expect(bar.height).toBeLessThanOrEqual(61);
  expect(bar.y + bar.height).toBeLessThanOrEqual(844 + 1);
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom))).toBeGreaterThanOrEqual(bar.height - 1);
  await expect(top).toBeVisible();
  expect((await top.boundingBox())!.height).toBeLessThanOrEqual(49);
  await expect(top).toContainText("Mitt O-Tid");
  await expect(top.getByRole("link", { name: "O-Tid, till startsidan" })).toHaveAttribute("href", "/");
  await expect(top.getByTestId("app-top-back")).toHaveCount(0);
  await expect(page.locator(".site-header")).toBeHidden();
  for (const control of [top.getByRole("button", { name: "Hjälp" }), top.getByRole("button", { name: /^Konto: / })]) {
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  // Språket står i kontomenyn.
  await top.getByRole("button", { name: /^Konto: / }).click();
  await expect(top.getByTestId("account-menu").getByTestId("language-switch")).toHaveText("English");
  await page.keyboard.press("Escape");
  await noSidewaysScroll(page);

  // Bakåtlänken till sidans förälder: kartprojektet → Kartor, klubben → Klubb, Mitt konto → Mitt O-Tid.
  for (const [path, parent, title] of [[projectPath, "/organizer/map-projects", "Kartor"], [`/organizer/clubs/${club.clubId}`, "/organizer/clubs", "Klubb"],
    ["/konto", "/organizer", "Mitt konto"]] as const) {
    await page.goto(path);
    await expect(top.getByRole("link", { name: "Tillbaka" }), path).toHaveAttribute("href", parent);
    await expect(top).toContainText(title);
    await noSidewaysScroll(page);
  }
  await top.getByRole("link", { name: "Tillbaka" }).click();
  await page.waitForURL(/\/organizer$/);
  await tabs.getByRole("link", { name: "Kartor" }).click();
  await page.waitForURL(/\/organizer\/map-projects$/);
  await expect(tabs.getByRole("link", { name: "Kartor" })).toHaveAttribute("aria-current", "page");
  await expect(top).toContainText("Kartor");
  await expect(top.getByTestId("app-top-back")).toHaveCount(0);
  await page.goto("/konto");
  await expect(tabs.locator("[aria-current]")).toHaveCount(0);

  // Arrangemanget, kartredigeraren och banläggningen: ingen vänstermeny och inget nytt sidhuvud.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [`/admin/${raceId}/manage`, `${projectPath}/map`, `/admin/${raceId}/course-setting`]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      await expect(page.getByTestId("app-rail"), `${path} ${width}`).toHaveCount(0);
      await expect(page.getByTestId("app-top"), `${path} ${width}`).toHaveCount(0);
      if (!path.endsWith("/manage")) await expect(page.getByTestId("app-tabs"), path).toHaveCount(0);
    }
  }

  // Utloggad: inget skal på inloggningssidan.
  const visitor = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "sv-SE" })).newPage();
  await visitor.goto("/organizer");
  await expect(visitor.getByRole("heading", { name: "Logga in" })).toBeVisible();
  for (const width of [1440, 390]) {
    await visitor.setViewportSize({ width, height: 844 });
    await expect(visitor.getByTestId("app-rail")).toHaveCount(0);
    await expect(visitor.getByTestId("app-top")).toHaveCount(0);
    await expect(visitor.getByTestId("app-tabs")).toHaveCount(0);
  }
});
