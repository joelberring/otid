import { fetchRaceFeesAsAdmin, getRaceFeesAsAdmin, importRaceFeesFromEntryListAsAdmin, saveRaceFeeSettingsAsAdmin } from "@o-tid/application";
import { loadRaceNavigationFacts, readBingoAsAdmin, readMastermindAsStaff, setBingoAsAdmin, setMastermindStationsAsAdmin, syncMastermindAsStaff } from "@o-tid/application";
import { loadStartDrawSetupAsAdmin, previewStartDrawAsAdmin, commitStartDrawAsAdmin, previewRaceDateMoveAsAdmin,
  listResultFinalizationCandidatesAsAdmin, finalizeResultsAsAdmin,
  exportIofResultListAsAdmin, exportFrozenIofResultListAsAdmin, listFrozenRaceFinalizationsAsAdmin,
  requireRaceRole, changeEntryClassAsAdmin, listEntryClassesAsAdmin, logoutUserAccountSession,
  listEntryTransfersAsAdmin, transferEntryAsAdmin, previewEntryTransferAsAdmin, dismissUnknownReadoutsAsAdmin,
  changeClassCapacityAsAdmin, editClassAsAdmin, previewClassEditAsAdmin,
  createManualCourseClassAsAdmin, createManualClassAsAdmin, listCoursesForEditAsAdmin, previewCourseEditAsAdmin,
  editCourseAsAdmin,
  getEntryStatusAsAdmin, setEntryStatus, listUnknownReadoutResolutionCandidatesAsAdmin,
  resolveUnknownReadoutAsAdmin, changeEntryCardAsAdmin, changeEntryCardRentalAsAdmin,
  changeEntryCardRentalReturnAsAdmin, reuseReturnedRentalCardAsAdmin,
  changeEntryStartTimeAsAdmin, listResultRecalculationCandidatesAsAdmin,
  recalculateEntryAsAdmin, getAdministratorEffectiveResult, listSpeakerBoardAsAdmin,
  listClassResultRecalculationCandidatesAsAdmin, recalculateClassResultsAsAdmin,
  listEntryIdentitiesAsAdmin, changeEntryIdentityAsAdmin, registerEntryAsAdmin,
  listEntryRegistrationCandidatesAsAdmin, listAdministratorEntryChanges,
  getStartListPublicationPreviewAsAdmin, decideStartListPublicationAsAdmin,
  exportCurrentStartListXmlAsAdmin,
  listAdministratorForestWatch, registerAdministratorReturn, withdrawAdministratorReturn, correctAdministratorStart,
  listCheckinHistoryAsAdmin, readStartCheckinConflictReviewAsAdmin, reviewStartCheckinConflictsAsAdmin,
  previewEntryVariantAsAdmin, changeEntryVariantAsAdmin, distributeClassVariantsAsAdmin, previewClassVariantRebalanceAsAdmin,
  readMapBundlesAsAdmin, recordMapPrintAsAdmin, saveMapReserveAsAdmin,
  getRelayOverviewAsAdmin, createRelayClassAsAdmin, registerRelayTeamAsAdmin,
  changeRelayLegRunnerAsAdmin, setRelayStartTimesAsAdmin, saveRaceSettingsAsAdmin,
  editRelayClassAsAdmin, editRelayTeamAsAdmin, removeRelayTeamAsAdmin, setRelayTeamDidNotStartAsAdmin, changeRelayLegVariantAsAdmin,
  getEventorSettingsAsAdmin, saveEventorKeyAsAdmin, removeEventorKeyAsAdmin, testEventorConnectionAsAdmin,
  listEventorEventsAsAdmin, chooseEventorEventAsAdmin, previewEventorSyncAsAdmin, previewCourseFileAsAdmin,
  syncConsequenceAsAdmin, applySyncAsAdmin, getSourceSyncStatusAsAdmin,
  previewRogainingChangeAsAdmin, changeRogainingAsAdmin,
  readRaceMapStateAsAdmin, readRaceMapImageAsAdmin, saveRaceMapAsAdmin, georeferenceRaceMapAsAdmin,
  removeRaceMapAsAdmin, saveParticipantRouteAsAdmin, removeParticipantRouteAsAdmin,
  saveRaceMapSourceAsAdmin, readRaceMapSourceFileAsAdmin, readRaceMapProjectLink, removeRaceMapSourceAsAdmin, updateRaceMapSourceLockAsAdmin, stageMapContent, discardStagedMapContent,
  readRouteChoiceAsAdmin, saveRouteChoiceSettingsAsAdmin, publishRouteChoiceAsAdmin, readRouteChoiceCalibrationAsAdmin,
  readCourseSettingAsAdmin, saveCourseSettingAsAdmin, importCourseSettingAsAdmin, listCourseSettingRevisionsAsAdmin,
  requireCourseSettingAccess, saveCourseSettingEditsAsAdmin, setCourseSettingModeAsAdmin, listCourseSettingNotesAsAdmin,
  createMapLinkAsAdmin, readMapLinkAsAdmin, revokeMapLinkAsAdmin, editCourseSettingNoteAsAdmin,
  createCourseSettingNoteAsAdmin, replyCourseSettingNoteAsAdmin, setCourseSettingNoteStatusAsAdmin, readCourseSettingNotePhotoAsAdmin,
  deleteCourseSettingNoteAsAdmin, deleteCourseSettingNoteReplyAsAdmin,
  listCourseSettingInspectionsAsAdmin, setCourseSettingInspectionAsAdmin, readForkLetterFactsAsAdmin,
  listPrintJobsAsAdmin, createPrintJobAsAdmin, readPrintJobPdfAsAdmin, deletePrintJobAsAdmin, readPrintLinkAsAdmin, createPrintLinkAsAdmin,
  revokePrintLinkAsAdmin, deletePrintLinkSavedProfileAsAdmin,
  listRacePrintFiles, readRacePrintFile, removeRacePrintFile, saveRacePrintFile,
  uploadPaperImageAsAdmin, readPaperImageAsAdmin, listPaperLibraryAsAdmin, savePaperLibraryAsAdmin, deletePaperLibraryAsAdmin,
  listCourseSettingSuggestionsAsAdmin, createCourseSettingSuggestionAsAdmin, decideCourseSettingSuggestionAsAdmin, type CourseSettingPrincipal,
  readCourseSettingRevisionAsAdmin, restoreCourseSettingRevisionAsAdmin, labelCourseSettingRevisionAsAdmin, readCourseSettingOriginalAsAdmin, previewCourseSettingTransferAsAdmin,
  listRacePeopleAsAdmin, grantRacePersonAsAdmin, revokeRacePersonAsAdmin, changeRacePersonRoleAsAdmin, resendRacePersonInvitation,
  setRacePublicationAsAdmin, setCoursesPublicAsAdmin, setPublicTimingAsAdmin, readControlMapAsAdmin, readEntryControlMapAsAdmin, getRadioSettingsAsAdmin, saveRadioSettingsAsAdmin,
  fetchRadioNowAsAdmin, registerReadoutCard, previewRemainingRunnersAsAdmin, markRemainingDidNotStartAsAdmin,
  saveCourseDetailsAsAdmin, removeEntryAsAdmin, removeClassAsAdmin, removeCourseAsAdmin, readResultsOfficialAsAdmin,
  setResultsOfficialAsAdmin, exportRaceAsAdmin, readRaceBackupStatusAsAdmin, getRunnerDatabaseSettingsAsAdmin, refreshRunnerDatabaseAsAdmin,
  deleteRunnerDatabaseAsAdmin, searchRunnerDatabaseAsAdmin, listRaceCorrectionsAsAdmin, previewRaceCorrectionAsAdmin,
  applyRaceCorrectionAsAdmin, previewReadoutRereadAsAdmin, applyReadoutRereadAsAdmin,
  receiveUninterpretedReadout, listUninterpretedReadoutsAsAdmin, rereadUninterpretedReadoutAsAdmin,
  readPartyAsAdmin, changePartyAsAdmin, setPartyGuestAsAdmin, registerPartyDeskEventAsAdmin, savePartyLogoAsAdmin,
  previewSelfRegistrationCleanupAsAdmin, strikeSelfRegisteredAsAdmin, listAddedEntriesAsAdmin, readEntryPaidOnSiteAsAdmin,
  listWithdrawnBeforeRaceAsAdmin, decideWithdrawnBeforeRaceAsAdmin, listLateWithdrawalsAsAdmin,
  listCardChangeWishesAsAdmin, setCardChangeWishDoneAsAdmin,
  setEntryPaidOnSiteAsAdmin } from "@o-tid/application";
