import type { Texts } from "../lib/language";
import type { appLinksSv } from "./app-links-sv";

/** Links in the app: the question before leaving a page with something running. */
export const appLinksEn: Texts<typeof appLinksSv> = {
  leave: "Something is running on this page, for example a connected station or changes that are not saved. Leave the page anyway?"
};
