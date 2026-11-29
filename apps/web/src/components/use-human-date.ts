"use client";

import { humanDate } from "../lib/human-date";
import { todayIn } from "../lib/public-race-format";
import { useLanguage } from "./language-provider";

/** Steg F8 (docs/form.md «Text»): datum som man säger dem, «sön 29 nov» (år bara när det inte är i år), på sidans språk. */
export function useHumanDate(): (date: string) => string {
  const language = useLanguage() === "en" ? "en" : "sv";
  const today = todayIn("Europe/Stockholm");
  return date => humanDate(date, language, today);
}
