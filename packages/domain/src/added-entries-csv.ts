import { toCsv } from "./csv";

/**
 * ADR-0170 tillägg 2026-12-01: "Tillagda i O-Tid" som CSV (underlag för fakturering av dem som inte finns i Eventor). Samma
 * regler som O-Tids andra CSV-filer (`toCsv`: BOM, semikolon, CRLF, formelskydd). Tider i tävlingens tidszon, ÅÅÅÅ-MM-DD TT:MM.
 * Inga andra personuppgifter än de administratören ser i listan.
 */
export type AddedEntryCsvSource = "LATE_ENTRY" | "READOUT" | "UNKNOWN_CARD" | "SELF" | "MANUAL";

export interface AddedEntryCsvRow {
  readonly givenName: string;
  readonly familyName: string;
  readonly organisationName: string | null;
  readonly className: string;
  readonly cardNumber: string | null;
  readonly addedAt: string;
  readonly source: AddedEntryCsvSource;
  readonly addedByName: string | null;
  readonly struck: boolean;
  readonly didNotStart: boolean;
  readonly paidOnSite: { readonly at: string; readonly byName: string | null } | null;
}

export const ADDED_ENTRY_SOURCE_LABELS: Readonly<Record<AddedEntryCsvSource, string>> = {
  LATE_ENTRY: "Efteranmälan", READOUT: "Direktanmälan vid avläsningen", UNKNOWN_CARD: "Okänd bricka, ny deltagare",
  SELF: "Egen anmälan", MANUAL: "Manuellt"
};

/** Datum och klockslag (ÅÅÅÅ-MM-DD TT:MM) i tidszonen. */
export function formatZonedDateTime(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
    minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/** "Av": kontots namn, "deltagaren själv" vid egen anmälan, annars tomt (okänt). */
export function addedEntryBy(row: Pick<AddedEntryCsvRow, "source" | "addedByName">): string {
  return row.source === "SELF" ? "deltagaren själv" : row.addedByName ?? "";
}

export function addedEntriesCsv(rows: readonly AddedEntryCsvRow[], timeZone: string): string {
  return toCsv(["Förnamn", "Efternamn", "Klubb", "Klass", "Bricka", "Tillagd", "Hur", "Av", "Struken", "Ej start",
    "Betald på plats", "Betald av"],
  rows.map(row => [row.givenName, row.familyName, row.organisationName ?? "", row.className, row.cardNumber ?? "",
    formatZonedDateTime(row.addedAt, timeZone), ADDED_ENTRY_SOURCE_LABELS[row.source], addedEntryBy(row),
    row.struck ? "ja" : "", row.didNotStart ? "ja" : "",
    row.paidOnSite ? formatZonedDateTime(row.paidOnSite.at, timeZone) : "", row.paidOnSite?.byName ?? ""]));
}

/** ADR-0170 tillägg 2026-12-05: "Återbud (ska betala)" – avanmälda efter anmälningsstoppet, för faktureringen i Eventor. */
export interface LateWithdrawalCsvRow {
  readonly givenName: string;
  readonly familyName: string;
  readonly organisationName: string | null;
  readonly className: string;
  readonly cardNumber: string | null;
  readonly seenAt: string;
  readonly source: "EVENTOR" | "MANUAL";
  readonly paidOnSite: { readonly at: string; readonly byName: string | null } | null;
}

export const LATE_WITHDRAWAL_SOURCE_LABELS: Readonly<Record<LateWithdrawalCsvRow["source"], string>> = {
  EVENTOR: "Eventor-uppdateringen", MANUAL: "Ej start för hand"
};

export function lateWithdrawalsCsv(rows: readonly LateWithdrawalCsvRow[], timeZone: string): string {
  return toCsv(["Förnamn", "Efternamn", "Klubb", "Klass", "Bricka", "Avanmäld (sedd i O-Tid)", "Källa", "Betald på plats", "Betald av"],
    rows.map(row => [row.givenName, row.familyName, row.organisationName ?? "", row.className, row.cardNumber ?? "",
      formatZonedDateTime(row.seenAt, timeZone), LATE_WITHDRAWAL_SOURCE_LABELS[row.source],
      row.paidOnSite ? formatZonedDateTime(row.paidOnSite.at, timeZone) : "", row.paidOnSite?.byName ?? ""]));
}
