import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { DEMO_TEMPLATE_RUNNERS } from "../../packages/application/src/demo-template-race";
import { demoMapFile } from "./startbilder-karta";
import { addCourseAndClass, addEntry, chooseOrganiser, mapSettled, openCreateRace, openStep, registerAccount, today, unique, warmCourseSetting,
  warmRoute } from "./helpers";

/**
 * Förstasidans tre delar (steg F9): skärmbilderna ur banläggningen, kartredigeraren och avläsningen tas här mot en lokal instans
 * med påhittade data och sparas beskurna till 3:2 (960 × 640, WebP under 150 kB) i `apps/web/public/startsida/` (svenska) och
 * `apps/web/public/startsida/en/` (engelska). Körs bara med `pnpm startbilder` (OTID_STARTBILDER=1), aldrig i CI. Allt är påhittat:
 * kartan «Tallbacken» är räknad (`startbilder-karta.ts`) och löparna är demotävlingens (`DEMO_TEMPLATE_RUNNERS`). Första start är
 * 50 minuter före serverns klocka.
 */
test.skip(!process.env.OTID_STARTBILDER, "Bara med pnpm startbilder");
test.describe.configure({ mode: "serial" });

const root = fileURLToPath(new URL("../../", import.meta.url));
const RAW = process.env.OTID_STARTBILDER_RAW ?? join(tmpdir(), "otid-startbilder");
const VIEWPORT = { width: 1440, height: 900 } as const;
const LANGUAGES = ["sv", "en"] as const;
type Language = (typeof LANGUAGES)[number];
const LOCALE: Record<Language, string> = { sv: "sv-SE", en: "en-GB" };
type XY = readonly [number, number];
/** Tallbackens bana Lång: start, åtta kontroller och mål (kartans mm). */
const COURSE = { name: "Lång", start: [-74, 22] as XY, controls: [[-52, 46], [-30, 12], [34, 12], [62, 44], [90, -20], [42, -50], [-8, -42], [-44, -26]] as XY[],
  codes: ["31", "32", "33", "34", "35", "36", "37", "38"], finish: [-70, 10] as XY };
/** Utsnitten (3:2) ur skärmbilderna i 1440 × 900: kartan med banan och verktygen, kartan med symbolerna, beskedet med stationen. */
const CROPS: Record<"banor" | "kartor" | "tid", { x: number; y: number; width: number }> = {
  banor: { x: 10, y: 52, width: 1050 }, kartor: { x: 390, y: 44, width: 1050 }, tid: { x: 196, y: 62, width: 1050 }
};
const OUT = { width: 960, height: 640 } as const;

type State = { storage: string; projectId: string; raceId: string };
const STATE = join(RAW, "lage.json");
const state = (): State => JSON.parse(readFileSync(STATE, "utf8")) as State;
const csrfOf = async (page: Page) => (await page.context().cookies()).find(row => /otid[-_]organizer[-_]csrf$/.test(row.name))?.value ?? "";

async function open(browser: Browser, baseURL: string, language: Language) {
  const context = await browser.newContext({ storageState: state().storage, viewport: VIEWPORT, locale: LOCALE[language], timezoneId: "Europe/Stockholm",
    ignoreHTTPSErrors: true });
  await context.addCookies([{ name: "otid-lang", value: language, url: baseURL }]);
  // Beständig lagring som en installerad webbläsare med tillåtelse (avläsningens varning om Spara-läget syns inte).
  await context.addInitScript(() => {
    if (!navigator.storage) return;
    Object.defineProperty(navigator.storage, "persist", { value: () => Promise.resolve(true) });
    Object.defineProperty(navigator.storage, "persisted", { value: () => Promise.resolve(true) });
  });
  return { context, page: await context.newPage() };
}
async function shot(page: Page, language: Language, name: string): Promise<void> {
  if (await page.locator("nextjs-portal").count()) await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(RAW, language, `${name}.png`) });
}
const screenOf = async (page: Page, [x, y]: XY) => {
  const map = page.getByTestId("course-setting-map");
  const box = (await map.boundingBox())!;
  const [centerX, centerY] = (await map.getAttribute("data-center"))!.split(",").map(Number) as [number, number];
  const scale = Number(await map.getAttribute("data-px-per-mm"));
  return { x: box.x + box.width / 2 + (x - centerX) * scale, y: box.y + box.height / 2 - (y - centerY) * scale };
};
const clickMap = async (page: Page, at: XY) => { const point = await screenOf(page, at); await page.mouse.click(point.x, point.y); };

