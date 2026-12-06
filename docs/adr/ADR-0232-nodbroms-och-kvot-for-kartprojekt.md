# ADR-0232: Nödbromsen på disken och kartprojekten i kontots kvot

Status: beslutad 2026-12-06 (ägarens beslut samma dag, punkt 1 och 2). Bygger på ADR-0216 (serverbevakningen), ADR-0189
beslut 3 och ADR-0229 (kvoten för kartfiler och förrådet) och ADR-0219 (kartprojekten). Migration 0162 (bara lättade
check-villkor).

**Bakgrund.** Ägaren vill att många (t.ex. 50 personer samma dag) ska kunna prova kartverktygen på otid.berring.se utan att
serverns disk (Hetzner, ca 38 GB, 70 % full) tar slut. Mätningen 2026-12-06: `map_project_edit` 597 MB (~382 000 rader),
`map_project_object` 481 MB (~308 000 rader), `map_project_proposal_edit` 53 MB; tävlingsdata är försumbar. Kartfilerna ligger
i förrådet med kontots kvot, men kartprojektens ritade objekt (i databasen, på serverns disk) hade ingen gräns. «Hämta
grundkartan» och MCP:s `apply_base_map` kan lägga in upp till 60 000 objekt per laserjobb. Historiken och avgjorda förslag
flyttas till förrådet i ett eget arbete (grenen kartarkiv, `map_project.archive_bytes`).

**Beslut.**

1. **Nödbromsen.** När disken är fylld till `OTID_DISK_BRAKE_PERCENT` (förval 85, heltal 1–100; `0` eller `off` stänger av)
   nekas allt tungt som skriver mycket. Den släpper först 2 procentenheter under gränsen (hysteres, så att den inte slår av
   och på). Disken mäts som serverbevakningen (`statfs`, använt / (använt + tillgängligt) som `df`) på samma disk: `/backups` i
   `web`, mellanlagret `/cache` (samma katalog på värden) i publikens instanser, annars roten. Mätningen görs högst en gång per
   minut och process (`disk-brake.ts`, läget i minnet; en misslyckad mätning behåller läget).
2. **Tungt** (prövas efter behörigheten, före skrivningen, `heavy-writes.ts`): nya kartprojekt (ur arkivet, uppladdad fil, ny
   karta, MCP `create_map_project`), nya laserkörningar (webben och MCP `start_laser_job`; «Återskapa» prövas inte), grundkartan
   ur MCP `apply_base_map` (vid varje anrop, också när inläggningen fortsätter), DWG-import, förslag med fler än 100 ändringar
   (`HEAVY_WRITE_OBJECTS`: import, generalisering, stora AI-förslag), kartuppladdningar (tävlingskarta och kartfil,
   klubbarkivet och dess import, gruppens bibliotek ur arkivet, kartbankens förhandsbilder och «Ny tävling ur kartbanken»,
   kartprojektets underlag och nya versioner), och PDF:en ur kartläget. I webbens kartläge läggs grundkartan och importen in i
   kartan och skickas med synken; där frågar klienten först (`GET …/map-projects/<id>/heavy-write`) när inläggningen har fler än
   100 objekt.
3. **Alltid tillåtet** (prövas aldrig): synken (handritat, också en grupp ändringar), små förslag, beslut om förslag, allt som
   rör tävlingar (anmälan, avläsning, resultat, live, banläggningen utom en ny kartfil, utskriften av tävlingens kartor,
   arrangörens säkerhetskopia), inloggning,
   anteckningar och foton i rekningen, «Återskapa». Synken nekas aldrig eftersom en klient som inte får skicka blir stående med
   handritade ändringar i kön; därför är frågan före en stor inläggning klientens.
4. **Kartprojekten i kontots kvot.** Ett kartprojekts storlek är summan av objektens `state` och `ref` i `map_project_object`
   som de lagras (`pg_column_size`). Projektet räknas mot kontot som skapade det (`map_project.created_by`, första ägaren, samma
   konto som grundfilen räknas mot); ett tungt tillägg i ett projekt prövas mot projektets ägarkonto, också när en medlem gör
   det. Storleken läggs till kartfilerna i `mapStorageUsage` (`accountBytes` = `accountFileBytes` + `mapProjectBytes`) och räknas
   mot `OTID_MAP_QUOTA_ACCOUNT_MB` eller superadmins gräns för kontot, också när en kartfil laddas upp. Installationens
   totalgräns gäller förrådet och påverkas inte. Är kontot vid eller över gränsen nekas tunga tillägg; handritat går ändå.
   Allt räknas i `map-project-bytes.ts` (`PROJECT_BYTES`): objekten i databasen plus, för ett sovande projekt, dess packade fil i
   förrådet (`map_project.archive_bytes`, ADR-0233).
5. **Beskedet.** Webben svarar 507 med `STORAGE_PAUSED` (bromsen: «Servern är nästan full just nu, så nya kartor och stora
   importer är pausade. Det du redan har fungerar som vanligt.») eller `ACCOUNT_STORAGE_FULL` (använt, tak och kartprojektens del i
   MB), med texten på besökarens språk. MCP ger ett verktygsfel med samma besked.
6. **Superadmin.** Larmet «nödbromsen på disken» (`DISK_BRAKE`, egen sort i serverbevakningen) går när bromsen är på; superadmins
   sida (Gränser → Installationen) och veckorapporten visar läget och gränserna. Databasens storlek i rapporten har en egen
   grupp för kartprojekten (`map_project*`). Lagringsvyerna (Mitt konto och superadmins lista per konto) visar kartprojektens del.

7. **Tävlingens karta** (ägaren 2026-12-06, vid ihopslagningen): tävlingskartan och kartfilen till en tävling som går från i går
   till och med 14 dygn framåt (`RACE_MAP_GRACE_DAYS`) prövas inte mot bromsen, så att ingen arrangör står utan karta inför en
   tävling. Senare tävlingar bromsas som annat.

**Följder.** Bromsen skyddar disken men frigör inget: superadmin frigör plats (docs/drift.md, Nödbromsen på disken). En
klient som går förbi frågan i kartläget kan fortfarande skicka en stor inläggning med synken; det är godtaget (synken kräver
rätt att rita i projektet). Historiken (`map_project_edit`) räknas inte i kvoten.
