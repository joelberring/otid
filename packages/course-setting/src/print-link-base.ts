/**
 * ADR-0231, tillägg 2026-11-30 («levande bas»): tryckarens länk följer tävlingen. Basen (FÖRE) är arrangörens profil som den
 * är i tävlingen nu; tryckarens ändringar sparas som ändringar (`PrinterChanges`) och läggs ovanpå den. Går basen inte att räkna
 * fram (banläggningen borta, profilen borttagen) gäller ögonblicksbilden från när länken skapades.
 */
import { validatePrintProfile, type PrintProfile } from "./print-profile";
import { applyPrinterChanges, NO_PRINTER_CHANGES, printerChangesAllowed, printerChangesOf, type PrinterChanges } from "./print-profile-printer";

/** Det som länken har sparat: ändringarna (nytt), tryckarens hela profil (gammalt) och ögonblicksbilden av basen. */
export interface StoredPrinterLink {
  readonly changes?: unknown;
  readonly profile?: unknown;
  readonly baseProfile: unknown;
}

/**
 * Tryckarens ändringar: kolumnen `changes` om den finns, annars härledda ur den gamla hela profilen mot ögonblicksbilden
 * (länkar som skickades innan ändringarna sparades som ändringar).
 */
export function storedPrinterChanges(link: StoredPrinterLink): PrinterChanges {
  if (typeof link.changes === "object" && link.changes !== null && Array.isArray((link.changes as { colors?: unknown }).colors)) {
    const stored = link.changes as PrinterChanges;
    return { ...stored, course: stored.course ?? null, symbols: stored.symbols ?? [] };
  }
  if (!link.profile) return NO_PRINTER_CHANGES;
  try {
    return printerChangesOf(link.baseProfile as PrintProfile, link.profile as PrintProfile) ?? NO_PRINTER_CHANGES;
  } catch { return NO_PRINTER_CHANGES; }
}

/** Den levande basen: `current()` (tävlingens profil nu), annars ögonblicksbilden om den inte går att räkna fram. */
export function livePrintBase(current: () => PrintProfile | undefined, snapshot: unknown): { base: PrintProfile; live: boolean } {
  try {
    const found = current();
    if (found) return { base: validatePrintProfile(found), live: true };
  } catch { /* faller tillbaka på ögonblicksbilden */ }
  return { base: snapshot as PrintProfile, live: false };
}

export const hasPrinterChanges = (changes: PrinterChanges) => changes.course !== null || changes.colors.length > 0
  || (changes.symbols?.length ?? 0) > 0 || !!changes.paper || changes.courseLineScale != null || changes.numberOutlineMm != null
  || (changes.courseSides?.length ?? 0) > 0;

/** Tryckarens profil på basen; undefined om ändringarna inte går att lägga på den (prövas som när de sparas). */
export function printerProfileOn(base: PrintProfile, changes: PrinterChanges): PrintProfile | undefined {
  const next = applyPrinterChanges(base, changes);
  if (!printerChangesAllowed(base, next)) return undefined;
  try { return validatePrintProfile(next); } catch { return undefined; }
}
