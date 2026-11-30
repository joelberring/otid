"use client";

import { invitationMailNoteEn } from "../../i18n/workspace-last-en";
import { useMapProjectFailure } from "./use-map-project-failure";
import { useEffect, useState, type FormEvent } from "react";
import { mapProjectEn } from "../../i18n/map-project-en";
import { mapProjectEditorEn } from "../../i18n/map-project-en";
import { useLocale, useTexts } from "../language-provider";
import Link from "next/link";
import { invitationMailOutcomeSchema, type MapConversionReportView, type MapProjectOutputResponse, type MapProjectRole, type MapProjectView } from "@o-tid/contracts";
import { mapProjectSv } from "../../i18n/map-project-sv";
import { mapProjectEditorSv } from "../../i18n/map-project-editor-sv";
import { invitationMailNote } from "../../i18n/invitation-sv";
import { clubRequest } from "../../lib/club-request";
import { mapProjectBase } from "../../lib/map-project-client";
import { ClubMemberPicker, JoinLinks } from "./map-project-join-panel";
import { ProjectStatsSection } from "./map-stats-sections";
import { MapProjectNextSteps } from "./map-project-next-steps";
import { InvitationActions, invitationSentText } from "../invitation-actions";
import { mapBankEn } from "../../i18n/map-bank-en";
import { mapBankSv } from "../../i18n/map-bank-sv";
import type { CatalogStatusResponse } from "../map-bank/map-sharing-panel";
import { MapProjectPolicyBadges, MapProjectSharingSection } from "./map-project-sharing-section";
import { MapProjectConvertExport } from "./map-project-convert-export";
import { ActionRow, Button, Facts, Field, LinkButton, Notice, SectionHeading, SectionPage, Select, type SectionPageItem } from "../ui";
import { useSearchParams } from "next/navigation";
import { pictureEn } from "../../i18n/picture-en";
import { pictureSv } from "../../i18n/picture-sv";
import { PictureEditor } from "../picture/picture-editor";
import { useUsedText } from "../organizer-hub/hub-parts";
import hub from "../organizer-hub/hub.module.css";
import head from "./map-project-head.module.css";
import styles from "./map-project.module.css";

const ROLES: readonly MapProjectRole[] = ["READ", "SUGGEST", "EDIT", "OWNER"];
type Message = { tone: "ok" | "error"; text: string; refusals?: string[] };
const day = (iso: string) => iso.slice(0, 10);

/**
 * ADR-0219 (steg K0): kartprojektets sida. Grundfilen, filerna (grundfilen, versionerna och exporten av ändringarna), medlemmarna
 * och "Skapa ny kartversion" (i projektet, och i klubbens kartbank när projektet hör till en klubb). Att rita kommer i K1.
 * Behörigheten avgörs av API:et (404 för den som inte är med).
 */
