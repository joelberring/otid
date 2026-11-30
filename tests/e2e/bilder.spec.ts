import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { createRace, mapSettled, openMoreTab, openStep, registerAccount, unique, warmRoute } from "./helpers";

/**
 * Steg F5 (ADR-0230 tillägg 2026-11-29, docs/form.md «Bilder»): en egen bild på kartprojektet, klubben och arrangemanget.
 * Välj bild, beskär (dra och zooma), spara, se bilden i sidhuvudet, rutnätet, Senaste kartorna och klubblistan, byt och ta bort.
 * Kartprojektet utan egen bild får en automatisk bild ur kartan (ADR-0230 tillägg 2026-11-30; utskriftsarbetaren måste köra).
 * Kartprojektets bild också som ett utsnitt ur kartredigeraren. Arrangemangets bild märkt «visar tävlingskartan» syns inte för
 * utloggade före tävlingen. Bilden och kartan är påhittade.
 */
const MAP = readFileSync(fileURLToPath(new URL("../../fixtures/maps/kartfil.omap", import.meta.url)));

/** En liten PNG (bred, så att beskärningen till 4:3 gör något): färgade fält, utan bildbibliotek. */
function png(width: number, height: number): Buffer {
  const crc = (bytes: Buffer) => {
    let value = ~0;
    for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1)); }
    return ~value >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = y * (width * 3 + 1) + 1 + x * 3;
    rows[at] = x < width / 3 ? 255 : 120; rows[at + 1] = 200 * y / height; rows[at + 2] = x > width * 2 / 3 ? 230 : 60;
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0))]);
}

async function csrfOf(page: Page): Promise<string> {
  return (await page.context().cookies()).find(row => /otid[-_]organizer[-_]csrf$/.test(row.name))?.value ?? "";
}

