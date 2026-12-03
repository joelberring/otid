import type { Texts } from "../lib/language";
import type { mapMergeGuideSv } from "./map-merge-guide-sv";

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** English: the guide «Merge several maps into one». */
export const mapMergeGuideEn: Texts<typeof mapMergeGuideSv> = {
  heading: "Guide: merge several maps into one",
  intro: "Several maps from different times (OCAD or Mapper) become one map in ISSprOM 2019-2. Each map is loaded into its own stage, "
    + "the symbols are translated to the new norm, the seams are joined, the contours are made again from the laser for the whole area and "
    + "the gaps between the maps are filled with a base map. The guide remembers where you are in this browser.",
  show: "Show the steps",
  hide: "Hide the steps",
  marks: { done: "Done", current: "You are here", todo: "Comes later" },
  stepLabel: (number: number, name: string, mark: string) => `Step ${number} of 8: ${name} (${mark})`,
  stepNames: { target: "The goal: a sprint map", stages: "One stage per map and gap", load: "Load the maps", seams: "Join the seams",
    height: "Contours from the laser", gaps: "Fill the gaps", norm: "Fix to the sprint norm", review: "Review and check in the field" },
  markDone: "Mark as done",
  markUndo: "Not done",
  finished: "Done. The map is merged; go on drawing and checking as usual.",
  restart: "Restart the guide",
  target: {
    ok: (scale: number) => `The map is a sprint map in ISSprOM 2019-2, 1:${scale.toLocaleString("en-GB")}.`,
    wrong: "The map is not in the sprint norm ISSprOM 2019-2. Create a new, empty map with the sprint template (1:4 000 or 1:3 000) under "
      + "Maps › New map, with an area that covers all the maps, and open the guide there.",
    why: "The maps are loaded into this map and get its symbols. None of the source maps is changed."
  },
  stages: {
    help: "Draw a stage where each map shall apply, and one for each gap between the maps. Where two maps overlap: let the newest "
      + "apply and put the boundary along a street or a building wall, where the seam shows least. The stages' edges should meet.",
    count: (count: number) => count === 0 ? "No stages yet." : `${n(count, "stage", "stages")} in the map.`,
    areas: "To Sub-areas",
    tip: "Tip: open a source map in «Load a vector file or OpenStreetMap» without adding it; the proposal shows on the map where that map ends."
  },
  load: {
    help: "Load the newest map first. Choose the map file for the stage: the symbols are translated (the older Swedish sprint numbering and "
      + "OCAD's variants), everything outside the stage is clipped away and the contours are left to the laser. Check the layers without a "
      + "suggestion, fit the map to what is already there (Fit to the map) and add it.",
    choose: "Choose map file",
    open: (name: string) => `${name} is loaded and clipped to the stage. Go through the layers in «Load a vector file or OpenStreetMap» and add it.`,
    show: "Show the layers",
    placed: (file: string, year: number | undefined, objects: number) => `${file}${year ? ` (${year})` : ""}: ${n(objects, "object", "objects")}`,
    gap: "Gap (no map)",
    notGap: "Not a gap",
    isGap: "Gap: filled in step 6",
    revise: (year: number) => `Set the stage's date to ${year}`,
    revised: (date: string) => `Revised ${date}`,
    forget: "Forget",
    left: (count: number) => `${n(count, "stage has", "stages have")} no map and ${count === 1 ? "is" : "are"} not marked as a gap.`
  },
  seams: {
    help: "Lines, areas and points with the same symbol that meet across the boundary between two stages are joined: road edges, fences and "
      + "walls become whole lines, paved areas and green become one area, and the same tree or boulder is kept once. What finds no partner is listed.",
    tolerance: (metres: number) => `Distance joined: ${metres} m`,
    find: "Find seams",
    finding: "Searching …",
    found: (lines: number, areas: number, points: number) => `${n(lines, "line", "lines")} to join, ${n(areas, "area", "areas")} to merge, ${n(points, "duplicate", "duplicates")} at the boundary.`,
    open: (count: number) => count ? `${n(count, "place", "places")} at a boundary without a partner: look at them afterwards (draw by hand).` : "",
    apply: (count: number) => `Join (${n(count, "change", "changes")}, one step to undo)`,
    nothing: "Nothing to join.",
    applied: (count: number) => `${n(count, "change", "changes")} made. Ctrl+Z undoes.`,
    needStages: "The seams are joined between stages: draw at least two stages first."
  },
  height: {
    help: "The maps have contours from different times and with different intervals. Make one contour picture from the laser for the whole map: run "
      + "the guide «from laser data to base map» above for the Whole map. When the draft shows: press «Only the contours» and add it.",
    only: "Only the contours in the draft",
    all: "All layers in the draft again",
    noDraft: "The button applies when a draft from the laser is shown.",
    shown: (kept: number) => `The draft shows only the contours (${n(kept, "object", "objects")}).`
  },
  gaps: {
    help: "The gaps between the maps get a base map: run the guide «from laser data to base map» above for the stage. When the draft shows: "
      + "press «Without the contours» (the contours are already in the map) and add it. Then mark the stage as ready for field checking.",
    list: (names: string) => `Gaps: ${names}.`,
    none: "No stages are marked as gaps.",
    without: "Without the contours in the draft"
  },
  norm: {
    help: "Under Review › Fix to the sprint norm: the symbols against the norm, edge around buildings, stairs, private ground around blocks of flats, "
      + "marsh and paths in built-up areas, duplicates and large areas (areas merged at the seams can become too large). Then run the norm check.",
    go: "To Fix to the sprint norm"
  },
  review: {
    help: "Turn on «Colour the sub-areas by when they were revised» under Review › Sub-areas (the colour shows how old each part is) and go through the seams, the gaps and the oldest parts. "
      + "A field print with a grid is under Base map › Material for freehand drawing. Set the stage's date when it has been checked."
  }
};