export function MapProjectPage({
  projectId,
  initialView,
  initialCatalog,
  initialConversionReport
}: {
  projectId: string;
  initialView?: MapProjectView | undefined;
  initialCatalog?: CatalogStatusResponse | undefined;
  initialConversionReport?: MapConversionReportView | undefined;
}) {
  // Steg F4: avsnittet i adressen (`?avsnitt=exportera`); utan val visar datorn det första och telefonen raderna.
  const section = useSearchParams()?.get("avsnitt") ?? undefined;
  const used = useUsedText();
  const failure = useMapProjectFailure();
  const text = useTexts(mapProjectSv, mapProjectEn);
  const mapProjectEditorText = useTexts(mapProjectEditorSv, mapProjectEditorEn);
  const mapBankText = useTexts(mapBankSv, mapBankEn);
  const pictureText = useTexts(pictureSv, pictureEn);
  const locale = useLocale();
  const [view, setView] = useState<MapProjectView | undefined>(initialView);
  const [state, setState] = useState<"loading" | "ok" | "missing">(initialView ? "ok" : "loading");
  const [problem, setProblem] = useState("");
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const [archive, setArchive] = useState(true);
  const [catalogPublished, setCatalogPublished] = useState<boolean>();
  const base = mapProjectBase(projectId);

  async function load() {
    const result = await clubRequest(base);
    if (result.status === 200) { setView(result.json as MapProjectView); setState("ok"); return; }
    setState("missing"); setProblem(failure(result.status));
  }
  useEffect(() => { if (!initialView) void load(); }, [projectId, initialView]);

  async function run(action: () => Promise<{ status: number; json: unknown }>, ok: string, conflict?: string) {
    setBusy(true); setMessage(undefined);
    try {
      const result = await action();
      if (result.status >= 200 && result.status < 300) { setMessage({ tone: "ok", text: ok }); await load(); return result; }
      setMessage({ tone: "error", text: result.status === 409 && conflict ? conflict : failure(result.status) });
      return undefined;
    } finally { setBusy(false); }
  }

  if (state === "loading") return <main className={styles.page}><p aria-live="polite">{text.page.loading}</p></main>;
  if (!view) return <main className={styles.page}><Notice tone="error" role="alert">{problem}</Notice>
    <p><Link href="/organizer/map-projects">{text.list.title}</Link></p></main>;

  async function writeVersion(toArchive: boolean) {
    if (!window.confirm(toArchive ? text.version.confirmArchive : text.version.confirm)) return;
    setBusy(true); setMessage(undefined);
    try {
      const result = await clubRequest(`${base}/versions`, "POST", { formatVersion: 1, requestId: crypto.randomUUID(), archive: toArchive });
      if (result.status === 409) { setMessage({ tone: "error", text: text.version.conflict }); return; }
      if (result.status !== 200 && result.status !== 201) { setMessage({ tone: "error", text: failure(result.status) }); return; }
      const response = result.json as MapProjectOutputResponse;
      if (response.status === "created") {
        setMessage({ tone: "ok", text: result.status !== 201 ? text.version.same(response.fileName)
          : response.versionId ? text.version.createdArchive(response.fileName) : text.version.created(response.fileName) });
      } else if (response.status === "empty") setMessage({ tone: "error", text: text.version.empty });
      else setMessage({ tone: "error", text: text.version.refused, refusals: response.refusals.map(refusal => refusal.message) });
      await load();
    } finally { setBusy(false); }
  }

  const project = view;
  const manage = project.viewer.canManage;
  const canDownloadSource = project.viewer.canDownloadSource;
  const mailEnabled = project.mailEnabled ?? false;
  const showNextSteps = project.status === "OPEN" && (project.viewer.canEdit || project.viewer.canPropose);
  const published = catalogPublished ?? project.publishedInCatalog;
  const mapHref = `/organizer/map-projects/${encodeURIComponent(projectId)}/map`;
  const sections: SectionPageItem[] = [
    { id: "exportera", label: text.page.sections.exportera, help: text.page.exportShort },
    { id: "delning", label: text.page.sections.delning, help: published ? text.page.published : text.page.unpublished },
    { id: "medlemmar", label: text.page.sections.medlemmar, help: text.page.membersShort(project.members.length) },
    { id: "statistik", label: text.page.sections.statistik, help: text.page.changed(project.changedObjects) },
    ...(manage ? [{ id: "namn", label: text.page.sections.namn, help: project.status === "OPEN" ? text.page.open : text.list.closed },
      { id: "bild", label: text.page.sections.bild, help: project.pictureUrl
        ? project.pictureAutomatic ? text.page.pictureAutomatic : text.page.pictureSet : pictureText.noImage },
      { id: "radera", label: text.page.sections.radera, help: text.page.deleteShort }] : [])
  ];
  const active = sections.some(item => item.id === section) ? section! : "exportera";
  const facts = (phone: boolean) => <Facts columns={phone ? 2 : 4} testId={phone ? undefined : "map-project-facts"} items={[
    ...(phone ? [] : [{ key: "base", label: text.page.base, value: project.base.source === "NEW"
      ? `${project.base.fileName} · ${text.page.newMap}` : project.base.fileName },
      { key: "size", label: text.page.size, value: <span data-testid="map-project-size" title={text.page.sizes(byteSize(project.storage.mapFileBytes, locale),
        byteSize(project.storage.totalBytes, locale))}>{byteSize(project.storage.mapFileBytes, locale)}</span> }]),
    { key: "changes", label: text.page.changes, value: text.page.objects(project.changedObjects) },
    { key: "used", label: text.page.lastUsed, value: used(project.lastActiveAt) }
  ].sort((left, right) => order.indexOf(left.key) - order.indexOf(right.key))} />;
  return <main className={hub.page}>
    <p className={head.crumbs}><Link href="/organizer/map-projects">{text.list.title}</Link> · <span>{project.name}</span></p>
    <header className={head.head}>
      {/* Steg F5: projektets bild till vänster på datorn och liten bredvid namnet i telefonen; utan bild ingen ruta. */}
      {project.pictureUrl && <img className={`${head.picture} ${head.wideOnly}`} src={project.pictureUrl} alt={pictureText.alt(project.name)}
        data-testid="map-project-picture" />}
      <div className={head.headBody}>
        <div className={head.titleRow}>
          {project.pictureUrl && <img className={`${head.smallPicture} ${head.narrowOnly}`} src={project.pictureUrl} alt="" />}
          <h1 className={head.name}>{project.name}</h1>
        </div>
        <p className={head.sub}>{[project.club?.name ?? text.page.ownShort, published ? text.page.published : text.page.unpublished,
          project.status === "CLOSED" ? text.list.closed : ""].filter(Boolean).join(" · ")}</p>
        <MapProjectPolicyBadges project={project} />
        <div className={head.wideOnly}>{facts(false)}</div>
        <div className={head.narrowOnly}>{facts(true)}</div>
        <div className={head.actions}>
          {canDownloadSource && <LinkButton variant="primary" href={mapHref} data-testid="map-project-open-map">{mapProjectEditorText.openMap}</LinkButton>}
          {canDownloadSource && <a className={`${head.wideOnly} ${styles.buttonLink}`} href={`${base}/source`} download>{text.page.download}</a>}
        </div>
        {!canDownloadSource && <Notice tone="attention" role="status">
          <span data-testid="map-project-source-locked-notice">{mapBankText.projectProtection.lockedForMember}</span></Notice>}
        {project.base.format === "OCD" && !project.viewer.canWriteVersion && (
          <p className={styles.muted} data-testid="map-project-ocad-note">{text.page.ocadLater}</p>
        )}
      </div>
    </header>
    {project.status === "CLOSED" && <Notice tone="attention">{text.page.closed}</Notice>}
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}
      {message.refusals && <ul className={styles.refusals}>{message.refusals.map((line, index) => <li key={index}>{line}</li>)}</ul>}</Notice>}
    {showNextSteps && <MapProjectNextSteps view={project} />}
    <SectionPage items={sections} active={active} chosen={section !== undefined} label={text.page.sectionsLabel} testId="map-project-sections">
      {active === "exportera" && <section aria-labelledby="map-project-version" id="exportera">
        <SectionHeading id="map-project-version" title={text.page.sections.exportera} />
        <ActionRow title={text.version.newVersion} help={text.version.newVersionHelp}
          action={project.viewer.canManage || project.viewer.canWriteVersion ? <Button disabled={busy || !project.viewer.canWriteVersion}
            onClick={() => void writeVersion(project.viewer.canArchive && archive)}>{text.version.button}</Button> : undefined}>
          {(project.viewer.canManage || project.viewer.canWriteVersion) && project.viewer.canArchive && <label className={styles.check}>
            <input type="checkbox" checked={archive} disabled={busy || !project.viewer.canWriteVersion} onChange={event => setArchive(event.target.checked)} />
            <span>{text.version.archive}<small className={styles.muted}> {text.version.archiveHelp}</small></span>
          </label>}
          {!(project.viewer.canManage || project.viewer.canWriteVersion) && <p className={styles.muted}>{text.version.notOwner}</p>}
          {project.base.format === "OCD" && !project.viewer.canWriteVersion && (
            <p className={styles.muted} data-testid="map-project-ocad-version-disabled">{text.version.ocadDisabled}</p>
          )}
        </ActionRow>
        <ActionRow title={text.page.exportChanges} help={text.page.exportHelp} action={<>
          {project.base.format === "OMAP" && canDownloadSource && <a className={styles.buttonLink} href={`${base}/export?format=omap`} download>{text.page.exportMapper}</a>}
          {project.base.format === "OCD" && canDownloadSource && <a className={styles.buttonLink} href={`${base}/export?format=ocd`} download>{text.page.exportOcd}</a>}
          <a className={styles.buttonLink} href={`${base}/export?format=geojson`} download>{text.page.exportGeojson}</a></>}>
          {!canDownloadSource && <p className={styles.muted} data-testid="map-project-export-locked-note">
            {project.base.format === "OCD" ? mapBankText.projectProtection.exportOcdLocked : mapBankText.projectProtection.exportMapperLocked}</p>}
        </ActionRow>
        <div className={head.convert}><MapProjectConvertExport base={base} sourceFormat={project.base.format} canDownloadSource={canDownloadSource}
          initialReport={initialConversionReport} /></div>
        {canDownloadSource && <ActionRow title={text.page.download} help={project.base.fileName}
          action={<a className={styles.buttonLink} href={`${base}/source`} download>{text.page.downloadShort}</a>} />}
        <h3 className={head.listLabel}>{text.page.outputs}</h3>
        {project.outputs.length === 0 ? <p className={styles.muted}>{text.page.noOutputs}</p>
          : <ul className={head.outputs} data-testid="map-project-outputs">{project.outputs.map(output => <li key={output.outputId}>
            <span>{text.page.outputLine(output.fileName, output.changes, day(output.createdAt))}{output.versionId ? ` · ${text.page.inArchive}` : ""}</span>
            {canDownloadSource
              ? <a className={hub.textLink} href={`${base}/outputs/${encodeURIComponent(output.outputId)}`} download
                aria-label={text.page.downloadOutput(output.fileName)}>{text.page.downloadShort}</a>
              : <span className={styles.muted} data-testid="map-project-output-locked">{mapBankText.badges.downloadLocked}</span>}
          </li>)}</ul>}
      </section>}
      {active === "delning" && <MapProjectSharingSection project={project} base={base} busy={busy} run={run} onSaved={load}
        onCatalogStatusChange={setCatalogPublished} initialCatalog={initialCatalog} />}
      {active === "medlemmar" && <MembersSection view={project} base={base} busy={busy} mailEnabled={mailEnabled} run={run} onChanged={load}
        onMessage={setMessage} />}
      {active === "statistik" && <ProjectStatsSection base={base} canDecide={project.viewer.canDecide} />}
      {active === "namn" && manage && <ProjectSettings view={project} base={base} busy={busy} run={run} />}
      {active === "bild" && manage && <section aria-labelledby="map-project-picture" id="bild">
        <SectionHeading id="map-project-picture" title={pictureText.title["map-project"]} />
        <p className={styles.muted}>{pictureText.help["map-project"]}</p>
        <PictureEditor kind="map-project" endpoint={`${base}/picture`} name={project.name}
          excerptHref={canDownloadSource ? `${mapHref}?bild=utsnitt` : undefined} onChanged={() => void load()} />
      </section>}
      {active === "radera" && manage && <DeleteProject view={project} base={base} />}
    </SectionPage>
  </main>;
}

