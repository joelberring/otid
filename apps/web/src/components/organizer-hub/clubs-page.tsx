"use client";

import { useEffect, useState } from "react";
import type { ClubSummary, GroupSummary } from "@o-tid/contracts";
import { clubArchiveEn } from "../../i18n/club-archive-en";
import { clubArchiveSv } from "../../i18n/club-archive-sv";
import { hubEn } from "../../i18n/hub-en";
import { hubSv } from "../../i18n/hub-sv";
import { trainingGroupEn } from "../../i18n/training-group-en";
import { trainingGroupSv } from "../../i18n/training-group-sv";
import { clubRequest } from "../../lib/club-request";
import { groupRequest } from "../../lib/training-group-client";
import { ClubStep } from "../club-affiliation/club-step";
import { NewClubForm } from "../club-archive/my-clubs";
import { MyPlanTasks } from "../club-planning/my-plan-tasks";
import { useTexts } from "../language-provider";
import { ListRow, RowList, SectionHeading } from "../ui";
import { clubThumb } from "./hub-parts";
import { NewGroupForm } from "../training-group/my-groups";
import { useMyEvents } from "./use-my-events";
import styles from "./hub.module.css";

/**
 * Steg F4: Klubb (`/organizer/clubs`). Klubbytorna och träningsgrupperna kontot är med i (förut remsan Mina klubbar i Mitt O-Tid),
 * «Ny klubbyta» och «Ny grupp» (öppnas med `?ny=klubb` och `?ny=grupp`), klubbfrågan för den som inte är med i någon klubbyta och
 * mina uppgifter i klubbarnas planering.
 */
export function ClubsPage() {
  const text = useTexts(hubSv, hubEn);
  const clubText = useTexts(clubArchiveSv, clubArchiveEn);
  const groupText = useTexts(trainingGroupSv, trainingGroupEn);
  useMyEvents(false);
  const [clubs, setClubs] = useState<ClubSummary[]>();
  const [groups, setGroups] = useState<GroupSummary[]>();
  const [creating, setCreating] = useState<"club" | "group">();
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("ny");
    if (wanted === "klubb") setCreating("club");
    if (wanted === "grupp") setCreating("group");
    let active = true;
    void clubRequest("/api/organizer/clubs").then(result => {
      if (active) setClubs(result.status === 200 ? (result.json as { clubs: ClubSummary[] }).clubs : []);
    });
    void groupRequest("/api/organizer/groups").then(result => {
      if (active) setGroups(result.status === 200 ? (result.json as { groups: GroupSummary[] }).groups : []);
    });
    return () => { active = false; };
  }, []);
  const toggle = (kind: "club" | "group") => setCreating(current => current === kind ? undefined : kind);
  return <main className={styles.page}>
    <header className={`${styles.head} ${styles.phoneHidden}`}>
      <div><h1 className={styles.title}>{text.clubsTitle}</h1><p className={styles.lead}>{text.clubsHint}</p></div>
    </header>
    {clubs === undefined && <p className={styles.muted} role="status">{text.loading}</p>}
    <ClubStep skip={clubs === undefined || clubs.length > 0} />
    <MyPlanTasks />
    <section id="mina-klubbar" aria-labelledby="clubs-mine" data-testid="my-places">
      <SectionHeading id="clubs-mine" title={text.myClubs} />
      {clubs && clubs.length > 0 && <RowList label={text.myClubs} testId="clubs-list">
        {clubs.map(club => <ListRow key={club.clubId} href={`/organizer/clubs/${encodeURIComponent(club.clubId)}`} title={club.name}
          thumb={clubThumb(clubs, club)}
          meta={[clubText.roles[club.role], text.clubLine(club.entries, club.maps ?? 0), club.pending ? text.pending(club.pending) : ""]
            .filter(Boolean).join(" · ")} />)}
      </RowList>}
      {clubs && clubs.length === 0 && <p className={styles.muted}>{text.noClubs}</p>}
      <div className={styles.createRow}><NewClubForm open={creating === "club"} onToggle={() => toggle("club")} /></div>
    </section>
    <section id="mina-grupper" aria-labelledby="clubs-groups">
      <SectionHeading id="clubs-groups" title={text.myGroups} />
      {groups && groups.length > 0 && <RowList label={text.myGroups}>
        {groups.map(group => <ListRow key={group.groupId} title={group.name}
          href={group.role === "LEADER" ? `/organizer/groups/${encodeURIComponent(group.groupId)}` : `/g/${group.code}`}
          meta={`${groupText.myGroups.role[group.role]} · ${groupText.myGroups.sessions(group.sessions)}`} />)}
      </RowList>}
      <div className={styles.createRow}><NewGroupForm open={creating === "group"} onToggle={() => toggle("group")} /></div>
    </section>
  </main>;
}
