import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createRace, daysFromToday, registerAccount, reviewScreenshots, unique, warmCourseSetting, warmRoute } from "./helpers";

/**
 * ADR-0231: tryckarens länk (tryckläget, steg 1 och 2b). Arrangören skapar PDF:er för tryck och skickar dem med «Skicka till tryck»:
 * länken och koden visas en gång. Tryckaren öppnar länken utan konto, skriver fel och sedan rätt kod, ändrar en färg i
 * tabellen (Sparat), sparar sina färger som en profil, ändrar banans linjebredd, stigens streck, stenens diameter och papperet,
 * skapar en PDF med de ändrade färgerna och en med bara framsidorna. Arrangören ser ändringen och
 * tryckarens PDF i panelen. PDF-stegen kräver utskriftsarbetaren (som utskrift-bl). Skärmbilder med E2E_SCREENSHOT_DIR.
 */
const fixture = (path: string) => fileURLToPath(new URL(`../../fixtures/${path}`, import.meta.url));

function pdfStreams(bytes: Buffer): string {
  const text = bytes.toString("latin1");
  const out: string[] = [];
  const pattern = /\/FlateDecode[^]*?stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    try { out.push(inflateSync(bytes.subarray(start, end)).toString("latin1")); } catch { /* typsnitt och bilder */ }
  }
  return out.join("\n");
}

async function csrf(page: Page): Promise<string> {
  return (await page.context().cookies()).find(row => /otid[-_]organizer[-_]csrf$/.test(row.name))?.value ?? "";
}

/** Kartfilen och banorna, och två klara PDF:er för tryck (via kön): först en dubbelsidig med baksidor, sedan en enkelsidig (den nyaste). */
async function setUp(owner: Page, raceId: string): Promise<void> {
  await warmCourseSetting(owner, raceId);
  await warmRoute(owner, `/admin/${raceId}/course-setting/print`);
  await warmRoute(owner, `/api/admin/races/${raceId}/administrator/course-setting/print-link`);
  await owner.goto(`/admin/${raceId}/course-setting`);
  await owner.getByLabel("Kartfil (.ocd, .omap eller .xmap, högst 75 MB)").setInputFiles(fixture("maps/kartfil.omap"));
  await owner.getByRole("button", { name: "Ladda upp kartfil (OCAD eller Mapper)" }).click();
  await expect(owner.getByRole("heading", { name: "Ingen banläggning än" })).toBeVisible({ timeout: 60_000 });
  await owner.getByLabel("Purple Pen-fil (.ppen)").setInputFiles(fixture("course-setting/kartfil.ppen"));
  await owner.getByRole("button", { name: "Läs in .ppen" }).click();
  await expect(owner.getByText(/Inläst: 2 banor och 9 kontroller\./)).toBeVisible({ timeout: 30_000 });
  const admin = `/api/admin/races/${raceId}/administrator/course-setting`;
  const document = ((await (await owner.request.get(admin)).json()) as { setting: { document: { courses: { id: string }[] } } }).setting.document;
  const headers = { origin: new URL(owner.url()).origin, "x-otid-csrf": await csrf(owner), "content-type": "application/json" };
  for (const duplex of [true, false]) {
    const created = await owner.request.post(`${admin}/print-jobs`, { headers, data: { formatVersion: 1, requestId: crypto.randomUUID(), kind: "PRESS",
      profileId: "as-file", layout: { kind: "PAGES", header: true }, perRunner: false, duplex,
      // Dubbelsidig: banan två gånger, så att det andra arket hamnar på baksidan (ett ark ger bara en tom baksida, och då inget sidval).
      items: (duplex ? [0, 0] : [0]).map(() => ({ course: document.courses[0]!.id })), warningsConfirmed: true } });
    expect(created.ok(), await created.text()).toBe(true);
    await expect.poll(async () => ((await (await owner.request.get(`${admin}/print-jobs`)).json()) as { jobs: { status: string }[] }).jobs[0]?.status,
      { timeout: 180_000, intervals: [2_000] }).toBe("DONE");
  }
}

