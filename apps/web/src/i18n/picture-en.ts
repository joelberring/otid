import type { Texts } from "../lib/language";
import type { pictureSv } from "./picture-sv";

/** Step F5: the club's, event's and map project's own picture. */
export const pictureEn: Texts<typeof pictureSv> = {
  noImage: "No picture yet",
  alt: name => `Picture: ${name}`,
  title: { club: "Club picture", event: "Picture on the event page", "map-project": "Map project picture" },
  help: {
    club: "Optional. A logo, your own photo or a map excerpt. Shown to everyone wherever the club is shown.",
    event: "Optional. Your own photo, a logo or a map excerpt. A picture of the whole map is shown only after the event.",
    "map-project": "An excerpt of the map, your own photo or a logo. Without your own picture an automatic picture of the map is shown. Shown wherever the map project is shown."
  },
  choose: "Choose picture",
  change: "Change picture",
  remove: "Remove picture",
  excerpt: "Use an excerpt of the map",
  excerptHelp: "Move and zoom the map until it shows what you want as the picture. Then you crop the excerpt.",
  excerptTake: "Take the excerpt",
  excerptNotReady: "The map is not drawn yet. Wait a moment and try again.",
  cropTitle: "Crop the picture",
  cropHelp: "Drag the picture to move it and zoom with the slider. The picture is saved in 4:3.",
  zoom: "Zoom",
  preview: "Preview of the excerpt",
  fullMap: "The picture shows the competition map",
  fullMapHelp: "It is then shown only to the organisers until the event is over or the day has passed. The course must never be visible on the picture before the event.",
  hiddenNow: "The picture shows the competition map and is shown to others than the organisers only when the event is over.",
  shownNow: "The picture shows the competition map. The event is over, so everyone can see it.",
  save: "Save picture",
  saving: "Saving …",
  cancel: "Cancel",
  saved: "The picture is saved.",
  removed: "The picture is removed.",
  confirmRemove: "Remove the picture?",
  unreadable: "The picture could not be read. Choose a JPEG, PNG or WebP picture.",
  tooLarge: "The picture is too large even when scaled down. Zoom in or choose another picture.",
  failed: "The picture could not be saved. Try again.",
  forbidden: "You may not change the picture here.",
  loading: "Reading the picture …",
  automatic: "Automatic picture of the map. It is redrawn when the map has changed. Choose your own picture to replace it.",
  automaticPending: "When the map has content, a picture of it is drawn automatically. You can also choose your own.",
  chooseOwn: "Choose own picture",
  useAutomatic: "Use automatic picture",
  confirmAutomatic: "Remove your own picture and use an automatic picture of the map?",
  automaticChosen: "Your own picture is removed. The map project shows an automatic picture of the map."
};
