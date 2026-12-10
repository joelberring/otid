import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * ADR-0169 beslut 4: arbetsytan talar vanligt språk. Inga interna id, hashar, versionsnummer eller
 * "svaret saknas"-texter i det som visas för administratören.
 */
const banned = ["uuid", "hash", "tävlingsversion", "revision", "banversion", "slumpfrö", "begäran-id", "lopp-id", "klass-id",
  "svaret saknas", "samma begäran", "utc-offset",
  // PLAN.md steg 24: fler interna ord bort ur det som visas.
  "underlag", "snapshot", "atomär", "capability", "policy", "request-id", "otid_", "unitid", "retry"];

const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(src, "components/race-administrator-workspace.tsx");

/** Engelska texter som bara en publik sida läser (personuppgifterna måste få säga "hash"); de granskas inte som arbetsytans texter. */
const PUBLIC_ONLY = ["privacy-en.ts"];
/** Engelska texter (`*-en.ts`) läses ur katalogen, så att ingen ny fil kan glömmas bort (översynen 2026-11-10, E2). */
const englishFiles = readdirSync(join(src, "i18n")).filter(file => file.endsWith("-en.ts") && !PUBLIC_ONLY.includes(file)).sort();

/** Texter som bara arbetsytan och dess delar använder. Hela filen granskas. */
const adminFiles = [
  ...englishFiles,
  "race-administrator-sv.ts", "race-workspace-navigation-sv.ts", "start-draw-sv.ts", "start-list-publication-sv.ts",
  "forest-watch-sv.ts", "participant-card-sv.ts", "class-table-sv.ts", "checkin-history-sv.ts", "checkin-conflict-review-sv.ts",
  "race-workflow-detail-sv.ts", "lists-sv.ts",
  "speaker-sv.ts", "course-variants-sv.ts", "forking-sv.ts", "relay-sv.ts", "race-type-sv.ts", "sources-sv.ts", "rogaining-sv.ts", "race-map-sv.ts",
  "public-race-sv.ts", "public-link-share-sv.ts", "radio-sv.ts", "race-copy-sv.ts", "form-errors-sv.ts", "start-rule-sv.ts", "start-draw-advanced-sv.ts",
  // PLAN.md steg 27.
  "card-punches-sv.ts", "removal-sv.ts", "results-official-sv.ts", "race-backup-sv.ts", "paid-on-site-sv.ts", "race-fees-sv.ts", "direct-entries-sv.ts", "withdrawn-entries-sv.ts", "card-change-wishes-sv.ts", "race-corrections-sv.ts", "correction-sv.ts",
  // Steg 52.
  "course-secrecy-sv.ts", "control-map-sv.ts",
  // Steg 31.
  "manual-result-sv.ts",
  // Steg 33.
  "race-info-sv.ts",
  // Steg 36.
  "readout-reread-sv.ts",
  // Steg 37: hjälpen och sidfoten.
  "help-sv.ts", "about-sv.ts",
  // Grenen hjalp-banlaggning: hjälpen för banläggningen, utskriften, vägvalen och klubbarkivet.
  "help-course-setting-sv.ts", "help-print-sv.ts", "help-archive-route-sv.ts",
  // Steg 40: festen.
  "party-sv.ts",
  // Steg 41: självregistrering.
  "self-registration-sv.ts",
  // Steg 45: beslut att se över och otolkade avläsningar.
  "decision-review-sv.ts", "uninterpreted-readouts-sv.ts",
  // Steg 56: stafettformulären.
  "relay-form-sv.ts",
  // Steg 61: kartor till starten.
  "map-bundles-sv.ts",
  // Användartest 2026-11-12: kontomenyn i arbetsytans toppbalk.
  "account-menu-sv.ts",
  // Steg 60: vägvalsanalysen.
  "route-choice-sv.ts",
  // Steg 62: banläggningen.
  "course-setting-sv.ts",
  // Banfil utan .ppen i banläggningen, sparbesked, fest och rogaining.
  "course-data-sv.ts",
  // Steg 68: träningsgrupperna (kartans avtal på kartsidan).
  "training-group-sv.ts",
  // ADR-0209: klubbtillhörigheten (Inställningar → Klubben och klubbarkivet, Från klubben) och klubbytans roller.
  "club-affiliation-sv.ts", "club-archive-sv.ts",
  // ADR-0206: inbjudningar med e-post (Personer med behörighet).
  "invitation-sv.ts",
  // Användartestet 2026-11-12: beskedet när tävlingens sida nekas.
  "access-sv.ts",
  // ADR-0227 tillägg 2026-11-18: tävlingsraden i telefonbredd (växeln i arbetsytan).
  "race-tabs-sv.ts",
  // ADR-0227 tillägg 2026-12-01: frågan innan en sida med något igång lämnas i appen.
  "app-links-sv.ts",
  // Etapp 2: nedladdningsspärr & delning för kartor i tävlingens kartinställningar.
  "map-bank-sv.ts",
  // Den gemensamma plural(): "1 bana", "3 banor".
  "plural.ts"
];
/** Delade textfiler (även publika sidor): bara nycklarna som arbetsytan läser granskas. */
const sharedFiles = ["sv.ts", "account-sv.ts"];

