import type { Texts } from "../lib/language";
import type { StoragePauseTexts } from "./storage-pause-sv";

export const storagePauseEn: Texts<StoragePauseTexts> = {
  paused: "The server is almost full right now, so new maps and large imports are paused. What you already have works as usual.",
  accountFull: (usedMb: number, limitMb: number, projectMb: number) => `Your storage is full: ${usedMb} of ${limitMb} MB used ` +
    `(map projects ${projectMb} MB). New maps and large imports are paused until you remove something or a superadmin raises your limit. ` +
    "Drawing in your maps works as usual."
};