test("data: konto, kartprojekt och tävling", async ({ browser, baseURL }) => {
  test.setTimeout(1_200_000);
  for (const language of LANGUAGES) mkdirSync(join(RAW, language), { recursive: true });
  const owner = await registerAccount(browser, `startbilder.${unique()}@exempel.se`, "Bea Banläggare");
  await owner.setViewportSize(VIEWPORT);
  const map = demoMapFile();
  await warmRoute(owner, "/api/organizer/map-projects/upload", "POST");
  const created = await owner.request.post("/api/organizer/map-projects/upload", { headers: { origin: baseURL!, "x-otid-csrf": await csrfOf(owner),
    "content-type": "application/octet-stream", "x-otid-request-id": crypto.randomUUID(), "x-otid-name": "Tallbacken",
    "x-otid-file-name": "Tallbacken.omap" }, data: Buffer.from(map) });
  expect(created.status(), await created.text()).toBe(201);
  const projectId = (await created.json() as { projectId: string }).projectId;

  // Tävlingen i dag med tre klasser, demotävlingens löpare och en lottad startlista som började för 50 minuter sedan.
  const serverNow = Date.parse((await owner.request.get("/organizer")).headers()["date"] ?? "") || Date.now();
  const firstStart = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(Math.floor((serverNow - 50 * 60_000) / 300_000) * 300_000));
  await openCreateRace(owner);
  await owner.getByLabel("Tävlingens namn").fill("Höstnatten");
  await owner.getByLabel("Datum").fill(today(new Date(serverNow)));
  await owner.getByRole("radio", { name: "Tävling", exact: true }).check();
  await chooseOrganiser(owner);
  await owner.getByTestId("create-race-submit").click();
  await owner.waitForURL(/\/admin\/[0-9a-f-]+\/manage$/);
  const raceId = owner.url().split("/").at(-2)!;
  await addCourseAndClass(owner, COURSE.name, "H21", COURSE.codes.join(" "));
  await addCourseAndClass(owner, "Mellan", "D21", "31 32 33 36 37 38");
  await addCourseAndClass(owner, "Kort", "Öppen", "31 37 38");
  const classOf: Record<string, string> = { H21: "H21", D21: "D21", H45: "D21", D45: "Öppen" };
  for (const [index, runner] of DEMO_TEMPLATE_RUNNERS.entries()) {
    await addEntry(owner, { className: classOf[runner.className]!, givenName: runner.givenName, familyName: runner.familyName, club: runner.club,
      card: String(8_101_001 + index) });
  }
  await openStep(owner, "Start");
  const draw = owner.getByRole("region", { name: "Lottning" });
  await draw.getByLabel("Första start (klockslag)").fill(firstStart);
  for (const className of ["H21", "D21", "Öppen"]) await draw.getByLabel(`Startsätt ${className}`).selectOption({ label: "Minutstart" });
  await draw.getByRole("button", { name: "Visa lottning" }).click();
  await owner.getByRole("region", { name: "Så blir startlistan" }).getByRole("button", { name: "Spara lottningen" }).click();
  await expect(owner.getByText("Lottningen är sparad.", { exact: false })).toBeVisible();

  // Kartan till tävlingen och banan Lång för hand i banläggningen.
  await warmCourseSetting(owner, raceId);
  await owner.goto(`/admin/${raceId}/course-setting`);
  const mapFile = join(RAW, "karta.omap");
  writeFileSync(mapFile, map);
  await owner.getByLabel("Kartfil (.ocd, .omap eller .xmap, högst 75 MB)").setInputFiles(mapFile);
  await owner.getByRole("button", { name: "Ladda upp kartfil (OCAD eller Mapper)" }).click();
  await expect(owner.getByRole("heading", { name: "Ingen banläggning än" })).toBeVisible({ timeout: 60_000 });
  await owner.getByRole("button", { name: "Börja med en tom banläggning" }).click();
  await owner.getByLabel("Namn på ny bana").fill(COURSE.name);
  await owner.getByRole("button", { name: "Ny bana" }).click();
  await expect(owner.getByTestId("course-setting-map")).toHaveAttribute("data-drawn", "true", { timeout: 60_000 });
  await owner.getByRole("button", { name: "Visa hela kartan" }).click().catch(() => undefined);
  await mapSettled(owner.getByTestId("course-setting-map"));
  await owner.getByRole("button", { name: "Ny start" }).click();
  await clickMap(owner, COURSE.start);
  await owner.getByRole("button", { name: "Ny kontroll" }).click();
  for (const control of COURSE.controls) await clickMap(owner, control);
  await owner.getByRole("button", { name: "Nytt mål" }).click();
  await clickMap(owner, COURSE.finish);
  await expect(owner.getByTestId("course-setting-course").filter({ hasText: COURSE.name })).toContainText(`${COURSE.controls.length} kontroller`);
  await expect(owner.getByTestId("course-setting-status")).toHaveText("Sparat", { timeout: 20_000 });

  const storage = join(RAW, "konto.json");
  await owner.context().storageState({ path: storage });
  writeFileSync(STATE, JSON.stringify({ storage, projectId, raceId } satisfies State, null, 2));
});

