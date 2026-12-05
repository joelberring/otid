import { describe, expect, it } from "vitest";
import { addedEntriesCsv, CSV_BOM, formatZonedDateTime, lateWithdrawalsCsv, type AddedEntryCsvRow } from "../src";

const row = (change: Partial<AddedEntryCsvRow> = {}): AddedEntryCsvRow => ({ givenName: "Anna", familyName: "Ek",
  organisationName: "OK Ek", className: "H21", cardNumber: "7201", addedAt: "2026-12-09T17:05:00.000Z", source: "LATE_ENTRY",
  addedByName: "Sekretariatet", struck: false, didNotStart: false, paidOnSite: null, ...change });

describe("Tillagda i O-Tid som CSV (ADR-0170 tillägg 2026-12-01)", () => {
  it("rubrik och rad med tävlingens tidszon, semikolon, BOM och CRLF", () => {
    const csv = addedEntriesCsv([row({ paidOnSite: { at: "2026-12-09T17:06:00.000Z", byName: "Kassan" } })], "Europe/Stockholm");
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    expect(lines[0]).toBe("Förnamn;Efternamn;Klubb;Klass;Bricka;Tillagd;Hur;Av;Struken;Ej start;Betald på plats;Betald av");
    expect(lines[1]).toBe("Anna;Ek;OK Ek;H21;7201;2026-12-09 18:05;Efteranmälan;Sekretariatet;;;2026-12-09 18:06;Kassan");
    expect(lines[2]).toBe("");
  });

  it("egen anmälan står som «deltagaren själv», okänt konto blir tomt, struken och ej start som ja", () => {
    const csv = addedEntriesCsv([row({ source: "SELF", addedByName: null, organisationName: null, cardNumber: null }),
      row({ source: "MANUAL", addedByName: null, struck: true, didNotStart: true }),
      row({ source: "READOUT", addedByName: "Funk" })], "Europe/Stockholm");
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    expect(lines[1]).toBe("Anna;Ek;;H21;;2026-12-09 18:05;Egen anmälan;deltagaren själv;;;;");
    expect(lines[2]).toBe("Anna;Ek;OK Ek;H21;7201;2026-12-09 18:05;Manuellt;;ja;ja;;");
    expect(lines[3]).toContain(";Direktanmälan vid avläsningen;Funk;");
  });

  it("formelskydd och citering gäller namnen", () => {
    const csv = addedEntriesCsv([row({ givenName: "=SUM(A1)", familyName: "Ek; Björk" })], "Europe/Stockholm");
    expect(csv).toContain("'=SUM(A1);\"Ek; Björk\"");
  });

  it("datum och tid i tidszonen", () => {
    expect(formatZonedDateTime("2026-06-30T22:30:00.000Z", "Europe/Stockholm")).toBe("2026-07-01 00:30");
  });
});

describe("lateWithdrawalsCsv (ADR-0170 tillägg 2026-12-05)", () => {
  it("ger återbuden med tid i tävlingens tidszon, källa och betald på plats", () => {
    const csv = lateWithdrawalsCsv([{ givenName: "Eva", familyName: "Ström", organisationName: "OK Skogsfalken", className: "D21",
      cardNumber: "2101005", seenAt: "2026-12-04T17:30:00.000Z", source: "EVENTOR", paidOnSite: null },
    { givenName: "=Bo", familyName: "Ek", organisationName: null, className: "H21", cardNumber: null, seenAt: "2026-12-05T09:00:00.000Z",
      source: "MANUAL", paidOnSite: { at: "2026-12-09T17:00:00.000Z", byName: "Kassan" } }], "Europe/Stockholm");
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    expect(lines[0]).toBe("Förnamn;Efternamn;Klubb;Klass;Bricka;Avanmäld (sedd i O-Tid);Källa;Betald på plats;Betald av");
    expect(lines[1]).toBe("Eva;Ström;OK Skogsfalken;D21;2101005;2026-12-04 18:30;Eventor-uppdateringen;;");
    expect(lines[2]).toContain("Ek;;H21;;2026-12-05 10:00;Ej start för hand;2026-12-09 18:00;Kassan");
    expect(lines[2]!.startsWith("=")).toBe(false);
  });
});
