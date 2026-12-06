import { HeavyWriteRefused, type HeavyWriteRefusal } from "@o-tid/application";
import type { StoragePauseResponse } from "@o-tid/contracts";
import { storagePauseEn } from "../i18n/storage-pause-en";
import { storagePauseSv } from "../i18n/storage-pause-sv";
import { languageOfRequest, pickTexts, type Language } from "./language";
import { privateJson } from "./security-policy";

/**
 * ADR-0232: ett tungt anrop som nekades (`HeavyWriteRefused` ur tjänsterna) blir 507 med ett vänligt besked på besökarens
 * språk: nödbromsen på disken (`STORAGE_PAUSED`) eller kontots fulla kvot (`ACCOUNT_STORAGE_FULL`, med använt och tak).
 */
const MB = 1024 * 1024;

export function storagePauseBody(refusal: HeavyWriteRefusal, language: Language): StoragePauseResponse {
  const text = pickTexts(language, storagePauseSv, storagePauseEn);
  if (refusal.reason === "DISK") return { formatVersion: 1, error: "STORAGE_PAUSED", message: text.paused };
  const quota = { usedMb: Math.ceil(refusal.usedBytes / MB), limitMb: Math.floor(refusal.limitBytes / MB), mapProjectMb: Math.ceil(refusal.mapProjectBytes / MB) };
  return { formatVersion: 1, error: "ACCOUNT_STORAGE_FULL", message: text.accountFull(quota.usedMb, quota.limitMb, quota.mapProjectMb), quota };
}

async function requestLanguage(request?: Request): Promise<Language> {
  if (request) return languageOfRequest(request);
  try {
    const { currentLanguage } = await import("./language-server");
    return await currentLanguage();
  } catch { return "sv"; }
}

export async function storagePauseResponse(refusal: HeavyWriteRefusal, request?: Request): Promise<Response> {
  return privateJson(storagePauseBody(refusal, await requestLanguage(request)), 507);
}

/** Svaret för ett nekat tungt anrop, eller undefined för andra fel (som anroparen hanterar som förut). */
export async function storagePauseFor(error: unknown, request?: Request): Promise<Response | undefined> {
  return error instanceof HeavyWriteRefused ? storagePauseResponse(error.refusal, request) : undefined;
}
