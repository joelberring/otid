# ADR-0230: Nyhetsflödet «Nytt i O-Tid» och startsidan efter skissen F3

- Status: Beslutad och byggd 2026-11-21 (ägaren godkände uppdraget samma dag). Migration 0134.
- Bygger på: ADR-0172 (publika sidor, superadmin), ADR-0194 och ADR-0209 (klubbytan, klubbens roller och bekräftade medlemmar),
  ADR-0170 beslut 2 (formspråket), ADR-0176 (banhemlighet).

## Kontext

Startsidan ska följa skissen F3 (DatorStart3, projektets riktlinjer för formspråket): en blickpunkt (sökningen), högst två
innehållszoner, linjer i stället för rutor, och en smal spalt «Nytt i O-Tid» med korta nyheter om vad som är nytt. Det fanns
ingen lagring för nyheter, och klubbarna ville kunna nå sina medlemmar på samma ställe.

## Beslut

1. **En tabell `news_item`** (migration 0134, bara tillägg). `club_id` NULL är en allmän nyhet, annars klubbens. Fälten:
   rubrik (1–120 tecken), kort text (högst 400), valfri länk, valfri bild, `published_at` (när den skrevs; ordningen),
   `hidden_at` (dold), vem och när. `created_by`/`updated_by` utan främmande nyckel (som inbjudningarna), så att ett borttaget
   konto inte tar med sig nyheten. Idempotent på `request_id`.
2. **Vem skriver.** Allmänna nyheter: **superadmin** (befintlig systemroll), på `/superadmin`. En klubbs nyheter: klubbens
   **ledare, administratörer och ägare** (befintliga klubbroller `LEADER`, `ADMIN`, `OWNER`; inga nya rolltyper), på klubbytan
   under fliken Nyheter. Medlemmar (`READER`, också bekräftade medlemmar enligt ADR-0209) läser där. Superadmin kan ändra, dölja
   och ta bort alla nyheter (moderering). Klubbens ändringar och superadmins moderering av en klubbnyhet skrivs i
   `club_journal` (`NEWS_CREATED`, `NEWS_UPDATED`, `NEWS_DELETED`, utan innehållet). Superadmins logg (`superadmin_action`)
   tar bara konton, evenemang och tävlingar och används inte här.
3. **Vem ser vad.** Startsidans spalt: allmänna nyheter för alla; en klubbs bara för klubbens inloggade medlemmar
   (`clubMembership`, samma regel som klubbytan), märkta med klubbens namn och blandade med de allmänna i datumordning; aldrig
   dolda. Högst tre rader. Spalten döljs när den senaste synliga nyheten är äldre än 60 dagar. Reglerna är rena funktioner i
   `@o-tid/domain` (`homeNews`, `canWriteClubNews`, `normalizedNewsLink`).
4. **Säkerhet.** Behörigheten prövas på servern i varje anrop med `requireSuperadmin` och `requireClubRole`. Skrivningar har
   samma skydd som kontots andra anrop (exakt Origin, CSRF, privata svar; `mutation` i club-route-handlers). Texten sparas som
   ren text och skrivs ut av React (escapas). Länken: en intern sökväg (`/…`, inte `//…`) eller http(s) utan inloggningsuppgifter;
   databasen har ett villkor till. Bilden skalas ned i webbläsaren (högst 960 px, WebP eller JPEG där WebP inte går att skriva),
   högst 300 kB, typen och måtten prövas mot filens egna bytes (`imageDimensions`, `webpDimensions`) och sparas i raden som
   klubbarkivets småbilder. Den serveras med `nosniff` och `default-src 'none'`; en synlig allmän nyhets bild får sparas i delade
   cacher (länge med versionen `?v=`), en klubbnyhets eller dold nyhets bara privat och bara för den som får se nyheten. Inget om
   nyhetens innehåll loggas.
5. **Inga startnyheter i migrationen**: repot har inget mönster för innehåll i migrationer; ägaren skriver dem själv.
6. **Startsidan (F3).** Överst «Hitta din tävling», ingressen, sökningen (sidans enda mörka knapp; etiketten «Sök tävling»
   eftersom sökningen bara söker på tävlingens och loppets namn) och «Kom igång som arrangör»; «Har du en kod?» bara i appen som
   förut. Till höger veckans målning hel med bildtexten och länken till konstnären. Under: Pågår nu, Kommande och Genomförda
   (de åtta senaste, sedan «Visa fler genomförda»); ett tomt avsnitt visas inte. Raderna har datum (i dag med första start),
   namnet som länk, lopp · arrangörsklubb (`race_organiser`) · typ och små grå följdlänkar (Live, Resultat, Sträcktider,
   Startlista). Den inloggade har «Ditt O-Tid» sist i vänsterspalten. Högerspalten: Nytt i O-Tid, filmerna och demon. Rutorna
   «Mer än tidtagning» togs bort (vad O-Tid gör står på Om O-Tid). Vilka tävlingar och träningar som syns är oförändrat.
