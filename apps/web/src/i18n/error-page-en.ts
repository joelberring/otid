import type { Texts } from "../lib/language";
import type { errorPageSv } from "./error-page-sv";

/** The error pages: something unexpected went wrong in the browser. */
export const errorPageEn: Texts<typeof errorPageSv> = {
  title: "Something went wrong",
  body: "The page could not be shown. What you have already saved is still there. Try again, or go back to the start page.",
  retry: "Try again",
  home: "To the start page",
  code: (digest: string) => `Error code: ${digest}`,
  notFoundTitle: "The page does not exist",
  notFoundBody: "The address does not lead to a page in O-Tid. It may be mistyped, or the page has been removed.",
  myOtid: "My O-Tid"
};
