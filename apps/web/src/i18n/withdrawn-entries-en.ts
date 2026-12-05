import type { Texts } from "../lib/language";
import { plural } from "./plural";
import type { withdrawnEntriesSv } from "./withdrawn-entries-sv";

export const withdrawnEntriesEn: Texts<typeof withdrawnEntriesSv> = {
  deadline: {
    title: "Ordinary entry deadline",
    help: "Runners who withdraw before the deadline are removed entirely. Runners who withdraw after it still pay and become late " +
      "withdrawals: they are not shown in any list but stay under Results → After the race → Late withdrawals. Decided by when O-Tid " +
      "sees the withdrawal. Empty = one week before the race at 23.59.",
    date: "Date",
    time: "Time",
    save: "Save",
    clear: "Use one week before",
    inUse: (when, source) => source === "DEFAULT" ? `In use now: ${when} – one week before the race.` : `In use now: ${when}.`,
    saved: "The entry deadline is saved.",
    invalid: "Enter a date and a time (HH.MM).",
    failed: "The entry deadline could not be saved. Try again."
  },
  review: {
    rule: (when, source) => `Before race day, runners who withdrew before the entry deadline (${when}${
      source === "DEFAULT" ? ", one week before the race" : ""}) are removed and those who withdrew after it become late withdrawals – ` +
      "they pay, are not shown in the lists but stay under Results. Choose per runner. From race day it becomes did not start.",
    raceDay: "Becomes did not start. The participant and the history stay.",
    choiceLabel: name => `What happens to ${name}?`,
    choice: { STRIKE: "Remove", LATE: "Late withdrawal" },
    action: { STRIKE: "Removed (withdrew before the entry deadline)", LATE: "Late withdrawal (withdrew after the entry deadline – pays)" },
    card: { REACTIVATED: "The card is linked again.", TAKEN: "The card is used by someone else: restored without a card.", NONE: "" },
    variant: { KEPT: "Keeps the variant.", NEW: "The variant no longer exists: gets a new one like a late entry.", NONE: "" },
    clearsDidNotStart: "Did not start is removed."
  },
  panel: {
    title: count => `Withdrawn before the race (${count})`,
    help: "These have been did not start since before race day and are shown as Did not start in the result list. Remove those who " +
      "withdrew before the entry deadline; those who withdrew after it pay and become late withdrawals. Both are hidden in all lists " +
      "and exports. Cannot be undone here.",
    sources: { EVENTOR: "Withdrawn in Eventor", MANUAL: "Did not start by hand" },
    when: (when, source) => `${source} ${when}`,
    suggested: { STRIKE: "Before the deadline", LATE: "After the deadline" },
    strike: "Remove",
    late: "Late withdrawal",
    keep: "Keep as did not start",
    confirm: action => `${action} – cannot be undone`,
    cancel: "Cancel",
    done: { STRIKE: name => `${name} is removed.`, LATE: name => `${name} is a late withdrawal.`, KEEP: name => `${name} stays as did not start.` },
    stale: "The runner has changed since the list was fetched. The list is updated.",
    failed: "Could not save. Try again.",
    loadFailed: "Withdrawn before the race could not be fetched.",
    notice: count => `${plural(count, "runner", "runners")} have been did not start since before the race. Remove them or make them late withdrawals under Entries.`,
    open: "Open Entries"
  },
  late: {
    title: "Late withdrawals (pay)",
    help: "Withdrew after the entry deadline. Not shown in start lists, results, the readout or the exports (like a removed runner), but " +
      "they pay: the fee is invoiced in Eventor.",
    refresh: "Refresh",
    loading: "Fetching the list …",
    failed: "The list could not be fetched. Try again.",
    count: count => plural(count, "late withdrawal", "late withdrawals"),
    download: "Download CSV",
    empty: "No late withdrawals.",
    headers: { name: "Name", club: "Club", className: "Class", card: "Card", seen: "Withdrew", source: "Source", paid: "Paid on site" },
    sources: { EVENTOR: "Eventor update", MANUAL: "Did not start by hand" },
    unknown: "–",
    fileName: "late-withdrawals"
  }
};
