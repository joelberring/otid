/**
 * Länkar i appen (ADR-0227 tillägg 2026-12-01, TestFlight bygge 4): appens webbvy har inga flikar, så en länk med
 * `target="_blank"` eller `window.open` till O-Tid öppnades i telefonens webbläsare. I appen öppnas adresser på samma server i
 * appen själv; andra domäner, `mailto:` och `tel:` går som förut till telefonen. I en vanlig webbläsare ändras ingenting.
 *
 * Den inbyggda delen gör samma sak från bygge 5 (iOS `createWebViewWith`; Android laddar redan i samma webbvy). Här i webben
 * fångas länken först, så att sidan kan fråga innan den lämnas: en sida som har något igång (ansluten station, osparade
 * ändringar) säger det med en `beforeunload`-lyssnare, som i webbläsaren.
 */

/** Plattformen när sidan körs i O-Tids app (Capacitor), annars `undefined`. */
export function appPlatform(win: Window | undefined = typeof window === "undefined" ? undefined : window): "ios" | "android" | undefined {
  const capacitor = (win as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } } | undefined)?.Capacitor;
  if (!capacitor || typeof capacitor.isNativePlatform !== "function" || !capacitor.isNativePlatform()) return undefined;
  const platform = capacitor.getPlatform?.();
  return platform === "ios" || platform === "android" ? platform : undefined;
}

/**
 * Om adressen ska öppnas i appen: http(s) med samma ursprung (schema, värd och port) som sidan. Relativa adresser räknas mot
 * `origin`. Allt annat (andra värdar, `mailto:`, `tel:`, `blob:`, `data:`, `javascript:`, trasiga adresser) är externt.
 */
export function isInAppUrl(href: string, origin: string): boolean {
  let url: URL;
  try { url = new URL(href, origin); } catch { return false; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  let base: URL;
  try { base = new URL(origin); } catch { return false; }
  return url.origin === base.origin;
}

/** Om en länks `target` öppnar ett nytt fönster (allt utom tomt, `_self`, `_top` och `_parent`). */
export function opensNewWindow(target: string | null | undefined): boolean {
  const value = (target ?? "").trim().toLowerCase();
  return value !== "" && value !== "_self" && value !== "_top" && value !== "_parent";
}

/**
 * Om sidan vill hållas kvar: samma prov som webbläsaren gör före en sidbyte, med en egen `beforeunload` (webbvyn i appen frågar
 * aldrig själv). Lyssnarna i O-Tid anropar `preventDefault` när något är igång.
 */
export function pageWantsToStay(win: Window): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  win.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Går till adressen i samma vy, efter en fråga om sidan har något igång. Falskt om användaren stannade. */
export function navigateInApp(win: Window, href: string, confirmText: string): boolean {
  if (pageWantsToStay(win)) {
    if (!win.confirm(confirmText)) return false;
    // Redan frågat: sidans egna lyssnare ska inte ge Androids webbvy anledning att fråga en gång till vid själva bytet.
    win.addEventListener("beforeunload", event => event.stopImmediatePropagation(), { capture: true, once: true });
  }
  win.location.assign(new URL(href, win.location.href).href);
  return true;
}

const INSTALLED = Symbol.for("otid.appLinks");

/**
 * Sätter `data-otid-app` (plattformen) på `<html>` och fångar länkar och `window.open` till samma server, bara i appen. Kan
 * anropas flera gånger; installeras en gång per sida.
 */
export function installAppLinks(win: Window, confirmText: () => string): void {
  const platform = appPlatform(win);
  if (!platform) return;
  const marked = win as unknown as Record<symbol, boolean>;
  if (marked[INSTALLED]) return;
  marked[INSTALLED] = true;
  win.document.documentElement.setAttribute("data-otid-app", platform);

  // Efter sidans egna lyssnare (React lyssnar på roten), så att en sida som själv stoppar länken får göra det.
  win.document.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download") || !opensNewWindow(anchor.getAttribute("target"))) return;
    if (!isInAppUrl(anchor.href, win.location.origin)) return;
    event.preventDefault();
    navigateInApp(win, anchor.href, confirmText());
  });

  const open = win.open.bind(win);
  win.open = (url?: string | URL, target?: string, features?: string) => {
    const href = url === undefined ? "" : String(url);
    if (href && opensNewWindow(target ?? "_blank") && isInAppUrl(href, win.location.origin)) {
      navigateInApp(win, href, confirmText());
      return null;
    }
    return open(url, target, features);
  };
}
