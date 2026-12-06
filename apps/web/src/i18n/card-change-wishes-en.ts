import type { Texts } from "../lib/language";
import type { cardChangeWishesSv } from "./card-change-wishes-sv";

export const cardChangeWishesEn: Texts<typeof cardChangeWishesSv> = {
  form: {
    title: "Report a card change",
    open: "Running with another card? Report a card change",
    intro: "Write your name and the number of the new card. The secretariat changes the card for you.",
    name: "Name",
    club: "Club (optional)",
    className: "Class (optional)",
    chooseClass: "Choose class",
    currentCard: "Current card (optional)",
    newCard: "New card",
    cardHelp: "The digits on the card, for example 8123456.",
    message: "Message (optional)",
    submit: "Send",
    saving: "Sending …",
    trap: "Leave empty",
    privacy: "Only the organiser sees the request.",
    privacyLink: "About personal data",
    receipt: "Thank you, the secretariat sees your request.",
    receiptCard: (card: string) => `New card: ${card}.`,
    again: "Report another card change",
    errors: {
      name: "Write your name (at most 120 characters).",
      club: "The club may be at most 80 characters and contain letters.",
      classId: "Choose a class in the list.",
      currentCardNumber: "Write the current card in digits (1–9 999 999), or leave it empty.",
      newCardNumber: "Write the new card in digits (1–9 999 999). It must differ from the current one.",
      message: "The message may be at most 300 characters.",
      closed: "Card changes cannot be reported here right now. Contact the secretariat.",
      rateLimited: "Too many requests in a short time. Wait a few minutes and try again.",
      failed: "The request could not be sent. Try again."
    }
  },
  setting: {
    title: "Card change",
    label: "Runners can report a card change on the race page",
    help: "A short form on the public race page (no sign-in) up to and including the race day when the race is published. " +
      "The requests are listed under Entries while this is on; nothing changes for the runner until you change the card.",
    on: "Card change requests are on.",
    off: "Card change requests are off.",
    failed: "The choice could not be saved. Try again."
  },
  list: {
    title: (fresh: number) => `Requested card changes (${fresh} new)`,
    help: "From the race page. Open the runner, change the card and tick it off.",
    loadFailed: "Requested card changes could not be loaded.",
    refresh: "Refresh",
    card: (current: string | null, next: string) => current ? `${current} → ${next}` : `→ ${next}`,
    open: (name: string) => `Open ${name}`,
    byCard: "same card",
    byName: "same name",
    noMatch: "No participant with the same card or name.",
    done: "Done",
    undo: "Undo",
    doneBy: (when: string, by: string | null) => by ? `Done ${when} by ${by}` : `Done ${when}`,
    failed: "Could not save. Try again.",
    notice: (fresh: number) => `${fresh} requested card ${fresh === 1 ? "change" : "changes"} to go through.`,
    show: "Show under Entries"
  }
};
