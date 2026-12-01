/**
 * ADR-0223 del 3 (ägaren 2026-11-30): «Räta upp kartan». Banläggningen visar kartan vriden `event.mapRotation` (kartfilen
 * ändras inte, se `rotateParsedMap`), och allt i dokumentet ligger i den vridna kartans mm. När vinkeln sätts, ändras eller
 * tas bort vrids banorna en gång med kartan (`SET_MAP_ROTATION`, ett steg som kan ångras). Exporterna vrider tillbaka till
 * originalkartans mm (`toOriginalMap`) där filen ska passa med kartfilen (Purple Pen) eller koordinaterna räknas.
 */
import {
  MAP_ROTATION_MAX_DEGREES, rotateParsedMap, rotatePoint, unrotatePoint, type MapRotation, type ParsedMap, type Point
} from "@o-tid/map-file";
import type { LayoutArc, LayoutSheet, PrintLayout } from "./print-layouts";
import type { LayoutState } from "./print-layout-states";
import type { CourseTraining, TrainingSettings } from "./training-types";
import type { CircleGap, ControlPoint, CourseSettingDocument, MapRect, PrintArea, SpecialObject } from "./types";
import { CourseSettingEditError } from "./types";

const round = (value: number, decimals: number) => { const factor = 10 ** decimals; return Math.round(value * factor) / factor; };
const normalize = (degrees: number) => round((((degrees % 360) + 360) % 360), 6) % 360;

/** Hur ett dokument flyttas: punkterna och vinklarna (grader moturs att lägga till). */
interface Transform { readonly point: (point: Point) => Point; readonly degrees: number }

/** Specialobjekt som står på papperet (rutor med två hörn eller ankare): flyttas utan att vridas. */
const PAPER_SPECIALS = new Set(["text", "image", "rectangle", "ellipse", "descriptions"]);
/** Kontroller och specialobjekt vars vinkel följer kartan även när ingen är satt (passager). */
const CROSSINGS = new Set(["CROSSING_POINT"]);

function rectOf(area: MapRect, transform: Transform, keepSize: boolean): MapRect {
  if (keepSize) {
    const center = transform.point({ x: (area.minX + area.maxX) / 2, y: (area.minY + area.maxY) / 2 });
    const halfWidth = (area.maxX - area.minX) / 2, halfHeight = (area.maxY - area.minY) / 2;
    return { minX: round(center.x - halfWidth, 4), minY: round(center.y - halfHeight, 4), maxX: round(center.x + halfWidth, 4), maxY: round(center.y + halfHeight, 4) };
  }
  // Den vridna rektangelns omslutande rektangel, så att inget av utsnittet faller bort.
  const corners = [{ x: area.minX, y: area.minY }, { x: area.maxX, y: area.minY }, { x: area.maxX, y: area.maxY }, { x: area.minX, y: area.maxY }].map(transform.point);
  return { minX: round(Math.min(...corners.map(p => p.x)), 4), minY: round(Math.min(...corners.map(p => p.y)), 4),
    maxX: round(Math.max(...corners.map(p => p.x)), 4), maxY: round(Math.max(...corners.map(p => p.y)), 4) };
}

/** Tryckytan: ett utsnitt lika stort som papperet behåller storleken, annars den omslutande rektangeln. */
const areaOf = (area: PrintArea, t: Transform): PrintArea => area.rect ? { ...area, rect: rectOf(area.rect, t, area.restrictToPageSize) } : area;
const areas = (record: Readonly<Record<string, PrintArea>> | undefined, t: Transform) =>
  record ? Object.fromEntries(Object.entries(record).map(([key, area]) => [key, areaOf(area, t)])) : undefined;
const mapValues = <T, U>(record: Readonly<Record<string, T>>, map: (value: T) => U): Record<string, U> =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value)]));

const turnGap = <T extends CircleGap | LayoutArc>(gap: T, t: Transform): T =>
  ({ ...gap, startDegrees: normalize(gap.startDegrees + t.degrees), endDegrees: normalize(gap.endDegrees + t.degrees) });

function controlOf(control: ControlPoint, t: Transform): ControlPoint {
  const orientation = control.orientation !== undefined || CROSSINGS.has(control.kind) ? normalize((control.orientation ?? 0) + t.degrees) : undefined;
  return { ...control, at: t.point(control.at), ...(orientation !== undefined ? { orientation } : {}),
    ...(control.circleGaps ? { circleGaps: control.circleGaps.map(gap => turnGap(gap, t)) } : {}) };
}