function resolveImport(from: string, specifier: string): string | undefined {
  const base = join(dirname(from), specifier);
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find(path => existsSync(path) && !path.endsWith("/"))
    ?? undefined;
}

/** Alla källfiler som arbetsytan når via relativa importer, och vilka i18n-filer de läser med vilket namn. */
function workspaceGraph() {
  const files = new Set<string>(), i18n = new Map<string, { file: string; names: { exported: string; alias: string }[] }[]>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file) || !/\.tsx?$/.test(file)) continue;
    files.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/import\s+(?:type\s+)?(?:\{([^}]*)\}|[\w$]+)?\s*(?:from\s*)?["'](\.[^"']+)["']/g)) {
      const target = resolveImport(file, match[2]!);
      if (!target) continue;
      if (target.includes(`${join(src, "i18n")}/`)) {
        const names = (match[1] ?? "").split(",").map(part => part.trim()).filter(Boolean).map(part => {
          const [exported, alias] = part.split(/\s+as\s+/);
          return { exported: exported!, alias: alias ?? exported! };
        });
        i18n.set(relative(join(src, "i18n"), target), [...(i18n.get(relative(join(src, "i18n"), target)) ?? []), { file, names }]);
      } else queue.push(target);
    }
  }
  return { files, i18n };
}

/** Synliga strängar i ett textvärde. För funktioner granskas mallen efter "=>", utan ${…}-uttryck. */
function strings(value: unknown, path: string): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (typeof value === "function") {
    const body = value.toString().split("=>").slice(1).join("=>").replace(/\$\{[^}]*\}/g, "");
    return [...body.matchAll(/`([^`]*)`|"([^"]*)"/g)].map(match => ({ path, text: match[1] ?? match[2] ?? "" }));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => strings(item, `${path}.${key}`));
  }
  return [];
}

function violations(items: { path: string; text: string }[]) {
  return items.filter(item => banned.some(word => item.text.toLocaleLowerCase("sv-SE").includes(word)))
    .map(item => `${item.path}: ${item.text}`);
}

describe("arbetsytans språk", () => {
  const graph = workspaceGraph();

  it("granskar varje textfil som arbetsytan läser", () => {
    const unknown = [...graph.i18n.keys()].filter(file => !adminFiles.includes(file) && !sharedFiles.includes(file));
    expect(unknown).toEqual([]);
  });

  it.each(adminFiles)("%s visar inga interna id, hashar eller versionsnummer", async file => {
    const module = await import(`./${file.replace(/\.ts$/, "")}`) as Record<string, unknown>;
    expect(violations(Object.entries(module).flatMap(([name, value]) => strings(value, name)))).toEqual([]);
  });

  it.each(sharedFiles)("de nycklar i %s som arbetsytan visar är fria från interna begrepp", async file => {
    const module = await import(`./${file.replace(/\.ts$/, "")}`) as Record<string, unknown>;
    const items = (graph.i18n.get(file) ?? []).flatMap(({ file: user, names }) => {
      const source = readFileSync(user, "utf8");
      return names.flatMap(({ exported, alias }) => [...new Set([...source.matchAll(new RegExp(`(?<![\\w$])${alias}\\.(\\w+)`, "g"))]
        .map(match => match[1]!))].flatMap(key => strings((module[exported] as Record<string, unknown>)[key], `${exported}.${key}`)));
    });
    expect(violations(items)).toEqual([]);
  });
});
