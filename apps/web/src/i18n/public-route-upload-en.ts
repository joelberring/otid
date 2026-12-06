import type { Texts } from "../lib/language";
import type { publicRouteUploadSv } from "./public-route-upload-sv";

export const publicRouteUploadEn: Texts<typeof publicRouteUploadSv> = {
  open: "Upload GPS track (GPX)",
  help: "The track is linked to the runner and shown to everyone in the route choices. Only the time between start and finish is shown.",
  file: "GPX file",
  fileHelp: "The file from the watch or the app (at most 8 MB).",
  upload: "Upload",
  saving: "Uploading …",
  chooseFile: "Choose a GPX file.",
  saved: (covered, legs) => legs === 0
    ? "The track is saved. It is linked to the legs when the runner has times."
    : `The track is saved and covers ${covered} of ${legs} legs.`,
  coversNothing: (route, run) =>
    "The track is saved but covers no leg. Check that the file is from the right day and that the watch's time is correct" +
    (route && run ? `: the track runs ${route}, the race ${run}.` : route ? `: the track runs ${route}.` : ".") +
    " Contact the organiser if the track should be replaced.",
  showRoutes: "See the route choices in the split analysis",
  errors: {
    exists: "The runner already has a GPS track. Contact the organiser if it is wrong.",
    invalid: "The file is not a GPX route that can be read.",
    noTimes: "The track has no times. Upload the GPX file from the watch or the app, not a drawn route.",
    tooLarge: "The file is too large (at most 8 MB).",
    rateLimited: "Too many uploads right now. Try again in a while.",
    notFound: "The runner has no published result to link the track to.",
    failed: "The track could not be saved. Try again."
  }
};