function specialOf(special: SpecialObject, t: Transform): SpecialObject {
  if (PAPER_SPECIALS.has(special.kind) && special.points.length > 0) {
    // Rutan flyttas med sitt första hörn (som en text på papperet): storleken och riktningen står kvar.
    const first = special.points[0]!, moved = t.point(first), dx = moved.x - first.x, dy = moved.y - first.y;
    return { ...special, points: special.points.map(point => ({ x: round(point.x + dx, 4), y: round(point.y + dy, 4) })) };
  }
  const orientation = special.orientation !== undefined || special.kind === "optional-crossing-point" ? normalize((special.orientation ?? 0) + t.degrees) : undefined;
  return { ...special, points: special.points.map(t.point), ...(orientation !== undefined ? { orientation } : {}) };
}

function sheetOf(sheet: LayoutSheet, t: Transform): LayoutSheet {
  const partPrintAreas = areas(sheet.partPrintAreas, t);
  return { ...sheet, ...(sheet.printArea ? { printArea: areaOf(sheet.printArea, t) } : {}), ...(partPrintAreas ? { partPrintAreas } : {}),
    ...(sheet.numbers ? { numbers: mapValues(sheet.numbers, point => point === null ? null : t.point(point)) } : {}) };
}

const sheetsOf = (sheets: Readonly<Record<string, Readonly<Record<string, LayoutSheet>>>>, t: Transform) =>
  mapValues(sheets, perCourse => mapValues(perCourse, sheet => sheetOf(sheet, t)));

const layoutOf = (layout: PrintLayout, t: Transform): PrintLayout =>
  layout.circleGaps ? { ...layout, circleGaps: mapValues(layout.circleGaps, gaps => gaps.map(gap => turnGap(gap, t))) } : layout;

function stateOf(state: LayoutState, t: Transform): LayoutState {
  return { ...state, ...(state.layouts ? { layouts: state.layouts.map(layout => layoutOf(layout, t)) } : {}),
    ...(state.layoutSheets ? { layoutSheets: sheetsOf(state.layoutSheets, t) } : {}),
    mainAreas: mapValues(state.mainAreas, value => {
      const partPrintAreas = areas(value.partPrintAreas, t);
      return { ...value, ...(value.printArea ? { printArea: areaOf(value.printArea, t) } : {}), ...(partPrintAreas ? { partPrintAreas } : {}) };
    }),
    ...(state.allControlsArea ? { allControlsArea: areaOf(state.allControlsArea, t) } : {}) };
}

function trainingOf(training: TrainingSettings, t: Transform): TrainingSettings {
  const course = (value: CourseTraining): CourseTraining => ({ ...value,
    ...(value.line ? { line: { ...value.line, points: value.line.points.map(t.point) } } : {}),
    // Bingons rutnät följer papperet: området flyttas utan att vridas.
    ...(value.bingo ? { bingo: { ...value.bingo, area: rectOf(value.bingo.area, t, true) } } : {}) });
  return { ...training, courses: mapValues(training.courses, course),
    areas: mapValues(training.areas, area => ({ ...area, polygon: area.polygon.map(t.point) })),
    attackPoints: mapValues(training.attackPoints, point => ({ ...point, at: t.point(point.at) })) };
}

/** Hela dokumentet genom `t`: kontroller, nummer, sträckor, specialobjekt, tryckytor, layouternas ark, träningen m.m. */
function transformDocument(document: CourseSettingDocument, t: Transform): CourseSettingDocument {
  const event = document.event;
  const printArea = event.printArea ? areaOf(event.printArea, t) : undefined;
  const changed = {
    ...(printArea ? { printArea } : {}),
    ...(event.layouts ? { layouts: event.layouts.map(layout => layoutOf(layout, t)) } : {}),
    ...(event.layoutSheets ? { layoutSheets: sheetsOf(event.layoutSheets, t) } : {}),
    ...(event.layoutStates ? { layoutStates: event.layoutStates.map(state => stateOf(state, t)) } : {}),
    ...(event.routeHints ? { routeHints: mapValues(event.routeHints, hint => ({ from: t.point(hint.from), to: t.point(hint.to),
      lines: hint.lines.map(line => line.map(t.point)) })) } : {}),
    ...(event.acceptedChecks ? { acceptedChecks: mapValues(event.acceptedChecks, check => ({ ...check, at: mapValues(check.at, t.point) })) } : {})
  };
  return {
    ...document,
    event: { ...event, ...changed },
    controls: mapValues(document.controls, control => controlOf(control, t)),
    courseControls: mapValues(document.courseControls, item => item.numberAt ? { ...item, numberAt: t.point(item.numberAt) } : item),
    legs: mapValues(document.legs, leg => ({ ...leg, bends: leg.bends.map(t.point), ...(leg.flaggingAt ? { flaggingAt: t.point(leg.flaggingAt) } : {}) })),
    courses: document.courses.map(course => {
      const partPrintAreas = areas(course.partPrintAreas, t);
      return { ...course, ...(course.printArea ? { printArea: areaOf(course.printArea, t) } : {}), ...(partPrintAreas ? { partPrintAreas } : {}) };
    }),
    specialObjects: document.specialObjects.map(special => specialOf(special, t)),
    ...(document.training ? { training: trainingOf(document.training, t) } : {})
  };
}