const order = ["base", "changes", "size", "used"];

type Run = (action: () => Promise<{ status: number; json: unknown }>, ok: string, conflict?: string) => Promise<unknown>;

function MembersSection({ view, base, busy, mailEnabled, run, onChanged, onMessage }: { view: MapProjectView; base: string; busy: boolean;
  mailEnabled: boolean; run: Run; onChanged: () => Promise<void>; onMessage: (message: Message) => void }) {
  const failure = useMapProjectFailure();
  const text = useTexts(mapProjectSv, mapProjectEn);
  const mailNoteText = useTexts(invitationMailNote, invitationMailNoteEn);
  const copy = text.members;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MapProjectRole>("EDIT");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const manage = view.viewer.canManage;

  async function invite(event: FormEvent) {
    event.preventDefault();
    const result = await clubRequest(`${base}/members`, "POST", { formatVersion: 1, requestId, email: email.trim().toLowerCase(), role });
    setRequestId(crypto.randomUUID());
    if (result.status === 200 || result.status === 201) {
      const mail = invitationMailOutcomeSchema.catch("off").parse((result.json as { mail?: unknown } | undefined)?.mail);
      onMessage({ tone: "ok", text: `${copy.invited} ${mailNoteText[mail]}` });
      setEmail(""); await onChanged();
    } else onMessage({ tone: "error", text: result.status === 409 ? copy.exists : failure(result.status) });
  }

  const remove = (who: string, body: { accountId: string | null; invitationId: string | null }, self = false) => {
    if (!window.confirm(self ? copy.leaveConfirm : copy.removeConfirm(who))) return;
    void run(() => clubRequest(`${base}/members`, "DELETE", { formatVersion: 1, ...body }), text.page.saved,
      view.club ? copy.lastOwner : copy.lastOwnerOwn)
      .then(done => { if (done && self) window.location.assign("/organizer/map-projects"); });
  };

  return <section aria-labelledby="map-project-members">
    <h2 id="map-project-members">{copy.title}</h2>
    <p className={styles.muted}>{manage ? copy.help : copy.readerHelp} {view.club ? copy.clubAdmins : ""}</p>
    <ul className={styles.list} data-testid="map-project-members">
      {view.members.map(member => {
        const you = member.accountId === view.viewer.accountId;
        return <li key={member.accountId}>
          <div><strong>{member.name}{you ? ` (${copy.you})` : ""}</strong>
            <span>{[text.roles[member.role], member.edits ? copy.edits(member.edits) : ""].filter(Boolean).join(" · ")}</span></div>
          <div className={styles.actions}>
            {manage && !you && <select aria-label={`${copy.changeRole}: ${member.name}`} value={member.role} disabled={busy}
              onChange={event => void run(() => clubRequest(`${base}/members`, "PUT", { formatVersion: 1, accountId: member.accountId,
                role: event.target.value }), text.page.saved, copy.lastOwner)}>
              {ROLES.map(value => <option key={value} value={value}>{text.roles[value]}</option>)}
            </select>}
            {(manage || you) && <Button variant="secondary" disabled={busy}
              onClick={() => remove(member.name, { accountId: member.accountId, invitationId: null }, you)}>{you ? copy.leave : copy.remove}</Button>}
          </div>
        </li>;
      })}
      {view.invitations.map(invitation => <li key={invitation.invitationId}>
        <div><strong>{invitation.email}</strong><span>{[text.roles[invitation.role], copy.pending,
          invitationSentText(invitation.sentAt, mailEnabled)].filter(Boolean).join(" · ")}</span></div>
        <div className={styles.actions}>
          <InvitationActions name={invitation.email} mailEnabled={mailEnabled} disabled={busy} onSent={onChanged}
            endpoint={`${base}/invitations/${invitation.invitationId}`} />
          <Button variant="secondary" disabled={busy} onClick={() => remove(invitation.email, { accountId: null, invitationId: invitation.invitationId })}>
            {copy.remove}</Button>
        </div>
      </li>)}
    </ul>
    {manage && <form className={styles.form} onSubmit={event => void invite(event)} aria-label={copy.invite}>
      <div className={styles.inline}>
        <Field label={copy.email}><input type="email" autoComplete="off" autoCapitalize="none" spellCheck={false} value={email}
          onChange={event => setEmail(event.target.value)} required /></Field>
        <Select label={copy.role} value={role} onChange={event => setRole(event.target.value as MapProjectRole)} help={text.roleHelp[role]}>
          {ROLES.map(value => <option key={value} value={value}>{text.roles[value]}</option>)}
        </Select>
      </div>
      <Button type="submit" disabled={busy || !email.trim()}>{copy.inviteButton}</Button>
    </form>}
    {manage && <ClubMemberPicker base={base} busy={busy} onChanged={onChanged} onMessage={onMessage} />}
    {manage && <JoinLinks base={base} links={view.joinLinks} busy={busy} onChanged={onChanged} onMessage={onMessage} />}
  </section>;
}

