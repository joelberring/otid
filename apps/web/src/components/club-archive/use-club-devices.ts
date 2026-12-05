"use client";

import { useCallback, useEffect, useState } from "react";
import type { ClubDeviceList } from "@o-tid/contracts";
import { clubBase, clubRequest } from "../../lib/club-request";

/**
 * Ägaren 2026-11-08 och 2026-12-05: klubbens enhetsregister (fliken Enheter och sidan Kontrollera enheter). Ger också hur mycket
 * datorns klocka skiljer från serverns när listan hämtades (ms, serverns minus datorns), för varningen innan klockor ställs.
 */
export function useClubDevices(clubId: string) {
  const [list, setList] = useState<ClubDeviceList>();
  const [failed, setFailed] = useState(false);
  const [skewMs, setSkewMs] = useState<number>();
  const base = `${clubBase(clubId)}/devices`;
  const load = useCallback(async () => {
    const sent = Date.now();
    const result = await clubRequest(base).catch(() => ({ status: 0, json: undefined }));
    const received = Date.now();
    if (result.status !== 200) { setFailed(true); return; }
    const next = result.json as ClubDeviceList;
    setList(next); setFailed(false);
    const server = Date.parse(next.serverTime);
    // Bara när svaret kom fort nog för att mätningen ska säga något.
    if (Number.isFinite(server) && received - sent < 5000) setSkewMs(server - (sent + received) / 2);
  }, [base]);
  useEffect(() => { void load(); }, [load]);

  /** PUT (anteckning, status), DELETE (ta bort) eller POST (spara efter en utläsning). Ger sant när servern tog emot. */
  async function change(method: "PUT" | "DELETE" | "POST", body: object, reload = true): Promise<boolean> {
    const result = await clubRequest(base, method, { formatVersion: 1, ...body }).catch(() => ({ status: 0 }));
    const ok = result.status === 200;
    if (!ok) setFailed(true);
    if (reload) await load();
    return ok;
  }
  return { list, failed, skewMs, load, change };
}

export type ClubDevicesRegister = ReturnType<typeof useClubDevices>;
