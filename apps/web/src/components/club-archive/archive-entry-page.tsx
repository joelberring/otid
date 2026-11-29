"use client";

import { useClubFailure } from "./use-club-failure";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { clubArchiveEn } from "../../i18n/club-archive-en";
import { useLanguage, useTexts } from "../language-provider";
import Link from "next/link";
import type { ClubArchiveEntryView, MapAgreement, TrainingLevel, TrainingMoment } from "@o-tid/contracts";
import { clubArchiveSv } from "../../i18n/club-archive-sv";
import { clubBase, clubRequest } from "../../lib/club-request";
import { levelsFromCourseNames } from "../../lib/club-archive-filter";
import { MomentBadges, MomentPicker, tagsFromText } from "../training-moments/moment-picker";
import { Button, DateInput, Facts, Field, Notice, SectionHeading } from "../ui";
import { humanDate } from "../../lib/human-date";
import { todayIn } from "../../lib/my-events-order";
import { MapAgreementSummary } from "../training-group/map-agreement";
import { mapBankEn } from "../../i18n/map-bank-en";
import { mapBankSv } from "../../i18n/map-bank-sv";
import { CoursePreview, useRenderedVersion } from "./course-preview";
import { MapCheckChip } from "./map-check";
import { ClubMapPolicyBadges, MapRightsEditor } from "./map-rights-editor";
import { ReuseDialog } from "./reuse-dialog";
import { usePpen } from "./use-ppen";
import styles from "./club-archive.module.css";

type Message = { tone: "ok" | "error"; text: string };

function EditForm({ view, onSaved, onCancel }: { view: ClubArchiveEntryView; onSaved: () => Promise<void>; onCancel: () => void }) {
  const failure = useClubFailure();
  const text = useTexts(clubArchiveSv.entry, clubArchiveEn.entry);
  const entry = view.entry;
  const [date, setDate] = useState(entry.trainingDate ?? "");
  const [place, setPlace] = useState(entry.place);
  const [title, setTitle] = useState(entry.title);
  const [leader, setLeader] = useState(entry.leader ?? "");
  const [tags, setTags] = useState(entry.tags.join(", "));
  const [moments, setMoments] = useState<TrainingMoment[]>([...entry.moments]);
  const [levels, setLevels] = useState<TrainingLevel[]>([...entry.levels]);
  const suggested = useMemo(() => levelsFromCourseNames(view.courseFiles.flatMap(file => file.courses.map(course => course.name))), [view.courseFiles]);
  const [notes, setNotes] = useState(entry.notes ?? "");
  const [problem, setProblem] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    const result = await clubRequest(`${clubBase(view.clubId)}/archive/${entry.entryId}`, "PUT", { formatVersion: 1, trainingDate: date || null,
      place: place.trim(), title: title.trim(), leader: leader.trim(), notes: notes.trim(),
      tags: tagsFromText(tags), moments, levels });
    if (result.status !== 200) { setProblem(failure(result.status)); return; }
    await onSaved();
  }
  return <form className={styles.form} onSubmit={event => void save(event)} aria-label={text.edit}>
    <div className={styles.inline}>
      <Field label={text.date}><DateInput value={date} onChange={event => setDate(event.target.value)} /></Field>
      <Field label={text.place}><input value={place} maxLength={200} onChange={event => setPlace(event.target.value)} /></Field>
    </div>
    <Field label={text.titleField}><input value={title} maxLength={200} onChange={event => setTitle(event.target.value)} /></Field>
    <Field label={text.leader}><input value={leader} maxLength={200} onChange={event => setLeader(event.target.value)} /></Field>
    <MomentPicker moments={moments} levels={levels} tags={tags} suggestedLevels={suggested} onChange={change => {
      if (change.moments) setMoments(change.moments);
      if (change.levels) setLevels(change.levels);
      if (change.tags !== undefined) setTags(change.tags);
    }} />
    <Field label={text.notes}><textarea value={notes} maxLength={4000} onChange={event => setNotes(event.target.value)} /></Field>
    <div className={styles.actions}>
      <Button variant="primary" type="submit" disabled={!title.trim()}>{text.save}</Button>
      <Button variant="secondary" onClick={onCancel}>{text.cancel}</Button>
    </div>
    {problem && <Notice tone="error" role="alert">{problem}</Notice>}
  </form>;
}