import {
  adminFailure as failure,
  resultExportFailure,
  type sessionProof
} from "./security-policy";
import type { Database } from "@o-tid/database";
import { raceChangeGeneration, readoutGeneration } from "./race-change-generation";
import { createSharedRead } from "./shared-read";

/**
 * Steg 54: Kvar i skogen delas av speakerskärmarna och arbetsytan i högst 2 s (samma innehåll för alla med behörighet).
 * Nyckeln har tävlingens ändringsgeneration: efter en ändring i arbetsytan räknas listan om vid nästa läsning.
 */
const sharedForestWatch = createSharedRead(2_000);
const sharedRelayOverview = createSharedRead(2_000);

/** Tjänsterna som administratörsroutes använder. Tester kan ersätta enskilda tjänster. */
export const raceAdministratorServices = { conflictCandidate: readStartCheckinConflictReviewAsAdmin, reviewConflicts: reviewStartCheckinConflictsAsAdmin, checkinHistory: listCheckinHistoryAsAdmin, correctStart: correctAdministratorStart, withdrawReturn: withdrawAdministratorReturn, manualReturn: registerAdministratorReturn, forestWatch: (db: Database, input: Parameters<typeof listAdministratorForestWatch>[1]) =>
    listAdministratorForestWatch(db, input, new Date(), (raceId, compute) =>
      sharedForestWatch(`forest-watch:${raceId}:${raceChangeGeneration(raceId)}`, compute)), publicationPreview: getStartListPublicationPreviewAsAdmin, publication: decideStartListPublicationAsAdmin,
  startListExport: exportCurrentStartListXmlAsAdmin,
  drawSetup: loadStartDrawSetupAsAdmin, drawPreview: previewStartDrawAsAdmin, draw: commitStartDrawAsAdmin,
  // ADR-0188 beslut 3: vad som händer när tävlingen flyttas till ett annat datum.
  raceDateMovePreview: previewRaceDateMoveAsAdmin,
  finalizationCandidates: listResultFinalizationCandidatesAsAdmin, finalize: finalizeResultsAsAdmin,
  frozenResults: listFrozenRaceFinalizationsAsAdmin, frozenResult: exportFrozenIofResultListAsAdmin,
  resultExport: exportIofResultListAsAdmin, authenticate: requireRaceRole,
  logout: logoutUserAccountSession, participants: listEntryClassesAsAdmin, changeClass: changeEntryClassAsAdmin,
  transferCandidates: listEntryTransfersAsAdmin,
  transfer: transferEntryAsAdmin, transferPreview: previewEntryTransferAsAdmin, capacity: changeClassCapacityAsAdmin,
  manualCourseClass: createManualCourseClassAsAdmin,
  manualClass: createManualClassAsAdmin,
  courses: listCoursesForEditAsAdmin, courseEditPreview: previewCourseEditAsAdmin,
  courseEdit: editCourseAsAdmin, classEditPreview: previewClassEditAsAdmin, classEdit: editClassAsAdmin,
  rogainingPreview: previewRogainingChangeAsAdmin, rogaining: changeRogainingAsAdmin,
  entryVariantPreview: previewEntryVariantAsAdmin, entryVariant: changeEntryVariantAsAdmin,
  classVariantDistribution: distributeClassVariantsAsAdmin, classVariantRebalancePreview: previewClassVariantRebalanceAsAdmin,
  // Steg 61: kartor till starten (tryckantal, kartbuntslistan, baksidorna).
  mapBundles: readMapBundlesAsAdmin, mapPrint: recordMapPrintAsAdmin, mapReserve: saveMapReserveAsAdmin,
  relayOverview: (db: Database, input: Parameters<typeof getRelayOverviewAsAdmin>[1]) =>
    getRelayOverviewAsAdmin(db, input, new Date(), (raceId, compute) =>
      sharedRelayOverview(`relay-overview:${raceId}:${raceChangeGeneration(raceId)}:${readoutGeneration(raceId)}`, compute)),
  relayClass: createRelayClassAsAdmin, relayTeam: registerRelayTeamAsAdmin,
  relayLegRunner: changeRelayLegRunnerAsAdmin, relayStartTimes: setRelayStartTimesAsAdmin,
  relayClassEdit: editRelayClassAsAdmin, relayTeamEdit: editRelayTeamAsAdmin, relayTeamRemoval: removeRelayTeamAsAdmin,
  relayTeamDns: setRelayTeamDidNotStartAsAdmin, relayLegVariant: changeRelayLegVariantAsAdmin,
  raceSettings: saveRaceSettingsAsAdmin,
  eventorSettings: getEventorSettingsAsAdmin, eventorKey: saveEventorKeyAsAdmin, eventorKeyRemove: removeEventorKeyAsAdmin,
  eventorTest: testEventorConnectionAsAdmin, eventorEvents: listEventorEventsAsAdmin, eventorEvent: chooseEventorEventAsAdmin,
  eventorSyncPreview: previewEventorSyncAsAdmin, courseFilePreview: previewCourseFileAsAdmin,
  syncConsequence: syncConsequenceAsAdmin, syncApply: applySyncAsAdmin, syncStatus: getSourceSyncStatusAsAdmin,
  entryStatus: getEntryStatusAsAdmin, setEntryStatus,
  unknownReadoutResolutionCandidates: listUnknownReadoutResolutionCandidatesAsAdmin,
  unknownReadoutResolution: resolveUnknownReadoutAsAdmin, unknownReadoutDismissal: dismissUnknownReadoutsAsAdmin,
  card: changeEntryCardAsAdmin, cardRental: changeEntryCardRentalAsAdmin,
  cardRentalReturn: changeEntryCardRentalReturnAsAdmin,
  cardRentalReuse: reuseReturnedRentalCardAsAdmin,
  startTime: changeEntryStartTimeAsAdmin,
  recalculationCandidates: listResultRecalculationCandidatesAsAdmin, recalculate: recalculateEntryAsAdmin,
  classResultRecalculationCandidates: listClassResultRecalculationCandidatesAsAdmin,
  classResultRecalculate: recalculateClassResultsAsAdmin,
  effectiveResult: getAdministratorEffectiveResult, speakerBoard: listSpeakerBoardAsAdmin,
  identityCandidates: listEntryIdentitiesAsAdmin, identity: changeEntryIdentityAsAdmin,
  registration: registerEntryAsAdmin, registrationCandidates: listEntryRegistrationCandidatesAsAdmin,

  changes: listAdministratorEntryChanges,
  raceMapState: readRaceMapStateAsAdmin, raceMapImage: readRaceMapImageAsAdmin, raceMapSave: saveRaceMapAsAdmin,
  raceMapGeoreference: georeferenceRaceMapAsAdmin, raceMapRemove: removeRaceMapAsAdmin,
  // Steg 59: kartfilen (OCAD eller Mapper) samt Etapp 2 nedladdningsspärr.
  raceMapSourceSave: saveRaceMapSourceAsAdmin, raceMapSourceFile: readRaceMapSourceFileAsAdmin, raceMapSourceRemove: removeRaceMapSourceAsAdmin,
  raceMapSourceUpdateLock: updateRaceMapSourceLockAsAdmin,
  // Ägarens plan 2026-11-13: kartprojektet som banläggningens karta kommer ur.
  raceMapProjectLink: readRaceMapProjectLink,
  // ADR-0189 beslut 2: kartfilen och bilden strömmas till databasen innan de sparas.
  mapContentStage: stageMapContent, mapContentDiscard: discardStagedMapContent,
  // Steg 60: vägvalsanalysen (inställningar, publicering och rutterna för kalibreringen).
  routeChoice: readRouteChoiceAsAdmin, routeChoiceSettings: saveRouteChoiceSettingsAsAdmin, routeChoicePublish: publishRouteChoiceAsAdmin,
  routeChoiceCalibration: readRouteChoiceCalibrationAsAdmin,
  // Steg 62: banläggningen (dokumentet, versioner, inläst .ppen och överföringen till tävlingen).
  courseSetting: readCourseSettingAsAdmin, courseSettingSave: saveCourseSettingAsAdmin, courseSettingImport: importCourseSettingAsAdmin,
  courseSettingRevisions: listCourseSettingRevisionsAsAdmin, courseSettingRevision: readCourseSettingRevisionAsAdmin,
  courseSettingRestore: restoreCourseSettingRevisionAsAdmin, courseSettingOriginal: readCourseSettingOriginalAsAdmin,
  courseSettingRevisionLabel: labelCourseSettingRevisionAsAdmin,
  courseSettingTransfer: previewCourseSettingTransferAsAdmin,
  // Steg 66: samarbetet (behörigheten, åtgärder, arbetssätt, notiser och förslag).
  authenticateCourseSetting: requireCourseSettingAccess, courseSettingEdits: saveCourseSettingEditsAsAdmin,
  courseSettingMode: setCourseSettingModeAsAdmin, courseSettingNotes: listCourseSettingNotesAsAdmin, courseSettingNote: createCourseSettingNoteAsAdmin,
  courseSettingNoteReply: replyCourseSettingNoteAsAdmin, courseSettingNoteStatus: setCourseSettingNoteStatusAsAdmin,
  courseSettingNotePhoto: readCourseSettingNotePhotoAsAdmin, courseSettingSuggestions: listCourseSettingSuggestionsAsAdmin,
  // ADR-0181 beslut 8: ta bort notiser och svar.
  courseSettingNoteDelete: deleteCourseSettingNoteAsAdmin, courseSettingNoteReplyDelete: deleteCourseSettingNoteReplyAsAdmin,
  // ADR-0214: länken till kartritaren (läget, ny länk och avstängning).
  courseSettingNoteEdit: editCourseSettingNoteAsAdmin, mapLink: readMapLinkAsAdmin, mapLinkCreate: createMapLinkAsAdmin, mapLinkRevoke: revokeMapLinkAsAdmin,
  courseSettingSuggestion: createCourseSettingSuggestionAsAdmin, courseSettingSuggestionDecision: decideCourseSettingSuggestionAsAdmin,
  // Steg 67: "kollad" per kontroll.
  courseSettingInspections: listCourseSettingInspectionsAsAdmin, courseSettingInspection: setCourseSettingInspectionAsAdmin,
  courseSettingForkLetters: readForkLetterFactsAsAdmin,
  // Steg 65: PDF för tryck (kön; utskriftsarbetaren skriver PDF:en).
  printJobs: listPrintJobsAsAdmin, printJobCreate: createPrintJobAsAdmin, printJobPdf: readPrintJobPdfAsAdmin, printJobDelete: deletePrintJobAsAdmin,
  // ADR-0231: tryckarens länk (läget, ny länk och avstängning).
  printLink: readPrintLinkAsAdmin, printLinkCreate: createPrintLinkAsAdmin, printLinkRevoke: revokePrintLinkAsAdmin,
  printLinkProfileDelete: deletePrintLinkSavedProfileAsAdmin,
  // Ägaren 2026-11-10: utskrifternas PDF:er sparade i träningen.
  printFiles: listRacePrintFiles, printFile: readRacePrintFile, printFileSave: saveRacePrintFile, printFileRemove: removeRacePrintFile,
  // ADR-0197: papperets bilder och mallbibliotek.
  paperImageUpload: uploadPaperImageAsAdmin, paperImage: readPaperImageAsAdmin, paperLibrary: listPaperLibraryAsAdmin,
  paperLibrarySave: savePaperLibraryAsAdmin, paperLibraryDelete: deletePaperLibraryAsAdmin,
  participantRouteSave: saveParticipantRouteAsAdmin, participantRouteRemove: removeParticipantRouteAsAdmin,
  people: listRacePeopleAsAdmin, grantPerson: grantRacePersonAsAdmin, revokePerson: revokeRacePersonAsAdmin,
  changePersonRole: changeRacePersonRoleAsAdmin,
  // ADR-0206: Skicka igen och Kopiera länken.
  resendPersonInvitation: resendRacePersonInvitation,
  racePublication: setRacePublicationAsAdmin, courseSecrecy: setCoursesPublicAsAdmin,
  // ADR-0186: Publicera → före start (varianten och kartan publikt).
  publicTiming: setPublicTimingAsAdmin,
  // Steg 52: kontrollkartan och löparens bana på kartan.
  controlMap: readControlMapAsAdmin, entryControlMap: readEntryControlMapAsAdmin,
  radioSettings: getRadioSettingsAsAdmin, radioSave: saveRadioSettingsAsAdmin, radioFetch: fetchRadioNowAsAdmin,
  // PLAN.md steg 25: direktanmälan från avläsningssidan, kvar i skogen som ej start och banans längd och stigning.
  readoutRegistration: registerReadoutCard, remainingRunners: previewRemainingRunnersAsAdmin,
  markRemainingDidNotStart: markRemainingDidNotStartAsAdmin, courseDetails: saveCourseDetailsAsAdmin,
  // PLAN.md steg 27: ta bort och stryk, "Resultaten är klara" och export av hela tävlingen.
  removeEntry: removeEntryAsAdmin, removeClass: removeClassAsAdmin, removeCourse: removeCourseAsAdmin,
  resultsOfficial: setResultsOfficialAsAdmin, resultsOfficialState: readResultsOfficialAsAdmin, raceExport: exportRaceAsAdmin, raceBackupStatus: readRaceBackupStatusAsAdmin,
  // PLAN.md steg 29: löpardatabasen från Eventor.
  runnerDatabase: getRunnerDatabaseSettingsAsAdmin, runnerDatabaseRefresh: refreshRunnerDatabaseAsAdmin,
  runnerDatabaseDelete: deleteRunnerDatabaseAsAdmin, runnerSearch: searchRunnerDatabaseAsAdmin,
  // PLAN.md steg 31: rättningar för hela tävlingen.
  raceCorrections: listRaceCorrectionsAsAdmin, raceCorrectionPreview: previewRaceCorrectionAsAdmin,
  raceCorrectionApply: applyRaceCorrectionAsAdmin,
  // PLAN.md steg 36: läs om avläsningar från rådata.
  readoutRereadPreview: previewReadoutRereadAsAdmin, readoutReread: applyReadoutRereadAsAdmin,
  // Steg 45: avläsningar vars tider inte gick att tolka.
  uninterpretedReceive: receiveUninterpretedReadout, uninterpretedList: listUninterpretedReadoutsAsAdmin,
  uninterpretedReread: rereadUninterpretedReadoutAsAdmin,
  // PLAN.md steg 40: fest med bardisk.
  party: readPartyAsAdmin, partyChange: changePartyAsAdmin, partyGuest: setPartyGuestAsAdmin, partyDeskEvent: registerPartyDeskEventAsAdmin, partyLogo: savePartyLogoAsAdmin,
  // PLAN.md steg 46: stryk självregistrerade som inte läst ut.
  selfRegistrationCleanup: previewSelfRegistrationCleanupAsAdmin, strikeSelfRegistered: strikeSelfRegisteredAsAdmin,
  // ADR-0170 tillägg 2026-12-01: "Betald på plats" och "Tillagda i O-Tid" (underlag för fakturering).
  addedEntries: listAddedEntriesAsAdmin, entryPaidOnSite: readEntryPaidOnSiteAsAdmin, setEntryPaidOnSite: setEntryPaidOnSiteAsAdmin,
  // ADR-0170 tillägg 2026-12-05: "Avanmälda före tävlingen" och "Återbud (ska betala)".
  withdrawnBeforeRace: listWithdrawnBeforeRaceAsAdmin, decideWithdrawnBeforeRace: decideWithdrawnBeforeRaceAsAdmin,
  lateWithdrawals: listLateWithdrawalsAsAdmin,
  // Fel efter SBN 2026-12-09 (migration 0163): avgifterna till resultatfilen som Eventor fakturerar efter.
  raceFees: getRaceFeesAsAdmin, raceFeeSettings: saveRaceFeeSettingsAsAdmin, raceFeesFetch: fetchRaceFeesAsAdmin,
  raceFeesFile: importRaceFeesFromEntryListAsAdmin,
  // Ägaren 2026-12-06: "Önskade brickbyten" från tävlingssidan.
  cardChangeWishes: listCardChangeWishesAsAdmin, setCardChangeWishDone: setCardChangeWishDoneAsAdmin,
  // ADR-0225: bingoorientering med telefonen.
  bingo: readBingoAsAdmin, bingoSetting: setBingoAsAdmin,
  // ADR-0228: Mastermind med kontroller sparas på servern.
  mastermind: readMastermindAsStaff, mastermindSync: syncMastermindAsStaff, mastermindStations: setMastermindStationsAsAdmin,
  // Tävlingsraden (ADR-0227 tillägg 2026-11-18): avläsningens Byt funktion.
  raceNavigationFacts: loadRaceNavigationFacts };