/** Välj en bild, dra den lite och zooma, och spara. */
async function choosePicture(page: Page, editor: string, name: string, extra?: () => Promise<void>, width = 640) {
  const box = page.getByTestId(editor);
  await box.getByTestId("picture-file").setInputFiles({ name, mimeType: "image/png", buffer: png(width, 300) });
  const crop = box.getByTestId("picture-crop");
  await expect(crop.getByRole("heading", { name: "Beskär bilden" })).toBeVisible();
  const canvas = crop.getByRole("img", { name: "Förhandsvisning av utsnittet" });
  await canvas.press("+");
  await canvas.press("ArrowLeft");
  await expect(crop.getByLabel("Zoom")).toHaveValue("1.25");
  const area = (await canvas.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width / 2 + 40, area.y + area.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  await extra?.();
  await crop.getByRole("button", { name: "Spara bild" }).click();
  await expect(box.getByRole("status").filter({ hasText: "Bilden är sparad." })).toBeVisible();
  await expect(box.getByTestId("picture-current")).toBeVisible();
}

/** Bilden har laddats och har formatet 4:3. */
async function loaded4by3(page: Page, testId: string) {
  const image = page.getByTestId(testId).first();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  const size = await image.evaluate((element: HTMLImageElement) => [element.naturalWidth, element.naturalHeight]);
  expect(Math.abs(size[0]! * 3 - size[1]! * 4)).toBeLessThanOrEqual(4);
}

test("kartprojektets och klubbens bild: välja, beskära, visa, byta, ta bort och kartutsnitt", async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `bilder.${suffix}@exempel.se`, "Bild Ägare");
  const created = await owner.request.post("/api/organizer/map-projects/upload", { headers: { origin: baseURL!, "x-otid-csrf": await csrfOf(owner),
    "content-type": "application/octet-stream", "x-otid-request-id": crypto.randomUUID(), "x-otid-name": encodeURIComponent(`Bildkartan ${suffix}`),
    "x-otid-file-name": "bildkartan.omap" }, data: MAP });
  expect(created.status(), await created.text()).toBeLessThan(300);
  const projectId = (await created.json() as { projectId: string }).projectId;
  const projectPage = `/organizer/map-projects/${projectId}`;

  // Utan bild: ingen ruta i sidhuvudet, «Ingen bild än» i rutnätet.
  await warmRoute(owner, projectPage);
  await owner.goto(`${projectPage}?avsnitt=bild`);
  await expect(owner.getByRole("heading", { name: "Kartprojektets bild" })).toBeVisible();
  await expect(owner.getByTestId("picture-none")).toHaveText("Ingen bild än");
  await expect(owner.getByTestId("map-project-picture")).toHaveCount(0);

  await choosePicture(owner, "picture-editor-map-project", "foto.png");
  await expect(owner.getByTestId("map-project-picture")).toBeVisible();
  await loaded4by3(owner, "map-project-picture");
  const src = await owner.getByTestId("map-project-picture").getAttribute("src");
  expect(src).toMatch(new RegExp(`^/api/public/pictures/map-project/${projectId}\\?v=[0-9a-f]{16}$`));

  // Översynen 2026-11-29 (B14): bilden syns där projektet syns – för ägaren privat (aldrig i en delad cache), med samma skydd som
  // nyhetsbilderna; för den utan konto inte alls, så länge projektet inte är publicerat i Kartbanken.
  const response = await owner.request.get(`${baseURL}${src}`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/^image\/(webp|jpeg)$/);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  const anonymous = await browser.newContext({ ignoreHTTPSErrors: true });
  expect((await anonymous.request.get(`${baseURL}${src}`)).status()).toBe(404);

  // Rutnätet på Kartor och Senaste kartorna på Hem visar bilden; i telefonen raden med bildrutan.
  await owner.goto("/organizer/map-projects");
  const tile = owner.getByTestId("map-projects-grid").getByTestId("map-project-tile").filter({ hasText: `Bildkartan ${suffix}` });
  await expect(tile.getByTestId("map-picture")).toBeVisible();
  await owner.setViewportSize({ width: 390, height: 844 });
  await expect(owner.getByTestId("map-projects").locator("img")).toHaveCount(1);
  await owner.setViewportSize({ width: 1440, height: 900 });
  await owner.goto("/organizer");
  await expect(owner.getByTestId("hub-maps").getByTestId("map-picture")).toBeVisible();

  // Byt, och tillbaka till den automatiska bilden.
  await owner.goto(`${projectPage}?avsnitt=bild`);
  const editor = owner.getByTestId("picture-editor-map-project");
  await expect(editor.getByRole("button", { name: "Byt bild" })).toBeVisible();
  await choosePicture(owner, "picture-editor-map-project", "annat.png", undefined, 900);
  await expect.poll(() => owner.getByTestId("map-project-picture").getAttribute("src")).not.toBe(src);
  const changedSrc = await owner.getByTestId("map-project-picture").getAttribute("src");
  const own = await (await owner.request.get(`${baseURL}${changedSrc}`)).body();
  owner.once("dialog", dialog => void dialog.accept());
  await editor.getByRole("button", { name: "Använd automatisk bild" }).click();
  await expect(editor.getByRole("status").filter({ hasText: "Den egna bilden är borttagen." })).toBeVisible();
  // Adressen ger nu den automatiska bilden (om den redan är ritad) eller ingen, aldrig den borttagna egna.
  const after = await owner.request.get(`${baseURL}${changedSrc}`);
  if (after.status() === 200) expect((await after.body()).equals(own)).toBe(false);
  else expect(after.status()).toBe(404);

  // ADR-0230 tillägg 2026-11-30: kartlistan lägger ett bildjobb och utskriftsarbetaren ritar en bild ur kartan (den har objekt).
  // Den syns i rutnätet efter en stund, i kartprojektets huvud och i avsnittet Bild som automatisk; för den utan konto inte alls.
  const tiles = owner.getByTestId("map-projects-grid").getByTestId("map-project-tile").filter({ hasText: `Bildkartan ${suffix}` });
  await expect.poll(async () => {
    await owner.goto("/organizer/map-projects");
    await expect(tiles).toHaveCount(1);
    return tiles.getByTestId("map-picture").count();
  }, { timeout: 120_000, intervals: [2_000, 4_000] }).toBe(1);
  const automatic = await tiles.getByTestId("map-picture").getAttribute("src");
  expect(automatic).toMatch(new RegExp(`^/api/public/pictures/map-project/${projectId}\\?v=[0-9a-f]{16}$`));
  await loaded4by3(owner, "map-picture");
  const drawn = await owner.request.get(`${baseURL}${automatic}`);
  expect(drawn.status()).toBe(200);
  expect(drawn.headers()["content-type"]).toBe("image/webp");
  expect(drawn.headers()["cache-control"]).toBe("private, no-store");
  expect((await anonymous.request.get(`${baseURL}${automatic}`)).status()).toBe(404);
  await owner.goto(`${projectPage}?avsnitt=bild`);
  await expect(owner.getByTestId("map-project-picture")).toHaveAttribute("src", automatic!);
  await expect(editor.getByTestId("picture-automatic")).toContainText("Automatisk bild ur kartan.");
  await expect(editor.getByRole("button", { name: "Välj egen bild" })).toBeVisible();
  await expect(editor.getByRole("button", { name: "Använd automatisk bild" })).toHaveCount(0);

  // Ett utsnitt av kartan: kartredigeraren med raden ovanpå, beskär och spara, tillbaka till avsnittet Bild.
  await editor.getByRole("link", { name: "Använd ett utsnitt av kartan" }).click();
  await owner.waitForURL(/\/map\?bild=utsnitt$/, { timeout: 60_000 });
  await mapSettled(owner.getByTestId("course-setting-map"));
  const bar = owner.getByTestId("map-excerpt-bar");
  await bar.getByRole("button", { name: "Ta utsnittet" }).click();
  await bar.getByRole("button", { name: "Spara bild" }).click();
  await owner.waitForURL(/\?avsnitt=bild$/, { timeout: 60_000 });
  await loaded4by3(owner, "map-project-picture");

  // Klubbens bild under Mer › Klubben; sedan i klubbens huvud och i klubblistan.
  const club = await owner.request.post("/api/organizer/clubs", { headers: { origin: baseURL!, "x-otid-csrf": await csrfOf(owner) },
    data: { formatVersion: 1, requestId: crypto.randomUUID(), name: `OK Bild ${suffix}` } });
  const clubId = (await club.json() as { club: { clubId: string } }).club.clubId;
  await warmRoute(owner, `/organizer/clubs/${clubId}`);
  await owner.goto(`/organizer/clubs/${clubId}`);
  await expect(owner.getByTestId("club-picture")).toHaveCount(0);
  await openMoreTab(owner, "Klubben");
  await expect(owner.getByRole("heading", { name: "Klubbens bild" })).toBeVisible();
  await choosePicture(owner, "picture-editor-club", "logga.png");
  await loaded4by3(owner, "club-picture");
  await owner.goto("/organizer/clubs");
  await expect(owner.getByTestId("clubs-list").locator("img")).toHaveCount(1);
  await anonymous.close();
});

