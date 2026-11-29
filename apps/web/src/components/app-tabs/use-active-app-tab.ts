"use client";

import { usePathname } from "next/navigation";
import { activeAppTab, type AppTab } from "../../lib/app-tabs";
import type { AppIconName } from "./app-icons";

export const APP_TAB_ICONS: Record<AppTab, AppIconName> = { home: "home", maps: "map", courses: "course", events: "event", club: "club" };

/** Flikraden och vänstermenyn (steg F1) markerar samma flik: den som hör till sökvägen (steg F4: en egen sida per flik). */
export function useActiveAppTab(): { pathname: string; active: AppTab | null } {
  const pathname = usePathname() ?? "";
  return { pathname, active: activeAppTab(pathname) };
}