export type RaceAdministratorAction = { kind: "conflict-candidate"; entryId: string } | { kind: "review-conflicts" } | { kind: "checkin-history"; entryId: string } | { kind: "start-correction" } | { kind: "manual-return-withdrawal" } | { kind: "manual-return" } | { kind: "forest-watch" } | { kind: "publication-preview" } | { kind: "publication" } | { kind: "start-list-export" } | { kind: "draw-preview" } | { kind: "draw" } | { kind: "race-date-move-preview" } |
  { kind: "finalization-candidates" } | { kind: "finalize" } | { kind: "frozen-results" } | { kind: "frozen-result"; finalizationId: string } |
  { kind: "result-export" } | { kind: "session" } | { kind: "navigation" } | { kind: "participants" } | { kind: "transfer-candidates" } |
  { kind: "class"; entryId: string } | { kind: "transfer"; entryId: string } | { kind: "transfer-preview"; entryId: string } | { kind: "capacity"; classId: string } |
  { kind: "manual-course-class" } | { kind: "manual-class" } |
  { kind: "courses" } | { kind: "course-edit-preview"; courseId: string } | { kind: "course-edit"; courseId: string } |
  { kind: "class-edit-preview"; classId: string } | { kind: "class-edit"; classId: string } |
  { kind: "rogaining-preview" } | { kind: "rogaining" } |
  { kind: "entry-variant-preview"; entryId: string } | { kind: "entry-variant"; entryId: string } |
  { kind: "class-variant-distribution"; classId: string } | { kind: "class-variant-rebalance-preview"; classId: string } |
  { kind: "map-bundles" } | { kind: "map-print" } | { kind: "map-reserve" } |
  { kind: "relay" } | { kind: "relay-class" } | { kind: "relay-team" } | { kind: "relay-leg-runner" } | { kind: "relay-start-times" } |
  { kind: "relay-class-edit" } | { kind: "relay-team-edit" } | { kind: "relay-team-removal" } | { kind: "relay-team-dns" } |
  { kind: "relay-leg-variant" } |
  { kind: "race-settings" } |
  { kind: "eventor" } | { kind: "eventor-test" } | { kind: "eventor-events" } | { kind: "eventor-event" } | { kind: "eventor-sync-preview" } |
  { kind: "course-file-preview" } | { kind: "source-sync-consequence" } | { kind: "source-sync" } |
  { kind: "entry-status"; entryId: string } |
  { kind: "unknown-readout-resolution" } | { kind: "unknown-readout-dismissal" } |
  { kind: "card"; entryId: string } | { kind: "card-rental"; entryId: string } |
  { kind: "card-rental-return"; entryId: string } | { kind: "card-rental-reuse"; entryId: string } |
  { kind: "start-time"; entryId: string } |
  { kind: "recalculation-candidates" } | { kind: "recalculate"; entryId: string } |
  { kind: "class-result-recalculation"; classId: string } | { kind: "effective-result"; entryId: string } | { kind: "speaker-board" } |
  { kind: "identity-candidates" } | { kind: "identity"; entryId: string } | { kind: "registration" } | { kind: "registration-candidates" } |
  { kind: "changes"; entryId: string } | { kind: "added-entries" } | { kind: "entry-paid-on-site"; entryId: string } |
  { kind: "withdrawn-before-race" } | { kind: "late-withdrawals" } | { kind: "card-change-wishes" } | { kind: "fees" } | { kind: "fees-file" } |
  { kind: "race-map" } | { kind: "race-map-image" } | { kind: "race-map-georeference" } | { kind: "race-map-source"; sha256?: string } | { kind: "race-map-project" } | { kind: "participant-route" } |
  { kind: "route-choice" } | { kind: "route-choice-settings" } | { kind: "route-choice-published" } | { kind: "route-choice-calibration"; courseId: string } |
  { kind: "course-setting" } | { kind: "course-setting-import" } | { kind: "course-setting-revisions" } |
  { kind: "course-setting-revision"; version: number } | { kind: "course-setting-restore" } | { kind: "course-setting-original" } |
  { kind: "course-setting-transfer" } |
  { kind: "course-setting-edits" } | { kind: "course-setting-mode" } | { kind: "course-setting-notes" } |
  { kind: "course-setting-note-reply"; noteId: string } | { kind: "course-setting-note-status"; noteId: string } |
  { kind: "course-setting-note-photo"; noteId: string } | { kind: "course-setting-suggestions" } |
  { kind: "course-setting-note"; noteId: string } | { kind: "course-setting-note-reply-item"; noteId: string; replyId: string } |
  { kind: "course-setting-map-link" } |
  { kind: "course-setting-suggestion-decision"; suggestionId: string } | { kind: "course-setting-events" } | { kind: "course-setting-inspections" } | { kind: "course-setting-fork-letters" } |
  { kind: "course-setting-print-jobs" } | { kind: "course-setting-print-link" } | { kind: "course-setting-print-link-profile"; profileId: string } | { kind: "course-setting-print-job"; jobId: string } | { kind: "course-setting-print-job-pdf"; jobId: string } |
  { kind: "course-setting-print-files" } | { kind: "course-setting-print-file"; fileId: string } |
  { kind: "course-setting-paper-images" } | { kind: "course-setting-paper-image"; sha256: string } | { kind: "course-setting-paper-library" } |
  { kind: "course-setting-paper-library-item"; templateId: string } |
  { kind: "people" } | { kind: "people-invitation"; invitationId: string } | { kind: "race-publication" } | { kind: "course-secrecy" } | { kind: "control-map" } | { kind: "entry-control-map"; entryId: string } | { kind: "radio" } | { kind: "radio-fetch" } |
  { kind: "readout-registrations" } | { kind: "remaining-runners" } | { kind: "course-details"; courseId: string } |
  { kind: "entry-removal"; entryId: string } | { kind: "class-removal"; classId: string } | { kind: "course-removal"; courseId: string } |
  { kind: "results-official" } | { kind: "race-export" } | { kind: "race-backup-status" } | { kind: "runner-database" } | { kind: "runner-search" } |
  { kind: "race-corrections" } | { kind: "race-corrections-preview" } | { kind: "readout-reread" } | { kind: "readout-reread-preview" } |
  { kind: "uninterpreted-readouts" } | { kind: "uninterpreted-readouts-reread" } |
  { kind: "party" } | { kind: "party-guests" } | { kind: "party-desk-events" } | { kind: "party-logo" } | { kind: "self-registration-cleanup" } | { kind: "bingo" } |
  { kind: "mastermind" };

