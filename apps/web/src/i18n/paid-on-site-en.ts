import type { Texts } from "../lib/language";
import { plural } from "./plural";
import type { paidOnSiteSv } from "./paid-on-site-sv";

export const paidOnSiteEn: Texts<typeof paidOnSiteSv> = {
  settingTitle: "Payment on site",
  settingLabel: "Payment on site",
  settingHelp: "Shows the box «Paid on site» in the participant card and at late entry. O-Tid stores no fees: they are invoiced in Eventor, " +
    "and the list «Added in O-Tid» under Results is the basis for those added here.",
  settingOn: "Payment on site is on.",
  settingOff: "Payment on site is off.",
  settingFailed: "The choice could not be saved. Try again.",
  checkbox: "Paid on site",
  paidBy: (when: string, by: string | null) => by ? `${when} by ${by}` : when,
  failed: "The payment could not be saved. Try again.",
  list: {
    title: "Added in O-Tid (for invoicing)",
    help: "Those added in O-Tid who are not in Eventor: late entries, direct entries at the readout, new ones from unknown cards and " +
      "self-registrations. Fees are invoiced in Eventor; this list is the basis for those added here.",
    refresh: "Refresh",
    loading: "Loading the list …",
    failed: "The list could not be loaded. Try again.",
    count: (shown: number, total: number) => shown === total ? plural(total, "participant", "participants")
      : `${shown} of ${plural(total, "participant", "participants")}`,
    noEventor: "The event has no Eventor link, so all participants were added in O-Tid.",
    imported: (count: number) => `${plural(count, "participant", "participants")} from Eventor or an imported file are not listed.`,
    unpaidOnly: "Unpaid only",
    download: "Download CSV",
    empty: "No participant was added in O-Tid.",
    headers: { name: "Name", club: "Club", className: "Class", card: "Card", added: "Added", how: "How", by: "By",
      state: "State", paid: "Paid on site" },
    sources: { LATE_ENTRY: "Late entry", READOUT: "Direct entry at the readout", UNKNOWN_CARD: "Unknown card, new participant",
      SELF: "Self-registration", MANUAL: "Manually" },
    self: "the participant",
    unknown: "–",
    struck: "Struck",
    didNotStart: "Did not start",
    fileName: "added-in-otid"
  }
};