/** Punkten flyttad från kartan vriden `from` till kartan vriden `to` (saknas = originalkartan), avrundad till 0,1 µm. */
export function movePointBetween(point: Point, from: MapRotation | undefined, to: MapRotation | undefined): Point {
  const original = from ? unrotatePoint(point, from) : point;
  const moved = to ? rotatePoint(original, to) : original;
  return { x: round(moved.x, 4), y: round(moved.y, 4) };
}

/** Dokumentet flyttat från kartan vriden `from` till kartan vriden `to`; `event.mapRotation` blir `to`. */
export function rotateDocument(document: CourseSettingDocument, from: MapRotation | undefined, to: MapRotation | undefined): CourseSettingDocument {
  const degrees = (to?.degrees ?? 0) - (from?.degrees ?? 0);
  const moved = from?.degrees === to?.degrees && from?.pivot.x === to?.pivot.x && from?.pivot.y === to?.pivot.y ? document
    : transformDocument(document, { point: point => movePointBetween(point, from, to), degrees });
  const event: Record<string, unknown> = { ...moved.event };
  if (to && to.degrees !== 0) event.mapRotation = { degrees: to.degrees, pivot: { ...to.pivot } };
  else delete event.mapRotation;
  return { ...moved, event: event as CourseSettingDocument["event"] };
}

/**
 * Dokumentet i originalkartans mm (för exporter som ska passa med kartfilen: Purple Pen, OCAD-kontrollerna, GPX). Utan
 * vridning samma dokument.
 */
export function toOriginalMap(document: CourseSettingDocument): CourseSettingDocument {
  const rotation = document.event.mapRotation;
  return rotation ? rotateDocument(document, rotation, undefined) : document;
}

/** Vridningen i ett `SET_MAP_ROTATION`, kontrollerad: högst ±20°, två decimaler, ändliga tal. */
export function validMapRotation(value: unknown): MapRotation | null {
  if (value === null) return null;
  const rotation = value as MapRotation;
  if (typeof rotation !== "object" || typeof rotation.degrees !== "number" || !Number.isFinite(rotation.degrees)
    || Math.abs(rotation.degrees) > MAP_ROTATION_MAX_DEGREES || typeof rotation.pivot !== "object" || rotation.pivot === null
    || !Number.isFinite(rotation.pivot.x) || !Number.isFinite(rotation.pivot.y)) {
    throw new CourseSettingEditError("INVALID", `Kartans vridning är högst ${MAP_ROTATION_MAX_DEGREES}° åt vardera hållet`);
  }
  const degrees = round(rotation.degrees, 2);
  return degrees === 0 ? null : { degrees, pivot: { x: round(rotation.pivot.x, 4), y: round(rotation.pivot.y, 4) } };
}

/** Kartan som banläggningen visar den: vriden med `event.mapRotation` (kartfilen ändras inte). */
export function mapForDocument(map: ParsedMap, document: Pick<CourseSettingDocument, "event">): ParsedMap {
  return rotateParsedMap(map, document.event.mapRotation);
}

/**
 * Kartans yta för banläggningen: kartfilens yta (ur tävlingens kartfil) gäller bara utan vridning; med vridning den vridna
 * kartans (`mapForDocument(…).bounds`), som skiljer sig från den vridna rektangeln.
 */
export function documentMapBounds(fileBounds: MapRect | undefined, document: Pick<CourseSettingDocument, "event">, rotatedMap?: Pick<ParsedMap, "bounds"> | null)
  : MapRect | undefined {
  if (!document.event.mapRotation) return fileBounds ?? rotatedMap?.bounds ?? undefined;
  return rotatedMap?.bounds ?? undefined;
}
