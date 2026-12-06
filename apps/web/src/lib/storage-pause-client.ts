import { storagePauseResponseSchema } from "@o-tid/contracts";

/**
 * ADR-0232, i webbläsaren: beskedet ur ett 507-svar när något tungt är pausat (nödbromsen på disken eller kontots fulla kvot),
 * eller undefined för andra svar.
 */
export function storagePauseMessage(json: unknown): string | undefined {
  const parsed = storagePauseResponseSchema.safeParse(json);
  return parsed.success ? parsed.data.message : undefined;
}

/**
 * Prövar före en stor inläggning i kartan (grundkartan, en import) om den får göras just nu. Ger beskedet när den är pausad,
 * annars undefined (också när frågan inte gick fram: synken prövas aldrig, så inget går förlorat).
 */
export async function heavyWritePause(projectBase: string): Promise<string | undefined> {
  try {
    const response = await fetch(`${projectBase}/heavy-write`, { credentials: "same-origin", cache: "no-store" });
    if (response.status !== 507) return undefined;
    return storagePauseMessage(await response.json() as unknown);
  } catch { return undefined; }
}
