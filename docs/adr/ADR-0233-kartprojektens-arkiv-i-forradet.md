# ADR-0233: Kartprojektens historik och vilande projekt i förrådet

Status: beslutad av ägaren 2026-12-06 (punkt 3 och 4 om serverns disk), byggd (migration 0163). Bygger på ADR-0219
(kartprojekten) och ADR-0229 (förrådet).

## Bakgrund

Serverns disk (Hetzner, ca 38 GB) ska inte kunna fyllas av aktivitet. Mätningen 2026-12-06: `map_project_edit` 597 MB (~382 000
rader), `map_project_object` 481 MB (~308 000 rader), `map_project_proposal_edit` 53 MB; tävlingsdata försumbar. Kartfilerna ligger
redan i förrådet (ADR-0229). Synken hämtar ändringar ur `map_project_object` (seq > since); loggen används bara för att känna igen
gjorda ändringar (editId + APPLIED), statistik och vem som ritat vad. Ingen vy läser i dag loggens `state`.

## Beslut

1. **Historiken till förrådet varje timme.** `state` i `map_project_edit` för rader äldre än `OTID_MAP_PROJECT_HISTORY_HOURS`
   (förval 1) och i `map_project_proposal_edit` när förslaget är avgjort (ACCEPTED, REJECTED, WITHDRAWN) före samma gräns packas per
   projekt i bitar (högst 5 000 rader eller 32 MB `state`) och laddas upp till förrådet. Raden får `state = null` och
   `state_chunk_id`; den smala raden (id, editId, status, seq, objectKey, kind, författare, tider, proposalId) står kvar, så att
   idempotensen, statistiken och vem-ritade-vad fungerar oförändrat. Öppna förslag rörs inte. Tabellen `map_project_history_chunk`
   håller reda på bitarna (projekt, slag, innehållets sha256, antal, bytes i förrådet och ur databasen, seq- och tidsintervall).
2. **Vilande projekt efter 14 dygn.** Ett projekt som ingen använt på `OTID_MAP_PROJECT_SLEEP_DAYS` (förval 14) dygn
   (`coalesce(last_used_at, last_opened_at, created_at)`), utan köad eller pågående laserkörning eller kartjobb och utan medlem som
   synkat inom gränsen, söver: alla rader i `map_project_object` packas i en fil, raderna tas bort och projektet får `archived_at`,
   `archive_sha256`, `archive_bytes` (bytes i förrådet, för kvoten), `archive_objects` och `archive_changes` (antalet ändrade objekt
   för listorna). `last_used_at` sätts vid all åtkomst med behörighet (`requireMapProjectForAccount`: arbetsytan, synken,
   MCP-verktygen, banläggningens ögonblicksbild, export), högst var 10:e minut.
3. **Väckningen** går alltid genom `ensureMapProjectAwake` i anroparens transaktion: ett vaket projekt kostar en fråga och ett delat
   radlås (så att det inte kan sövas medan objekten läses); ett sovande låses (FOR UPDATE), filen hämtas (mellanlagret, annars
   förrådet), sha256 och längd prövas, raderna läggs tillbaka exakt och fälten nollställs. Samtidiga väckningar ordnas av radlåset (ett
   dödläge vid samtidig uppgradering görs om av transaktionsomslaget). Anropas av: synken, `currentObjects` och
   `applyMapProjectEdits` (direkta ändringar, godkända förslag, AI i självständigt läge, grundkartan), `savedChanges` (ny kartversion,
   banläggningens koppling och «Ta in kartans ändringar», aktuell fil, export), fullkarteexporten, huvudkällans ursprung och
   `queueMapJob` (alla AI-/MCP-kartjobb; utskriftsarbetarens roll får bara läsa och väcker aldrig). Utskriftsarbetaren hoppar över
   den automatiska bilden för ett sovande projekt och låter andra jobb misslyckas med «Kartan ligger i arkivet» om projektet sövts
   under tiden; listorna och kön för automatiska bilder rör inte sovande projekt. Arbetsytan visar «Kartan hämtas ur arkivet …»
   tills första synken svarat (`asleep` i projektets sammanfattning).