const agreementOf = (map: ClubArchiveEntryView["maps"][number]): MapAgreement => ({ ownership: map.ownership, ownerKind: map.ownerKind,
  ownerName: map.ownerName, agreement: map.agreement, validUntil: map.validUntil, contact: map.contact, trainingOnly: map.trainingOnly,
  feePerPrint: map.feePerPrint, noPublicDisplay: map.noPublicDisplay });

/**
 * ADR-0194 beslut 3–4: träningen i arkivet (`/organizer/clubs/[clubId]/arkiv/[entryId]`). Banan på kartversionen den
 * gjordes med, banfilerna med deras karta, kartans rättigheter, originalen och "Använd igen". Administratörer ändrar
 * rubrik, datum, ledare, taggar och anteckning och väljer karta för hand.
 */
export function ArchiveEntryPage({ clubId, entryId, initialView }: { clubId: string; entryId: string; initialView?: ClubArchiveEntryView | undefined }) {
  const failure = useClubFailure();
  const clubArchiveText = useTexts(clubArchiveSv, clubArchiveEn);
  const text = useTexts(clubArchiveSv.entry, clubArchiveEn.entry);
  const mapBankText = useTexts(mapBankSv, mapBankEn);
  const language = useLanguage();
  const [view, setView] = useState<ClubArchiveEntryView | undefined>(initialView);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<Message>();
  const [fileId, setFileId] = useState<string>();
  const [courseId, setCourseId] = useState<string>();
  const [reuseOpen, setReuseOpen] = useState(false);

  const load = useCallback(async () => {
    const result = await clubRequest(`${clubBase(clubId)}/archive/${entryId}`);
    if (result.status !== 200) { setFailed(true); return; }
    setView(result.json as ClubArchiveEntryView);
  }, [clubId, entryId]);
  useEffect(() => { if (!initialView) void load(); }, [initialView, load]);

  const file = view?.courseFiles.find(candidate => candidate.courseFileId === fileId) ?? view?.courseFiles.find(candidate => candidate.mapVersion)
    ?? view?.courseFiles[0];
  const ppen = usePpen(clubId, file);
  const folderVersion = useMemo(() => {
    if (!view) return null;
    for (const map of view.maps) for (const version of map.versions) if (view.folderVersionIds.includes(version.versionId)) return version;
    return null;
  }, [view]);
  const previewVersion = file?.mapVersion ? { versionId: file.mapVersion.versionId, fileName: file.mapVersion.fileName }
    : file ? null : folderVersion ? { versionId: folderVersion.versionId, fileName: folderVersion.fileName } : null;
  // ADR-0209 beslut C: kartfilen hör till kartbanken; utan den ritas ingen förhandsvisning (bilden i listan finns kvar).
  const rendered = useRenderedVersion(clubId, view?.viewer.access.mapBank === false ? null : previewVersion);
  const courses = ppen ? [...ppen.document.courses].sort((a, b) => a.order - b.order) : [];
  const selectedCourse = courses.find(course => course.id === courseId)?.id ?? courses[0]?.id;
  const courseDataCourse = file?.courseData ? file.courseData.find(course => course.name === courseId) ?? file.courseData[0] : undefined;

  async function setMap(courseFileId: string, mapVersionId: string) {
    const result = await clubRequest(`${clubBase(clubId)}/course-files/${courseFileId}`, "PUT", { formatVersion: 1, mapVersionId: mapVersionId || null });
    setMessage(result.status === 200 ? { tone: "ok", text: text.saved } : { tone: "error", text: failure(result.status) });
    await load();
  }

  async function remove() {
    if (!window.confirm(text.removeConfirm)) return;
    const result = await clubRequest(`${clubBase(clubId)}/archive/${entryId}`, "DELETE");
    if (result.status === 200) window.location.assign(`/organizer/clubs/${clubId}`);
    else setMessage({ tone: "error", text: failure(result.status) });
  }

  const back = <Link href={`/organizer/clubs/${clubId}`}>{clubArchiveText.backToArchive}</Link>;
  if (failed) return <main className={styles.page}><p className={styles.kicker}>{back}</p><Notice tone="error" role="alert">{clubArchiveText.loadFailed}</Notice></main>;
  if (!view) return <main className={styles.page}><p className={styles.kicker}>{back}</p><p role="status">{clubArchiveText.loading}</p></main>;
  const entry = view.entry;
  const admin = view.viewer.role === "OWNER" || view.viewer.role === "ADMIN";
  const mapBank = view.viewer.access.mapBank;
  const allVersions = view.maps.flatMap(map => map.versions.map(version => ({ map, version })));
  const usedVersionIds = new Set([...view.folderVersionIds, ...view.courseFiles.flatMap(courseFile => courseFile.mapVersion ? [courseFile.mapVersion.versionId] : [])]);
  const courseCount = view.courseFiles.reduce((sum, courseFile) => sum + courseFile.courses.length, 0);
  const mapName = file?.mapVersion?.mapName ?? (view.maps.length === 1 ? view.maps[0]!.name : undefined);
  const reuse = mapBank && <Button variant="primary" onClick={() => setReuseOpen(true)} disabled={view.courseFiles.length === 0 && allVersions.length === 0}>
    {clubArchiveText.reuse.open}</Button>;
  return <main className={styles.page}>
    <p className={styles.kicker}><Link href={`/organizer/clubs/${clubId}`}>{view.clubName}</Link> · <Link href={`/organizer/clubs/${clubId}#trainings`}>
      {clubArchiveText.tabs.trainings}</Link> · <span>{entry.title}</span></p>
    {message && <Notice tone={message.tone} role={message.tone === "ok" ? "status" : "alert"}>{message.text}</Notice>}
    <div className={styles.entryTop}>
      <section className={styles.entryPicture} aria-labelledby="entry-preview">
        <h2 id="entry-preview" className="visually-hidden">{text.preview}</h2>
        <CoursePreview version={rendered} document={ppen?.document} courseId={selectedCourse} courseData={courseDataCourse}
          label={`${text.preview}: ${entry.title}`} />
        {courses.length > 1 && <div className={styles.coursePick} role="group" aria-label={text.courses}>
          {courses.map(course => <Button key={course.id} variant="secondary" aria-pressed={course.id === selectedCourse}
            onClick={() => setCourseId(course.id)}>{course.name}</Button>)}
        </div>}
        {file?.courseData && file.courseData.length > 1 && <div className={styles.coursePick} role="group" aria-label={text.courses}>
          {file.courseData.map(course => <Button key={course.name} variant="secondary" aria-pressed={course.name === courseDataCourse?.name}
            onClick={() => setCourseId(course.name)}>{course.name}</Button>)}
        </div>}
      </section>
      <div className={styles.entryFacts}>
        <h1>{entry.title}</h1>
        <Facts items={[
          { key: "date", label: text.date, value: entry.trainingDate ? humanDate(entry.trainingDate, language, todayIn("Europe/Stockholm", new Date())) : entry.year },
          { key: "map", label: text.map, value: mapName },
          { key: "courses", label: text.courses, value: courseCount > 0 ? String(courseCount) : undefined },
          { key: "leader", label: text.leader, value: entry.leader }
        ]} />
        <MomentBadges moments={entry.moments} levels={entry.levels} tags={entry.tags} />
        <div className={styles.actions}>
          {reuse}
          {admin && !editing && <Button onClick={() => setEditing(true)}>{text.edit}</Button>}
        </div>
        <p className={styles.muted} data-testid="entry-added">{clubArchiveText.added.full(entry.added)}</p>
        {entry.status !== "COMPLETE" && <p className={styles.muted}>{clubArchiveText.status[entry.status]}</p>}
        {/* Ägaren 2026-11-03 försökte flytta en start här: arkivet visar bara; ändringar görs i en kopia (Använd igen). */}
        <p className={styles.muted} data-testid="archive-read-only">{text.readOnlyHint}</p>
        {entry.notes && <p>{entry.notes}</p>}
        {!mapBank && <p className={styles.muted} data-testid="map-bank-closed">{text.mapBankClosed}</p>}
        {(entry.sourcePath || view.sourceRace) && <dl className={styles.facts}>
          {entry.sourcePath && <><dt>{text.source}</dt><dd>{entry.sourcePath}</dd></>}
          {view.sourceRace && <><dt>{text.fromRace}</dt><dd data-testid="entry-source-race">{view.sourceRace.publicPath
            ? <Link href={view.sourceRace.publicPath}>{view.sourceRace.name}</Link> : view.sourceRace.name} ({view.sourceRace.date})</dd></>}
        </dl>}
      </div>
    </div>
    {editing && <EditForm view={view} onCancel={() => setEditing(false)} onSaved={async () => { setEditing(false); setMessage({ tone: "ok", text: text.saved }); await load(); }} />}
    <section aria-labelledby="entry-courses">
      <SectionHeading id="entry-courses" title={text.files} />
      {view.courseFiles.length === 0 && <p className={styles.muted}>{text.fileWithoutCourses}</p>}
      <ul className={styles.fileRows}>
        {view.courseFiles.map(courseFile => <li key={courseFile.courseFileId} data-testid="course-file">
          <div className={styles.fileRow}>
            <div className={styles.fileText}>
              <h3>{courseFile.fileName}</h3>
              <p className={styles.small}>{courseFile.courses.map(course => [course.name, text.controls(course.controls),
                course.lengthM ? text.length(course.lengthM) : ""].filter(Boolean).join(" ")).join(" · ") || "–"}</p>
            </div>
            <div className={styles.fileLinks}>
              {view.courseFiles.length > 1 && <button type="button" className={styles.sideLink}
                aria-pressed={courseFile.courseFileId === file?.courseFileId} aria-label={`${text.showOnMap}: ${courseFile.fileName}`}
                onClick={() => { setFileId(courseFile.courseFileId); setCourseId(undefined); }}>{text.showOnMap}</button>}
              <a className={styles.sideLink} href={`${clubBase(clubId)}/course-files/${courseFile.courseFileId}`} download>{text.download}</a>
            </div>
          </div>
          {/* En banfil utan banor (t.ex. Sänka skepp, som bara har ett rutnät) är inget fel: säg vad som gäller i stället. */}
          {courseFile.problem && (/Course saknas/.test(courseFile.problem) ? <p className={styles.muted}>{text.fileWithoutCourses}</p>
            : <p className={styles.warning}>{text.problem} {courseFile.problem}</p>)}
          <p className={styles.small}>{text.madeWith}: {courseFile.mapVersion
            ? `${courseFile.mapVersion.mapName} (${courseFile.mapVersion.versionDate ?? "–"}, ${courseFile.mapVersion.latest ? text.latest : text.olderVersion})`
            : "–"} · {view.sourceRace && courseFile.resolution === "FOLDER"
            ? text.resolutionFromRace : text.resolution[courseFile.resolution]}</p>
          {admin && <select aria-label={`${text.chooseMap}: ${courseFile.fileName}`} value={courseFile.mapVersion?.versionId ?? ""}
            onChange={event => void setMap(courseFile.courseFileId, event.target.value)}>
            <option value="">{text.noMap}</option>
            {allVersions.map(({ map, version }) => <option key={version.versionId} value={version.versionId}>{map.name} – {version.versionDate ?? "–"} {version.fileName}</option>)}
          </select>}
        </li>)}
      </ul>
    </section>
    <section aria-labelledby="entry-rights">
      <SectionHeading id="entry-rights" title={text.rights} />
        {view.maps.map(map => {
          const downloadLocked = map.sourceDownloadPolicy === "CUSTODIANS_ONLY";
          const canDownloadSource = mapBank && (!downloadLocked || admin);
          return <div key={map.mapId} data-testid="archive-map-rights">
            <MapAgreementSummary agreement={agreementOf(map)} title={map.name} />
            <ClubMapPolicyBadges map={map} />
            {downloadLocked && !admin && (
              <Notice tone="attention" role="status">
                <span data-testid="archive-map-download-locked-notice">{mapBankText.badges.downloadLockedNote}</span>
              </Notice>
            )}
            {admin && <MapRightsEditor clubId={clubId} map={map} onSaved={load} />}
            <ul className={styles.versionList} aria-label={`${text.mapVersion}: ${map.name}`}>{map.versions.map(version => <li key={version.versionId}>
              <span className={styles.versionDate}>{version.versionDate ?? "–"}</span>
              <span className={styles.versionFile}>
                {canDownloadSource
                  ? <a href={`${clubBase(clubId)}/map-versions/${version.versionId}`} download>{version.fileName}</a>
                  : <span>{version.fileName}</span>}
                {mapBank && downloadLocked && !admin && (
                  <span className={styles.small} data-testid="archive-map-version-download-locked">{mapBankText.badges.downloadLocked}</span>
                )}
                {usedVersionIds.has(version.versionId) && <span className={styles.small}>{text.usedHere}</span>}
                <MapCheckChip check={version.check} />
              </span>
              {version.versionId === map.latestVersionId ? <span className={styles.latest}>{clubArchiveText.maps.latest}</span> : <span />}
            </li>)}</ul>
          </div>;
        })}
        {admin && <p><Button variant="danger" onClick={() => void remove()}>{text.remove}</Button></p>}
    </section>
    {reuseOpen && <ReuseDialog view={view} initialFileId={file?.courseFileId} onClose={() => setReuseOpen(false)} />}
  </main>;
}
