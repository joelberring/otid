import { BUILT_IN_PRINT_PROFILES, gridTemplate, type PaperName, type PrintProfile, type SheetLayout } from "@o-tid/course-setting";

/** Steg 64 (ADR-0183): hjälpfunktionerna för utskriftsprofilen och layoutmallen på utskriftssidan. */

const MAX_PROFILE_ID = 64;

/** Ett unikt profil-id (högst 64 tecken) som inte krockar med inbyggda eller befintliga profiler. */
export function uniqueProfileId(stem: string, existingIds: ReadonlySet<string>, now = Date.now()): string {
  const clean = (stem.trim() || "egen").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "egen";
  const suffix = `-${now}`;
  const base = `${clean.slice(0, Math.max(1, MAX_PROFILE_ID - suffix.length))}${suffix}`;
  if (!existingIds.has(base)) return base;
  for (let n = 2; n < 10_000; n += 1) {
    const extra = `-${n}`;
    const candidate = `${base.slice(0, Math.max(1, MAX_PROFILE_ID - extra.length))}${extra}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `egen-${now}`.slice(0, MAX_PROFILE_ID);
}

/** Gör en JSON-importerad profil sparningsbar: inbyggda eller för långa id:n får ett nytt unikt id (≤ 64 tecken). */
export function prepareImportedProfile(profile: PrintProfile, existingIds: ReadonlySet<string>,
  builtIn: readonly PrintProfile[] = BUILT_IN_PRINT_PROFILES, now = Date.now()): PrintProfile {
  const isBuiltIn = builtIn.some(item => item.id === profile.id);
  if (!isBuiltIn && profile.id.length <= MAX_PROFILE_ID) return profile;
  const taken = new Set([...existingIds, ...builtIn.map(item => item.id)]);
  const id = uniqueProfileId(isBuiltIn ? `${profile.id}-import` : profile.id, taken, now);
  return { ...profile, id, ...(isBuiltIn ? { basedOn: profile.basedOn ?? profile.id } : {}) };
}

/** Ramarnas rutnät ur mallen (rader och kolumner gissas ur ramarnas lägen). */
export function gridOf(template: SheetLayout): { rows: number; columns: number } {
  const rows = new Set(template.frames.map(frame => Math.round(frame.y))).size || 1;
  const columns = new Set(template.frames.map(frame => Math.round(frame.x))).size || 1;
  return { rows, columns };
}

/** Mallen med nytt papper eller rutnät; texter, logotyper och remsor står kvar, beskrivningen följer första ramen. */
export function regrid(template: SheetLayout, change: { paper?: PaperName; landscape?: boolean; marginMm?: number; rows?: number; columns?: number; gapMm?: number }): SheetLayout {
  const grid = gridOf(template);
  const paper = change.paper ?? (template.paper.name === "CUSTOM" ? "A4" : template.paper.name);
  // Rubriker per ram (de färdiga mallarna) läggs om med ramarna; övriga texter står kvar.
  const title = template.texts.some(text => text.frame !== undefined);
  const next = gridTemplate(template.id, template.name, paper, change.landscape ?? template.paper.landscape, change.rows ?? grid.rows, change.columns ?? grid.columns,
    { marginMm: change.marginMm ?? template.marginMm, title, ...(change.gapMm !== undefined ? { gapMm: change.gapMm } : {}) });
  const texts = title ? [...template.texts.filter(text => text.frame === undefined), ...next.texts] : template.texts;
  return { ...template, paper: next.paper, marginMm: next.marginMm, frames: next.frames, texts, cutMarks: next.frames.length > 1 ? template.cutMarks || next.cutMarks : template.cutMarks };
}
