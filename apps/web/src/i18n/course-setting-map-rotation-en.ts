/** ADR-0223 part 3 (owner 2026-11-30): "Straighten the map" in course setting. */
import type { Texts } from "../lib/language";
import type { mapRotationSv } from "./course-setting-map-rotation-sv";

const degrees = (value: number) => `${Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°`;

export const mapRotationEn: Texts<typeof mapRotationSv> = {
  heading: "Straighten the map",
  help: "The map file is not changed. The courses turn with the map; the export to Livelox gets the controls' real coordinates.",
  measuring: "Measuring the north lines …",
  lines: (value: number) => Math.abs(value) < 0.05 ? "The north lines in the map file are vertical."
    : `The north lines lean ${degrees(value)} ${value > 0 ? "clockwise" : "counter-clockwise"}.`,
  noLines: "The map has no north lines (symbol 601).",
  magnetic: (value: number) => `Suggestion from the georeference: ${degrees(value)} ${value > 0 ? "counter-clockwise" : "clockwise"} towards today's magnetic north.`,
  noSuggestion: "No suggestion; enter the angle by hand.",
  rotated: (value: number) => `The map is shown straightened ${degrees(value)} ${value > 0 ? "counter-clockwise" : "clockwise"}.`,
  angle: "Turn the map (degrees counter-clockwise, at most ±20)",
  angleHelp: "One decimal. Positive turns counter-clockwise, so north lines leaning clockwise become vertical.",
  run: "Straighten the map",
  remove: "Remove the straightening",
  invalid: "The angle must be a number between −20 and 20.",
  locked: "The map file is protected against download and shown as an image; it cannot be straightened here.",
  noMap: "No map file is loaded.",
  done: (value: number) => `The map and the courses are turned ${degrees(value)}. It can be undone.`,
  removed: "The straightening is removed; the map and the courses are as in the map file."
};
