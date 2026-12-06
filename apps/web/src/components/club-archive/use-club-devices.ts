"use client";

import { useCallback, useEffect, useState } from "react";
import type { ClubDeviceList } from "@o-tid/contracts";
import { clubBase, clubRequest } from "../../lib/club-request";

/**
 * Ägaren 2026-11-08 och 2026-12-05: klubbens enhetsregister (fliken Enheter och sidan Kontrollera enheter). Datorns klocka mot
 * serverns mäts sedan 2026-12-06 med `/api/time` (`lib/computer-clock.ts`).
 */
export function useClubDevices(clubId: string) {
  const [list, setList] = useState<ClubDeviceList>();
  const [failed, setFailed] = useState(false);
  const base = `${clubBase(clubId)}/devices`;
  const load = useCallback(async () => {
    const result = await clubRequest(base).catch(() => ({ status: 0, json: undefined }));
    if (result.status !== 200) { setFailed(true); return; }
    setList(result.json as ClubDeviceList); setFailed(false);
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
  return { list, failed, load, change };
}

export type ClubDevicesRegister = ReturnType<typeof useClubDevices>;
