import type { Texts } from "../lib/language";
import type { appearanceSv, labelSv } from "./course-setting-appearance-sv";

/** Engelska del 29: banans utseende, etiketten vid kontrollen och godkännandet av BL-förslaget. */
const thousands = (value: number) => Math.round(value).toLocaleString("en-GB").replace(/,/g, " ");
const STANDARD = { ISOM2017: "ISOM 2017-2", ISSPROM2019: "ISSprOM 2019-2" } as const;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const appearanceEn: Texts<typeof appearanceSv> = {
  heading: "Appearance",
  help: "Applies to all courses, on the map and in print. The ratios are against the standard's dimensions and follow along to Purple Pen.",
  presets: "Quick choices",
  preset: {
    standard: (standard: keyof typeof STANDARD) => `Standard (${STANDARD[standard]})`,
    enlarged: "Enlarged at 1:10 000 (youth and veterans)",
    "sprint-rings": "Larger circles: 6.0 mm as in sprint",
    "smaller-numbers": "Smaller numbers: 3.0 mm"
  },
  presetHelp: {
    standard: "Circles, lines and numbers at the standard's size.",
    enlarged: "ISOM 2017-2 (2.9.1): at 1:10 000 everything is enlarged to 150 %, the course overprint too. Recommended for the youngest and for veterans.",
    "sprint-rings": "The circle from ISSprOM 2019-2 on the forest map, e.g. for night. Outside ISOM 2017-2.",
    "smaller-numbers": "Like the codes in All controls. Below ISOM's 4.0 mm."
  },
  fields: { circleSize: "Circle size", lineWidth: "Line width", numberSize: "Number size" },
  paperLabel: { circleSize: "circle", lineWidth: "line", numberSize: "number" },
  ratio: "ratio",
  save: "Save",
  paper: (label: string, standard: string, actual: string) => standard === actual ? `${label} ${actual} mm` : `${label} ${standard} → ${actual} mm`,
  at: (scale: number) => `On paper at 1:${thousands(scale)}:`,
  outside: (min: number, max: number) => `Purple Pen allows ${min}–${max} mm.`,
  notNumber: "Write a number, e.g. 1.2.",
  scaling: "Scaling",
  scalings: { None: "None", RelativeToMap: "Relative to the map", RelativeTo15000: "Relative to 1:15 000" },
  scalingHelp: {
    None: "The same mm on paper at all print scales.",
    RelativeToMap: "The sizes follow the map's scale: enlarged when the map is printed at a larger scale.",
    RelativeTo15000: "The sizes apply at 1:15 000 and are enlarged at larger scales (150 % at 1:10 000), as in ISOM 2017-2."
  },
  autoLegGap: "Automatic gap at legs",
  autoLegGapHelp: "Where legs cross each other or pass close to a circle (mm, 0 = none).",
  legCircleGap: "Space between line and circle",
  legCircleGapHelp: "The legs end this far (mm on paper) outside circles, start and finish, so that the details at the control show (ISOM 2017-2, 705). Purple Pen has no space; it does not come along in .ppen.",
  circleGapsScaled: "The circle gaps follow the scaling",
  circleGapsScaledHelp: "That is how Purple Pen saves since 2017. Off in older files: the gaps are then taken from the largest saved scale.",
  numbersPerVariant: "Place the numbers for each variant separately",
  numbersPerVariantHelp: "Off: the numbers stand where the whole course has them, the same in course setting and in each variant's print. On: each variant "
    + "and map part gets the numbers placed by its own legs (moved numbers stay).",
  table: { scale: "Scale", courses: "Courses", circle: "Circle", line: "Line", number: "Number" },
  warningsHeading: "Outside the standard",
  warning: (field: "circle" | "line" | "number", scale: number, actual: string, expected: string, standard: keyof typeof STANDARD) =>
    `${{ circle: "The circle", line: "The line", number: "The number" }[field]} is ${actual} mm at 1:${thousands(scale)}; ${STANDARD[standard]} gives ${expected} mm.`,
  enlargementHint: "The map is printed at a larger scale than 1:15 000 without enlargement. Choose Relative to 1:15 000 for ISOM's 150 %.",
  noWarnings: (standard: keyof typeof STANDARD) => `The dimensions follow ${STANDARD[standard]}.`,
  scaleText: (scale: number) => `1:${thousands(scale)}`
};

export const labelEn: Texts<typeof labelSv> = {
  heading: "At the control",
  help: "What is shown by the circle on the map for this course.",
  kinds: {
    SEQUENCE: "Number", CODE: "Code", SEQUENCE_AND_CODE: "Number and code", SCORE: "Points", CODE_AND_SCORE: "Code and points",
    SEQUENCE_AND_SCORE: "Number and points"
  },
  sameFor: "Do the same on",
  relays: (n: number) => `all relay courses (${n})`,
  all: (n: number) => `all courses (${n})`,
  done: (n: number) => n === 0 ? "All already had it." : `${count(n, "course was", "courses were")} changed.`
};

