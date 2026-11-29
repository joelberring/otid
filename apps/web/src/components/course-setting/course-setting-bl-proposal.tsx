"use client";

import { useEffect, useMemo, useState } from "react";
import { blProposalEn } from "../../i18n/course-setting-look-en";
import { useTexts } from "../language-provider";
import type { ColorDecision, CourseSettingEdit, PressNorm, PrintProfile, SheetFrame } from "@o-tid/course-setting";
import { usageSymbolsText, type ColorUsage, type MapColor } from "@o-tid/map-file";
import { blProposalSv } from "../../i18n/course-setting-bl-proposal-sv";
import {
  activeChoice, approvalEdits, approvedProfile, cmykText, cssOfCmyk, decide, isolateAdjust, proposalState, sideOf, thumbnailView, type Action, type ProposalRow,
  type ProposalState
} from "../../lib/course-setting-bl-proposal";
import type { SymbolLookup } from "../../lib/course-setting-description-draw";
import { doubtfulRows } from "../../lib/course-setting-print-colors-mode";
import { Button, Notice } from "../ui";
import { BlCompare, BlLayers, type RenderImage } from "./course-setting-bl-compare";
import { HelpLink } from "../help/help-panel";
import styles from "./course-setting-bl-proposal.module.css";

/**
 * BL-profilerna (ADR-0183 beslut 7): förslaget som arrangören godkänner. Per kartfärg stora färgrutor före och efter
 * (skärmfärg via SWOP), kartfilens och BL:s namn, säkerheten i text och en liten kartbit med bara den färgen tänd; talen
 * står i en liten rad under. Överst hela kartan före och efter med ett reglage och ordningen som en enkel bild. Varje
 * beslut sparas genast i tävlingens kopia av profilen (kartfilen ändras inte).
 */
