"use client";

import type { GeoJobList } from "@o-tid/contracts";
import { mapSourcesEn } from "../../i18n/map-sources-en";
import { mapSourcesSv } from "../../i18n/map-sources-sv";
import { useTexts } from "../language-provider";
import styles from "./map-project-editor.module.css";

/**
 * Geo-serverns läge och kön över alla kartprojekt (ägaren 2026-11-13); `testId` skiljer laserpanelens rad från guidens.
 * ADR-0219 tillägg 2026-12-01: under en tävling säger raden när körningen startar (tävlingsspärren).
 */
export function LaserServerStatus({ list, testId }: { list: GeoJobList; testId: string }) {
  const text = useTexts(mapSourcesSv.laser, mapSourcesEn.laser);
  return <p className={styles.muted} role="status" data-testid={`${testId}-server`}>{text.server[list.server.state]}
    {list.server.detail ? ` ${list.server.detail}` : ""}
    {list.queue && list.queue.running + list.queue.waiting > 0 && <span data-testid={`${testId}-queue`}> {text.queue(list.queue.running, list.queue.waiting, list.queue.users)}</span>}
    {list.raceBlock && <strong data-testid={`${testId}-race-block`}> {text.raceBlock(list.raceBlock.clock)}</strong>}</p>;
}
