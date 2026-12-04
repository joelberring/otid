/**
 * Banläggningen (steg 62, ADR-0180). Funktionerna nedan är kontraktet mellan paketet och webben; logiken finns i
 * `src/*.ts`. Allt är ren TypeScript utan I/O och går i Web Worker och Node.
 */
import { checkCourseSetting } from "./check";
import { bakeDetailGapEdits, detailCircles } from "./circle-cutting";
import { computeDetailCircleGaps, type DetailCircle, type DetailGapOptions } from "./detail-gaps";
import { computeNumberObstacles, type NumberObstacles } from "./number-obstacles";
import { applyDocumentEdit } from "./edit";
import { createEmptyDocument } from "./empty";
import { layout } from "./overprint";
import { readPpenDocument } from "./ppen-read";
import { writePpenDocument } from "./ppen-write";
import { allCourseVariantList, controlOrder, courseVariantList, nextUnusedCode, summaries } from "./summary";
import type { ParsedMap } from "@o-tid/map-file";
import type {
  CheckOptions, CourseCheck, CourseSettingDocument, CourseSettingEdit, CourseSummary, CourseVariant, EditResult,
  DescriptionStandard, OverprintOptions, OverprintPrimitive, PpenReadWarning
} from "./types";
import type { DescriptionLanguage, DescriptionLayout, DescriptionLayoutOptions, DescriptionSymbol } from "./description-types";
import { layout as layoutDescriptionFigures } from "./description-layout";
import { symbolDb, symbolsInStandard, symbolsOfBox } from "./description-symbols";
import { descriptionContext, Textifier } from "./description-text";
import { CourseSettingEditError } from "./types";

