import type { Texts } from "../lib/language";
import type { clubUnitsSv } from "./club-units-sv";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Engelska för klubbens Kontrollera enheter (ägaren 2026-12-05). */
export const clubUnitsEn: Texts<typeof clubUnitsSv> = {
  title: "Check units",
  experimentalTag: "(experimental)",
  back: "To the club",
  loading: "Fetching the club's units …",
  loadFailed: "The club's units could not be fetched. Try again.",
  experimental: {
    title: "Experimental feature",
    lines: [
      "This page has not been tried with real SPORTident units yet.",
      "Reading out does not change anything in the unit.",
      "Setting the clock, code or mode writes to the unit. Check one unit against SPORTident Config+ before you trust it, and before a competition.",
      "The backup memory is never erased.",
      "If something looks wrong: download the raw log and send it."
    ]
  },
  readOnly: "You see the club's unit register. Checking and setting up units requires that you are a leader or administrator in the club.",
  noSerial: "Checking units requires Chrome or Edge on a computer, or Chrome on Android. The register is still shown below.",
  register: "The club's unit register",
  start: {
    title: "Before you start",
    help: "Choose before you connect. Everything is off to begin with.",
    setClock: "Set the clock from the computer",
    setClockHelp: "Writes the clock to every unit read in the series.",
    confirm: "The clock is written to every unit read in the series, without asking for each unit. The clock is set from this computer's clock. Continue?",
    confirmAction: "Yes, set the clock on every unit",
    cancel: "Cancel",
    clockSource: "The clock is set from this computer's clock.",
    clockSkew: seconds => `Warning: the computer's clock differs ${Math.abs(Math.round(seconds))} s from the server's (${seconds > 0 ? "behind" : "ahead"}). `
      + "Set the computer's clock before setting the units'."
  },
  connectHelp: "Connect the master station (BSM7/BSM8) by USB. O-Tid puts it in remote mode for each unit and back in direct mode afterwards.",
  readNext: "Read next unit",
  keyHint: "Place the unit against the master station and press the button, space or Enter.",
  reading: "Reading the unit …",
  writing: "Writing to the unit …",
  done: "Done – place the next unit",
  doneAttention: "Done, but the unit needs action – then the next unit",
  failed: "The reading did not work",
  sameAgain: times => `The same unit again (read ${times} times now). The row is updated.`,
  retry: "Try again",
  skip: "Skip",
  tally: n => `${count(n, "unit", "units")} checked now`,
  session: "Checked now",
  sessionHelp: "What needs action is at the top. The Units tab shows which were checked today.",
  failedRow: time => `Read error ${time}, no unit saved`,
  attention: { battery: "Old battery", clock: "Clock is off", broken: "Broken or to be replaced", "clock-not-set": "The clock was not set",
    "config-failed": "The code or mode did not change", "not-saved": "Not saved in the register", "read-error": "Read error" },
  saved: "Saved in the register.",
  notSaved: "Could not be saved in the register. Read the unit again.",
  card: {
    batteryAge: "Battery age",
    clock: "Clock error",
    clockSeconds: seconds => seconds === null ? "could not be read" : `${seconds > 0 ? "+" : seconds < 0 ? "−" : ""}${Math.abs(Math.round(seconds))} s`,
    backup: "Backup memory",
    backupCount: n => count(n, "punch", "punches"),
    clockSet: (before, after) => `Clock set: ${before} → ${after}.`,
    clockNotSet: "THE CLOCK WAS NOT SET. The unit keeps its old time."
  },
  config: {
    open: "Change code/mode",
    title: "Change code/mode",
    code: "Code (1–511, empty = do not change)",
    mode: "Mode",
    keep: "Do not change",
    submit: "Continue",
    nothing: "Choose a new code (1–511) or a new mode.",
    confirm: serial => `Write to the unit ${serial}? Check that it is the one lying against the master station.`,
    confirmAction: "Confirm and write",
    cancel: "Cancel",
    ok: "The change went through (unit read again):",
    failed: "THE CHANGE DID NOT GO THROUGH. Check the unit with SPORTident Config+ before it is used.",
    result: (label, before, after, ok) => `${label}: ${before} → ${after}${ok ? "" : " (not as chosen)"}`
  }
};
