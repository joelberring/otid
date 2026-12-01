import type { PrintJobRequest } from "@o-tid/contracts";
import {
  BUILT_IN_PRINT_PROFILES, BUILT_IN_SHEET_LAYOUTS, colorPreflight, documentMapBounds, mapForDocument, excludedVariantCodes, layoutScaleOf, printDetailGaps, printNumberObstacles, printSheetGroups, sourceMapColors, validateSheetLayout,
  validatePrintProfile, type CourseSettingDocument, type PaperLinks, type SheetLayout, type MapRect, type PrintProfile, type Sheet, type SheetItem
} from "@o-tid/course-setting";
import { colorUsage, readMapFile, withSymbolDimensions } from "@o-tid/map-file";
import { PDF_CAPABILITIES, writeSheetsPdf, type FontFiles, type WritePdfResult } from "@o-tid/print-pdf";

/**
 * Steg 65 (ADR-0184): ett utskriftsjobb blir en PDF. Ren beräkning utan databas: arken läggs ut som i förhandsvisningen
 * (`printSheetGroups`: `layoutCoursePage` eller `sheetLayoutSheets`, en löpare per ark med baksida), förhandskontrollen görs mot kartans
 * färger och PDF:en skrivs med `@o-tid/print-pdf`. Körs bara i utskriftsarbetaren (låg prioritet), aldrig i webben.
 */
export class PrintJobError extends Error {}

/** Profilen för jobbet: en osparad i förfrågan, annars en sparad i dokumentet eller en färdig. */
export function printProfileFor(document: CourseSettingDocument, request: Pick<PrintJobRequest, "profileId" | "profile" | "kind">): PrintProfile {
  if (request.profile !== undefined) return validatePrintProfile(request.profile);
  const id = request.kind === "OFFICE" && request.profileId === "" ? "office" : request.profileId;
  const found = [...BUILT_IN_PRINT_PROFILES, ...(document.event.printProfiles ?? [])].find(item => item.id === id);
  if (!found) throw new PrintJobError(`Utskriftsprofilen ${id} finns inte`);
  return found;
}

/** Mallen för jobbet: färdig eller sparad (id) eller hela mallen (osparad i förhandsvisningen). */
export function sheetLayoutFor(document: CourseSettingDocument, template: unknown): SheetLayout {
  if (typeof template === "string") {
    const found = [...BUILT_IN_SHEET_LAYOUTS, ...(document.event.layoutTemplates ?? [])].find(item => item.id === template);
    if (!found) throw new PrintJobError(`Layoutmallen ${template} finns inte`);
    return found;
  }
  return validateSheetLayout(template);
}

/**
 * Kartorna som får skrivas ut: en bortvald gafflingsvariant (ADR-0198 beslut 5) skrivs aldrig ut, också om klientens lista
 * har den (servern litar inte på listan). `skipped` säger vilka som togs bort ("Bana – ABC").
 */
export function printableItems(document: CourseSettingDocument, items: readonly SheetItem[]): { items: SheetItem[]; skipped: string[] } {
  const cache = new Map<string, ReadonlySet<string>>();
  const excluded = (course: string) => {
    if (!cache.has(course)) cache.set(course, document.courses.some(row => row.id === course) ? excludedVariantCodes(document, course) : new Set());
    return cache.get(course)!;
  };
  const kept: SheetItem[] = [], skipped = new Set<string>();
  for (const item of items) {
    if (item.variant && excluded(item.course).has(item.variant)) {
      skipped.add(`${document.courses.find(row => row.id === item.course)?.name ?? item.course} – ${item.variant}`);
    } else kept.push(item);
  }
  return { items: kept, skipped: [...skipped] };
}

/** Arken i samma ordning som förhandsvisningen (`printSheetGroups` i paketet, samma val för båda). */
export function printJobSheets(document: CourseSettingDocument, request: PrintJobRequest, mapBounds: MapRect | undefined,
  detailGaps?: ReturnType<typeof printDetailGaps>, numberObstacles?: ReturnType<typeof printNumberObstacles>, raceTitle?: string, paperLinks?: PaperLinks): Sheet[] {
  const { items } = printableItems(document, request.items as readonly SheetItem[]);
  if (items.length === 0) return [];
  const layout = request.layout.kind === "TEMPLATE"
    ? { kind: "TEMPLATE" as const, template: sheetLayoutFor(document, request.layout.template), perRunner: request.perRunner, duplex: request.duplex,
      fill: request.layout.fill, ...(request.layout.ownPage ? { ownPage: true } : {}) }
    : request.layout.kind === "PIECES" ? { kind: "PIECES" as const } : { kind: "COURSE" as const, header: request.layout.header, duplex: request.duplex };
  const sheets = printSheetGroups(document, layout, items, { mapBounds, ...(request.date ? { date: request.date } : {}), ...(detailGaps ? { detailGaps } : {}), ...(numberObstacles ? { numberObstacles } : {}),
    ...(raceTitle ? { raceTitle } : {}), ...(paperLinks ? { paperLinks } : {}) })
    .flatMap(group => group.sheets);
  // Tryckläget steg 2b: bara framsidorna eller bara baksidorna (för tryck i två omgångar). Utläggningen är densamma.
  return request.sides === "FRONT" ? sheets.filter(sheet => !sheet.back) : request.sides === "BACK" ? sheets.filter(sheet => sheet.back === true) : sheets;
}