function ProjectSettings({ view, base, busy, run }: { view: MapProjectView; base: string; busy: boolean; run: Run }) {
  const text = useTexts(mapProjectSv, mapProjectEn);
  const [name, setName] = useState(view.name);
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(() => clubRequest(base, "PUT", { formatVersion: 1, name: name.trim() }), text.page.saved);
  };
  const toggle = () => {
    const closing = view.status === "OPEN";
    if (closing && !window.confirm(text.page.closeConfirm)) return;
    void run(() => clubRequest(base, "PUT", { formatVersion: 1, status: closing ? "CLOSED" : "OPEN" }), text.page.saved);
  };
  return <section aria-labelledby="map-project-settings">
    <h2 id="map-project-settings">{text.page.settings}</h2>
    <form className={styles.form} onSubmit={save}>
      <Field label={text.page.name}><input value={name} maxLength={120} onChange={event => setName(event.target.value)} required /></Field>
      <div className={styles.actions}>
        <Button type="submit" disabled={busy || !name.trim() || name.trim() === view.name}>{text.page.save}</Button>
        <Button variant="secondary" disabled={busy} onClick={toggle}>{view.status === "OPEN" ? text.page.close : text.page.reopen}</Button>
      </div>
    </form>
  </section>;
}

/**
 * Radera projektet (bara ägaren): ett andra steg i sidan som säger vad som försvinner, sedan «Ja, radera». Ingen dialogruta.
 * Pågående körningar ger 422 `MAP_PROJECT_BUSY`. Efter raderingen går sidan till listan.
 */
