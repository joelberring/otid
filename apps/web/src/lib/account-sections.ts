/**
 * Steg F4 (skisserna B13, B14): Mitt konto har ett avsnitt i taget, valt i adressen (`/konto?avsnitt=…`). Ankarna och beskeden
 * som ledde till delar av kontosidan förut leder till avsnittet de hör till nu: `?google=…` (Google-kopplingen) och `?radera=…`
 * (borttagningen med Google) skickas vidare av servern, ankarna (`#konto-lantmateriet` …) av sidan. Ankaret står kvar i adressen.
 */
export type AccountSectionId = "uppgifter" | "inloggning" | "klubbar" | "kopplingar" | "lagring" | "ta-bort";

const OLD_ANCHORS: Readonly<Record<string, AccountSectionId>> = { "#konto-uppgifter": "uppgifter", "#konto-losenord": "inloggning",
  "#konto-google": "inloggning", "#konto-utloggning": "inloggning", "#konto-klubbar": "klubbar", "#konto-ai": "kopplingar",
  "#konto-lantmateriet": "kopplingar", "#konto-lagring": "lagring", "#konto-ta-bort": "ta-bort" };

/** Avsnittet en gammal adress (ankare eller besked) hör till, eller undefined när adressen redan har ett avsnitt eller inget av dem. */
export function accountSectionFor(hash: string, search: URLSearchParams): AccountSectionId | undefined {
  if (search.has("avsnitt")) return undefined;
  if (search.has("google")) return "inloggning";
  if (search.has("radera")) return "ta-bort";
  return OLD_ANCHORS[hash];
}
