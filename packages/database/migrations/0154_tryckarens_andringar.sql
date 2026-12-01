-- ADR-0231, tillägg 2026-11-30 («levande bas»): tryckarens länk följer tävlingens färger. Tryckarens ändringar sparas som
-- ändringar (`PrinterChanges`: kartfärger, banans färg, papper, symbolmått, banans linjebredd) och läggs ovanpå arrangörens
-- profil som den är i tävlingen nu. Bara tillägg: en kolumn som får vara tom. Gamla länkar har den tom; då härleds
-- ändringarna ur `profile` mot ögonblicksbilden `base_profile` (som behålls).
ALTER TABLE course_setting_print_link ADD COLUMN IF NOT EXISTS changes jsonb;
