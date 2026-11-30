import { describe, expect, it } from "vitest";
import { raceTypes, type RaceType } from "@o-tid/contracts";
import { raceTypeSv } from "../i18n/race-type-sv";
import { activeSection, profileForRole, raceTypeProfile, SECTION_SLUGS, sectionForPanel, searchForSection, sectionFromSlug, visibleSections,
  workspacePath,
  type SectionId } from "./race-sections";

const names = (type: RaceType) => visibleSections(raceTypeProfile(type)).map(section => raceTypeSv.sections[section.label]);

describe("tävlingstypen styr arbetsytans delar (ADR-0170 beslut 1)", () => {
  it("visar rätt delar per typ, med Personer och Inställningar sist", () => {
    expect(names("TRAINING")).toEqual(["Banor & klasser", "Deltagare", "Publicera", "Avläsning", "Resultat", "Personer", "Inställningar"]);
    expect(names("SMALL")).toEqual(["Banor", "Klasser", "Anmälda", "Start", "Publicera", "Avläsning", "Resultat", "Personer", "Inställningar"]);
    expect(names("STANDARD")).toEqual(["Banor", "Klasser", "Anmälda", "Start", "Publicera", "Avläsning", "Resultat", "Personer", "Inställningar"]);
    expect(names("FORKED")).toEqual(["Banor", "Klasser", "Anmälda", "Start", "Publicera", "Avläsning", "Resultat", "Personer", "Inställningar"]);
    expect(names("RELAY")).toEqual(["Banor", "Klasser & sträckor", "Lag", "Start", "Publicera", "Avläsning", "Resultat", "Personer", "Inställningar"]);
    expect(names("ROGAINING")).toEqual(["Kontroller & poäng", "Deltagare", "Publicera", "Avläsning", "Resultat", "Personer", "Inställningar"]);
    expect(names("PARTY")).toEqual(["Fest", "Publicera", "Personer", "Inställningar"]);
  });

  it("styr funktioner och förval", () => {
    const features = (type: RaceType) => raceTypeProfile(type).features;
    expect(features("TRAINING")).toMatchObject({ draw: false, speaker: false, import: false, relay: false, variants: false, startRuleChoice: false });
    expect(features("SMALL")).toMatchObject({ draw: false, speaker: false, import: false, finalization: false, startRuleChoice: true });
    // ADR-0188 beslut 5: Tävling har gafflingar; FORKED är ett alias för Tävling.
    expect(features("STANDARD")).toMatchObject({ draw: true, speaker: true, import: true, finalization: true, relay: false, variants: true,
      variantsProminent: true });
    expect(raceTypeProfile("FORKED")).toEqual(raceTypeProfile("STANDARD"));
    expect(features("RELAY")).toMatchObject({ draw: false, speaker: true, relay: true, variants: true, variantsProminent: false });
    expect(features("ROGAINING")).toMatchObject({ draw: false, speaker: false, relay: false });
    // Stafett- och variantdelar finns bara i typerna som använder dem.
    for (const type of raceTypes) {
      expect(features(type).relay).toBe(type === "RELAY");
      expect(features(type).variants).toBe(type === "STANDARD" || type === "FORKED" || type === "RELAY");
      // ADR-0170 beslut 4: Eventor för tävlingarna och stafetten; banfil kan alla läsa under Banor.
      expect(features(type).eventor).toBe(type === "STANDARD" || type === "FORKED" || type === "RELAY");
      expect(features(type).eventorRunners).toBe(type === "PARTY");
      // ADR-0172 beslut 5: radiokontroller för alla typer med tävlingsmoment, inte Träning och Rogaining.
      expect(features(type).radio).toBe(type !== "TRAINING" && type !== "ROGAINING" && type !== "PARTY");
    }
  });

  it("samlar banor och klasser i en del för träning och rogaining", () => {
    const training = raceTypeProfile("TRAINING");
    expect(sectionForPanel(training, "CLASSES")?.id).toBe("COURSES");
    expect(sectionForPanel(training, "START")).toBeUndefined();
    expect(sectionForPanel(raceTypeProfile("ROGAINING"), "ROGAINING")?.label).toBe("CONTROLS_POINTS");
    expect(sectionForPanel(raceTypeProfile("STANDARD"), "CLASSES")?.id).toBe("CLASSES");
  });

  it("funktionären ser varken Personer eller Inställningar (ADR-0172 beslut 3)", () => {
    const official = profileForRole(raceTypeProfile("STANDARD"), "FUNCTIONARY");
    expect(visibleSections(official).map(section => section.id)).toEqual(["START", "READOUT"]);
    expect(activeSection(official, "PEOPLE", "READOUT").id).toBe("READOUT");
  });

  it("visar första delen när den valda delen saknas i typen", () => {
    expect(activeSection(raceTypeProfile("TRAINING"), "START").id).toBe("COURSES");
    expect(activeSection(raceTypeProfile("TRAINING"), "SETTINGS").id).toBe("SETTINGS");
    expect(activeSection(raceTypeProfile("RELAY"), "ENTRIES").label).toBe("TEAMS");
  });
});