function DeleteProject({ view, base }: { view: MapProjectView; base: string }) {
  const failure = useMapProjectFailure();
  const text = useTexts(mapProjectSv.remove, mapProjectEn.remove);
  const [asking, setAsking] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState("");
  async function remove() {
    setWorking(true); setProblem("");
    try {
      const result = await clubRequest(base, "DELETE");
      if (result.status === 200) { window.location.assign("/organizer/map-projects"); return; }
      const error = (result.json as { error?: string } | undefined)?.error;
      setProblem(result.status === 422 && error === "MAP_PROJECT_BUSY" ? text.busy : failure(result.status));
      setAsking(false);
    } finally { setWorking(false); }
  }
  return <section aria-labelledby="map-project-delete">
    <h2 id="map-project-delete">{text.title}</h2>
    <p className={styles.muted}>{text.help}</p>
    {problem && <Notice tone="error" role="alert">{problem}</Notice>}
    {!asking ? <div className={styles.actions}>
      <Button variant="secondary" onClick={() => setAsking(true)} data-testid="map-project-delete-start">{text.start}</Button></div>
      : <Notice tone="attention" role="alert">
        <p>{text.warning(view.name)}</p>
        <ul>{text.items.map(item => <li key={item}>{item}</li>)}</ul>
        <p>{text.stays}</p>
        <div className={styles.actions}>
          <Button disabled={working} aria-busy={working} onClick={() => void remove()} data-testid="map-project-delete-confirm">
            {working ? text.working : text.sure}</Button>
          <Button variant="secondary" disabled={working} onClick={() => setAsking(false)}>{text.cancel}</Button>
        </div>
      </Notice>}
  </section>;
}

/** Storleken i kB, MB eller GB (1000-steg, som filhanterarna), med en decimal under 10. */
function byteSize(bytes: number, locale: string): string {
  const units = ["B", "kB", "MB", "GB"];
  let value = bytes, unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit += 1; }
  return `${value.toLocaleString(locale, { maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0 })} ${units[unit]}`;
}
