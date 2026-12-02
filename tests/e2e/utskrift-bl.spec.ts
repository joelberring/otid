import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createRace, registerAccount, reviewScreenshots, today, unique, warmCourseSetting, warmRoute } from "./helpers";

/**
 * BL-profilerna (ADR-0183 beslut 7, ADR-0215 tillägg 2026-11-30): «Fyll i från: BL skog» fyller i färgtabellen direkt (säkra
 * färger får BL:s värde, övriga filens), arrangören väljer BL-rad för den tvetydiga gröna i kolumnen BL-rad, och PDF:en för tryck
 * får BL:s violett 35/95/0/0 i CMYK. En ändring för hand syns i statusraden, som också säger att PDF:en gjordes med äldre färger.
 */
const fixture = (path: string) => fileURLToPath(new URL(`../../fixtures/${path}`, import.meta.url));

/** PDF:ens innehållsströmmar uppackade (sidor och kartans utsnitt). */
function pdfStreams(bytes: Buffer): string {
  const text = bytes.toString("latin1");
  const out: string[] = [];
  const pattern = /\/FlateDecode[^]*?stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    try { out.push(inflateSync(bytes.subarray(start, end)).toString("latin1")); } catch { /* typsnitt och bilder som inte är text */ }
  }
  return out.join("\n");
}

/** PDF:en ur jobblistan, nedladdad som arrangören gör (länken "Ladda ned"). */
async function downloadPdf(owner: Page, job: Locator): Promise<Buffer> {
  const download = owner.waitForEvent("download");
  await job.getByTestId("print-job-download").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^banor-tryck-.*\.pdf$/);
  return readFileSync((await file.path()));
}

const asciiName = (path: string) => (path.split("/").pop() ?? "karta").normalize("NFD").replace(/[^\x20-\x7e]/g, "");

async function uploadFiles(owner: Page, raceId: string, mapPath: string, ppenPath: string): Promise<void> {
  await owner.goto(`/admin/${raceId}/course-setting`);
  await owner.waitForLoadState("networkidle");
  // Hinner filen väljas före hydreringen (utvecklingsservern) ser sidan ingen fil: välj den igen.
  const notChosen = owner.getByText("Välj en kartfil först.");
  for (let attempt = 0; attempt < 5; attempt += 1) {
    // Som buffert med ASCII-namn: en sökväg med "ö" (Högdalen) lämnade fältet tomt.
    await owner.getByLabel("Kartfil (.ocd, .omap eller .xmap, högst 75 MB)").setInputFiles({ name: asciiName(mapPath),
      mimeType: "application/octet-stream", buffer: readFileSync(mapPath) });
    await owner.getByRole("button", { name: "Ladda upp kartfil (OCAD eller Mapper)" }).click();
    // Antingen syntes ingen fil, eller så läses, ritas eller sparas kartan (eller är redan klar).
    await expect(notChosen.or(owner.getByText(/^(Läser kartfilen|Ritar kartan|Sparar kartan) …$/))
      .or(owner.getByRole("heading", { name: "Ingen banläggning än" })).first()).toBeVisible({ timeout: 30_000 });
    if (!(await notChosen.isVisible())) break;
  }
  await expect(owner.getByRole("heading", { name: "Ingen banläggning än" })).toBeVisible({ timeout: 120_000 });
  await owner.getByLabel("Purple Pen-fil (.ppen)").setInputFiles({ name: asciiName(ppenPath), mimeType: "application/xml", buffer: readFileSync(ppenPath) });
  await owner.getByRole("button", { name: "Läs in .ppen" }).click();
  await expect(owner.getByTestId("course-setting-course").first()).toBeVisible({ timeout: 60_000 });
}

