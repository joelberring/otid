import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createRace, publishRace, publishRaceViaApi, registerAccount, reviewScreenshots, sendReadout, today, unique, warmRoute } from "./helpers";

/**
 * Steg 40: fest med bardisk, hela kvällen i automatiskt läge i ett fönster. Festen och två varor läggs in, bardisken
 * ansluter övningsstationen och en påhittad gäst checkar in (okänd bricka, namnet skrivs in), stämplar två varor och
 * läser ut (två nya köp), läser ut igen (inga nya köp), stämplar mål (utcheckad). En ny okänd bricka får namnförslag.
 * Arbetsytan visar köpen med summa per person och utcheckningen, och summeringen laddas ner som CSV.
 */
test("fest: bardisken checkar in, verifierar köp och checkar ut med mål", async ({ browser }) => {
  test.setTimeout(300_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `fest.${suffix}@exempel.se`, "Fia Fest");
  const raceId = await createRace(owner, `Klubbfest ${suffix}`, today(), "Fest");
  for (const path of ["/fest/aaaaaa", "/fest/aaaaaa/qr", `/api/public/races/${raceId}/self-registration`, `/api/public/parties/${raceId}`, `/api/public/parties/${raceId}/logo`, "/robots.txt"]) await warmRoute(owner, path);
  for (const path of ["party-guests", "party-desk-events", "party-logo"]) await warmRoute(owner, `/api/admin/races/${raceId}/administrator/${path}`, "POST");

  // Festens start i går 00:00, så att övningens stämplingar räknas även de första minuterna efter midnatt (översynen 2026-11-10, D3).
  // Två varor med kod och pris.
  const start = owner.getByRole("form", { name: "Festens start" });
  await start.getByLabel("Datum").fill(today(new Date(Date.now() - 86_400_000)));
  await start.getByLabel("Klockslag").fill("00:00");
  // Steg 46: namn på den publika sidan är av för en ny fest; den här festen slår på dem.
  await expect(start.getByLabel("Visa namn på den publika sidan")).not.toBeChecked();
  await start.getByLabel("Visa namn på den publika sidan").check();
  await start.getByRole("button", { name: "Spara start" }).click();
  await expect(owner.getByText("Starten är sparad.")).toBeVisible();
  const add = owner.getByRole("form", { name: "Lägg till vara" });
  for (const [code, name, price] of [["31", "Öl", "40"], ["32", "Drink", "60"]] as const) {
    await add.getByLabel("Kod").fill(code);
    await add.getByLabel("Namn").fill(name);
    await add.getByLabel("Pris (kr)").fill(price);
    await add.getByRole("button", { name: "Lägg till vara" }).click();
    await expect(owner.getByLabel(`Vara ${code}: Namn`)).toHaveValue(name);
  }
  await expect(owner.getByRole("link", { name: "Öppna bardisken" }).first()).toHaveAttribute("href", `/admin/${raceId}/readout`);

  // Utseendet: förinställningen för jubileet och en logga (PNG).
  const look = owner.getByRole("form", { name: "Utseende" });
  await look.getByRole("button", { name: "Förinställning: Centrum OK 20 år" }).click();
  await expect(look.getByLabel("Huvudfärg")).toHaveValue("#ae1917");
  await look.getByRole("button", { name: "Spara utseende" }).click();
  await expect(owner.getByText("Utseendet är sparat.")).toBeVisible();
  await look.getByLabel("Logga (PNG eller JPEG, högst 1 MB)").setInputFiles({ name: "logga.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  await expect(owner.getByText("Loggan är sparad.")).toBeVisible();

  // Jubileumsbarens prislista: bara koderna som saknas läggs till (31 och 32 finns redan), efter bekräftelse.
  await owner.getByRole("button", { name: "Lägg in Jubileumsbarens varor" }).click();
  const presetDialog = owner.getByRole("dialog");
  await expect(presetDialog).toContainText("33 Cuba libre 35,00 kr");
  await expect(presetDialog).not.toContainText("31 ");
  await presetDialog.getByRole("button", { name: "Lägg in Jubileumsbarens varor" }).click();
  await expect(owner.getByText("6 varor är tillagda.")).toBeVisible();
  await expect(owner.getByLabel("Vara 31: Namn")).toHaveValue("Öl");
  await expect(owner.getByLabel("Vara 34: Grupp")).toHaveValue("Drink");
  const labels = await owner.context().newPage();
  await labels.goto(`/admin/${raceId}/party-labels`);
  await expect(labels.getByTestId("party-labels").locator("strong")).toHaveCount(18);
  await expect(labels.getByTestId("party-labels")).toContainText("kod 34");
  await expect(labels.getByTestId("party-labels")).toContainText("Gå hem – stämpla här");
  await reviewScreenshots(labels, "fest-etiketter");
  // Översynen 2026-11-29 (A3): «‹ tävlingen» tillbaka till Fest på datorn, rubrik och knapp; i telefonen rullar arket i sin ruta och
  // sidan blir inte bredare än skärmen (tävlingens sidhuvud har «‹», så sidans egen länk döljs).
  const labelsBack = labels.getByTestId("party-labels-back");
  await expect(labelsBack).toHaveAttribute("href", `/admin/${raceId}/manage?del=fest`);
  await expect(labelsBack).toHaveAccessibleName(/^Tillbaka till /);
  await expect(labels.getByRole("heading", { level: 1, name: "Etiketter till kontrollenheterna" })).toBeVisible();
  await labels.setViewportSize({ width: 390, height: 844 });
  await expect(labelsBack).toBeHidden();
  expect(await labels.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(labels.getByRole("button", { name: "Skriv ut" })).toBeInViewport();
  await labels.close();

  // Bardisken: ett fönster, stationens knappar syns tills den är ansluten.
  const desk = await owner.context().newPage();
  await desk.goto(`/admin/${raceId}/readout`);
  await desk.waitForURL(`**/readout/index.html#${raceId}`);
  await expect(desk.getByRole("heading", { name: "Bardisken" })).toBeVisible();
  await expect(desk.getByTestId("package-status")).toContainText("v");
  await expect(desk.getByTestId("exercise-warning-short")).toHaveText("Övning – köpen räknas inte");
  await desk.getByRole("button", { name: "Starta övningsstation" }).click();
  await expect(desk.getByTestId("station-status")).toContainText("Övningsstation");
  // Steg 44: övningens köp räknas inte i kvällens summering.
  await expect(desk.getByTestId("party-exercise-warning")).toContainText("räknas inte i kvällens summering");
  const festaCard = /(\d{7})/.exec(await desk.getByTestId("party-exercise-card").textContent() ?? "")![1]!;
  const verdict = desk.getByTestId("party-verdict");
  await expect(verdict).toContainText("Stämpla på varans enhet");
  await expect(desk.locator(".party-band")).toHaveText("Jubileumsbaren");
  // Kiosk: inga länkar ut ur sidan i automatiskt läge.
  await expect(desk.getByRole("link", { name: "Hantera tävlingen" })).toHaveCount(0);

  // Första utläsningen: incheckning. Okänd bricka: namnrutan, köpet sparas ändå.
  await desk.getByRole("button", { name: "Läs ut brickan" }).click();
  await expect(desk.getByTestId("party-headline")).toHaveText("✓ Välkommen!");
  const nameBox = desk.getByTestId("party-name");
  await nameBox.getByLabel("Förnamn").fill("Festa");
  await nameBox.getByLabel("Efternamn").fill("Påhittsson");
  await nameBox.getByLabel("Klubb (valfritt)").fill("Påhittade OK");
  await nameBox.getByRole("button", { name: "Spara" }).click();
  await expect(nameBox).toHaveCount(0);
  await expect(verdict).toContainText("Inte du? Ändra");

  // Två stämplingar och utläsning: två nya köp och kvällens summa.
  await desk.getByRole("button", { name: "Stämpla 31 (Öl)" }).click();
  await desk.getByRole("button", { name: "Stämpla 32 (Drink)" }).click();
  await desk.getByRole("button", { name: "Läs ut brickan" }).click();
  await expect(desk.getByTestId("party-headline")).toHaveText("✓ 2 nya köp");
  await expect(desk.getByTestId("party-new")).toContainText("Nytt: Öl");
  await expect(desk.getByTestId("party-new")).toContainText("Nytt: Drink");
  await expect(desk.getByTestId("party-total")).toHaveText("Kvällens summa: 100,00 kr");
  // Steg 41: kioskskärmen visar bara visningsnamnet (förnamn + efternamnets första bokstav).
  await expect(verdict).toContainText("Festa P");
  await expect(desk.locator(".party")).toHaveAttribute("data-look", "centrum");
  expect(await desk.getByTestId("party-headline").evaluate(element => getComputedStyle(element).fontFamily)).toContain("Poppins");
  await expect(verdict).not.toContainText("Påhittsson");
  await reviewScreenshots(desk, "fest-bardisk-kop");

  // Samma bricka igen utan nya stämplingar: inga nya köp, samma summa.
  await desk.getByRole("button", { name: "Läs ut brickan" }).click();
  await expect(desk.getByTestId("party-headline")).toHaveText("Inga nya köp");
  await expect(desk.getByTestId("party-total")).toHaveText("Kvällens summa: 100,00 kr");
  await expect(verdict).toContainText("Tidigare i kväll");

  // Målstämpling: utcheckad med alla köp och summan.
  await desk.getByRole("button", { name: "Stämpla mål" }).click();
  await desk.getByRole("button", { name: "Läs ut brickan" }).click();
  await expect(desk.getByTestId("party-headline")).toHaveText(/^✓ Utcheckad \d\d:\d\d$/);
  await expect(desk.getByTestId("party-total")).toHaveText("Kvällens summa: 100,00 kr");
  await expect(desk.getByTestId("queue-status")).toHaveText("0 väntar", { timeout: 30_000 });

  // En ny okänd bricka: namnrutan föreslår kvällens gäster när man söker.
  await desk.getByRole("button", { name: "Ny gäst (okänd bricka)" }).click();
  await desk.getByRole("button", { name: "Läs ut brickan" }).click();
  await expect(desk.getByTestId("party-headline")).toHaveText("✓ Välkommen!");
  await expect.poll(async () => {
    await nameBox.getByLabel("Sök namn").fill("");
    await nameBox.getByLabel("Sök namn").fill("påhitt");
    return nameBox.getByText("Festa P", { exact: true }).count();
  }, { timeout: 20_000 }).toBeGreaterThan(0);
  await reviewScreenshots(desk, "fest-bardisk-namn");
  await nameBox.getByLabel("Förnamn").fill("Gäst");
  await nameBox.getByLabel("Efternamn").fill("Tvåsson");
  await nameBox.getByRole("button", { name: "Spara" }).click();
  await expect(nameBox).toHaveCount(0);
  await expect(desk.getByTestId("queue-status")).toHaveText("0 väntar", { timeout: 30_000 });

  // Arbetsytan: övningens köp räknas inte (steg 44), men namnen och bardiskens incheckningar finns.
  await owner.bringToFront();
  await expect(owner.getByTestId("party-totals")).toContainText("0 köp · 0,00 kr · 2 incheckade · 0 utcheckade", { timeout: 20_000 });
  // Samma pinne läst ut på riktigt (med råramar): två köp och målstämpling.
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const festaPunches = [{ code: 31, punchedAt: minutesAgo(3) }, { code: 32, punchedAt: minutesAgo(2) }];
  await sendReadout(owner, raceId, { cardNumber: festaCard, cardType: "SIAC", frames: ["02ef0100"], finishPunchedAt: minutesAgo(1),
    punches: festaPunches });
  // Arbetsytan: köpen, summa per person, in- och utcheckade och export.
  await expect(owner.getByTestId("party-totals")).toContainText("2 köp · 100,00 kr", { timeout: 20_000 });
  await expect(owner.getByTestId("party-totals")).toContainText("2 incheckade · 1 utcheckade");
  const festa = owner.locator("tr[data-card]").filter({ hasText: "Festa Påhittsson" });
  await expect(festa).toContainText("100,00");
  await expect(festa).toContainText("(mål)");
  await expect(owner.getByTestId("party-purchases")).toContainText("Drink");
  const download = owner.waitForEvent("download");
  await owner.getByRole("button", { name: "Ladda ner summering (CSV)" }).click();
  const file = await (await download).path();
  const csv = await readFile(file, "utf8");
  expect(csv.startsWith("\uFEFFNamn;Visningsnamn;Klubb;Bricka;Antal köp;Summa kr;Incheckad;Utcheckad;Utcheckad via")).toBe(true);
  expect(csv).toMatch(/Festa Påhittsson;Festa P;Påhittade OK;\d+;2;100,00;[^;]+;[^;]+;Mål/);

  // Ångra ett köp med orsak: summan räknas om.
  await owner.getByRole("button", { name: /^Ångra Öl på bricka/ }).click();
  const voidDialog = owner.getByRole("dialog");
  await voidDialog.getByRole("textbox").fill("Fel enhet");
  await voidDialog.getByRole("button", { name: "Ångra" }).click();
  await expect(owner.getByTestId("party-totals")).toContainText("1 köp · 60,00 kr");
  await expect(owner.getByTestId("party-purchases")).toContainText("ångrat: Fel enhet");

  // Steg 44: "Ta bort utcheckning" (här via mål): samma målstämpling räknas inte igen, en senare gör det.
  await owner.getByRole("button", { name: `Ta bort utcheckning för bricka ${festaCard}` }).click();
  await owner.getByRole("dialog").getByRole("button", { name: "Ta bort utcheckning" }).click();
  await expect(owner.getByText("Utcheckningen är borttagen.")).toBeVisible();
  await expect(owner.getByTestId("party-totals")).toContainText("2 incheckade · 0 utcheckade");
  const festaRow = owner.locator("tr[data-card]").filter({ hasText: "Festa Påhittsson" });
  await expect(festaRow).not.toContainText("(mål)");
  await sendReadout(owner, raceId, { cardNumber: festaCard, cardType: "SIAC", frames: ["02ef0100"],
    finishPunchedAt: new Date(Date.now() + 2_000).toISOString(), punches: festaPunches });
  await expect(owner.getByTestId("party-totals")).toContainText("2 incheckade · 1 utcheckade", { timeout: 20_000 });
  await expect(festaRow).toContainText("(mål)");

  // Steg 42: självregistreringen på, så att "Registrera din pinne" finns i raden under rubriken.
  await owner.getByLabel("Tillåt självregistrering på tävlingsdagen").click();
  await expect(owner.getByText("Självregistreringen är på.")).toBeVisible();
  await expect(owner.getByRole("link", { name: "Skriv ut QR-skylt" })).toHaveAttribute("href", /^\/fest\/[2-9a-hjkmnp-z]{6}\/qr$/);

  // Den publika fest-sidan: publicerad, statistik i webbläsaren, namn bara via JavaScript och stängd för robotar.
  await publishRaceViaApi(owner, raceId);
  const publicPath = await owner.getByRole("link", { name: "Visa den publika sidan" }).getAttribute("href");
  expect(publicPath).toMatch(/^\/fest\/[2-9a-hjkmnp-z]{6}$/);
  const code = publicPath!.split("/").at(-1)!;
  await expect(owner.getByTestId("app-code")).toHaveText(`Kod för appen: ${code}`);
  const visitor = await (await browser.newContext()).newPage();
  const hub = await visitor.request.get(`/t/${code}`, { maxRedirects: 0 });
  expect(hub.status()).toBe(307);
  expect(hub.headers().location).toBe(publicPath);
  const html = await visitor.request.get(publicPath!);
  expect(html.headers()["x-robots-tag"]).toBe("noindex, nofollow, noarchive, nosnippet, noai, noimageai");
  const body = await html.text();
  expect(body).toContain('<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex"/>');
  expect(body).not.toContain("Festa");
  expect(body).not.toContain("Tvåsson");
  const api = await visitor.request.get(`/api/public/parties/${raceId}`);
  expect(api.headers()["x-robots-tag"]).toBe("noindex, nofollow, noarchive, nosnippet, noai, noimageai");
  expect(api.headers()["cache-control"]).toBe("private, no-store");
  const json = await api.text();
  expect(json).toContain("Festa P");
  expect(json).not.toContain("Påhittsson");
  expect(json.replace(/\/api\/public\/parties\/[^"]+/, "")).not.toMatch(/cardNumber|priceOre|totalOre|raceId|[0-9a-f]{8}-[0-9a-f]{4}/);
  const logo = await visitor.request.get(`/api/public/parties/${raceId}/logo?v=1`);
  expect(logo.headers()["content-type"]).toBe("image/png");
  expect(logo.headers()["x-content-type-options"]).toBe("nosniff");
  const robots = await (await visitor.request.get("/robots.txt")).text();
  // ADR-0186: hela API:t är stängt för robotar (också festens).
  expect(robots).toContain("Disallow: /api/\n");
  expect(robots).toContain("User-Agent: GPTBot");
  await visitor.goto(publicPath!);
  await expect(visitor.getByTestId("party-numbers")).toContainText("sålda");
  await expect(visitor.getByRole("heading", { name: "Vad säljer bäst" })).toBeVisible();
  await expect(visitor.getByTestId("party-public")).toContainText("Festa P");
  await expect(visitor.getByTestId("party-names-shown")).toHaveText("Dina köp visas med ditt visningsnamn på den här sidan.");
  await expect(visitor.getByTestId("party-public")).not.toContainText("Påhittsson");
  await expect(visitor.getByTestId("party-public")).not.toContainText(/\d\s?kr\b/);
  // Steg 41: "Centrum OK 20 år" har rubriker i Poppins Bold (självhostad) och centrumröd som bärande färg.
  await expect(visitor.getByTestId("party-public")).toHaveAttribute("data-look", "centrum");
  expect(await visitor.locator("h1").evaluate(element => getComputedStyle(element).fontFamily)).toContain("Poppins");
  expect(await visitor.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 16px "Poppins"'); })).toBe(true);
  await reviewScreenshots(visitor, "fest-publik");

  // Steg 42: kvällens sträcktider med visningsnamnet efter köpet (Ölen är ångrad, Drinken kvar), aldrig fullt namn eller belopp.
  const splits = visitor.getByTestId("party-splits");
  await expect(splits.getByRole("heading", { name: "Kvällens sträcktider" })).toBeVisible();
  const row = splits.locator("tbody tr").filter({ hasText: "Festa P" });
  await expect(row).toContainText("1 köp");
  await expect(row).toContainText(/\d\d:\d\d Drink/);
  await expect(row).toContainText(/Mål \d\d:\d\d/);
  await expect(row).toContainText(/\+\d+:\d\d/);
  await expect(row).not.toContainText("Öl");
  await expect(splits).not.toContainText("Påhittsson");
  await expect(splits).not.toContainText("Tvåsson");
  await expect(splits).not.toContainText(/\d\s?kr\b/);
  // Raden under rubriken: "Registrera din pinne" fälls ut, länken leder till sträcktiderna, så betalar du.
  const toggle = visitor.getByRole("button", { name: "Registrera din bricka" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(visitor.getByTestId("self-registration")).toBeHidden();
  await expect(visitor.getByRole("list", { name: "Så betalar du" })).toContainText("Checka in");
  await reviewScreenshots(visitor, "fest-publik-rad");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(visitor.getByTestId("self-registration").getByLabel("Bricknummer")).toBeVisible();
  await reviewScreenshots(visitor, "fest-publik-registrera");
  await toggle.click();
  await visitor.getByRole("link", { name: "Kvällens sträcktider" }).click();
  await expect(visitor).toHaveURL(/#stracktider$/);
  await expect(splits).toBeInViewport();
  await reviewScreenshots(visitor, "fest-stracktider");

  // QR-skylten: samma grind och skydd, QR-adressen till fest-sidan, inga namn.
  const sign = await visitor.request.get(`${publicPath!}/qr`);
  expect(sign.headers()["x-robots-tag"]).toBe("noindex, nofollow, noarchive, nosnippet, noai, noimageai");
  const signHtml = await sign.text();
  expect(signHtml).toContain('<meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex"/>');
  expect(signHtml).not.toMatch(/Festa|Tvåsson/);
  await visitor.goto(`${publicPath!}/qr`);
  const qr = visitor.getByTestId("party-qr");
  await expect(qr).toHaveAttribute("data-url", new RegExp(`^https?://[^/]+${publicPath!}$`));
  await expect(qr.getByRole("heading", { name: "Jubileumsbaren" })).toBeVisible();
  await expect(qr.getByRole("img", { name: /QR-kod till fest-sidan/ })).toBeVisible();
  await expect(qr).toContainText(publicPath!);
  await expect(qr).toContainText("Checka in");
  await expect(qr.getByTestId("app-code")).toHaveText(`Kod för appen: ${code}`);
  expect(await qr.locator("h1").evaluate(element => getComputedStyle(element).fontFamily)).toContain("Poppins");
  await reviewScreenshots(visitor, "fest-qr");

  // ADR-0186: en vanlig tävlings publika sida indexeras inte heller (ägarens beslut 2026-10-24), men saknar festens egna rader.
  await owner.goto("/organizer");
  await createRace(owner, `Vanlig ${suffix}`, today(), "Träning");
  await publishRace(owner);
  const hubText = await owner.getByText(/\/t\/[2-9a-hjkmnp-z]{6}/).first().textContent();
  const racePath = /\/t\/[2-9a-hjkmnp-z]{6}/.exec(hubText ?? "")![0];
  const race = await visitor.request.get(racePath);
  expect(race.status()).toBe(200);
  expect(race.headers()["x-robots-tag"]).toContain("noindex");
  expect(await race.text()).not.toContain("Jubileumsbaren");
});