export * from "./types";
export * from "./description-types";
export { CONTROL_DISTANCE_LIMITS } from "./check";
export { appearanceOf, COURSE_PRINT_SCALES, ITEM_SCALINGS, LEG_CIRCLE_GAP_LIMITS, LEG_CIRCLE_GAP_MM, OVERPRINT_SIZES, type Appearance, type ItemScaling } from "./appearance";
// Banans utseende och etiketten vid kontrollen (ADR-0180 beslut 12).
export {
  APPEARANCE_LIMITS, APPEARANCE_TOLERANCE, appearanceWarnings, paperSizesFor, printScalesInUse, standardPaperSizes, type AppearanceWarning,
  type PaperSizes
} from "./appearance-edit";
export { controlLabelText } from "./overprint";
export { courseLength, excludedVariantCodes, INVERTIBLE_CODES, isExcludedVariant, type CourseLength } from "./summary";
// ADR-0198: bortvalda varianter i .ppen och när en ny .ppen läses in.
export { carryExcludedVariants, VARIANTS_ELEMENT } from "./variants-ppen";
export { carryForkLetters, purplePenLetterDifferences, type ForkLetterNotice } from "./fork-letters";
// ADR-0175, tillägg 2026-11-21 (b): utkast och lås för nycklarna, «Ordna nycklarna» och översättningen vid överföringen.
export {
  isForkedCourse, isForkLetterLocked, needsRenumber, renumberForkLetters, renumberPreview, transferLetterRenames, transferLetters,
  translateTransferredCode, withForkLetterLocks, withTransferredLetters, type ForkLetterLockRequest, type RenumberRow
} from "./fork-lock";
export { letterTranslation, translateCode } from "./fork-codes";
// Ägaren 2026-12-01: kartan ska ha samma kontroller som tävlingen bedömer löparen mot.
export {
  raceVariantDifference, raceVariantDifferenceMessage, raceVariantDifferences, type RaceCourseControls, type RaceVariantDifference
} from "./race-variant-check";
// Steg 66: flera som arbetar samtidigt (åtgärder som spelas upp på en nyare version, ångra med PUT_OBJECTS).
export {
  createdIdsBetween, diffTouches, documentChanges, editTouches, NO_CREATED_IDS, objectPatch, remapEdit, replayEdits, touchedConflict,
  touchesOverlap, type CreatedIds, type IdMap, type ReplayedEdit, type ReplayOptions, type ReplayRejection, type ReplayResult
} from "./collaboration";
export { detailGapKey, OVERLAP_CUT_LIMITS } from "./circle-cutting";
export { circleArcs } from "./arcs";
export {
  DEFAULT_DETAIL_SYMBOLS, DETAIL_GAP_LIMITS, DETAIL_PRIORITY_WEIGHT, SPRINT_DETAIL_SYMBOLS, type DetailClass, type DetailPriority
} from "./detail-symbols";
export type { DetailCircle, DetailGapOptions } from "./detail-gaps";
// Steg 64: specialobjekt och utskriftslayout (ADR-0180 beslut 11).
export {
  DEFAULT_MARGINS, defaultPage, figureBounds, HEADER_MM, HUNDREDTH_INCH_MM, layoutCoursePage, PAPER_SIZES, printAreaOf, printRectangle,
  printVariants, toPage, type CoursePage, type CoursePageOptions, type PageText, type PaperName
} from "./page-layout";
export { approximateTextWidth, DIGIT_HEIGHT_EM, expandText, specialVisible, TEXT_LINE_EM } from "./specials";
export { SPECIAL_KIND_LIST, specialPointCount } from "./special-edit";
export { specialImage } from "./ppen-special";
export { printScaleOf } from "./overprint";
// Banläggningens UX (ADR-0180 beslut 14): kopia av bana, oanvända kontroller, grenarnas bokstäver och vinklar.
export { controlsOnlyIn, unusedControls } from "./course-duplicate";
export { legPath, variantLetters, variations, type Variation } from "./walk";
export { normalizeDegrees } from "./edit";
export { BARRIER_KINDS, controlsInForbidden, forbiddenLegs, routeBarriers, type RouteBarrierGeometry } from "./barriers";
export {
  ACCEPT_MOVE_METERS, acceptChecksEdit, checkAcceptable, checkKey, checkLevel, checkSubjects, isAccepted, keepAcceptedChecks,
  unacceptChecksEdit, type CheckLevel
} from "./check-accept";
// Ägaren 2026-11-08: vägvalens troliga vägar nära kontrollerna, så att numren läggs utanför dem.
export { ROUTE_HINT_LIMITS, routeHintKey, routeHintOf, routeSegmentsNear } from "./route-hints";
// ADR-0180 beslut 13: förslag på kontrollbeskrivning ur kartfilen.
export {
  acceptSuggestion, lacksFeature, mapNorthDegrees, SUGGEST_LIMITS, suggestAt, suggestForDocument, suggestOptionsFor, type DescriptionSuggestion,
  type SuggestedFeature, type SuggestOptions
} from "./suggest";
export {
  FEATURE_KIND, featureRuleFor, ISOM_FEATURES, ISSPROM_FEATURES, NAME_FEATURES, type FeatureKind, type FeatureLookup, type FeatureRule
} from "./suggest-symbols";
// Steg 64 (ADR-0183): utskriftsprofil och layoutmall.
export * from "./print-profile";
export * from "./print-profile-printer";
export * from "./print-profile-key";
export * from "./print-link-base";
export * from "./print-reference";
export * from "./print-symbols";
export * from "./color-match";
export { UNCONFIRMED_RULE } from "./color-preflight-reference";
export * from "./press-order";
export * from "./number-obstacles";
export * from "./sheet-layout";
// ADR-0190: banorna som IOF XML 3.0 CourseData (som Purple Pens export).
export { classNamesOfCourse, hasIofCourses, writeIofCourseData, type IofCourseDataOptions } from "./iof-export";
// Papperet per bana (ägaren 2026-11-03): kontrollbeskrivningen på kartan; senare fler element på arket.
export * from "./paper-layout";
export * from "./paper-items";
export * from "./paper-text";
export * from "./paper-sheet";
export * from "./runner-back";
export * from "./paper-shapes";
export * from "./paper-qr";
export * from "./paper-white";
export { expandPartItems, printSheetGroups, type SheetGroup, type SheetGroupOptions, type PrintSheetsLayout } from "./print-sheets";
export * from "./print-layouts";
export { clipBetweenFrames, courseClipFrame, inheritedClipLost, layoutDocumentFollowingClip, type ClipFrame } from "./layout-clip";
export { fileTitleDiffers, printedTitle, withPrintedTitle } from "./print-title";
export { DESCRIPTION_TITLE_REF } from "./description-layout";
export * from "./print-layout-edit";
export * from "./print-layout-states";
export { isLayoutEdit } from "./edit";
// Poängbanans förval (kodens första siffra, som tävlingens rogaining).
export { defaultScorePoints, scorePoints } from "./course-properties";
// En banfil (IOF XML CourseData) utan .ppen som banläggningsdokument.
export {
  COURSE_DATA_LENGTH_TOLERANCE_METERS, courseDataDocument, type CourseDataDocumentOptions, type CourseDataLayout, type CourseDataLayoutKind,
  type CourseDataNotice
} from "./course-data-import";
export * from "./course-parts";

