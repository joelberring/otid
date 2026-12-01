import { describe, expect, it, vi } from "vitest";
import { appPlatform, isInAppUrl, navigateInApp, opensNewWindow, pageWantsToStay } from "./app-links";

const ORIGIN = "https://otid.berring.se";

describe("länkar i appen (ADR-0227 tillägg 2026-12-01)", () => {
  it("samma server öppnas i appen: relativa och fulla adresser med samma schema, värd och port", () => {
    expect(isInAppUrl("/admin/1/readout", ORIGIN)).toBe(true);
    expect(isInAppUrl("readout/index.html#abc", `${ORIGIN}/admin/1/`)).toBe(true);
    expect(isInAppUrl("https://otid.berring.se/results/1?x=1#y", ORIGIN)).toBe(true);
    expect(isInAppUrl("https://OTID.berring.se:443/om", ORIGIN)).toBe(true);
    expect(isInAppUrl("?flik=traning", ORIGIN)).toBe(true);
    expect(isInAppUrl("http://192.168.1.20:3000/organizer", "http://192.168.1.20:3000")).toBe(true);
  });

  it("allt annat öppnas utanför appen", () => {
    expect(isInAppUrl("https://www.openstreetmap.org/copyright", ORIGIN)).toBe(false);
    expect(isInAppUrl("https://berring.se/", ORIGIN)).toBe(false);
    expect(isInAppUrl("https://evil.otid.berring.se/", ORIGIN)).toBe(false);
    expect(isInAppUrl("https://otid.berring.se.evil.example/", ORIGIN)).toBe(false);
    expect(isInAppUrl("http://otid.berring.se/om", ORIGIN)).toBe(false);
    expect(isInAppUrl("https://otid.berring.se:8443/om", ORIGIN)).toBe(false);
    expect(isInAppUrl("//example.com/x", ORIGIN)).toBe(false);
    expect(isInAppUrl("mailto:joel@example.se", ORIGIN)).toBe(false);
    expect(isInAppUrl("tel:+4681234567", ORIGIN)).toBe(false);
    expect(isInAppUrl("blob:https://otid.berring.se/5b1c", ORIGIN)).toBe(false);
    expect(isInAppUrl("data:text/plain,hej", ORIGIN)).toBe(false);
    expect(isInAppUrl("javascript:alert(1)", ORIGIN)).toBe(false);
    expect(isInAppUrl("http://[::1", ORIGIN)).toBe(false);
    expect(isInAppUrl("/om", "inte en adress")).toBe(false);
  });

  it("bara target som öppnar nytt fönster fångas", () => {
    for (const target of ["_blank", "_BLANK", "otid-readout", " _blank "]) expect(opensNewWindow(target), target).toBe(true);
    for (const target of [null, undefined, "", "_self", "_top", "_parent"]) expect(opensNewWindow(target), String(target)).toBe(false);
  });

  it("appen känns igen på Capacitors brygga; vanlig webbläsare och okänd plattform är inte appen", () => {
    const win = (capacitor: unknown) => ({ Capacitor: capacitor }) as unknown as Window;
    expect(appPlatform(win({ isNativePlatform: () => true, getPlatform: () => "ios" }))).toBe("ios");
    expect(appPlatform(win({ isNativePlatform: () => true, getPlatform: () => "android" }))).toBe("android");
    expect(appPlatform(win({ isNativePlatform: () => false, getPlatform: () => "web" }))).toBeUndefined();
    expect(appPlatform(win(undefined))).toBeUndefined();
    expect(appPlatform(undefined)).toBeUndefined();
  });

  it("en sida med något igång frågar först; nej stannar, ja går vidare utan en andra fråga", () => {
    const fake = () => {
      const target = new EventTarget();
      const assign = vi.fn();
      const confirm = vi.fn(() => false);
      const win = Object.assign(target, { confirm, location: { href: `${ORIGIN}/admin/1/manage`, assign } }) as unknown as Window;
      return { win, assign, confirm };
    };
    const calm = fake();
    expect(pageWantsToStay(calm.win)).toBe(false);
    expect(navigateInApp(calm.win, "/admin/1/readout", "Lämna?")).toBe(true);
    expect(calm.confirm).not.toHaveBeenCalled();
    expect(calm.assign).toHaveBeenCalledWith(`${ORIGIN}/admin/1/readout`);

    const busy = fake();
    let warned = 0;
    const warn = (event: Event) => { warned += 1; event.preventDefault(); };
    busy.win.addEventListener("beforeunload", warn);
    expect(navigateInApp(busy.win, "/results/1", "Lämna?")).toBe(false);
    expect(busy.confirm).toHaveBeenCalledWith("Lämna?");
    expect(busy.assign).not.toHaveBeenCalled();

    busy.confirm.mockReturnValue(true);
    expect(navigateInApp(busy.win, "/results/1", "Lämna?")).toBe(true);
    expect(busy.assign).toHaveBeenCalledWith(`${ORIGIN}/results/1`);
    // Själva sidbytet: sidans lyssnare hålls tillbaka en gång, så att webbvyn inte frågar igen. I webbläsaren körs fångande
    // lyssnare först vid målet (DOM-standarden); Node kör dem i den ordning de lades till, så sidans lyssnare läggs om här.
    busy.win.removeEventListener("beforeunload", warn);
    busy.win.addEventListener("beforeunload", warn);
    warned = 0;
    const real = new Event("beforeunload", { cancelable: true });
    busy.win.dispatchEvent(real);
    expect(real.defaultPrevented).toBe(false);
    expect(warned).toBe(0);
    // Bara en gång: stannar sidan kvar frågar den nästa gång igen.
    expect(pageWantsToStay(busy.win)).toBe(true);
  });
});
