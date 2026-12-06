/** ADR-0232: beskedet när något tungt är pausat (nödbromsen på disken) eller kontots lagring är full. */
export const storagePauseSv = {
  paused: "Servern är nästan full just nu, så nya kartor och stora importer är pausade. Det du redan har fungerar som vanligt.",
  accountFull: (usedMb: number, limitMb: number, projectMb: number) => `Ditt lagringsutrymme är fullt: ${usedMb} av ${limitMb} MB används ` +
    `(varav kartprojekt ${projectMb} MB). Nya kartor och stora importer är pausade tills du tagit bort något eller superadmin höjt din gräns. ` +
    "Att rita i dina kartor fungerar som vanligt."
};
export type StoragePauseTexts = typeof storagePauseSv;