export interface RenderPrintJobInput {
  readonly document: CourseSettingDocument;
  readonly request: PrintJobRequest;
  readonly map: { readonly bytes: Uint8Array; readonly fileName: string; readonly bounds: MapRect } | null;
  readonly fonts: FontFiles;
  readonly maxPages: number;
  /** PDF:ens titel (metadata). */
  readonly title: string;
  /** Tävlingens namn i O-Tid: rubriken på kartorna, som i förhandsvisningen (`printedTitle`). */
  readonly raceTitle?: string | undefined;
  /** Tävlingens publika adresser för papperets QR-koder, sparade med jobbet. */
  readonly paperLinks?: PaperLinks | undefined;
  readonly now?: Date | undefined;
  /** Papperets bilder (ADR-0197) per sha256. */
  readonly paperImages?: ReadonlyMap<string, { readonly mediaType: string; readonly bytes: Uint8Array }> | undefined;
}

export async function renderPrintJob(input: RenderPrintJobInput): Promise<WritePdfResult & { preflight: string[] }> {
  const { document, request } = input;
  const profile = printProfileFor(document, request);
  // ADR-0223 del 3: kartan vriden som banläggningen visar den («Räta upp kartan»); kartfilen ändras inte.
  const map = input.map ? mapForDocument(readMapFile(input.map.bytes, input.map.fileName), document) : null;
  // Förhandskontrollen igen i servern för tryckfiler, mot kartans färger och PDF:ens förmåga (ColorPreflight).
  // Kontorsutskrift (OFFICE) behåller profilens BL-färgbeslut (`reference`) utan att stoppas av tryckeriregler.
  const preflight: string[] = [];
  if (map && request.kind !== "OFFICE") {
    const report = colorPreflight(profile, sourceMapColors(map.colors, colorUsage(map)), PDF_CAPABILITIES, new Set(request.confirmedRules ?? []));
    const blocking = report.findings.filter(finding => finding.severity === "BLOCKING");
    if (blocking.length > 0) throw new PrintJobError(`Förhandskontrollen stoppar: ${blocking.map(finding => finding.text).join(" ")}`);
    const warnings = report.findings.filter(finding => finding.severity === "WARNING");
    if (warnings.length > 0 && !request.warningsConfirmed) throw new PrintJobError("Förhandskontrollens varningar är inte bekräftade.");
    preflight.push(...warnings.map(finding => `Förhandskontroll: ${finding.text}`));
  }
  // Ringklippen över detaljer räknas på kartfilen här, som editorns Worker gör (ADR-0211 beslut 1).
  // Kartor med egen skala (`printScale` per karta) får ringklipp i den skalan också.
  // ADR-0217: ark i en annan layout har layoutens skala.
  const ownScales = [...new Set(request.items.flatMap(item => item.printScale ? [item.printScale]
    : item.layout ? [layoutScaleOf(document, item.layout, item.course)] : []))];
  const sheets = printJobSheets(document, request, documentMapBounds(input.map?.bounds, document, map), map ? printDetailGaps(document, map, ownScales) : undefined,
    map ? printNumberObstacles(document, map) : undefined, input.raceTitle, input.paperLinks);
  const { skipped } = printableItems(document, request.items as readonly SheetItem[]);
  if (skipped.length > 0) preflight.push(`Bortvalda varianter skrivs inte ut: ${skipped.slice(0, 20).join(", ")}${skipped.length > 20 ? " …" : ""}.`);
  if (sheets.length === 0) throw new PrintJobError(skipped.length > 0 ? "Inget att skriva ut: alla valda varianter är bortvalda."
    : request.sides === "BACK" ? "Utskriften har inga baksidor." : "Inget att skriva ut.");
  if (sheets.length > input.maxPages) throw new PrintJobError(`PDF:en skulle få ${sheets.length} sidor; högst ${input.maxPages} går i ett jobb.`);
  // Tryckläget steg 2: symbolmåtten gäller bara ritningen. Utläggningen ovan (ringklipp, hinder för numren) har originalkartan.
  const printed = map ? withSymbolDimensions(map, profile.symbols) : null;
  if (printed) preflight.push(...symbolNotes(printed.report));
  const result = await writeSheetsPdf({ sheets, map: printed?.map ?? null, profile, mode: request.kind, fonts: input.fonts,
    descriptionStandard: document.event.descriptionStandard, title: input.title, now: input.now, paperImages: input.paperImages });
  return { ...result, preflight };
}

/** Symbolmått i profilen som inte kunde användas, som rader i förhandskontrollens lista. */
function symbolNotes(report: ReturnType<typeof withSymbolDimensions>["report"]): string[] {
  const notes: string[] = [];
  if (report.unknown.length > 0) notes.push(`Symbolmått: symbolerna ${report.unknown.join(", ")} finns inte i kartan.`);
  for (const item of report.renamed) notes.push(`Symbolmått: ${item.code} heter «${item.actual}» i kartan (profilen: «${item.expected}»); måtten gäller ändå.`);
  for (const item of report.ignored) notes.push(`Symbolmått: ${item.code} ${item.field} används inte: ${item.reason}.`);
  return notes;
}