/** Läs en Purple Pen-fil (.ppen, XML). Kastar `CourseSettingEditError("INVALID")` om filen inte är en .ppen. */
export function readPpen(xml: string): { readonly document: CourseSettingDocument; readonly warnings: readonly PpenReadWarning[] } { return readPpenDocument(xml); }
/** Skriv dokumentet som .ppen. Det som lästes in och inte ändrats skrivs tillbaka likadant. */
export function writePpen(document: CourseSettingDocument): string { return writePpenDocument(document); }
/** Ett tomt dokument för en karta (ingen bana än). Sprint ger ISSprOM 2019 och 15/30 m för nära kontroller. */
export function emptyDocument(options: { readonly title: string; readonly mapScale: number; readonly sprint?: boolean }): CourseSettingDocument { return createEmptyDocument(options); }
/** Gör en ändring. Kastar `CourseSettingEditError` när den inte går. */
export function applyEdit(document: CourseSettingDocument, edit: CourseSettingEdit): EditResult { return applyDocumentEdit(document, edit); }
/** Banans kontroller (banans kontroll-id) i ordning för en variant (eller alla grenar, i ordningen de ritas). */
export function courseControlOrder(document: CourseSettingDocument, course: string, variant?: string): readonly string[] { return controlOrder(document, course, variant); }
/** Varianterna som används av en bana, med koder som Purple Pen (ADR-0198: utan de bortvalda). */
export function courseVariants(document: CourseSettingDocument, course: string): readonly CourseVariant[] { return courseVariantList(document, course); }
/** Alla varianter av en bana, också de bortvalda (`excluded`). */
export function allCourseVariants(document: CourseSettingDocument, course: string): readonly CourseVariant[] { return allCourseVariantList(document, course); }
/** Längd, antal kontroller och varianter per bana (längden i meter med kartans skala). */
export function courseSummaries(document: CourseSettingDocument): readonly CourseSummary[] { return summaries(document); }
/** Kontrollerna som banläggaren bör titta på. Gränserna för nära kontroller kan ändras med `options`. */
export function checkDocument(document: CourseSettingDocument, options?: CheckOptions): readonly CourseCheck[] { return checkCourseSetting(document, options); }
/** Banpåtrycket som figurer i kartans mm (skärm nu, PDF i steg 65). */
export function layoutOverprint(document: CourseSettingDocument, options: OverprintOptions): readonly OverprintPrimitive[] { return layout(document, options); }

// Ringklipp (ADR-0180 beslut 10).
/** Ett ringavbrott i grader moturs från x-axeln. */
export type CircleArc = { readonly startDegrees: number; readonly endDegrees: number };
/**
 * Gapen där ringarna täcker viktiga detaljer i kartan (symboltabellen `DEFAULT_DETAIL_SYMBOLS`), per ringens id. Ges till
 * `layoutOverprint` som `detailGaps`. Kartan indexeras första gången och sparas per `ParsedMap`.
 */
export function detailCircleGaps(map: ParsedMap, centers: readonly DetailCircle[], options?: DetailGapOptions): Record<string, CircleArc[]> {
  return computeDetailCircleGaps(map, centers, options);
}
/**
 * Ringarna att räkna detaljgap för: kontroller och mål, en per ringstorlek i banornas och alla kontrollers skalor (id =
 * `detailGapKey(kontroll, radie)`), med sträckornas vinklar på alla banor.
 */
export function detailCircleCenters(document: CourseSettingDocument, extraScales: readonly number[] = []): DetailCircle[] { return detailCircles(document, extraScales); }
/**
 * Detaljgapen för utskriften (ADR-0211 beslut 1): när "klipp över detaljer" är på, samma gap som editorns Worker räknar,
 * för alla ringar i banornas och alla kontrollers skalor och i kartornas egna skalor (`extraScales`, `SheetItem.printScale`).
 * Ges till `printSheetGroups` som `detailGaps`; av = undefined.
 */
export function printDetailGaps(document: CourseSettingDocument, map: ParsedMap, extraScales: readonly number[] = []): Record<string, CircleArc[]> | undefined {
  if (!document.event.circleCutting?.details) return undefined;
  return computeDetailCircleGaps(map, detailCircles(document, extraScales), { sprint: document.event.overprintStandard === "ISSPROM2019" });
}
/** Kontrollerna vars nummer kan placeras (för `computeNumberObstacles`): alla vanliga kontroller. */
export function numberObstaclePoints(document: CourseSettingDocument): { id: string; at: { x: number; y: number } }[] {
  return Object.values(document.controls).filter(control => control.kind === "NORMAL").map(control => ({ id: control.id, at: control.at }));
}
/** Kartans hinder för numren i utskriften (ADR-0211 beslut 4), som editorns Worker räknar dem. */
export function printNumberObstacles(document: CourseSettingDocument, map: ParsedMap): Record<string, NumberObstacles> {
  return computeNumberObstacles(map, numberObstaclePoints(document));
}
/** Ändringarna (`SET_CIRCLE_GAPS`) som gör detaljgapen fasta i kontrollernas ringavbrott, så att de följer med till .ppen. */
export function bakeDetailGaps(document: CourseSettingDocument, detailGaps: Readonly<Record<string, readonly CircleArc[]>>): CourseSettingEdit[] {
  return bakeDetailGapEdits(document, detailGaps);
}
/** Nästa lediga kodsiffra enligt numreringen. */
export function nextFreeCode(document: CourseSettingDocument): string { return nextUnusedCode(document); }