describe("djuplänken ?del= (användartest 2026-11-12)", () => {
  it("varje del har ett värde som leder tillbaka till delen", () => {
    for (const id of Object.keys(SECTION_SLUGS) as SectionId[]) expect(sectionFromSlug(SECTION_SLUGS[id])).toBe(id);
    expect(sectionFromSlug("installningar")).toBe("SETTINGS");
    // Översynen 2026-11-17: Personer med behörighet som egen del.
    expect(sectionFromSlug("personer")).toBe("PEOPLE");
    expect(workspacePath("r1", "PEOPLE")).toBe("/admin/r1/manage?del=personer");
    expect(sectionFromSlug("Inställningar")).toBe("SETTINGS");
    expect(sectionFromSlug("avläsning")).toBe("READOUT");
    expect(sectionFromSlug("okänd")).toBeUndefined();
    expect(sectionFromSlug(null)).toBeUndefined();
  });

  it("varje del i varje typ nås med sitt värde", () => {
    for (const type of raceTypes) {
      const profile = raceTypeProfile(type);
      for (const section of visibleSections(profile)) expect(activeSection(profile, sectionFromSlug(SECTION_SLUGS[section.id])!).id).toBe(section.id);
    }
  });

  it("adressen till arbetsytan", () => {
    expect(workspacePath("r1")).toBe("/admin/r1/manage");
    expect(workspacePath("r1", "ENTRIES")).toBe("/admin/r1/manage?del=anmalda");
  });

  it("adressen följer delen när den står i adressen, så att omladdningen öppnar samma del (felsökningen 2026-11-30)", () => {
    // Sekretariat via `?del=avlasning`, sedan Klasser i raden: omladdningen ska öppna Klasser, inte Sekretariat.
    expect(searchForSection("?del=avlasning", "CLASSES")).toBe("?del=klasser");
    expect(searchForSection("?del=Avl%C3%A4sning", "READOUT")).toBeUndefined();
    expect(searchForSection("?del=klasser", "CLASSES")).toBeUndefined();
    // Utan `del` öppnar omladdningen förvalet som förut (och telefonen på tävlingsdagen tävlingsdagens del).
    expect(searchForSection("", "CLASSES")).toBeUndefined();
    expect(searchForSection("?x=1", "CLASSES")).toBeUndefined();
    // Avsnittet hör till Inställningar; andra parametrar står kvar.
    expect(searchForSection("?del=installningar&avsnitt=klubb&x=1", "PEOPLE")).toBe("?del=personer&x=1");
    expect(searchForSection("?del=installningar&avsnitt=klubb", "SETTINGS")).toBeUndefined();
  });
});