7. **Kartutsnitt med bana** under Genomförda byggs inte nu. Den publika kartbilden finns bara i full storlek (vägvalen) och
   banan ritas i webbläsaren; en miniatyr skulle kräva en ny rendering på servern (avkoda kartan, rita banan, skala, cacha) för
   varje rad på startsidan. Banhemligheten (ADR-0176, `coursesArePublic`) och kartornas rättigheter (`no_public_display`) skulle
   behöva prövas där, och klubbarkivets småbilder får inte visas publikt. Det tas upp som en egen fråga.

## Följder

- Nya anrop: `GET/POST /api/superadmin/news`, `PUT/DELETE /api/superadmin/news/{id}`, `GET/POST /api/organizer/clubs/{id}/news`,
  `PUT/DELETE /api/organizer/clubs/{id}/news/{newsId}`, `GET /api/public/news/{id}/image` (redan under `/api/public/*` i Caddy).
- Klubbens nyheter följer inte med i säkerhetskopian av en tävling och gallras inte (de hör inte till en tävling).
- Bilderna ligger i databasen (högst 300 kB, en per nyhet), inte i förrådet för kartinnehåll (ADR-0229): de är få och små.

## Tillägg 2026-11-29: bilder på klubb, arrangemang och kartprojekt (steg F5)

Ägarens beslut 2026-11-28 (PLAN.md steg F): klubb, arrangemang och kartprojekt kan ha en valfri bild; den behöver inte vara en
karta, egna bilder får synas för alla, och en bild över hela kartan visas först efter tävlingen.

1. **Lagring som nyhetsbilderna.** En ny tabell `picture` (migration 0150, bara tillägg) med en rad per klubb, arrangemang
   (`event`) eller kartprojekt; exakt en av de tre främmande nycklarna är satt (villkor), unikt per ägare. Bilden ligger i raden
   (högst 300 kB, inte i förrådet för kartinnehåll). Nycklarna gör att bilden följer med när klubben, arrangemanget eller
   kartprojektet tas bort (`purgeRows`); den ingår inte i tävlingens säkerhetskopia (tabellen har ingen `race_id`).
2. **Samma kontroller.** Webbläsaren beskär bilden till 4:3 (dra och zooma, `lib/picture-crop.ts`), skalar den till högst 960 px
   och kodar den som nyhetsbilden (`encodeImageCanvas`: WebP, JPEG där WebP inte går att skriva). Servern prövar med samma kod
   (`decodeUploadedImage`: typ och mått ur filens egna bytes, högst 300 kB, högst 2000 px) och kräver formatet 4:3
   (`pictureHasListFormat`, ±1 px). Anropen har samma skydd (`mutation`: exakt Origin, CSRF, privata svar, högst
   `PICTURE_REQUEST_MAX_BYTES`).
3. **Vem byter.** Klubbens administratörer och ägare (`requireClubRole` ADMIN), arrangemangets administratörer (`requireRaceRole`
   ADMIN på ett av dess lopp, först i routen som arbetsytans andra anrop; inte gästkonton, eftersom bilden syns utåt) och
   kartprojektets ägare (`requireMapProject` manage). Anrop: `GET/PUT/DELETE /api/organizer/clubs/{id}/picture`,
   `/api/organizer/map-projects/{id}/picture` och `/api/admin/races/{raceId}/picture`.
4. **Vem ser.** Bilden serveras på `GET /api/public/pictures/{club|event|map-project}/{id}?v=…` till alla, med `nosniff`,
   `default-src 'none'` och i delade cacher (länge med versionen). Undantaget: arrangören kan vid uppladdningen märka att
   **bilden visar tävlingskartan** (`shows_full_map`, bara arrangemang). Då syns den bara för arrangörerna (en roll på
   arrangemanget, också funktionär och klubbens ledare, eller banläggningen i ett av dess lopp) och superadmin, privat och
   aldrig i en delad cache, tills alla arrangemangets lopp är genomförda: resultaten fastställda eller loppets dag passerad i
   arrangemangets tidszon (`eventPictureIsPublic` i `@o-tid/domain`). Valet ingår i adressens version, så att en delad cache
   aldrig har kvar en öppen kopia när valet slås på.
5. **Kartutsnitt.** Ett kartprojekts bild kan tas ur kartredigeraren (`?bild=utsnitt`): kartlagret som redigeraren redan har
   ritat beskärs i webbläsaren och sparas som en uppladdning. Ingen ny rendering på servern; startsidans kartutsnitt med bana
   (beslut 7) är fortfarande inte byggt.

## Tillägg 2026-11-29: kartprojektets bild följer projektets synlighet (översynen B14)