export function BlProposalPanel({ profile, builtIn, colors, usage, readOnly, frame, symbols, render, onSave, norm, variant = "ALL" }: {
  profile: PrintProfile; builtIn: readonly PrintProfile[]; colors: readonly MapColor[]; usage: ReadonlyMap<number, ColorUsage>; readOnly: boolean;
  /** Normen för färgordningen (ADR-0211 beslut 3). */
  norm: PressNorm;
  frame: SheetFrame | undefined; symbols: SymbolLookup; render: RenderImage; onSave: (edits: CourseSettingEdit[]) => Promise<boolean>;
  /** ADR-0215 beslut 2: hela listan (under Avancerat) eller bara de tveksamma färgerna (läget "Tryck hos BL"). */
  variant?: "ALL" | "DOUBTFUL";
}) {
  const text = useTexts(blProposalSv, blProposalEn);
  const [decisions, setDecisions] = useState<readonly ColorDecision[]>(profile.colorDecisions ?? []);
  const [layer, setLayer] = useState(profile.courseLayer ?? "TOP");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();
  const [busy, setBusy] = useState(false);
  // Beskedet vid raden som just ändrades ("Sparat"), en kort stund; felet står kvar tills nästa försök.
  const [flash, setFlash] = useState<{ ocadId: number; tone: "ok" | "error"; text: string }>();
  useEffect(() => {
    if (flash?.tone !== "ok") return;
    const timer = setTimeout(() => setFlash(undefined), 3000);
    return () => clearTimeout(timer);
  }, [flash]);
  useEffect(() => { setDecisions(profile.colorDecisions ?? []); setLayer(profile.courseLayer ?? "TOP"); }, [profile]);
  const working = useMemo<PrintProfile>(() => ({ ...profile, colorDecisions: decisions, courseLayer: layer }), [profile, decisions, layer]);
  const state = useMemo(() => colors.length > 0 ? proposalState(working, colors, usage) : undefined, [working, colors, usage]);
  const doubtful = useMemo(() => state ? new Map(doubtfulRows(state, norm, layer === "REFERENCE").map(item => [item.row.proposal.color.ocadId, item.reasons])) : undefined,
    [state, norm, layer]);

  async function save(next: readonly ColorDecision[], nextLayer = layer, row?: { ocadId: number; done: string }) {
    const previous = decisions, previousLayer = layer;
    setDecisions(next); setLayer(nextLayer); setBusy(true); setMessage(undefined); setFlash(undefined);
    const approved = { ...approvedProfile(profile, next, builtIn), courseLayer: nextLayer };
    // Ett beslut på kortet tar bort färgens egna värden "för hand" (ADR-0211 beslut 6), så att korten och tabellen visar samma.
    const copy = row ? { ...approved, mapColors: approved.mapColors.filter(item => !(item.match.ocadIds?.length === 1 && item.match.ocadIds[0] === row.ocadId)) } : approved;
    const ok = await onSave(approvalEdits(copy));
    setBusy(false);
    // Beskedet står vid raden som ändrades (där man tittar); "Godta alla säkra" och ordningen får det överst.
    if (ok) { if (row) setFlash({ ocadId: row.ocadId, tone: "ok", text: row.done }); else setMessage({ tone: "ok", text: text.saved }); }
    else {
      setDecisions(previous); setLayer(previousLayer);
      if (row) setFlash({ ocadId: row.ocadId, tone: "error", text: text.saveFailed }); else setMessage({ tone: "error", text: text.saveFailed });
    }
  }
  const act = (action: Action) => {
    if (!state || readOnly) return;
    if (action.kind === "ACCEPT_SAFE") { void save(decide(state, decisions, action)); return; }
    const item = state.rows.find(row => row.proposal.color.ocadId === action.ocadId);
    const choice = item ? activeChoice(item) : undefined;
    // Samma val igen: inget att spara, men ett tydligt besked om att det redan gäller.
    if (item && ((action.kind === "ACCEPT" && choice === "ACCEPT") || (action.kind === "KEEP" && choice === "KEEP")
      || (action.kind === "CHOOSE" && item.status === "ACCEPTED" && item.row?.id === action.row))) {
      setFlash({ ocadId: action.ocadId, tone: "ok", text: text.already });
      return;
    }
    void save(decide(state, decisions, action), layer, { ocadId: action.ocadId, done: text.done[action.kind] });
  };

  const table = profile.reference;
  if (!table) return null;
  const safeLeft = state?.rows.filter(row => row.status === "PENDING" && row.proposal.confidence === "SAFE").length ?? 0;
  const acceptSafe = !readOnly && <Button variant="primary" onClick={() => act({ kind: "ACCEPT_SAFE" })} disabled={busy || safeLeft === 0} data-testid="bl-accept-safe">
    {safeLeft === 0 ? text.acceptSafeNone : `${text.acceptSafe} (${safeLeft})`}</Button>;
  const item = (row: ProposalRow) => <ProposalItem key={row.proposal.color.ocadId} row={row} state={state!} colors={colors} render={render} readOnly={readOnly}
    busy={busy} act={act} flash={flash?.ocadId === row.proposal.color.ocadId ? flash : undefined}
    wrongSide={doubtful?.get(row.proposal.color.ocadId)?.includes("SIDE") ?? false} />;
  if (variant === "DOUBTFUL") {
    const rows = state?.rows.filter(row => doubtful?.has(row.proposal.color.ocadId)) ?? [];
    return <section className={styles.panel} aria-labelledby="bl-doubtful" data-testid="bl-doubtful" data-pending={state?.counts.pending ?? ""}>
      <div className={styles.head}>
        <h3 id="bl-doubtful">{text.doubtfulHeading(rows.length)}</h3>
        <p className={styles.muted}>{text.source(table.sourceDate, table.effectiveFrom)} · <a href={table.sourceUrl} target="_blank" rel="noreferrer">{text.sourceLink}</a></p>
        {state && <p>{text.doubtfulIntro(state.rows.length - rows.length)} <HelpLink article="bl-farger" view={["CS_PRINT_PAGE", "CS_PRINT", "COURSE_SETTING"]} /></p>}
      </div>
      {!state ? <p role="status" className={styles.muted}>{text.noColors}</p> : <>
        <div className={styles.bar}>
          <span className={styles.progress} data-testid="bl-progress">{text.progress(state.counts.decided, state.rows.length)}</span>
          {acceptSafe}
          {busy && <span role="status">{text.saving}</span>}
        </div>
        {readOnly && <p className={styles.muted}>{text.readOnly}</p>}
        {message && <Notice tone={message.tone === "ok" ? "ok" : "error"} role="status"><p>{message.text}</p></Notice>}
        {rows.length === 0 ? <p className={styles.muted} data-testid="bl-doubtful-none">{text.doubtfulNone}</p>
          : <ol className={styles.rows} aria-label={text.doubtfulHeading(rows.length)}>{rows.map(item)}</ol>}
      </>}
    </section>;
  }
  return <section className={styles.panel} aria-labelledby="bl-proposal" data-testid="bl-proposal" data-pending={state?.counts.pending ?? ""}>
    <div className={styles.head}>
      <h2 id="bl-proposal">{text.heading(baseName(profile, builtIn))}</h2>
      <p className={styles.muted}>{text.source(table.sourceDate, table.effectiveFrom)} · <a href={table.sourceUrl} target="_blank" rel="noreferrer">{text.sourceLink}</a></p>
      <p>{text.intro} <HelpLink article="bl-farger" view={["CS_PRINT_PAGE", "CS_PRINT", "COURSE_SETTING"]} /></p>
    </div>
    {!state ? <p role="status" className={styles.muted}>{text.noColors}</p> : <>
      <div className={styles.bar}>
        <span className={styles.progress} data-testid="bl-progress">{text.progress(state.counts.decided, state.rows.length)}</span>
        <span className={styles.tally}><span>{text.counts(state.counts.SAFE, state.counts.CONFIRM, state.counts.AMBIGUOUS)}</span></span>
        {acceptSafe}
        {busy && <span role="status">{text.saving}</span>}
      </div>
      {readOnly && <p className={styles.muted}>{text.readOnly}</p>}
      {message && <Notice tone={message.tone === "ok" ? "ok" : "error"} role="status"><p>{message.text}</p></Notice>}
      {frame && <BlCompare frame={frame} profile={working} state={state} colors={colors} symbols={symbols} render={render} norm={norm} />}
      <BlLayers profile={working} state={state} norm={norm} />
      <ol className={styles.rows} aria-label={text.heading(baseName(profile, builtIn))}>
        {state.rows.map(item)}
      </ol>
      {state.unused.length > 0 && <details>
        <summary className={styles.muted}>{text.unused(state.unused.length)}</summary>
        <ul className={styles.notes}>{state.unused.map(row => <li key={row.proposal.color.ocadId}>{row.proposal.color.name}{row.row ? ` → ${row.row.name}` : ""}</li>)}</ul>
      </details>}
    </>}
    <details>
      <summary>{text.notes}</summary>
      <ul className={styles.notes}>{table.notes.map((note, index) => <li key={index}>{note.interpretation ? <strong>{text.interpretation}: </strong> : null}{note.text}{" "}
        <a href={note.url} target="_blank" rel="noreferrer">{new URL(note.url).pathname.replace(/\//g, "")}</a></li>)}</ul>
    </details>
  </section>;
}

const baseName = (profile: PrintProfile, builtIn: readonly PrintProfile[]) => builtIn.find(item => item.id === profile.basedOn)?.name ?? profile.name;

const STATUS_ICON = { ACCEPTED: "✓", KEPT: "✓", PENDING: "○" } as const;

function ProposalItem({ row, state, colors, render, readOnly, busy, act, flash, wrongSide }: {
  row: ProposalRow; state: ProposalState; colors: readonly MapColor[]; render: RenderImage; readOnly: boolean; busy: boolean; act: (action: Action) => void;
  flash: { tone: "ok" | "error"; text: string } | undefined;
  /** BL:s rad ligger på andra sidan banan än normen lägger färgen (ADR-0215 beslut 2). */
  wrongSide: boolean;
}) {
  const text = useTexts(blProposalSv, blProposalEn);
  const { proposal } = row;
  const color = proposal.color;
  const [choosing, setChoosing] = useState(false);
  // Beslutade färger visas kompakt (färgrutor, namn och knappar); kartbiten, skälen och talen finns under "Detaljer".
  const [details, setDetails] = useState(false);
  const compact = row.status !== "PENDING" && !details;
  const [thumb, setThumb] = useState<string>();
  const sample = color.usage?.sample;
  useEffect(() => {
    if (!sample || compact) return;
    let live = true;
    void render({ ...thumbnailView(sample), colorAdjust: isolateAdjust(colors, color.ocadId) }, 2)
      .then(url => { if (live) setThumb(url); }, error => console.error("Kartbiten kunde inte ritas", error));
    return () => { live = false; };
  }, [sample, compact, colors, color.ocadId, render]);
  const target = row.row;
  const side = target ? sideOf(state.table, target) : undefined;
  // "Passar bäst": förslagets rader (högst fem); resten av tabellen under en egen rubrik.
  const choices = useMemo(() => {
    const best = proposal.candidates.map(id => state.table.rows.find(item => item.id === id)!).filter(item => item.cmyk).slice(0, 5);
    const rest = state.table.rows.filter(item => item.cmyk && item.role !== "REGISTRATION" && !best.includes(item));
    return { best, rest };
  }, [state.table, proposal.candidates]);
  const name = color.name;
  const choice = activeChoice(row);
  return <li className={styles.row} data-testid="bl-row" data-color={color.ocadId} data-confidence={proposal.confidence} data-status={row.status}
    data-row={target?.id ?? ""} data-compact={compact ? "yes" : "no"}>
    {compact ? null : thumb ? <img className={styles.thumb} src={thumb} alt={text.thumbAlt(name)} /> : <span className={styles.thumbEmpty} aria-hidden="true" />}
    <div>
      <div className={styles.pair}>
        <span className={styles.big} style={{ background: row.before }} title={text.before} data-testid="bl-before" />
        <span className={styles.arrow} aria-hidden="true">→</span>
        <span className={styles.big} style={{ background: row.after }} title={text.after} data-testid="bl-after" />
      </div>
      {!compact && <div className={styles.pairLabels}><span>{text.before}</span><span>{text.after}</span></div>}
    </div>
    <div className={styles.body}>
      <div className={styles.names}>
        <strong>{name}</strong><span aria-hidden="true">→</span><strong>{target ? target.name : text.keepFile}</strong>
        <span className={styles.chip} data-confidence={proposal.confidence} title={text.confidenceHelp[proposal.confidence]}>{text.confidence[proposal.confidence]}</span>
        {/* Status som märke med ikon (inte en knapp): vad som gäller för färgen just nu. */}
        <span className={styles.state} data-status={row.status} data-testid="bl-status">
          <span aria-hidden="true">{STATUS_ICON[row.status]} </span>{text.status[row.status]}</span>
        {row.byHand && <span className={styles.state} data-testid="bl-by-hand">{text.byHand}</span>}
      </div>
      {!compact && <><ul className={styles.reasons}>{proposal.reasons.slice(0, 3).map(reason => <li key={reason}>{reason}</li>)}
        {wrongSide && <li data-testid="bl-wrong-side">{text.doubtSide}</li>}</ul>
      <div className={styles.numbers}>{text.numbers(cmykText(color.cmyk), target?.cmyk ? cmykText(target.cmyk) : undefined, color.ocadId)}
        {color.usage ? ` · ${text.used(usageSymbolsText(color.usage))}` : ""}
        {target?.emptyCells ? ` · ${text.emptyCells(target.emptyCells.join(", ").toUpperCase())}` : ""}
        {side ? ` · ${side === "OVER" ? text.sideOver : side === "UNDER" ? text.sideUnder : text.sideCourse}` : ""}</div></>}
    </div>
    {!readOnly && <div className={styles.actions} role="group" aria-label={text.actionsLabel(name)}>
      {/* Valet som gäller visas nedtryckt (aria-pressed) med en bock; ett klick på det igen säger att det redan gäller. */}
      {proposal.row !== null && <Button variant="secondary" className={choice === "ACCEPT" ? styles.pressed : undefined} aria-pressed={choice === "ACCEPT"}
        disabled={busy} onClick={() => act({ kind: "ACCEPT", ocadId: color.ocadId })} data-testid="bl-accept">
        {choice === "ACCEPT" ? `✓ ${text.accepted}` : text.accept}</Button>}
      <Button variant="secondary" className={choice === "KEEP" ? styles.pressed : undefined} aria-pressed={choice === "KEEP"} disabled={busy}
        onClick={() => act({ kind: "KEEP", ocadId: color.ocadId })} data-testid="bl-keep">{choice === "KEEP" ? `✓ ${text.kept}` : text.keep}</Button>
      <Button variant="secondary" className={choice === "CHOOSE" ? styles.pressed : undefined} disabled={busy} onClick={() => setChoosing(open => !open)}
        aria-expanded={choosing} data-testid="bl-choose">{choosing ? text.chooseCancel : choice === "CHOOSE" ? `✓ ${text.chosen}` : text.choose}</Button>
      {row.status !== "PENDING" && <Button variant="quiet" disabled={busy} onClick={() => act({ kind: "UNDO", ocadId: color.ocadId })}
        data-testid="bl-undo">{text.undo}</Button>}
      {row.status !== "PENDING" && <Button variant="quiet" aria-expanded={details} onClick={() => setDetails(open => !open)} data-testid="bl-details">
        {details ? text.detailsHide : text.detailsShow}</Button>}
      <span role="status" aria-live="polite" className={styles.flash} data-tone={flash?.tone} data-testid="bl-flash">
        {flash ? `${flash.tone === "ok" ? "✓ " : ""}${flash.text}` : ""}</span>
    </div>}
    {choosing && !readOnly && <div className={styles.choices} role="group" aria-label={text.chooseLabel(name)} data-testid="bl-choices">
      {([[text.chooseBest, choices.best], [text.chooseRest, choices.rest]] as const).map(([title, items]) => items.length > 0 && <section key={title}>
        <h4 className={styles.choiceGroup}>{title}</h4>
        <ul className={styles.choiceList}>{items.map(item => <li key={item.id}><button type="button" className={styles.choice} aria-pressed={target?.id === item.id}
          data-row={item.id} onClick={() => { setChoosing(false); act({ kind: "CHOOSE", ocadId: color.ocadId, row: item.id }); }}>
          <span className={styles.choiceSwatch} style={{ background: cssOfCmyk(item.cmyk!) }} aria-hidden="true" />
          <span><strong>{item.name}</strong>{proposal.row === item.id && <span className={styles.proposed}>{text.chooseProposed}</span>}{" "}
            <span className={styles.numbers}>{cmykText(item.cmyk!)}{item.comment ? ` · ${item.comment}` : ""}</span></span>
        </button></li>)}</ul>
      </section>)}
    </div>}
  </li>;
}
