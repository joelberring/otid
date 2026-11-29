import type { Texts } from "../lib/language";
import type { startSv } from "./start-sv";

/** Steg F9: förstasidan på engelska (samma form som `startSv`). */
export const startEn: Texts<typeof startSv> = {
  metaTitle: "O-Tid – courses, maps and timing for orienteering",
  metaDescription: "Set courses, draw maps and time orienteering – from training night to competition. Free. "
    + "Start lists, results and split times without signing in.",
  titleLines: ["Courses, maps", "and timing"],
  lead: "For orienteering. Set courses, draw maps and keep time – from training night to competition. Free.",
  leadShort: "For orienteering. From training night to competition. Free.",
  createAccount: "Create account",
  signIn: "Sign in",
  toMyOtid: "Go to My O-Tid",
  nowTitle: "Ongoing",
  todayTitle: "Today",
  nextTitle: "Next",
  latestTitle: "Latest results",
  tonight: "Tonight",
  laterToday: "Later today",
  moreToday: count => count === 1 ? "1 more race today" : `${count} more races today`,
  allRaces: "All events",
  firstStart: time => `first start ${time}`,
  news: "News",
  allNews: "All news",
  all: "All",
  allUpcoming: "All upcoming",
  allResults: "All results",
  partsTitle: "What you do with O-Tid",
  parts: [
    { title: "Set courses", text: "Draw courses on your map, fork them and print.",
      alt: "Course setting in O-Tid: a course with start, controls and finish on an orienteering map, and the courses in a list beside it." },
    { title: "Draw maps", text: "Make and update orienteering maps in the browser.",
      alt: "The map editor in O-Tid: an orienteering map with the drawing tools and symbols beside it." },
    { title: "Keep time", text: "Read out cards, even without a connection. Results and live at once.",
      alt: "Readout in O-Tid: the verdict for a runner who has read out their card, with the station status and the latest readouts." }
  ],
  moreTitle: "More",
  mapBank: "Public map bank",
  about: "About O-Tid",
  newsPageTitle: "News from O-Tid",
  newsPageEmpty: "No news right now.",
  newsMetaDescription: "News about O-Tid: new features, events and news from the clubs."
};
