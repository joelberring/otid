import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { accountSectionFor } from "../../lib/account-sections";
import { AccountPage } from "../../components/account-page";
import { googleLoginEnabled } from "../../lib/google-login-enabled";
import { accountPageEn } from "../../i18n/account-en";
import { accountSv } from "../../i18n/account-sv";
import { currentLanguage } from "../../lib/language-server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${await currentLanguage() === "en" ? accountPageEn.me.title : accountSv.me.title} – O-Tid` };
}
export const dynamic = "force-dynamic";

export default async function MyAccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Steg F4: beskedet efter Google (`?google=…`, `?radera=…`) står i sitt avsnitt; servern lägger till avsnittet i adressen.
  const search = new URLSearchParams(Object.entries(await searchParams).flatMap(([key, value]) =>
    value === undefined ? [] : (Array.isArray(value) ? value : [value]).map(item => [key, item] as [string, string])));
  const section = accountSectionFor("", search);
  if (section) {
    search.set("avsnitt", section);
    redirect(`/konto?${search}`);
  }
  return <Suspense><AccountPage googleEnabled={googleLoginEnabled()} /></Suspense>;
}
