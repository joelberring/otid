import { useEffect, useState } from "react";

type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean };
type WakeLockNavigator = Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> } };

/**
 * Håller skärmen tänd (Screen Wake Lock) medan `active` är sant. Webbläsaren släpper låsningen när sidan göms; den tas igen
 * när sidan syns. Släpps när `active` blir falskt eller komponenten tas bort. Ger `failed` när webbläsaren saknar Wake Lock
 * eller vägrade (t.ex. sparläge); anroparen avgör om det är värt ett besked. Ett avslag loggas som varning, inget kastas.
 */
export function useScreenWakeLock(active: boolean): { failed: boolean } {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const wakeLock = (navigator as WakeLockNavigator).wakeLock;
    if (!wakeLock) { setFailed(true); return; }
    let lock: WakeLockSentinelLike | undefined;
    let closed = false;
    let pending = false;
    const take = async () => {
      if (closed || pending || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      pending = true;
      try {
        const sentinel = await wakeLock.request("screen");
        if (closed) { void sentinel.release().catch(() => undefined); return; }
        lock = sentinel;
        setFailed(false);
      } catch (error) {
        console.warn("Skärmen kunde inte hållas tänd", error);
        if (!closed) setFailed(true);
      } finally {
        pending = false;
      }
    };
    const visible = () => { if (document.visibilityState === "visible") void take(); };
    void take();
    document.addEventListener("visibilitychange", visible);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", visible);
      // Redan släppt (sidan göms) eller aldrig tagen: inget att göra; ett fel vid släppet ändrar inget för sidan.
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
  return { failed };
}