test("arrangemangets bild över tävlingskartan syns inte för utloggade före tävlingen", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `bildtavling.${suffix}@exempel.se`, "Bild Arrangör");
  const later = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  await createRace(owner, `Bildtävlingen ${suffix}`, later);
  await openStep(owner, "Publicera");
  await expect(owner.getByRole("heading", { name: "Bild på tävlingssidan" })).toBeVisible();
  await choosePicture(owner, "picture-editor-event", "karta.png", async () => {
    const check = owner.getByTestId("picture-full-map");
    await expect(owner.getByText("Då syns den bara för arrangörerna")).toBeVisible();
    await check.check();
  });
  const editor = owner.getByTestId("picture-editor-event");
  await expect(editor.getByText("Bilden visar tävlingskartan och syns för andra än arrangörerna först när tävlingen är över.")).toBeVisible();
  const src = await editor.getByTestId("picture-current").getAttribute("src");
  expect(src).toMatch(/^\/api\/public\/pictures\/event\/[0-9a-f-]+\?v=[0-9a-f]{16}k$/);
  await loaded4by3(owner, "picture-current");
  // Arrangören ser den (privat); utloggad får 404.
  const own = await owner.request.get(src!);
  expect(own.status()).toBe(200);
  expect(own.headers()["cache-control"]).toBe("private, no-store");
  const anonymous = await browser.newContext({ ignoreHTTPSErrors: true });
  expect((await anonymous.request.get(`${baseURL}${src}`)).status()).toBe(404);
  await anonymous.close();
  // Mitt O-Tid: Fortsätt där du var visar arrangemangets bild.
  await owner.goto("/organizer");
  await expect(owner.getByTestId("hub-continue-picture")).toBeVisible();
});
