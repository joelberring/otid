"use client";

import { LinkButton, StepRing } from "../ui";
import type { ReactNode } from "react";
import type { MapProjectView } from "@o-tid/contracts";
import { mapProjectEn } from "../../i18n/map-project-en";
import { mapProjectSv } from "../../i18n/map-project-sv";
import { MAP_PROJECT_STEPS, mapProjectSteps, type MapProjectStep } from "../../lib/map-project-next-steps";
import { useTexts } from "../language-provider";
import { LantmaterietStatus, useLantmaterietCredential } from "../lantmateriet-connection";
import styles from "./map-project-head.module.css";

/**
 * Översynen 2026-11-17: «Nästa steg» på kartprojektets sida – underlaget, ritandet, kontroll och export, och banorna. Steg F4
 * (skisserna B05, B06): en rad med stegens ringar (klar, nu, kvar) och linje emellan på ram-grå botten, och under raden en mening
 * och en linjeknapp för steget man står i.
 */
export function MapProjectNextSteps({ view }: { view: MapProjectView }) {
  const text = useTexts(mapProjectSv.nextSteps, mapProjectEn.nextSteps);
  const status = mapProjectSteps(view);
  // Översynen av första kartan: en ny karta behöver laserdata, och den kräver kopplingen till Lantmäteriet. Läget visas innan man börjar.
  const needsLaser = view.base.source === "NEW" && !status.done.base;
  const credential = useLantmaterietCredential(needsLaser);
  const mapHref = `/organizer/map-projects/${encodeURIComponent(view.projectId)}/map`;
  const help: Record<MapProjectStep, string> = {
    base: view.base.source === "NEW" ? text.base.help : text.base.existing(view.base.fileName),
    draw: text.draw.help,
    export: text.export.help,
    courses: text.courses.help
  };
  const canDownloadSource = view.viewer.canDownloadSource;
  const action: Record<MapProjectStep, ReactNode> = {
    base: canDownloadSource ? <LinkButton href={mapHref} data-testid="map-project-next-open">{text.openMap}</LinkButton> : null,
    draw: canDownloadSource ? <LinkButton href={mapHref} data-testid="map-project-next-open">{text.openMap}</LinkButton> : null,
    export: <LinkButton href="?avsnitt=exportera" scroll={false}>{text.export.action}</LinkButton>,
    courses: <LinkButton href="/organizer/banor#lagg-banor">{text.courses.action}</LinkButton>
  };
  const next = status.next;
  const index = MAP_PROJECT_STEPS.indexOf(next);
  return <section className={styles.steps} aria-labelledby="map-project-next" data-testid="map-project-next">
    <h2 id="map-project-next" className="visually-hidden">{text.title}</h2>
    <ol className={styles.ringRow}>
      {MAP_PROJECT_STEPS.map(step => {
        const done = status.done[step];
        const now = next === step;
        return <li key={step} data-testid={`map-project-step-${step}`} data-done={done} data-next={now}
          aria-current={now ? "step" : undefined} className={styles.ringStep}>
          <StepRing state={done ? "done" : now ? "now" : "todo"} />
          <span className={styles.ringLabel}>{text[step].title}
            <span className="visually-hidden"> – {done ? step === "draw" ? text.started : text.done : now ? text.next : text.later}</span></span>
        </li>;
      })}
    </ol>
    <div className={styles.nextBody}>
      <div>
        <p className={styles.nextLabel}><span className={styles.wide}>{text.next}</span><span className={styles.narrow}>
          {text.stepOf(index + 1, MAP_PROJECT_STEPS.length)}</span></p>
        <p className={styles.nextTitle}>{text[next].title}</p>
        <p className={styles.nextHelp}>{help[next]}</p>
        {next === "base" && needsLaser && <LantmaterietStatus view={credential} />}
      </div>
      {/* Översynen 2026-11-29 (C): «Öppna kartan» står redan som huvudknapp i huvudet; i telefonen inte en gång till här. */}
      {action[next] && <div className={styles.nextAction} data-repeats-head={next === "base" || next === "draw" || undefined}>{action[next]}</div>}
    </div>
  </section>;
}