/** En del av sidan i 1280 och 390 px till `E2E_SCREENSHOT_DIR` (för granskning av godkännandet). */
async function partShots(page: Page, part: Locator, name: string): Promise<void> {
  const directory = process.env.E2E_SCREENSHOT_DIR;
  if (!directory) return;
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await part.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await part.screenshot({ path: `${directory}/${name}-${width}.png` });
    // Inget får gå utanför skärmen i telefonbredd.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${name} i ${width} px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function fillBlForest(owner: Page, raceId: string): Promise<Locator> {
  await owner.goto(`/admin/${raceId}/course-setting/print`);
  await expect(owner.getByTestId("print-sheet").first()).toHaveAttribute("data-map", "ready", { timeout: 120_000 });
  const colors = owner.getByTestId("print-profile");
  await expect(colors.getByTestId("print-profile-status")).toHaveText("Färger: Kartans egna färger");
  await colors.getByTestId("print-colors-fill").selectOption("BL_FOREST");
  await expect(colors.getByTestId("print-profile-status")).toHaveText("Färger: BL skog", { timeout: 30_000 });
  return colors;
}

// Raden efter kartfärgens namn i radrubriken (BL-radens väljare har alla BL-namn i varje rad).
const rowOf = (table: Locator, name: string) => table.getByTestId("print-link-color-row")
  .filter({ has: table.page().getByRole("rowheader", { name: new RegExp(`^${name}(\\s|$)`) }) });

test("utskrift-bl: Fyll i från BL skog, BL-rad för grönt och PDF:en får BL:s violett", async ({ browser }) => {
  test.setTimeout(300_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `bl.${suffix}@exempel.se`, "Bodil BL");
  const raceId = await createRace(owner, `BL ${suffix}`, today(), "Tävling");
  await warmCourseSetting(owner, raceId);
  await warmRoute(owner, `/admin/${raceId}/course-setting/print`);
  await uploadFiles(owner, raceId, fixture("maps/kartfil.omap"), fixture("course-setting/kartfil.ppen"));
  const colors = await fillBlForest(owner, raceId);
  const table = colors.getByTestId("print-profile-colors");
  // Kartfilens fem använda färger: svart, brunt och gult säkra (BL:s värde), blått och grönt behåller filens värde.
  await expect(table.getByTestId("print-link-color-row")).toHaveCount(5);
  const brown = rowOf(table, "Brun");
  const swatches = await brown.evaluate(row => [...row.querySelectorAll<HTMLElement>("[role=img]")].map(item => getComputedStyle(item).backgroundColor));
  expect(swatches[0]).not.toBe(swatches[1]);
  const green = rowOf(table, "Grön");
  const greenRow = green.locator("select[data-testid^=\"print-colors-bl-\"]");
  await expect(greenRow).toHaveValue("");
  await expect(greenRow.locator("option:checked")).toHaveText("ingen – filens värde");
  const pdf = owner.getByTestId("print-pdf");
  await expect(pdf.getByTestId("print-pdf-process")).toContainText("CMYK");
  await reviewScreenshots(owner, "utskrift-bl-ifylld");

  // Den tvetydiga gröna: välj BL-rad i kolumnen.
  await greenRow.selectOption("green-100");
  await expect(greenRow).toHaveValue("green-100", { timeout: 30_000 });
  await expect(colors.getByTestId("print-profile-status")).toHaveText("Färger: BL skog");
  await expect(pdf.getByTestId("print-pdf-unconfirmed")).toContainText("Alla kartans färger har en BL-rad");
  // Valet är sparat i tävlingens kopia av profilen, inte i kartfilen.
  const admin = `/api/admin/races/${raceId}/administrator`;
  const state = await (await owner.request.get(`${admin}/course-setting`)).json() as { setting: { document: { event: {
    printProfileId: string; printProfiles: { id: string; basedOn: string; colorDecisions: { name: string; row: string | null }[] }[] } } } };
  const event = state.setting.document.event;
  expect(event.printProfileId).toBe("bl-forest-2026-11-02-godkand");
  expect(event.printProfiles[0]).toMatchObject({ basedOn: "bl-forest-2026-11-02" });
  expect(event.printProfiles[0]!.colorDecisions).toEqual(expect.arrayContaining([{ ocadId: 4, name: "Grön", cmyk: { c: 76, m: 0, y: 91, k: 0 }, row: "green-100" }]));

  // PDF:en har BL:s violett och brun i CMYK, inga dekorfärger.
  const confirm = pdf.getByTestId("print-pdf-confirm");
  if (await confirm.count() > 0) await confirm.check();
  await pdf.getByTestId("print-pdf-press").click();
  const job = pdf.getByTestId("print-job").first();
  await expect(job).toHaveAttribute("data-status", "DONE", { timeout: 180_000 });
  await expect(job).toContainText("CMYK utan dekorfärger");
  const bytes = await downloadPdf(owner, job);
  expect(bytes.toString("latin1")).not.toMatch(/\/Separation/);
  const content = pdfStreams(bytes);
  expect(content).toContain("0.35 0.95 0 0 K");
  expect(content).toContain("0 0.75 1 0.33 K");
  expect(content).not.toContain("0.2 1 0 0 K");

  // En ändring för hand: raden blir ändrad, statusraden räknar den och säger att PDF:en gjordes med äldre färger.
  const brownK = brown.getByLabel("Brun, K");
  await brownK.fill("30");
  await expect(brown).toHaveAttribute("data-changed", "true");
  await expect(colors.getByTestId("print-profile-status")).toHaveText("Färger: BL skog · 1 ändrade för hand", { timeout: 30_000 });
  await expect(colors.getByTestId("print-colors-stale")).toHaveText("1 PDF gjordes med äldre färger – skapa den igen.", { timeout: 30_000 });
  // Tillbaka till BL:s värde: raden tas bort.
  await brownK.fill("33");
  await expect(colors.getByTestId("print-profile-status")).toHaveText("Färger: BL skog", { timeout: 30_000 });
  await reviewScreenshots(owner, "utskrift-bl-klar");
});