/** Tryckarens webbläsare: ny kontext utan session. */
async function printer(browser: Browser, width: number, language?: "en"): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, ignoreHTTPSErrors: true });
  if (language) await context.addCookies([{ name: "otid-lang", value: language, url: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3100" }]);
  return context.newPage();
}

test("arrangören skickar till tryck och tryckaren ändrar en färg och skapar en PDF", async ({ browser }) => {
  test.setTimeout(600_000);
  const owner = await registerAccount(browser, `tryck-${unique()}@example.com`, "Ada Arrangör");
  const raceId = await createRace(owner, "Stockholm by Night", daysFromToday(9));
  await setUp(owner, raceId);

  // Arrangören: «Skicka till tryck» med den klara PDF:en.
  await owner.goto(`/admin/${raceId}/course-setting/print`);
  const panel = owner.getByTestId("print-link-panel");
  await panel.getByTestId("print-link-open").click();
  await expect(panel.getByTestId("print-link-job")).toHaveCount(2);
  await expect(panel.getByTestId("print-link-job").first()).toBeChecked();
  await panel.getByTestId("print-link-job").nth(1).check();
  await panel.getByTestId("print-link-recipient").fill("BL Idrottsservice");
  await expect(panel.getByLabel("Gäller till och med")).toHaveValue(daysFromToday(8));
  await panel.getByTestId("print-link-create").click();
  const url = await panel.getByTestId("print-link-url").inputValue();
  const code = await panel.getByTestId("print-link-code").inputValue();
  expect(url).toMatch(/\/tryck#[A-Za-z0-9_-]{43}$/);
  expect(code).toMatch(/^\d{6}$/);
  await expect(panel.getByRole("link", { name: "Öppna e-post" })).toHaveAttribute("href", /^mailto:\?subject=/);
  await panel.scrollIntoViewIfNeeded();
  await reviewScreenshots(owner, "arrangor-skapad", [1440, 1100, 390]);

  // Tryckaren: fel kod, sedan rätt.
  const page = await printer(browser, 1440);
  await page.goto(url);
  await page.getByTestId("print-link-code-input").fill(code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Öppna" }).click();
  await expect(page.getByText("Fel kod. Försök igen.")).toBeVisible();
  await reviewScreenshots(page, "tryckare-kod", [1440, 390]);
  await page.getByTestId("print-link-code-input").fill(code);
  await page.getByRole("button", { name: "Öppna" }).click();
  await expect(page.getByRole("heading", { name: /Stockholm by Night/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Du kan ändra färgerna, papperet, kartsymbolernas mått och banans linjebredd. Kartfilen, banornas placering och layouten ändras inte.",
    { exact: false })).toBeVisible();
  const rows = page.getByTestId("print-link-color-row");
  await expect(rows).toHaveCount(5);
  await expect(page.getByTestId("print-link-course-row")).toContainText("Banan (violett)");
  // Ändra Grön (nr 4): C 12,3 M 45,6 Y 78,9 K 1,2.
  for (const [channel, value] of [["c", "12,3"], ["m", "45,6"], ["y", "78,9"], ["k", "1,2"]] as const) {
    await page.getByTestId(`print-link-4-${channel}`).fill(value);
  }
  await expect(page.locator('[data-testid="print-link-color-row"][data-ocad="4"]')).toContainText("ändrad");
  await expect(page.getByTestId("print-link-save")).toHaveText("Sparat", { timeout: 10_000 });
  // Pil upp ändrar med 1.
  await page.getByTestId("print-link-5-k").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByTestId("print-link-5-k")).toHaveValue("1");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('[data-testid="print-link-color-row"][data-ocad="5"]')).not.toContainText("ändrad");
  await expect(page.getByTestId("print-link-preview").getByRole("img")).toBeVisible({ timeout: 60_000 });

  // Fliken «2 Symboler»: sankmarkens raster 0,08/0,33 (fel i klartext när avståndet är för litet).
  await page.getByRole("tab", { name: "2 Symboler" }).click();
  await expect(page.getByText("Måtten är i millimeter på kartan, som i OCAD:s symbolredigerare.", { exact: false })).toBeVisible();
  await page.getByTestId("print-link-symbol").filter({ hasText: "Sankmark" }).first().click();
  const editor = page.getByTestId("print-link-symbol-editor");
  await expect(editor).toContainText("i kartan: 0,1");
  await editor.getByTestId("print-link-symbol-hatchSpacing").fill("0,05");
  await expect(editor.getByRole("alert")).toContainText("Avståndet måste vara större än linjebredden");
  await editor.getByTestId("print-link-symbol-hatchWidth").fill("0,08");
  await editor.getByTestId("print-link-symbol-hatchSpacing").fill("0,33");
  await expect(editor.getByRole("alert")).toHaveCount(0);
  await expect(page.getByTestId("print-link-symbol").filter({ hasText: "Sankmark" }).first()).toContainText("ändrad");
  await expect(page.getByTestId("print-link-save")).toHaveText("Sparat", { timeout: 10_000 });
  await expect(page.getByTestId("print-link-preview").getByRole("img")).toBeVisible({ timeout: 60_000 });
  await reviewScreenshots(page, "tryckare-symboler", [1440, 1100, 390]);

  // Spara som profil, återställ symbolen och öppna profilen igen.
  await page.getByTestId("print-link-profile-save-as").click();
  await page.getByTestId("print-link-profile-name").getByLabel("Namn").fill("BL skog vinter");
  await page.getByTestId("print-link-profile-name").getByRole("button", { name: "Spara" }).click();
  await expect(page.getByText("Sparat som BL skog vinter.")).toBeVisible();
  await editor.getByRole("button", { name: "Återställ symbolen" }).click();
  await expect(editor.getByTestId("print-link-symbol-hatchWidth")).toHaveValue("0,1");
  await expect(page.getByTestId("print-link-save")).toHaveText("Sparat", { timeout: 10_000 });
  await page.getByTestId("print-link-profile-open").click();
  await page.getByTestId("print-link-profile-dialog").getByRole("button", { name: /BL skog vinter/ }).click();
  await expect(page.getByText("Profilen BL skog vinter är öppnad.")).toBeVisible();
  await expect(editor.getByTestId("print-link-symbol-hatchWidth")).toHaveValue("0,08");
  await expect(editor.getByTestId("print-link-symbol-hatchSpacing")).toHaveValue("0,33");
  // Steg 2b: banans linjebredd (mm på papperet), streckad linje (stigen), punktsymbolens element, en yta som inte kan ändras.
  const course = page.getByTestId("print-link-course");
  const lineMm = Number((await course.getByTestId("print-link-course-line").inputValue()).replace(",", "."));
  expect(lineMm).toBeGreaterThan(0.2);
  await course.getByTestId("print-link-course-line").fill(String(Math.round(lineMm * 1.2 * 1000) / 1000).replace(".", ","));
  await expect(course).toContainText(/1(19,9|20|20,1) % av banläggningens/);
  await course.getByTestId("print-link-course-line").fill("9");
  await expect(course.getByRole("alert")).toBeVisible();
  await course.getByTestId("print-link-course-line").fill(String(Math.round(lineMm * 1.2 * 1000) / 1000).replace(".", ","));
  await expect(course.getByRole("alert")).toHaveCount(0);
  await reviewScreenshots(page, "tryckare-banan", [1440, 1100, 390]);
  await page.getByTestId("print-link-symbol").filter({ hasText: "Stig" }).first().click();
  await expect(editor.locator('[data-group="line"] legend')).toHaveText("Huvudlinje");
  await editor.getByTestId("print-link-symbol-dashLength").fill("3");
  await editor.getByTestId("print-link-symbol-dashGap").fill("0,5");
  await expect(editor).toContainText("Strecklängd");
  await reviewScreenshots(page, "tryckare-streckad", [1440, 1100, 390]);
  await page.getByTestId("print-link-symbol").filter({ hasText: "Sten" }).first().click();
  await expect(editor.getByTestId("print-link-element").first()).toContainText("Element 1: punkt");
  await editor.getByTestId("print-link-symbol-element-1-diameter").fill("0,5");
  await expect(page.getByTestId("print-link-symbol").filter({ hasText: "Sten" }).first()).toContainText("ändrad");
  await reviewScreenshots(page, "tryckare-punktsymbol", [1440, 1100, 390]);
  await page.getByTestId("print-link-symbol").filter({ hasText: "Sjö" }).first().click();
  await expect(editor.getByTestId("print-link-symbol-why")).toHaveText("Ren färgyta – ändra färgen under 1 Färger.");
  await reviewScreenshots(page, "tryckare-kan-inte-andras", [1440, 1100, 390]);
  await expect(page.getByTestId("print-link-save")).toHaveText("Sparat", { timeout: 10_000 });

  // Papperet: gult −4 procentenheter på alla färger; fältens värden står kvar.
  await page.getByRole("tab", { name: "1 Färger" }).click();
  await expect(page.locator('[data-testid="print-link-color-row"][data-ocad="4"]')).toContainText("ändrad");
  await page.getByTestId("print-link-paper-y").fill("-4");
  await expect(page.getByTestId("print-link-paper")).toContainText("Efter-rutorna i tabellen visar färgerna med papperet.");
  await expect(page.getByTestId("print-link-4-y")).toHaveValue("78,9");
  await expect(page.getByTestId("print-link-save")).toHaveText("Sparat", { timeout: 10_000 });
  await page.getByTestId("print-link-paper").scrollIntoViewIfNeeded();
  await reviewScreenshots(page, "tryckare-papper", [1440, 1100, 390]);

  // Skapa PDF och ladda ner den.
  await page.getByTestId("print-link-create-pdf").first().click();
  const job = page.getByTestId("print-link-job").first();
  await expect(job).toHaveAttribute("data-status", /QUEUED|RUNNING|DONE/);
  await reviewScreenshots(page, "tryckare-farger", [1440, 1100, 390]);
  await expect(job).toHaveAttribute("data-status", "DONE", { timeout: 180_000 });
  const download = page.waitForEvent("download");
  await job.getByTestId("print-link-download").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^tryck-\d{8}-\d{4}\.pdf$/);
  // Grön med papperet (Y 78,9 − 4) och banans linjer 1,2 gånger bredare.
  const content = pdfStreams(readFileSync(await file.path()));
  expect(content).toMatch(/0\.123 0\.456 0\.749 0\.012 k/);

  // Bara framsidorna av den dubbelsidiga utskriften: valet syns bara där, filnamnet säger det.
  await expect(page.getByTestId("print-link-sides")).toHaveCount(1);
  await page.getByTestId("print-link-sides").selectOption("FRONT");
  await page.getByTestId("print-link-pdfs").scrollIntoViewIfNeeded();
  await reviewScreenshots(page, "tryckare-sidval", [1440, 1100, 390]);
  await page.getByTestId("print-link-create-pdf").nth(1).click();
  const fronts = page.getByTestId("print-link-job").first();
  await expect(fronts).toContainText("(framsidor)");
  await expect(fronts).toHaveAttribute("data-status", "DONE", { timeout: 180_000 });
  const frontDownload = page.waitForEvent("download");
  await fronts.getByTestId("print-link-download").click();
  expect((await frontDownload).suggestedFilename()).toMatch(/^tryck-\d{8}-\d{4}-framsidor\.pdf$/);
  await page.setViewportSize({ width: 1440, height: 900 });
  await reviewScreenshots(page, "tryckare-pdf", [1440, 1100, 390]);

  // Engelska.
  const english = await printer(browser, 1440, "en");
  await english.goto(url);
  await english.getByTestId("print-link-code-input").fill(code);
  await english.getByRole("button", { name: "Open" }).click();
  await expect(english.getByText("You can change the colours, the paper, the map symbols", { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(english.getByTestId("print-link-preview").getByRole("img")).toBeVisible({ timeout: 60_000 });
  await reviewScreenshots(english, "tryckare-en", [1440, 1100, 390]);
  await english.getByTestId("print-link-paper").scrollIntoViewIfNeeded();
  await reviewScreenshots(english, "tryckare-papper-en", [1440, 1100, 390]);
  await english.getByTestId("print-link-sides").scrollIntoViewIfNeeded();
  await reviewScreenshots(english, "tryckare-sidval-en", [1440, 1100, 390]);
  await english.getByRole("tab", { name: "2 Symbols" }).click();
  await expect(english.getByTestId("print-link-symbol-editor")).toBeVisible();
  await expect(english.getByTestId("print-link-course")).toContainText("Line width");
  await reviewScreenshots(english, "tryckare-banan-en", [1440, 1100, 390]);
  for (const [name, shot] of [["Stig", "tryckare-streckad-en"], ["Sten", "tryckare-punktsymbol-en"], ["Sjö", "tryckare-kan-inte-andras-en"]] as const) {
    await english.getByTestId("print-link-symbol").filter({ hasText: name }).first().click();
    await reviewScreenshots(english, shot, [1440, 1100, 390]);
  }
  await expect(english.getByTestId("print-link-symbol-why")).toHaveText("Plain colour area – change the colour under 1 Colours.");

  // Arrangören ser ändringen, tryckarens PDF och den sparade profilen.
  await owner.reload();
  await expect(panel.getByTestId("print-link-status")).toContainText("Tryckaren har ändrat 1 färg.");
  await expect(panel.getByTestId("print-link-status")).toContainText("Hen har också ändrat måtten för 3 symboler, papperet och banans linjebredd.");
  await expect(panel.getByTestId("print-link-admin-job")).toHaveCount(2);
  await expect(panel.getByTestId("print-link-admin-job").first()).toHaveAttribute("data-status", "DONE");
  await expect(panel.getByTestId("print-link-saved-row")).toContainText("BL skog vinter");
  await panel.scrollIntoViewIfNeeded();
  await reviewScreenshots(owner, "arrangor-lage", [1440, 1100, 390]);

  // «Stäng av länken»: tryckaren får beskedet.
  owner.once("dialog", dialog => void dialog.accept());
  await panel.getByRole("button", { name: "Stäng av länken" }).click();
  await expect(panel.getByText("Länken är avstängd.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Länken gäller inte längre – be arrangören om en ny.")).toBeVisible({ timeout: 30_000 });
});
