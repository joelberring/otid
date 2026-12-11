import type { Texts } from "../lib/language";
import { plural } from "./plural";
import type { raceFeesSv } from "./race-fees-sv";

const money = (minor: number) => `SEK ${(minor / 100).toLocaleString("en-GB", { minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  maximumFractionDigits: 2 })}`;

export const raceFeesEn: Texts<typeof raceFeesSv> = {
  money,
  settingsTitle: "Fees for entries made in O-Tid",
  settingsHelp: "Entries from Eventor have Eventor's fees. Anyone entered in O-Tid (late entry, entry at readout, self-registration, " +
    "new from an unknown card) gets the class fee here. Leave the amount empty for the default: the class's raised fee for late " +
    "entries in Eventor, otherwise the most common normal fee in the class plus the surcharge.",
  surcharge: "Late entry surcharge (whole race)",
  surchargeHelp: "Added to the default as a separate late entry fee. 0 = no surcharge.",
  rental: "Fee per rental card",
  rentalHelp: "When O-Tid knows the card is rented and the entry has no rental card from Eventor. 0 = no fee.",
  classHeaders: { className: "Class", base: "Default", own: "Own amount", applies: "Applies" },
  baseFrom: { ENTRIES: "most common in the class", CLASS_FILE: "class fee in the file", RACE: "most common in the race" },
  noBase: "no fee from Eventor",
  ownPlaceholder: "default",
  save: "Save fees",
  saved: "The fees are saved.",
  invalidAmount: "Write the amount in kronor, for example 120 or 70.50.",
  loading: "Loading the fees …",
  failed: "The fees could not be loaded or saved. Try again.",
  overview: {
    title: "Fees for Eventor",
    help: "Eventor invoices the clubs from the fees in the uploaded result file and ignores later changes in Eventor's invoicing. " +
      "Check the totals here before you upload the result file. Only those in the result file (with a result, also Did not start) are invoiced.",
    settingsHint: "The fee for entries made in O-Tid, the surcharge and rental cards are set under Settings → Entry deadline and payment.",
    fetchTitle: "Fetch the fees afterwards",
    fetchHelp: "For a race that was read in before O-Tid saved fees. Only the fees change; no participants are added or changed, and it " +
      "can be done again.",
    fromStored: "Fetch fees from saved Eventor files",
    storedCount: (count: number) => count === 0 ? "The race has no saved entry lists; fees from an Eventor update after today are still read."
      : `${plural(count, "saved entry list", "saved entry lists")}.`,
    fromEventor: "Fetch fees from Eventor",
    fileLabel: "Read fees from Eventor's entry list (IOF XML 3.0)",
    fileHelp: "In Eventor: Event administration → Entries → Export, IOF XML 3.0.",
    readFile: "Read the fees",
    chooseFile: "Choose a file first.",
    invalidFile: "The file could not be read.",
    applied: (matched: number, fees: number) => `${plural(fees, "fee", "fees")} saved for ${plural(matched, "entry", "entries")}.`,
    noSourceFees: "None of the sources had fees.",
    unmatched: (count: number, names: string) => `${plural(count, "entry", "entries")} in the source are not in the race: ${names}`,
    eventorProblem: "Eventor could not be reached with the race's key and event. See Settings → Eventor.",
    feesUnavailable: "The latest Eventor update got no fee list from Eventor. Fetch the fees here or read the entry list.",
    missingSource: (count: number) => `${plural(count, "entry", "entries")} from Eventor lack Eventor's fee and got the class default. ` +
      "Fetch the fees below.",
    none: (count: number) => `${plural(count, "participant", "participants")} in the result file have no fee. Set the class fee under Settings.`,
    lateWithdrawals: (count: number) => `${plural(count, "late withdrawal", "late withdrawals")} (should pay) are not in the result file ` +
      "and are not invoiced by Eventor.",
    clubHeaders: { club: "Club", count: "Count", total: "Total", paid: "Paid on site", left: "To invoice" },
    noClub: "(no club)",
    total: "Total",
    empty: "Nobody in the result file yet. Participants are included when they have a result (also Did not start).",
    perEntry: "Per participant",
    entryHeaders: { name: "Name", club: "Club", className: "Class", fees: "Fees", total: "Total", paid: "Paid", file: "In the file" },
    origin: { SOURCE: "", O_TID: "entered in O-Tid", MISSING_SOURCE: "default (Eventor's fee missing)", NONE: "no fee" },
    inFile: "Yes",
    notInFile: "No",
    lateWithdrawal: "late withdrawal",
    team: "team",
    late: "late entry",
    refresh: "Refresh"
  }
};