/**
 * Med ägarens Högdalen (`OTID_E2E_SBN_DIR`, aldrig i repot): färgerna fylls i från BL skog
 * och skärmbilderna och PDF:en sparas i `E2E_SCREENSHOT_DIR` för granskning.
 */
const sbnDir = process.env.OTID_E2E_SBN_DIR;
test("utskrift-bl med ägarens Högdalen (OTID_E2E_SBN_DIR)", async ({ browser }) => {
  test.skip(!sbnDir || !process.env.E2E_SCREENSHOT_DIR, "bara med ägarens filer");
  test.setTimeout(600_000);
  const { readdirSync } = await import("node:fs");
  const mapFile = readdirSync(sbnDir!).find(name => name.endsWith(".ocd"))!;
  const suffix = unique();
  const owner = await registerAccount(browser, `blh.${suffix}@exempel.se`, "Hanna Högdalen");
  const raceId = await createRace(owner, `Högdalen BL ${suffix}`, today(), "Tävling");
  await warmCourseSetting(owner, raceId);
  await warmRoute(owner, `/admin/${raceId}/course-setting/print`);
  await uploadFiles(owner, raceId, `${sbnDir}/${mapFile}`, `${sbnDir}/SBN26_2.ppen`);
  const colors = await fillBlForest(owner, raceId);
  await colors.getByTestId("print-colors-compare").locator("summary").click();
  await expect(colors.getByTestId("bl-compare")).toHaveAttribute("data-ready", "yes", { timeout: 120_000 });
  await owner.waitForTimeout(3000);
  await reviewScreenshots(owner, "hogdalen-bl-ifylld");
  await partShots(owner, colors.getByTestId("print-colors-compare"), "hogdalen-bl-jamforelse");
  await partShots(owner, colors.getByTestId("print-profile-colors"), "hogdalen-bl-tabell");
  const pdf = owner.getByTestId("print-pdf");
  const confirm = pdf.getByTestId("print-pdf-confirm");
  if (await confirm.count() > 0) await confirm.check();
  await pdf.getByTestId("print-pdf-press").click();
  const job = pdf.getByTestId("print-job").first();
  await expect(job).toHaveAttribute("data-status", "DONE", { timeout: 400_000 });
  const bytes = await downloadPdf(owner, job);
  writeFileSync(`${process.env.E2E_SCREENSHOT_DIR}/hogdalen-bl.pdf`, bytes);
  expect(pdfStreams(bytes)).toContain("0.35 0.95 0 0 K");
});
