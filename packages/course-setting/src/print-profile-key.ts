/**
 * ADR-0215, tillägg 2026-11-30: en kort nyckel för det i en utskriftsprofil som ändrar färgerna och ordningen i PDF:en (banans
 * färg, kartans rader, BL-tabellen och besluten, färgordningen, normen, nummer och passager överst, banans sida per färg, processfärger, papperet, banans linjebredd
 * och symbolernas mått). Namn, id, beskrivning, förhandskontrollens regler och kraven ingår inte, så att kontorsskrivarens kopia
 * (`officePrintProfile` utan ljusning) får samma nyckel. Används för att säga att en PDF gjordes med äldre färger; ingen lagring.
 */
import { courseSidesOf, hasPaperAdjust, numberOutlineOf, numbersOnTopOf, passagesOnTopOf, type PrintProfile } from "./print-profile";

/** JSON med nycklarna i bokstavsordning och utan `undefined`, så att samma innehåll alltid ger samma text. */
function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const entries = Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
}

/** FNV-1a (32 bitar) med valfri start; två starter ger 64 bitar, nog för att skilja en tävlings profiler åt. */
function fnv(text: string, seed: number): string {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function printProfileColorKey(profile: PrintProfile): string {
  const decisions = [...(profile.colorDecisions ?? [])].map(item => [item.ocadId, item.name, item.row] as const)
    .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const text = stable({
    course: profile.course, mapColors: profile.mapColors,
    reference: profile.reference ? `${profile.reference.family}@${profile.reference.version}` : null, decisions,
    courseLayer: profile.courseLayer ?? "TOP", pressNorm: profile.pressNorm ?? null, numbersOnTop: numbersOnTopOf(profile),
    processColors: profile.processColors === true, paper: hasPaperAdjust(profile.paper) ? profile.paper : null,
    courseLineScale: profile.courseLineScale ?? 1, symbols: profile.symbols ?? [],
    // Den vita kanten runt numren bara när den finns: nycklarna för profiler utan den är som förut.
    ...(numberOutlineOf(profile) > 0 ? { numberOutlineMm: numberOutlineOf(profile) } : {}),
    // Passager överst och banans sida per färg (2026-12-02) bara när de skiljer från förvalet: nycklarna är annars som förut.
    ...(!passagesOnTopOf(profile) ? { passagesOnTop: false } : {}),
    ...(courseSidesOf(profile).size > 0 ? { courseSides: [...courseSidesOf(profile)].sort((a, b) => a[0] - b[0]) } : {})
  });
  return `${fnv(text, 0x811c9dc5)}${fnv(text, 0x9e3779b9)}`;
}
