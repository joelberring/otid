import type { Texts } from "../lib/language";
import type { directEntriesSv } from "./direct-entries-sv";

export const directEntriesEn: Texts<typeof directEntriesSv> = {
  tab: "Direct entries",
  title: "Direct entries",
  help: "Those who entered themselves on the day of the event, by course and variant. Write the name on a map with the same course and variant and put it at the start.",
  off: "Direct entries do not count the maps (Settings → Self-registration). The list still shows the direct entries.",
  stockTitle: "Maps left",
  source: {
    BACKS: "Printed maps are counted from the latest print of the backs.",
    BUNDLE: "Printed maps are counted from the latest print of the map bundle list.",
    PLAN: "No print is saved: printed maps are counted from the current plan, and the count does not go down until the map bundle list or the backs are printed here."
  },
  course: "Course", variant: "Variant", printed: "Printed", runners: "Entered", left: "Left",
  map: "Map", number: "No", name: "Name", club: "Club", className: "Class", card: "Card", start: "Start", registered: "Entered",
  freeStart: "Free start",
  empty: "No direct entries yet.",
  count: count => count === 1 ? "1 direct entry" : `${count} direct entries`,
  print: "Print the list",
  refresh: "Refresh"
};