Översynen efter steg F8 fann att kartprojektets bild serverades till alla och i delade cacher i ett år, också när projektet är
privat. Beslut 4 ändras för kartprojekt: bilden visas bara där projektet självt får visas för den som frågar. Är projektet
publicerat i Kartbanken (en rad i `public_map_listing`) är bilden publik som förut (delad cache). Annars ser bara den som har en
roll i projektet (medlemskap, också via klubben, `mapProjectRoleOf`) och superadmin bilden, privat och aldrig i en delad cache
(`private, no-store`, `Vary: Cookie`); alla andra får 404. Prövningen läser bara (tar inte emot inbjudningar och rör inte
`last_opened_at`). Klubbens bild och arrangemangets bild är oförändrade. Integrationstest: `steg-f5-bilder.test.ts`.

Tillägg samma dag (översynen B13): arrangemangets bild följer med säkerhetskopian, återställningen och «Ny tävling som den här»
(ADR-0187 tillägg 2026-11-29). Punkt 1:s «den ingår inte i tävlingens säkerhetskopia» gäller inte längre för arrangemangets bild.

## Tillägg 2026-11-30: kartprojektets automatiska bild

Ägaren efter driftsättningen: alla 31 kartprojekt visade «Ingen bild än». Ett kartprojekt utan egen bild får nu en automatisk
bild ur kartan.

1. **Var den ritas.** I utskriftsarbetaren, som ett kartjobb (`THUMBNAIL` i `map_project_job`) med samma ritkod som AI-kopplingens
   `render_view` (grundfilen med projektets ändringar, `loadProjectMap` + `drawMap` på `@napi-rs/canvas`). Arbetaren kör varje jobb
   i en barnprocess med lägsta prioritet, tidsgräns och minnestak (ADR-0186), så webben och tävlingens processer påverkas inte.
   Alternativen valdes bort: att rita i webbprocessen (som Kartbankens förhandsbild vid publiceringen) läser och ritar hela kartan
   i den process som svarar alla andra, och att låta webbläsaren ladda upp redigerarens canvas ger bild bara för projekt som
   någon öppnar, vilket inte löser de 31 befintliga. Inga nya beroenden.
2. **Bilden.** Kartans objekt beskurna till 4:3 kring mitten, 640 × 480 på vit botten, WebP (högst 300 kB som de egna). Sparas i
   `map_project_auto_picture` (migration 0152, en rad per projekt) med kartans läge (`stamp`: grundfilen och projektets löpnummer
   `seq`). En karta utan objekt får en rad utan bild och visar «Ingen bild än» som förut. Utskriftsarbetarens roll får
   `SELECT, INSERT, UPDATE` på tabellen (migrationen och `deploy/db-roles.sh`).
3. **När.** Lat, när kontots kartlista hämtas (Kartor, Hem): projekt i listan utan egen bild vars automatiska bild saknas, eller är
   ritad för ett äldre läge och minst tio minuter gammal, får ett jobb (`queueMapProjectAutoPictures`). Alltså inte vid varje
   sparning, och de befintliga projekten får bild första gången ägaren öppnar Kartor, utan att öppna vart och ett. Skydd för en
   liten server: högst 40 bildjobb i kön samtidigt, ett jobb i taget, kartjobb som någon väntar på går före (`claimMapJob`), ett
   misslyckat jobb försöks inte igen förrän kön rensats (en timme), på ett tävlingsdygn (`raceDayNow`, ADR-0178) inga omritningar
   och högst två saknade bilder i kön åt gången (ett jobb är som en AI-bild: någon sekund i en barnprocess med lägsta prioritet),
   och bildjobben räknas inte in i kontots gräns för samtidiga AI-jobb. Ett köat bildjobb hindrar inte att projektet raderas.
4. **Företräde och synlighet.** Den egna bilden går alltid före. Den automatiska serveras på samma adress och följer kartprojektets
   regel (tillägget 2026-11-29 ovan): projektets medlemmar och superadmin, privat. Eftersom den är ett kartutsnitt delas den med
   alla bara när projektet är publicerat i Kartbanken **med förhandsbild** och varken projektet eller arkivkartan det utgår från är
   spärrad för nedladdning (`CUSTODIANS_ONLY`, eller Kartbankens läge `USE_IN_OTID_LOCKED`); annars är den privat också för ett
   publicerat projekt. Kartbanken har kvar sin egen förhandsbild.
5. **I gränssnittet.** Bilden syns överallt där kartprojektets bild redan syns (Kartor, Hem «Senaste kartorna», kartprojektets
   huvud, «Fortsätt där du var»), eftersom listan ger dess adress (`pictureUrl`, med `pictureAutomatic`). Avsnittet Bild säger att
   bilden är automatisk; «Välj egen bild» byter och «Använd automatisk bild» tar bort den egna.

Integrationstest: `adr-0230-automatisk-kartbild.test.ts`.