test("1 banor: banan i banläggningen", async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  for (const language of LANGUAGES) {
    const { context, page } = await open(browser, baseURL!, language);
    await page.goto(`/admin/${state().raceId}/course-setting`);
    await page.getByTestId("course-setting-course").filter({ hasText: COURSE.name }).first().click();
    await mapSettled(page.getByTestId("course-setting-map"));
    await shot(page, language, "banor");
    await context.close();
  }
});

test("2 kartor: kartredigeraren", async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  for (const language of LANGUAGES) {
    const { context, page } = await open(browser, baseURL!, language);
    await page.goto(`/organizer/map-projects/${state().projectId}/map`);
    await expect(page.getByTestId("course-setting-map")).toHaveAttribute("data-drawn", "true", { timeout: 120_000 });
    await mapSettled(page.getByTestId("course-setting-map"));
    await shot(page, language, "kartor");
    await context.close();
  }
});

/** Löparna som läses av på övningsstationen (demonamn), den sista med en missad kontroll. */
const READOUTS: Record<Language, readonly (readonly [string, boolean?])[]> = {
  sv: [["Kalle Kompass"], ["Stina Stigfinnare"], ["Olle Punkthöjd"], ["Tuva Höjdkvist", true], ["Lo Kärrström"]],
  en: [["Björn Granlid"], ["Saga Sankmark"], ["Åke Åsrygg"], ["Maja Sänka", true], ["Ture Stenmur"]]
};

test("3 tid: avläsningens övningsstation", async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  for (const language of LANGUAGES) {
    const { context, page } = await open(browser, baseURL!, language);
    await page.goto(`/admin/${state().raceId}/readout`);
    await page.waitForURL(`**/readout/index.html#${state().raceId}`);
    await expect(page.getByTestId("package-status")).toContainText("v", { timeout: 60_000 });
    await page.getByRole("button", { name: /^(Starta övningsstation|Start practice station)$/ }).click();
    await expect(page.getByTestId("station-status")).toContainText(/Övningsstation|Practice station/);
    const select = page.getByRole("combobox", { name: /^(Deltagare|Participant)$/ });
    for (const [runner, missing] of READOUTS[language]) {
      const label = (await select.locator("option").filter({ hasText: runner }).first().textContent())!;
      await select.selectOption({ label });
      await page.getByRole("button", { name: missing ? /^(Läs av: missad kontroll|Read out: missed control)$/
        : /^(Läs av: rätt stämplat|Read out: punched correctly)$/ }).click();
      await expect(page.getByTestId("verdict")).toContainText(new RegExp(`${label.split(" · ").at(-1)}(?!\\d)`), { timeout: 30_000 });
      await expect(page.getByTestId("verdict-sync")).toHaveText(/^(Sparad|Saved)\.$/, { timeout: 30_000 });
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, language, "tid");
    await context.close();
  }
});

test("beskär och spara bilderna", async () => {
  test.setTimeout(240_000);
  for (const language of LANGUAGES) {
    const out = join(root, "apps/web/public/startsida", language === "sv" ? "" : language);
    mkdirSync(out, { recursive: true });
    for (const [name, crop] of Object.entries(CROPS)) {
      const image = await loadImage(readFileSync(join(RAW, language, `${name}.png`)));
      const canvas = createCanvas(OUT.width, OUT.height);
      const context = canvas.getContext("2d");
      context.imageSmoothingQuality = "high";
      context.drawImage(image, crop.x, crop.y, crop.width, crop.width * 2 / 3, 0, 0, OUT.width, OUT.height);
      let quality = 84;
      let bytes = await canvas.encode("webp", quality);
      while (bytes.byteLength > 140_000 && quality > 40) { quality -= 8; bytes = await canvas.encode("webp", quality); }
      expect(bytes.byteLength, `${language}/${name}`).toBeLessThan(150_000);
      writeFileSync(join(out, `${name}.webp`), bytes);
    }
  }
});
