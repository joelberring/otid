-- Steg F5 (ADR-0230 tillägg 2026-11-29): en valfri bild på en klubb, ett arrangemang eller ett kartprojekt. Bara en ny tabell.
--
-- picture: en bild per klubb, arrangemang (event) eller kartprojekt; exakt en av de tre nycklarna är satt. Bilden är beskuren
-- till 4:3 i webbläsaren och har samma gränser som nyhetsbilderna (högst 300 kB, WebP, JPEG eller PNG, högst 2000 px).
-- `shows_full_map` (bara arrangemang): bilden visar hela tävlingskartan och syns bara för arrangörerna tills tävlingen är över.
-- De främmande nycklarna gör att bilden följer med när klubben, arrangemanget eller kartprojektet tas bort (`purgeRows`).
-- `updated_by` utan främmande nyckel (som nyheterna): ett borttaget konto tar inte med sig bilden.
CREATE TABLE IF NOT EXISTS picture (
  id uuid PRIMARY KEY,
  club_id uuid REFERENCES club(id),
  event_id uuid REFERENCES event(id),
  map_project_id uuid REFERENCES map_project(id),
  image bytea NOT NULL,
  media_type text NOT NULL,
  width integer NOT NULL,
  height integer NOT NULL,
  sha256 text NOT NULL,
  shows_full_map boolean NOT NULL DEFAULT false,
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL,
  CONSTRAINT picture_owner_check CHECK (num_nonnulls(club_id, event_id, map_project_id) = 1),
  CONSTRAINT picture_image_check CHECK (octet_length(image) BETWEEN 1 AND 307200 AND media_type ~ '^image/[a-z]+$'
    AND width BETWEEN 1 AND 2000 AND height BETWEEN 1 AND 2000 AND sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT picture_full_map_check CHECK (NOT shows_full_map OR event_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS picture_club_uidx ON picture (club_id) WHERE club_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS picture_event_uidx ON picture (event_id) WHERE event_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS picture_map_project_uidx ON picture (map_project_id) WHERE map_project_id IS NOT NULL;
