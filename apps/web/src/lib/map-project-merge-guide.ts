/**
 * Guiden «Slå ihop kartor» (ägaren 2026-12-03: «kartorna kring Älvsjö, Långbro och Fruängen ska slås ihop … målet är ny
 * kartnorm. Förbered O-Tid för att detta ska gå smidigt både genom anpassade funktioner och en särskild guide i steg som man kan
 * följa»). Den rena logiken: stegen, vad guiden minns per karta (i webbläsaren, som guiden «Ny grundkarta») och vilket steg som
 * står på tur. Läget härleds ur kartan (normen, etapperna) och det som minns, så att guiden står rätt efter en omladdning.
 */
export const MERGE_STEPS = ["target", "stages", "load", "seams", "height", "gaps", "norm", "review"] as const;
export type MergeStep = typeof MERGE_STEPS[number];
export type MergeMark = "done" | "current" | "todo";

/** En källkarta som lagts in i en etapp. */
export interface MergePlaced { readonly fileName: string; readonly year: number | undefined; readonly objects: number; readonly at: string }
export interface MergeMemory {
  /** Etapp → källkartan som lades in där. */
  readonly placed: Readonly<Record<string, MergePlaced>>;
  /** Etapper som är luckor (ingen källkarta täcker dem). */
  readonly gaps: readonly string[];
  /** Skarvarna fogades (när och hur många ändringar). */
  readonly seams?: { readonly at: string; readonly changes: number } | undefined;
  /** Stegen som markerats klara för hand (kurvbilden, luckorna, normen, granskningen). */
  readonly done: readonly MergeStep[];
}
export const EMPTY_MERGE: MergeMemory = { placed: {}, gaps: [], done: [] };

const storageKey = (projectId: string) => `otid-merge-guide:${projectId}`;

/** Det guiden minns för kartan; ett tomt minne om inget finns eller det inte går att läsa. */
export function readMergeMemory(projectId: string, storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): MergeMemory {
  try {
    const value = JSON.parse(storage?.getItem(storageKey(projectId)) ?? "null") as Partial<MergeMemory> | null;
    if (!value || typeof value !== "object") return EMPTY_MERGE;
    const placed = value.placed && typeof value.placed === "object" ? Object.fromEntries(Object.entries(value.placed)
      .filter(([, row]) => !!row && typeof row.fileName === "string")) as Record<string, MergePlaced> : {};
    return { placed, gaps: Array.isArray(value.gaps) ? value.gaps.filter((id): id is string => typeof id === "string") : [],
      seams: value.seams && typeof value.seams.at === "string" ? value.seams : undefined,
      done: Array.isArray(value.done) ? (value.done as unknown[]).filter((step): step is MergeStep => typeof step === "string" && (MERGE_STEPS as readonly string[]).includes(step)) : [] };
  } catch { return EMPTY_MERGE; }
}
export function writeMergeMemory(projectId: string, memory: MergeMemory, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try { storage?.setItem(storageKey(projectId), JSON.stringify(memory)); } catch { /* Utan lagring minns guiden inget; den fungerar ändå. */ }
}

export interface MergeInput {
  /** Kartans norm är sprintnormen ISSprOM 2019-2. */
  readonly sprintNorm: boolean;
  /** Etapperna (id) i kartan. */
  readonly areaIds: readonly string[];
  readonly memory: MergeMemory;
}
export interface MergeState {
  readonly marks: Readonly<Record<MergeStep, MergeMark>>;
  /** Steget som står på tur; när allt är klart det sista. */
  readonly step: MergeStep;
  readonly finished: boolean;
  /** Etapper utan källkarta som inte heller är luckor. */
  readonly unplaced: readonly string[];
}

/** Vilka steg som är klara: målet och etapperna ur kartan, inläsningen när varje etapp har en karta eller är en lucka. */
export function mergeState(input: MergeInput): MergeState {
  const { memory, areaIds } = input;
  const unplaced = areaIds.filter(id => !memory.placed[id] && !memory.gaps.includes(id));
  const placedCount = areaIds.filter(id => memory.placed[id]).length;
  const gapsLeft = areaIds.some(id => memory.gaps.includes(id));
  const done: Record<MergeStep, boolean> = {
    target: input.sprintNorm,
    stages: areaIds.length >= 2,
    load: areaIds.length >= 2 && placedCount >= 1 && unplaced.length === 0,
    // Utan minst två kartor finns inga skarvar mellan kartor att foga.
    seams: !!memory.seams || placedCount < 2 && areaIds.length >= 2 && unplaced.length === 0,
    height: memory.done.includes("height"),
    gaps: memory.done.includes("gaps") || areaIds.length >= 2 && unplaced.length === 0 && !gapsLeft,
    norm: memory.done.includes("norm"),
    review: memory.done.includes("review")
  };
  const step = MERGE_STEPS.find(name => !done[name]) ?? "review";
  const finished = MERGE_STEPS.every(name => done[name]);
  const marks = Object.fromEntries(MERGE_STEPS.map(name => [name, done[name] ? "done" : name === step && !finished ? "current" : "todo"])) as Record<MergeStep, MergeMark>;
  return { marks, step, finished, unplaced };
}

/** Etappens revideringsdatum ur källkartans år (1 januari, det försiktiga valet när bara året syns i filnamnet). */
export const revisedOnOf = (year: number) => `${year}-01-01`;