4. **Filformatet** (`map-project-archive-format.ts`): gzip av textrader, ett huvud (formatVersion, slag, projekt, antal, seq) och
   sidor som PostgreSQL skrivit (`jsonb_agg(to_jsonb(row))::text`). Sidorna läses tillbaka av PostgreSQL
   (`jsonb_populate_recordset`), så jsonb-tal, bigint och tider med mikrosekunder kommer tillbaka exakt utan att passera
   JavaScripts tal. Ingen tidsstämpel i gzip-huvudet.
5. **Lagringen:** bitarna och filerna är kartinnehåll i förrådet (`map_content`, `stored_in = 'STORE'`, `uploaded_by = null`, ingen
   kontokvot) med arkivets rad som allt annat i förrådet. Raderna pekar på biten (främmande nyckel), biten och projektet på
   innehållet, och `otid_map_content_release` och `sweepMapContent` känner till de nya referenserna. Förrådets städning tar alltså
   aldrig bort en bit medan raderna finns; när projektet raderas eller väcks släpps innehållet och `OTID_ARCHIVE_ORPHAN_DAYS` gäller.
6. **Säkerhet först:** uppladdningen reserveras (som `storeMapContent`), objektet läses tillbaka helt och jämförs (längd och sha256)
   och filen packas upp och räknas innan något nollas eller tas bort. Registreringen, nollningen eller borttagningen sker sedan i en
   transaktion som prövar villkoren igen (söva: samma seq, fortfarande vilande, radlåset fritt; historik: samma antal rader). Ett
   avbrott före transaktionen lämnar bara ett släppt objekt som städas efter fristen; svarar inte förrådet slutar varvet utan ändringar.
7. **Läget** `OTID_MAP_PROJECT_ARCHIVE` = `on` | `log` | `off`; förval `on` när förrådet är i bruk (`OTID_STORE_MODE=on`), annars
   `off`. `log` räknar bara vad som skulle flyttas. Varven går i förrådets löpare en gång i timmen (först 3 minuter efter start),
   aldrig på tävlingsdygnet (samma `raceDayNow` som flytten, ADR-0178), ett i taget (`map_project_archive_lease`), högst 50 000 rader
   historik och fem projekt per varv. Senaste varvet sparas i `map_project_archive_last`; `map-store status` visar historiken i
   förrådet, rader med `state` kvar, sovande projekt och senaste varvet, och `map-store archive-now` kör ett varv.
8. **Förutsättning:** säkerhetskopian tar inte med förrådet. Arkiveringen förutsätter förrådets skydd (versioner i bucketen och en
   kopia utanför servern), som byggs separat; tills dess kan läget sättas till `log` eller `off`.

## Följder

- Efter den första stora flytten lämnar en engångs-`VACUUM FULL` av de tre tabellerna en dag utan tävling tillbaka utrymmet
  (docs/drift.md).
- Kvoten för kartprojekt (grenen `diskbroms`) kan räkna in `map_project.archive_bytes` för sovande projekt; bitarna räknas bara i
  installationens totala kartlagring.
- En äldre kodversion (tillbakagång) ser `state = null` i loggen och tomma objekt för ett sovande projekt; sätt läget `off` och väck de
  sovande projekten (`ensureMapProjectAwake`, t.ex. genom att öppna dem) före en tillbakagång. Ingen vy i den äldre versionen läser
  loggens `state`, men förslagslistan visar avgjorda förslag utan ändringar.
- `jsonb_populate_recordset` fyller en kolumn som saknas i filen med null, inte kolumnens förval: en framtida kolumn i
  `map_project_object` med NOT NULL behöver ett förval i koden som väcker.
- Läsare av gamla `state`: förslagslistan (`withProposalEditStates`) och `readMapProjectEditStates` (för en framtida historikvy,
  återställning eller export). Någon historikvy, återställning av objekt eller ångra av förslag som läser loggens `state` finns inte i dag.
