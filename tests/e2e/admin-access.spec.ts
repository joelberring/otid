import { expect, test } from "@playwright/test";
import { addCourseAndClass, addEntry, addPerson, createRace, openMyEvents, openStep, publishRace, registerAccount, unique } from "./helpers";

/**
 * Steg 1 (ADR-0168): två behörighetsnivåer.
 * Konto → tävling → bana/klass/deltagare → lägg till en administratör under
 * Inställningar (ADR-0172) → den tillagda kan arbeta → en utloggad besökare ser publikt men inte admin.
 */

test("konto, tävling, medadministratör och publik vy", async ({ browser, request }) => {
  // Första flödet mot en nystartad utvecklingsserver: varje sida och route kompileras vid första besöket.
  test.setTimeout(240_000);
  const suffix = unique();
  const owner = await registerAccount(browser, `anna.${suffix}@exempel.se`, "Anna Arrangör");

  const eventName = `Klubbträning ${suffix}`;
  const raceId = await createRace(owner, eventName);
  // Besökarna ska se tävlingen (ADR-0172 beslut 4).
  await publishRace(owner);
  await addCourseAndClass(owner, "Lång", "H21", "31 32 33");
  await addEntry(owner, { className: "H21", givenName: "Eva", familyName: "Löpare", club: "OK Test", card: "8001234" });

  // En annan person registrerar sig men ser ingenting förrän ägaren bjuder in.
  const helperEmail = `bertil.${suffix}@exempel.se`;
  const helper = await registerAccount(browser, helperEmail, "Bertil Hjälpare");
  // Steg F4: ett tomt konto får Kom igång i Mitt O-Tid.
  await expect(helper.getByTestId("hub-start")).toBeVisible();
  const helperForbidden = await helper.request.get(`/api/admin/races/${raceId}/administrator/participants`);
  expect(helperForbidden.status()).toBe(401);

  await addPerson(owner, helperEmail, "Administratör");

  await openMyEvents(helper);
  const todayRow = helper.getByTestId("hub-today").getByRole("link", { name: new RegExp(eventName) });
  await expect(todayRow).toContainText("Administratör");
  await todayRow.click();
  await helper.waitForURL(/manage$/);
  await openStep(helper, "Anmälda");
  await expect(helper.getByRole("button", { name: "Eva Löpare OK Test" })).toBeVisible();

  // Utloggad besökare: publika sidor fungerar, admin-API nekas.
  const publicResults = await request.get(`/results/${raceId}`);
  expect(publicResults.status()).toBe(200);
  const startList = await request.get(`/starts/${raceId}`);
  expect(startList.status()).toBe(200);
  const adminApi = await request.get(`/api/admin/races/${raceId}/administrator/participants`);
  expect(adminApi.status()).toBe(401);
});
