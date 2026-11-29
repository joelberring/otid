import { expect, test, type Page } from "@playwright/test";
import { addCourseAndClass, addEntry, addPerson, createRace, logIn, openStep, readExercise, registerAccount, sectionButton, today, unique,
  warmRoute, openMyEvents } from "./helpers";

/**
 * Steg 18 (ADR-0172 beslut 3): funktionärer. Ägaren lägger till ett befintligt konto som funktionär under
 * Personer → Personer med behörighet. Funktionären ser tävlingen i Mina tävlingar, får en arbetsyta med bara
 * Start och Avläsning, läser av med övningsstationen, direktanmäler en okänd bricka och ser kvar i skogen och
 * speakern, men når inte Banor eller resultatändring (inte i sidopanelen; servern svarar 403). Samma konto läser
 * av från en andra enhet samtidigt.
 */
const RUNNERS = [
  { givenName: "Anna", familyName: "Ek", className: "H21", card: "8101001" },
  { givenName: "Bo", familyName: "Lind", className: "H21", card: "8101002" },
  { givenName: "Cia", familyName: "Holm", className: "H21", card: "8101003" }
] as const;

async function openReadout(page: Page, raceId: string): Promise<void> {
  await page.goto(`/admin/${raceId}/readout`);
  await page.waitForURL(`**/readout/index.html#${raceId}`);
  await expect(page.getByTestId("package-status")).toContainText("v");
  await page.getByRole("button", { name: "Starta övningsstation" }).click();
  await expect(page.getByTestId("station-status")).toContainText("Övningsstation");
}

async function readRunner(page: Page, runner: typeof RUNNERS[number]): Promise<void> {
  await readExercise(page, `${runner.givenName} ${runner.familyName} · ${runner.className} · ${runner.card}`);
  await expect(page.getByTestId("verdict")).toContainText(`${runner.givenName} ${runner.familyName}`);
  // Funktionären skriver ut kvitton (steg 21).
  await expect(page.getByRole("button", { name: "Skriv ut kvitto" })).toBeVisible();
}

