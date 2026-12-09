import type { Texts } from "../lib/language";
import type { worldFileSv } from "./course-setting-world-file-sv";

/** The owner 2026-12-09: course setting File → map image with world file (Livelox and similar route analysis services). */
export const worldFileEn: Texts<typeof worldFileSv> = {
  open: "Export map as image with world file (Livelox)",
  help: "For Livelox and similar: the map as an image with a world file in the map's coordinate system (e.g. SWEREF 99 TM). " +
    "Without courses – Livelox draws the courses from IOF XML.",
  crs: (name: string) => `Coordinate system: ${name}.`,
  crsUnknown: (description: string) => `O-Tid does not know the map file's coordinate system (${description}); the world file uses it, ` +
    "so choose the right coordinate system in Livelox yourself.",
  noGeoreference: "The map has no georeference, so the image cannot get a world file. Georeference the map in OCAD or Mapper and upload it again.",
  noMap: "Upload the map file first.",
  locked: "The map file is locked for download, so the image with world file cannot be made here.",
  dpi: "Resolution",
  dpiOption: (dpi: number) => `${dpi} dpi`,
  format: "Format",
  formats: { png: "PNG (sharpest)", jpg: "JPG (smaller file)" },
  courses: "Courses",
  withoutCourses: "Without courses (default)",
  allControls: "All controls",
  size: (width: number, height: number) => `The image will be ${width} × ${height} px.`,
  reduced: (wanted: number, dpi: number) => `The map is too large for ${wanted} dpi in the browser; the resolution is lowered to ${dpi} dpi.`,
  download: "Download (zip)",
  zipHelp: "The zip file contains the image, the world file (.pgw or .jgw) with the same name and a short readme with the coordinate system.",
  drawing: (percent: number) => `Drawing the map … ${percent} %`,
  done: (fileName: string) => `${fileName} has been downloaded.`,
  failed: "The image could not be made. Try a lower resolution or JPG.",
  cancel: "Close"
};