export function resultFailure(status: string): Response {
  switch (status) {
    case "unauthorized": return failure(401, "UNAUTHORIZED");
    case "forbidden": return failure(403, "FORBIDDEN");
    case "invalid-request": return failure(400, "INVALID_REQUEST");
    case "not-found": return failure(404, "NOT_FOUND");
    case "conflict": return failure(409, "CONFLICT");
    case "duplicate-name": return failure(409, "DUPLICATE_NAME");
    case "result-exists": return failure(409, "RESULT_EXISTS");
    case "too-large": return resultExportFailure(413, "TOO_LARGE");
    case "too-many": return failure(409, "CONFLICT");
    default: return failure(500, "INTERNAL_ERROR");
  }
}

export type RaceAdministratorServices = typeof raceAdministratorServices;

/** Det som varje grupp av administratörsroutes får efter att verklig administratörsroll är kontrollerad. */
export type RaceAdministratorRouteContext = {
  db: Database; request: Request; raceId: string; action: RaceAdministratorAction; dependencies: RaceAdministratorServices;
  proof: ReturnType<typeof sessionProof>; cursor: string | null; beforeVersion: number | undefined;
  /** Steg 66: den inloggade i banläggningen (för banläggningens åtgärder). */
  courseSetting?: CourseSettingPrincipal | undefined;
  /** ADR-0206: serverns miljö (e-posten för inbjudningar). */
  environment?: Record<string, string | undefined>;
};
