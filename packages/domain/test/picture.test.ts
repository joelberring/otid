import { describe, expect, it } from "vitest";
import { eventPictureIsPublic, pictureHasListFormat, raceIsOver } from "../src";

/** Steg F5: en bild över hela tävlingskartan syns för andra än arrangörerna först efter tävlingen. */
describe("arrangemangets bild", () => {
  const race = (raceDate: string, resultsFinal = false) => ({ raceDate, resultsFinal });

  it("en vanlig bild syns alltid", () => {
    expect(eventPictureIsPublic({ showsFullMap: false, races: [race("2026-12-09")], today: "2026-11-29" })).toBe(true);
    expect(eventPictureIsPublic({ showsFullMap: false, races: [], today: "2026-11-29" })).toBe(true);
  });

  it("en bild över tävlingskartan döljs före och under tävlingsdagen", () => {
    expect(eventPictureIsPublic({ showsFullMap: true, races: [race("2026-12-09")], today: "2026-11-29" })).toBe(false);
    expect(eventPictureIsPublic({ showsFullMap: true, races: [race("2026-11-29")], today: "2026-11-29" })).toBe(false);
  });

  it("syns dagen efter eller när resultaten är fastställda", () => {
    expect(eventPictureIsPublic({ showsFullMap: true, races: [race("2026-11-28")], today: "2026-11-29" })).toBe(true);
    expect(eventPictureIsPublic({ showsFullMap: true, races: [race("2026-11-29", true)], today: "2026-11-29" })).toBe(true);
  });

  it("med flera lopp först när alla är genomförda; utan lopp aldrig", () => {
    expect(eventPictureIsPublic({ showsFullMap: true, races: [race("2026-11-20"), race("2026-11-30")], today: "2026-11-29" })).toBe(false);
    expect(eventPictureIsPublic({ showsFullMap: true, races: [race("2026-11-20"), race("2026-11-21")], today: "2026-11-29" })).toBe(true);
    expect(eventPictureIsPublic({ showsFullMap: true, races: [], today: "2026-11-29" })).toBe(false);
    expect(raceIsOver(race("2026-11-29"), "2026-11-29")).toBe(false);
  });

  it("formatet 4:3 med avrundning", () => {
    expect(pictureHasListFormat(960, 720)).toBe(true);
    expect(pictureHasListFormat(641, 481)).toBe(true);
    expect(pictureHasListFormat(960, 540)).toBe(false);
    expect(pictureHasListFormat(0, 0)).toBe(false);
  });
});