test("admin lägger till funktionär som läser av från två enheter men inte når banor", async ({ browser }) => {
  test.setTimeout(300_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `agare.${suffix}@exempel.se`, "Olle Ägare");
  const raceId = await createRace(owner, `Klubbtävling ${suffix}`, today(), "Tävling");
  await addCourseAndClass(owner, "Lång", "H21", "31 32 33");
  for (const runner of RUNNERS) await addEntry(owner, { ...runner, club: "OK Test" });

  // Funktionären har ett eget konto men ser ingenting förrän ägaren lägger till det.
  const staffEmail = `funk.${suffix}@exempel.se`;
  const staff = await registerAccount(browser, staffEmail, "Frida Funktionär");
  await expect(staff.getByTestId("hub-start")).toBeVisible();

  // ADR-0188 beslut 6: en adress utan konto får samma svar som en med konto; behörigheten väntar på inloggning.
  await openStep(owner, "Personer");
  const people = owner.getByRole("region", { name: "Personer med behörighet" });
  await people.getByRole("form", { name: "Lägg till person" }).getByLabel("E-postadress").fill(`ingen.${suffix}@exempel.se`);
  await people.getByRole("button", { name: "Lägg till" }).click();
  await expect(people.getByRole("status")).toContainText(
    `Behörigheten är sparad för ingen.${suffix}@exempel.se som funktionär. Den gäller när personen loggar in med adressen.`);
  await expect(people.getByTestId("person-invitation").filter({ hasText: `ingen.${suffix}@exempel.se` }))
    .toContainText("väntar på att personen loggar in med adressen");
  await addPerson(owner, staffEmail, "Funktionär");
  const staffRow = people.getByRole("listitem").filter({ hasText: staffEmail });
  await expect(staffRow).toContainText("Funktionär");
  await expect(people.getByRole("listitem").filter({ hasText: `agare.${suffix}@exempel.se` })).toContainText("Ägare");
  // Ägaren 2026-11-17: rollen byts i listan, utan att ta bort och lägga till igen.
  await staffRow.getByTestId("person-role").selectOption({ label: "Banläggning: läsa och kommentera" });
  await expect(people.getByRole("status")).toContainText("har nu rollen Banläggning: läsa och kommentera", { timeout: 30_000 });
  await people.getByRole("listitem").filter({ hasText: staffEmail }).getByTestId("person-role").selectOption({ label: "Funktionär" });
  await expect(people.getByRole("status")).toContainText("har nu rollen Funktionär", { timeout: 30_000 });

  // Träningar och tävlingar visar tävlingen (i dag) med rollen Funktionär; arbetsytan har bara Start och Avläsning.
  await openMyEvents(staff);
  const todayRow = staff.getByTestId("hub-today").getByRole("link", { name: new RegExp(`Klubbtävling ${suffix}`) });
  await expect(todayRow).toContainText("Funktionär");
  // Kopiera tävlingen (steg 21) är bara för ägare och administratörer.
  await expect(staff.getByRole("button", { name: /^Kopiera / })).toHaveCount(0);
  await todayRow.click();
  await staff.waitForURL(/manage$/);
  await expect(sectionButton(staff, "Avläsning")).toHaveAttribute("aria-current", "step");
  await expect(sectionButton(staff, "Start")).toBeVisible();
  for (const hidden of ["Banor", "Klasser", "Anmälda", "Resultat", "Personer", "Inställningar"] as const) {
    await expect(sectionButton(staff, hidden)).toHaveCount(0);
  }
  await expect(staff.locator("aside").getByText("Funktionär", { exact: true })).toBeVisible();
  await openStep(staff, "Start");
  await expect(staff.getByRole("table", { name: "H21" })).toContainText("Anna Ek");
  await expect(staff.getByRole("button", { name: "Publicera startlistan" })).toHaveCount(0);
  await expect(staff.getByText("Exportera", { exact: true })).toHaveCount(0);

  // Servern nekar allt annat: banor, deltagare, behörigheter och import (direkt adress).
  for (const path of ["courses", "participants", "people", "finalization-candidates"]) {
    const response = await staff.request.get(`/api/admin/races/${raceId}/administrator/${path}`);
    expect(response.status(), path).toBe(403);
  }
  await staff.goto(`/admin/${raceId}/imports`);
  await expect(staff.getByText("Behörighet saknas")).toBeVisible();

  // Avläsning med övningsstationen: Anna och en okänd bricka.
  await openReadout(staff, raceId);
  await readRunner(staff, RUNNERS[0]);
  await staff.getByRole("button", { name: "Läs av: okänd bricka" }).click();
  await expect(staff.getByTestId("verdict")).toContainText("OKÄND BRICKA");
  await expect(staff.getByTestId("queue-status")).toHaveText("0 väntar", { timeout: 30_000 });

  // Samma konto på en andra enhet: egen inloggning, läser av Bo samtidigt.
  const second = await (await browser.newContext()).newPage();
  await logIn(second, staffEmail);
  await expect(second.getByRole("button", { name: /^Konto: / })).toBeVisible();
  await openReadout(second, raceId);
  await readRunner(second, RUNNERS[1]);
  await expect(second.getByTestId("queue-status")).toHaveText("0 väntar", { timeout: 30_000 });
  await readRunner(staff, RUNNERS[0]);
  await expect(staff.getByTestId("queue-status")).toHaveText("0 väntar", { timeout: 30_000 });

  // Kontrollvyn: den okända brickan direktanmäls (funktionären kan inte koppla till en anmäld löpare).
  await warmRoute(staff, `/api/admin/races/${raceId}/administrator/unknown-readout-resolution`);
  await staff.goto(`/admin/${raceId}/manage`);
  await openStep(staff, "Avläsning");
  const control = staff.getByRole("region", { name: "Tävlingsdagens kontrollvy" });
  const unknownCards = control.getByRole("region", { name: /Okända brickor/ });
  // Steg F7 (C04): antalet står i definitionsrutan.
  await expect(control.getByTestId("unknown-count")).toHaveText("1");
  await expect(unknownCards.getByLabel("Koppla till")).toHaveCount(0);
  const classSelect = unknownCards.getByLabel("Klass för ny deltagare");
  await classSelect.selectOption(await classSelect.locator("option", { hasText: "H21" }).getAttribute("value"));
  await unknownCards.getByLabel("Förnamn").fill("Dan");
  await unknownCards.getByLabel("Efternamn").fill("Direkt");
  await unknownCards.getByRole("button", { name: "Granska koppling" }).click();
  await unknownCards.getByRole("button", { name: "Bekräfta koppling och bedömning" }).click();
  await expect(unknownCards).toContainText("Det finns inga olösta okända avläsningar");

  // Speakern: Anna och Bo i mål, Cia kvar i skogen. Sidan och återkomsten kompileras i förväg: en kall kompilering i dev
  // kan ta längre tid än klientens väntetid.
  for (const path of [`/admin/${raceId}/speaker`, `/api/admin/races/${raceId}/administrator/speaker-board`]) await warmRoute(staff, path);
  await warmRoute(staff, `/api/admin/races/${raceId}/administrator/manual-return`, "POST");
  const [speaker] = await Promise.all([staff.context().waitForEvent("page"), staff.getByRole("link", { name: /Öppna speaker/ }).click()]);
  await speaker.waitForURL(`**/admin/${raceId}/speaker`);
  await expect(speaker.getByRole("region", { name: "Senast i mål" })).toContainText("Bo Lind");
  await expect(speaker.getByRole("region", { name: "Kvar i skogen" })).toContainText("Cia Holm");

  // Kvar i skogen: Cia har inte läst av. Funktionären registrerar att hon kommit tillbaka.
  await control.getByRole("button", { name: "Uppdatera" }).click();
  await expect(staff.getByTestId("in-forest-count")).toHaveText("1");
  await expect(control.getByRole("region", { name: /Kvar i skogen/ })).toContainText("Cia Holm");
  await staff.getByText("Kvar i skogen – hela listan").click();
  await staff.getByRole("button", { name: "Välj Cia Holm" }).click();
  await staff.getByText("Vald deltagare för återkomst: Cia Holm").click();
  await staff.getByRole("button", { name: "Granska manuell återkomst" }).click();
  await staff.getByRole("button", { name: "Bekräfta manuell återkomst" }).click();
  await expect(staff.getByText("Manuell återkomst är registrerad.")).toBeVisible();

  // Ägaren tar bort funktionären: åtkomsten upphör direkt på båda enheterna.
  await owner.reload();
  await openStep(owner, "Personer");
  await expect(staffRow).toBeVisible();
  await staffRow.getByRole("button", { name: "Ta bort behörigheten för Frida Funktionär" }).click();
  await owner.getByRole("dialog").getByRole("button", { name: "Ta bort" }).click();
  await expect(people.getByText("Frida Funktionär har inte längre behörighet.")).toBeVisible({ timeout: 30_000 });
  await expect(staffRow).toHaveCount(0);
  for (const page of [staff, second]) {
    const response = await page.request.get(`/api/admin/races/${raceId}/administrator/forest-watch`);
    expect(response.status()).toBe(401);
  }
});
