-- ADR-0230 tillägg 2026-11-30: kartprojektets automatiska bild. Bara en ny tabell och rättigheter.
--
-- map_project_auto_picture: en liten bild (640 × 480, WebP) av kartan med projektets ändringar, ritad av utskriftsarbetaren
-- (kartjobbet THUMBNAIL). Används när projektet saknar egen bild (`picture`); den egna går alltid före. `stamp` är kartans läge
-- när bilden ritades (grundfilens innehållsnyckel och projektets löpnummer), så att en ny bild bara ritas när kartan ändrats.
-- En karta utan objekt får en rad utan bild (image null), så att den inte ritas om förrän den ändras. Den främmande nyckeln gör
-- att bilden följer med när projektet tas bort (`purgeRows`).
CREATE TABLE IF NOT EXISTS map_project_auto_picture (
  map_project_id uuid PRIMARY KEY REFERENCES map_project(id),
  stamp text NOT NULL,
  image bytea,
  media_type text,
  width integer,
  height integer,
  sha256 text,
  created_at timestamptz NOT NULL,
  CONSTRAINT map_project_auto_picture_stamp_check CHECK (length(stamp) BETWEEN 1 AND 200),
  CONSTRAINT map_project_auto_picture_image_check CHECK (
    (image IS NULL AND media_type IS NULL AND width IS NULL AND height IS NULL AND sha256 IS NULL)
    OR (octet_length(image) BETWEEN 1 AND 307200 AND media_type ~ '^image/[a-z]+$' AND width BETWEEN 1 AND 2000
      AND height BETWEEN 1 AND 2000 AND sha256 ~ '^[0-9a-f]{64}$'))
);

-- Utskriftsarbetaren (otid_print) skriver bilden. Rollerna som får ta kartjobben (som 0093) får läsa och skriva tabellen;
-- webbens rättigheter kommer från ägarens förvalda rättigheter. Utan rollerna (en superuser) görs inget. deploy/db-roles.sh
-- ger samma rättigheter.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT ro.rolname
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a JOIN pg_roles ro ON ro.oid = a.grantee
    WHERE c.oid = 'map_project_job'::regclass AND a.privilege_type = 'UPDATE' AND a.grantee <> c.relowner AND NOT ro.rolsuper
      AND NOT has_table_privilege(ro.rolname, 'race', 'INSERT')
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON map_project_auto_picture TO %I', r.rolname);
  END LOOP;
END;
$$;
