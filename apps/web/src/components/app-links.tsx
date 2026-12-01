"use client";

import { useEffect } from "react";
import { appLinksEn } from "../i18n/app-links-en";
import { appLinksSv } from "../i18n/app-links-sv";
import { installAppLinks } from "../lib/app-links";
import type { Language } from "../lib/language";

/**
 * ADR-0227 tillägg 2026-12-01: i appen öppnas länkar och `window.open` till samma server i appen själv, inte i telefonens
 * webbläsare (`lib/app-links.ts`). Ritas en gång i rotlayouten; gör ingenting i en vanlig webbläsare.
 */
export function AppLinks({ language }: { language: Language }) {
  useEffect(() => {
    installAppLinks(window, () => (language === "en" ? appLinksEn : appLinksSv).leave);
  }, [language]);
  return null;
}