// Steg 63: kontrollbeskrivningar (description-*.ts, ur Purple Pen).
/** Alla symboler med ritning i en standard (för väljaren och ritningen), i Purple Pens ordning. */
export function descriptionSymbols(standard: DescriptionStandard): readonly DescriptionSymbol[] { return symbolsInStandard(standard); }
/**
 * Symbolerna som får stå i en ruta ("C"–"H"), i Purple Pens ordning; E visar E och sedan D (två objekt). Slagen "V"–"Z"
 * ger riktningsradernas symboler (mål "Z", passage "X").
 */
export function symbolsForBox(box: string, standard: DescriptionStandard): readonly DescriptionSymbol[] { return symbolsOfBox(box, standard); }
/** Kontrollbeskrivningen för en bana som figurer i mm (y nedåt): huvud, rader per kontroll, textrader, mål. */
export function layoutDescription(document: CourseSettingDocument, options: DescriptionLayoutOptions): DescriptionLayout { return layoutDescriptionFigures(document, options); }
/** Kontrollens beskrivning som text ("SÖ stenen, 1m hög") på valt språk, som Purple Pens textbeskrivning. */
export function describeControl(document: CourseSettingDocument, control: string, language: DescriptionLanguage): string {
  const found = document.controls[control];
  if (!found) throw new CourseSettingEditError("NOT_FOUND", `Kontrollen ${control} finns inte`);
  return new Textifier(descriptionContext(document, language)).createTextForControl(found, "");
}
/** Språken som symbolerna har namn och texter på (id och namnet på språket självt). */
export const DESCRIPTION_LANGUAGES: readonly { readonly id: string; readonly name: string }[] =
  symbolDb().data.languages.map(language => ({ id: language.id, name: language.name }));
export { controlBounds, moveDocumentPoints } from "./move-points";
export { documentMapBounds, mapForDocument, rotateDocument, toOriginalMap } from "./map-rotation";
// Träningsläget (ADR-0192): avsnitt, symbolfilter, korridor, fönster, sista säkra, stjärna, linje, keps och kartbitar.
export * from "./training-types";
export {
  FILTER_PRESETS, SYMBOL_GROUPS, filterShows, hiddenSymbolIds, isFullFilter, presetFilter, setSymbol, symbolCatalog, symbolGroup, symbolKey,
  toggleGroup, type SymbolCatalogEntry
} from "./training-symbols";
export {
  DEFAULT_TINT, EMPTY_TRAINING, areasFor, courseTrainingOf, drawTrainingMap, passesKey, trainingMapPasses, trainingOf
} from "./training-passes";
export {
  DEFAULT_BAND_METERS, chaikin, circlePolygon, controlSequences, metersToMm, sectionLegs, sectionRange, sectionRegion, unionRegion, type Region
} from "./training-regions";
export { TRAINING_LIMITS, cleanCourseTraining, cleanFilter } from "./training-edit";
export { TRAINING_ELEMENT, TRAINING_NAMESPACE } from "./training-ppen";
export { BINGO_CELL_SIZES, BINGO_LIMITS, bingoCellMm, bingoCells, bingoColumnName, type BingoCell } from "./bingo-grid";
export { SECTION_MARKER_TEXT, dashedGaps, pairLabels, sectionMarkerText } from "./training-overprint";
export { DEFAULT_PIECES, expandTrainingItems, starSpokes, trainingPieceSheets } from "./training-print";
export { mirrorFigures, mirrorPoint } from "./training-mirror";
export { TRAINING_TAGS, trainingTags, type TrainingTag } from "./training-tags";
// ADR-0212: nivåstödet (Grön … Svart), på begäran.
export {
  COURSE_LEVELS, isCourseLevel, levelFromClassNames, levelRank, type ControlLevelFeatures, type CourseLevel, type FeatureSize,
  type HandrailKind, type LegLevelFeatures, type LevelRank
} from "./level-types";
export { prepareLevelMap, type LevelMap } from "./level-map";
export { controlFeatures, legFeatures, type LevelControlInput, type LevelLegInput } from "./level-features";
export {
  ALL_LEVEL_RULES, CONTROL_RULES, EASIER_FROM, EASIER_RULES, EASIER_STEPS, judgeControl, judgeLeg, LEG_RULES, LEVEL_LIMITS, levelDeviation,
  type LevelDeviation, type LevelRuleId, type LevelValues, type LevelVerdict
} from "./level-rules";
export {
  assessLevel, carryCourseLevels, harderThan, levelChecks, levelControls, levelDeviations, levelLegPairs, suggestedCourseLevel,
  type LevelAssessment, type LevelDeviationRow, type LevelItem
} from "./level-course";
