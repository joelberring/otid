"use client";

import type { ReactNode } from "react";
import { courseSettingTabsEn } from "../../i18n/course-setting-layout-en";
import { courseSettingTabsSv } from "../../i18n/course-setting-layout-sv";
import { workspacePath } from "../../lib/race-sections";
import { AccountMenu } from "../account-menu";
import { useRaceNav } from "../app-tabs/race-nav";
import type { HelpViews } from "../help/help-dialog";
import { HelpButton } from "../help/help-panel";
import { useTexts } from "../language-provider";
import { WorkHead } from "../ui";
import { CourseSettingTabs, type CourseSettingTab } from "./course-setting-tabs";

/**
 * Översynen 2026-11-29 (B5): banläggningens sidor (Layout, Utskrift, kontrollbeskrivningar, kartfel) har samma överrad på den grå
 * ramen (`WorkHead`): «‹ Tävlingen» (Layout och Utskrift, som är flikar bredvid Banläggning) eller «‹ Banläggningen» (sidorna under
 * den), flikarna, sidans egna knappar, Hjälp och kontot. Den som saknar roll i arrangemanget går tillbaka till Mitt O-Tid.
 */
export function CourseSettingHead({ raceId, current, up = "RACE", heading = false, help, children }: { raceId: string;
  current?: CourseSettingTab | undefined; up?: "RACE" | "SETTING";
  /** Sidan saknar egen rubrik (banläggningen innan kartan finns): «Banläggning» i raden är sidans h1. */
  heading?: boolean; help: HelpViews; children?: ReactNode }) {
  const text = useTexts(courseSettingTabsSv, courseSettingTabsEn);
  const nav = useRaceNav();
  const back = up === "SETTING" ? { href: `/admin/${raceId}/course-setting`, name: text.setting, label: text.settingLabel }
    : nav ? { href: workspacePath(raceId, "COURSES"), name: text.race, label: text.raceLabel }
      : { href: "/organizer", name: text.events, label: text.eventsLabel };
  return <WorkHead backHref={back.href} backName={back.name} backLabel={back.label} backTestId="course-setting-page-back"
    title={current ? undefined : text.setting} titleIsHeading={heading} nav={current ? <CourseSettingTabs raceId={raceId} current={current} /> : undefined}>
    {children}<HelpButton view={help} /><AccountMenu />
  </WorkHead>;
}
