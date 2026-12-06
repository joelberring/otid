"use client";

import { clubDevicesEn } from "../../i18n/club-archive-more-en";
import { clubDevicesSv } from "../../i18n/club-devices-sv";
import type { BatteryVerdict, batteryVerdict } from "../../lib/club-device-check";
import { useTexts } from "../language-provider";
import { Status, type StatusTone } from "../ui";

const TONE: Record<BatteryVerdict, StatusTone> = { ok: "ok", plan: "attention", replace: "error", unknown: "neutral" };

/**
 * Ägaren 2026-12-06: batteriets besked med tecken och ord (✓ Batteri OK, ▲ Planera byte, ✕ Byt batteriet), och vilken regel som
 * användes när modellen inte är BSF7/BSF8 («okänd modell, räknat som BSF8»). Samma i registret och på enhetens kort.
 */
export function BatteryStatus({ battery, testId }: { battery: ReturnType<typeof batteryVerdict>; testId?: string | undefined }) {
  const text = useTexts(clubDevicesSv, clubDevicesEn);
  const assumed = battery.rule.assumed;
  return <Status tone={TONE[battery.verdict]} testId={testId}>
    {text.battery[battery.verdict]}{assumed && battery.verdict !== "unknown" && <> ({text.batteryAssumed[assumed]})</>}
  </Status>;
}
