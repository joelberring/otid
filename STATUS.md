# Status

Kort logg. Högst tio rader per steg. Nyaste överst. Historik före omstarten
finns i `docs/archive/status-2026-10-03.md`.

## Aktuellt steg

Kartritningen (ADR-0219, K0–K7) är byggd i stora delar: K0–K4 klara (K4b kvar: GeoPackage; K4c kvar: prov mot riktiga
Lantmäteriet), K5 geo-arbetaren och K5b geo-servern hos Hetzner klara (provas), K6 och K6b klara i delar, K7 OCAD-skrivning
bakom flaggan `OTID_OCAD_WRITE`. Steg 59–69 är klara; steg 65 väntar på provtryck hos tryckeriet och steg 7 (riktig hårdvara
och pilot) ligger hos ägaren. Översynen 2026-11-10 (projektdokumentet `claude/oversyn-2026-11-10.md`) är genomförd utom E3.
Riktiga tjänster: Eventor (klubbens nyckel, tävlingslistan, klubben och klubbens löpare via `cachedcompetitors`, strukturen) provad mot riktiga Eventor 2026-10-19; hela landets `cachedcompetitors` och `/api/organisations` måste provas av ägaren; ROC:s sökväg för stämplingar (bara provad mot falsk ROC) och e-post via SMTP är inte provade.

## Logg

- 2026-12-11: Avgifter – anmälningar i O-Tid (på plats, direktanmälan, självregistrering) får som förval klassens förhöjda avgift för efteranmälda i Eventor (ordinarie + efteranmälningsavgift, med Eventors id:n); påslaget gäller bara klasser utan efteranmälda i Eventor. Ägarens beslut.

- 2026-12-10: Avgifter till Eventor (fel efter SBN: Eventor fakturerar efter resultatfilens AssignedFee och alla klubbar fick 0 kr; migration 0163, bara tillägg: `entry_fee`, `class_fee`, `race_fee_setting`; ADR-0170 tillägg). Avgifterna sparas vid IOF-import (AssignedFee, ServiceRequest, Class/Fee, också lag) och Eventor-uppdatering (`EntryEntryFee` + `/api/entryfees/events/{id}`, inte provat mot riktiga Eventor). Anmälningar i O-Tid får klassens avgift (eget belopp, annars vanligaste ordinarie i klassen/tävlingen + påslag), hyrbricka läggs till, betald på plats ger PaidAmount. Resultatfilen (bara arbetsytans) har AssignedFee/ServiceRequest med Eventors Fee-Id, validerad mot IOF.xsd. Resultat → Efterarbete → «Avgifter till Eventor»: per klubb, totalt, per deltagare, hämta avgifter ur sparade filer / från Eventor / ur ny anmälningslista (bara avgifterna). Inställningar → Anmälningsstopp och betalning → avgifter för anmälningar i O-Tid.
  Verifierat: integration `avgifter-eventor` (ny), generalrepetition (alla i resultatfilen har avgift), eventor-sync, iof-import, steg-38, export, stafett, avanmälda, schemadrift m.fl.; vitest iof-xml (IOF_XSD), eventor, contracts, application, web lib/i18n/race-administrator; typecheck, eslint, knip. Inte provat: webbläsare, riktiga Eventor (API-avgifter och uppladdning). `aterstallning` faller också på main (result_revision-dubblett). Fråga: återbud saknas i filen.
- 2026-12-10: Gafflad löpare utan variant och strukna mot Max antal (ägarens beslut; ingen migration). Avläsningen, omläsningen och «Räkna om» (löpare och klass) sparar varianten när stämplingarna passar exakt en (`variantFromPunches`; audit `ENTRY_COURSE_VARIANT_FROM_PUNCHES`, «Variant vald ur stämplingarna»); «Räkna om» klassen erbjuder sådana löpare även när resultatet är aktuellt, så de från 2026-12-09 rättas där. Passar ingen eller flera: eget hinder «saknar variant – välj variant» (`MISSING_COURSE_VARIANT`) i stället för INVALID_RESULT_REVISION. Strukna räknas inte mot klassens gräns (`canAddClassEntry`, importens kontroll); anmäld igen i Eventor i en full klass blir beskedet `REENTERED_CLASS_FULL` och strykningen ligger kvar. ADR-0169 tillägg.
  Verifierat: integration generalrepetition (fastställer nu gafflad klass med löpare utan variant), avanmalda-fore-tavlingen, efter-tavlingen, forking/gaffling, kapacitet, omräkning, omläsning, okända brickor; vitest domain, contracts, application, i18n; typecheck, eslint, knip.
- 2026-12-10: Granskning inför tävlingskvällar (efter SBN; ingen migration). Nytt integrationstest `tavlingskvall-generalrepetition` (gafflad tävling med strukna, struken och återanmäld, brickbyte, samma bricka hos två löpare, återanvänd hyrbricka, klassbyte efter avläsning, gafflad utan variant, utan klubb/bricka, specialtecken och 160 tecken långa namn, avläsningar utan start/mål, dubbelavläsning, tom bricka, 70 stämplingar, avfärdad okänd, över midnatt, Ej start, andra lopp med samma brickor; relativ klocka) som anropar varje läsväg under tävling och fastställer. Rättat: «Okända brickor» erbjöd strukna att kopplas till (kopplingen gav serverfel) och räknade strukna mot klassens gräns (kontraktet fällde hela listan när gränsen sänkts); kopplingen till en struken nekas. En anmälningslista (IOF XML) med namn över 160 eller klubb över 200 tecken stoppas vid importen (fällde avläsningspaketet). Tidsbomb: tre tester (8908f1d) backdaterade sessioner till 2026-12-20 och hade fallit då; de använder nu en tävlingsdag relativt klockan (`test/integration/relative-race-day.ts`).
  Verifierat: integration generalrepetition, strukna-deltagare, efter-tavlingen, alla som rör okända brickor eller IOF-import, betald-pa-plats, direktanmalan-kartor-kvar, onskade-brickbyten (också med klockan flyttad till 2026-12-21, 2027-03-29 och 2027-07-01); vitest iof-xml, contracts; typecheck, eslint, knip. Frågor till ägaren i rapporten (gafflad löpare utan variant stoppar fastställandet; strukna räknas mot klassens gräns vid anmälan).
- 2026-12-10: Efter Stockholm by Night – tre fel från ägaren (migration 0162, bara tillägg: tabellen `unknown_readout_dismissal`).
  1. Okända brickor: «Inte en löpare – avfärda» (en, eller alla med samma bricka) och hopfällt «Avfärdade (n)» med Ångra, vem och när, en auditpost per avläsning; bara admin. Avfärdade visas inte, räknas inte vid fastställandet och kopplas inte till den som senare får brickan. Listan visar avläsningstid och antal stämplingar (`punchCount`). «Resultaten är klara»: okända avläsningar är nu ett hinder bara tills arrangören kryssar «Fastställ ändå» (`acceptUnknownReadouts`, antalet i auditposten och kvittot); en koppling efteråt ger ny revision och resultaten visas som ändrade tills de fastställs igen. Lågnivåfastställandet (`finalize`) blockerar som förut.
  2. Byt klass i ett steg: välj klass → förhandsvisning (`transfer-preview`) med starttid, variant och resultat före → efter → «Byt till …». Förut: välj klass, skriv starttid (krävdes vid fast start), Granska, Bekräfta, sedan «Räkna om» (resultatet låg kvar i gamla klassen), och i gafflad klass ingen variant eller en gammal kod. Nu väljs varianten ur stämplingarna (`rankClassesByCourseFit`; passar ingen: felstämplad utan variant och tydligt besked) och resultatet räknas om i samma transaktion (`CLASS_CHANGE_RECALCULATION`, beslut följer med).
  3. Starttiden följer nya klassens startsätt (`entry-transfer-plan.ts`): inskriven tid; annars klassens gemensamma start (masstart i lottningen eller alla andra med samma tid); annars löparens tilldelade tid (minutstart); annars startstämplingen. Kontraktet tillåter `fixedStartTime: null` vid fast start (= härled).
  Verifierat: integration `efter-tavlingen` (ny, 4 fall), entry-transfer (uppdaterad), unknown-readout-resolution, steg-38, steg-27, steg-45, steg-31, steg-25, steg-41, adr-0169-forking/draw, schemadrift, aterstallning, steg-28, c5, adr-0172, result-finalization m.fl.; vitest contracts, domain, web lib/app/i18n/race-administrator; typecheck, eslint, knip. Inte provat: webbläsare (390 px), e2e.
- 2026-12-09: Kartan som bild med världsfil för Livelox (ägaren; ingen migration). Banläggningen, Fil → «Exportera karta som bild med världsfil (Livelox)»: upplösning 150/200/300 dpi (förval 200), PNG (förval) eller JPG, utan banor (förval) / alla kontroller / en bana. Kartan ritas i en egen Worker med banläggningens ritare (`drawMap`, vridningen «Räta upp kartan» med) i rutor om 4096 px som läggs ihop i en canvas; hela kartans yta + 2 mm kant; högst 16 000 px per sida och 80 Mpx, annars sänks upplösningen till ett heltal dpi och dialogen säger det. Resultat: zip med `<karta>-200dpi.png` + `.pgw` (eller `.jpg` + `.jgw`) och en läsmig med EPSG. Världsfilen (`worldFileParameters` i map-file) räknas ur kartans georeferens (`mapPointToProjected`: referenspunkt, skala, kombinerad skalfaktor, grivation; B och D ≠ 0 vid vridning), C/F = mitten av övre vänstra pixeln. Utan georeferens eller med spärrad kartfil är knappen avstängd med förklaring.
  Verifierat: vitest map-file (nytt `world-file.test.ts`: fixturen kartfil.omap med och utan grivation 4,9° och referenspunkt utanför nollan, kända punkter inom 0,01 px, «Räta upp kartan»), web (`course-setting-world-file.test.ts`, course-setting, i18n), typecheck, eslint, knip. Inte provat: webbläsare och import i Livelox.
- 2026-12-09 (rättning av raden 2026-12-09 nedan): strukna deltagare fäller inte längre avläsningspaketet eller Kvar i skogen. Rotorsak: strykningen släppte redan brickan (`strikeEntryRow` sätter `active=false`), men `loadRaceSnapshot` tog med alla kopplingar, även släppta, så en struken deltagares koppling pekade på någon som inte fanns i paketet. Nu tar snapshoten bara kopplingar till inlästa deltagare (en struken deltagares bricka blir okänd bricka). Kvar i skogen/startrostern hoppar över strukna deltagares avprickningar, resultat, återkomster och kopplingar och kastar bara för källor som inte hör till någon deltagare i loppet; deltagarlistan hoppar över en ännu aktiv koppling till en struken. Nytt test `strukna-deltagare.test.ts` (gafflad bana, struken med bricka och avprickning, struken efter resultat, gammal aktiv koppling, brickan till en efteranmäld): paket validerar, Kvar i skogen, speaker, deltagarlista, resultat, Live och startlista fungerar. Ingen migration.
- 2026-12-09 (SBN, tävlingskväll): FEL ATT RÄTTA. Strukna deltagare (avanmälda före stoppet, `entry.struck_at`) behöll sina brickkopplingar. `loadRaceSnapshot` tar bort strukna ur `entries` men inte ur `cardAssignments`, så `raceSnapshotSchema` (superRefine: brickkoppling till okänd deltagare) fällde avläsningspaketet: «Tävlingsdata: Saknas» på alla plattor (avläsningen köades och bedömdes ändå på servern), och «Kvar i skogen» gav «Resultatkälla utanför rostern». Löst på plats 19.44 genom att ta bort de 6 kopplingarna i en transaktion med `otid.purge`. Att göra: strykningen ska släppa brickan (som kommentaren i snapshot.ts redan påstår), snapshoten ska filtrera kopplingar mot inlästa deltagare, och ett test med en struken deltagare med bricka i både avläsningspaketet och kvar i skogen.
- 2026-12-08: SBN-känslan också på Live, vägvalssidan och fastställda resultat (missades 12-07).
- 2026-12-07: Stockholm by Night 2026 får PM:ets känsla på sina publika sidor (ägaren; bara den tävlingen): `lib/race-look.ts` (tävlings-id → `data-race-look="sbn"` på tävlingssidan, resultat, sträcktider, deltagarsidan och startlistan), CSS i globals.css: rubriker och knappar i Zombies Brainless (`public/fonts/zombies-brainless.woff2`, klubbens fil från PM:et – ägaren valde den), Times i tävlingssidans text, svart i stället för lila. Tabellerna oförändrade. `/fonts/*` publik väg i Caddy och public-paths. Verifierat: tsc, vitest apps/web/src/lib och src/app, eslint. Inte provat: webbläsare.
- 2026-12-07: Rättning: «Ladda ned för MeOS» gjorde inget – administratörsroutens kontroll nekade all frågesträng (400) så `?format=meos` nådde aldrig exporten. Nu tas exakt `?format=meos` på start-list-export. Verifierat: nytt routetest `race-administrator-start-list-export.test.ts`, vitest apps/web/src/lib, tsc, eslint.
- 2026-12-06: Tävlingssidan (`/t/<kod>`): direktanmälan och anmäl brickbyte är två små knappar under vägarna («Direktanmälan», «Anmäl brickbyte») som fäller ut formuläret; vägen «Anmäl dig» och det öppna formuläret överst är borta, så resultaten kommer först (ägaren: «de flesta kommer leta resultat»). `#anmal` fäller ut direktanmälan. Verifierat: tsc, vitest i18n/self-registration, eslint. Inte provat: webbläsare.
- 2026-12-06: Självregistreringen (direktanmälan) är öppen från att arrangören slår på den till och med tävlingsdagen (fest: natten efter till kl 06), inte bara på tävlingsdagen (ägaren: «det borde fungera från när man kryssar i»). `selfRegistrationOpenUntilRaceDay` i domain; bingo och mastermind oförändrade. Valet heter «Tillåt självregistrering (direktanmälan)». Verifierat: integration steg-41 (nytt fall: veckan före och dagen före öppen, dagen efter stängd), steg-46, audit-2-5, direktanmalan-kartor-kvar; vitest i18n; e2e-etiketter uppdaterade (e2e inte körd lokalt).
- 2026-12-06: Publik uppladdning av GPS-spår (ägaren: «under resultat i oinloggat läge gå att ladda upp gps-spår och koppla till en löpare»; valt «fritt för alla»; ingen migration, två nya spärr-scope i koden). Löparens resultatsida (/results/<tävling>/participants/<löpare>) har en hopfälld «Ladda upp GPS-spår (GPX)» när tävlingen är publicerad (inte i förhandsvisningen); POST /api/public/races/<tävling>/results/<löpare>/gps-route bakom `publicRaceResponse`, exakt Origin, rå GPX-body (högst 8 MB). Tjänsten `savePublicParticipantRoute`: bara publicerad, ej dold tävling och löpare med publicerat resultat; ersätter ALDRIG ett befintligt spår («Löparen har redan ett GPS-spår. Kontakta arrangören om det är fel.»), admin ersätter/tar bort som förut; spärr 10 per IP och 10 min (hashad) och 300 per tävling och dygn; auditpost `PARTICIPANT_ROUTE_SAVED` med `source: PUBLIC_ROUTE_UPLOAD`, utan IP. Kvittot ger täckta sträckor och förklaring vid 0 (fel dag/klocka); vägvalens cacheversion tar med spåret direkt.
  Verifierat: integration `publik-gps-uppladdning` (ny) och adr-0171-map-routes; vitest web (ny route-test, public-paths, public-race-gate, i18n); typecheck, eslint, knip. Inte provat: webbläsare (390 px), e2e, drift bakom Caddy.
- 2026-12-06: Anmäl brickbyte (ägaren: «anmäl pinnbyte … sekretariatet får en lista med önskningar som man sen går igenom manuellt och bockar av»; migration 0160, bara tillägg: `race.card_change_wishes` och tabellen `card_change_wish`). Inställningar → Anmälningsstopp och betalning → «Löpare kan anmäla brickbyte på tävlingssidan» (av som förval). Tävlingssidan: hopfällt formulär «Anmäl brickbyte» (namn, ny bricka; klubb, klass, nuvarande bricka, meddelande valfria) när valet är på, tävlingen publicerad och inte dold, till och med tävlingsdagen; POST `/api/public/races/<id>/card-change-wish` (Origin-kontroll, spärr per hashad IP 10/10 min och per tävling 300/dygn, robotfälla, ingen IP sparad, inget ändras på löparen). Anmälda: panelen «Önskade brickbyten (N nya)» med matchande deltagare (samma nuvarande bricka eller namn) → öppnar Byt bricka med den nya brickan ifylld, «Klar»/«Ångra» med vem och när och auditpost; nya överst, klara nedtonade sist; en rad på Avläsning. Bara administratören (brickbytet är admins; funktionären 403). Tas bort med tävlingen (`purgeRows`) och vid gallringen; följer inte med i säkerhetskopian.
  Verifierat: integration `onskade-brickbyten` (ny), schemadrift, aterstallning, steg-28, steg-41, betald-pa-plats, adr-0189, adr-0172-delete-race, c5-databas, klass-borttagning-lottning, avanmalda; vitest web; typecheck, eslint, knip. Inte provat: webbläsare (390 px), e2e.
- 2026-12-06: «Direktanmälan bara så länge det finns kartor kvar» (ägaren inför SBN; ADR-0170 tillägg; migration 0161, bara tillägg). Inställningar → Självregistrering, av som förval. På: självregistreringen godtas bara när klassens bana har en karta kvar = tryckta (senaste sparade utskriften i Kartor till starten: baksidorna, annars kartbuntslistan, annars planen) − löpare med banan och varianten; klasser på samma bana delar. Gafflad klass får första varianten i efteranmälans ordning som har en karta kvar. Slut = «Inga kartor kvar till klassens bana – anmäl dig i sekretariatet» (`NO_MAPS_LEFT`), klasslistan visar «N kartor kvar». Kartor till starten → «Direktanmälda»: per bana/variant («A · AC»), nr, namn, klubb, klass, bricka, anmäld; utskrivbar; kartor kvar per bana/variant. Efteranmälan i arbetsytan stoppas inte.
  Verifierat: integration `direktanmalan-kartor-kvar` (ny), steg-41, audit-2-5, steg-61, adr-0213-stafett-kartor, schemadrift, steg-28, betald-pa-plats, steg-46-sakerhet, adr-0231; vitest domain (map-stock, map-bundles), web i18n, database journal; typecheck, eslint, knip. Inte provat: webbläsare (390 px), utskriften av listan. Med planen (ingen sparad utskrift) går räkningen inte ned; en ny utskrift räknar sitt nya tryckantal.
- 2026-12-06: «Ladda ned för MeOS» (ägaren: MeOS på en reservdator inför SBN). Start → Startlistan: knappen ger alla anmälda som de är nu som IOF XML StartList med bricka (`ControlCard punchingSystem="SI"`) och i gafflade klasser löparens variant med samma namn som banläggningens banfil («A AC», inte «A-AC» som i den publicerade/Eventor-filen). Bara admin (`…/start-list-export?format=meos`); den vanliga exporten och publiceringen oförändrade. Verifierat: vitest iof-xml (ControlCard), integration steg-61; typecheck, lint, knip. Inte provat: inläsning i MeOS (ägaren provar).
- 2026-12-06: Rättning: «Karta och vägval» i arbetsytan gav «Karta och rutter kunde inte hämtas» (serverfel, ZodError too_big) för varje kartbild över 1 MB. Kartbildens storlek i `adminRaceMapStateSchema` begränsades av antalsgränsen (1 000 000) i stället för 30 MB. Verifierat: nytt test `contracts/test/race-map-state.test.ts`, ägarens serverlogg.
- 2026-12-06: «Visa karta och banor publikt från» (ägaren: «en inställning så att karta och banor publicera en vissa dag och tid»; ADR-0176 tillägg, ingen migration). Publicera → Banorna publikt: datum och klockslag, «Spara tiden», «Ta bort tiden». Tiden sparas i `race.courses_public_at` (samma kolumn som «Visa banorna publikt nu»); banorna är publika när tiden har passerat, och kartan följer med (kartan visas när banorna är publika). Före tiden gäller reglerna som förut. «Visa nu» ersätter en tid; en passerad tid räknas som nu; högst 400 dagar fram. Den publika versionsnyckeln tar med om tiden har passerat, så listorna räknas om. PUT `…/course-secrecy` med `{ formatVersion: 1, at }`, auditposten `COURSES_REVEAL_SCHEDULED_BY_ADMIN`.
  Verifierat: integration steg-52 (nytt fall), adr-0186-sakerhet, steg-51, steg-68; typecheck, lint. Inte provat: webbläsare.
- 2026-12-06: Kontrollera enheter efter första provet med en riktig enhet (BSF9 577769, programversion 656, fyra råloggar, Config+).
  Backupminnet läses inte (antal ur pekaren; inga bricknummer i råloggen); ensam NAK på läsning och skrivning ger ett nytt försök; seriens
  ändringar (klocka, AIR+ bara kontroller, aktiv tid) bekräftas en gång, syns överst och «Inte bekräftat – inget skrivs» stoppar läsningen
  (orsaken till att ingen SET_TIME skickades); AIR+ skrivs som Config+ (0x70 bit 0x08 + 0x71 0x02↔0x32), start/mål inte; ofullständigt
  läge 0x38/0x32 markeras; klockan med tiondelar, halva svarstiden, rätt inom 0,2 s, datorn mot `/api/time`; batteri «ca 66 % kvar av
  1 000 mAh» (verifierat mot Config+) och besked efter andel och ålder; BSF9; rubriken visar modellen; «Redan rätt – ingen ändring»;
  «Läs automatiskt när en enhet läggs på» (experimentell, kort fråga i fjärrläge) bredvid knappen. Migration 0159 (`battery_used_raw`). Verifierat: vitest sportident (repris av loggarnas 0x83/0x82/0xF7/0xF0-ramar), web (unit-batch,
  club-device-check, computer-clock, auto-series, i18n), integration klubbens-enheter och schemadrift. Inte provat: O-Tids egen
  AIR+-skrivning, SET_TIME och den automatiska serien mot riktig enhet; 0x33/0x34; registret visar inte det ofullständiga läget (0x70 sparas inte). docs/sportident.md, docs/drift.md.
- 2026-12-05: Avanmälda före tävlingen (ägaren: före ordinarie anmälningsstopp stryks, efter = återbud som ska betala, stopp en vecka före kl 23.59 om inget annat är ifyllt, «stryka löpare per löpare»; ADR-0170 tillägg; migration 0158, bara tillägg). Eventor-uppdateringen före tävlingsdagen: avanmäld före stoppet stryks, efter blir återbud, val Stryk/Återbud per rad och en mening med stoppet; tävlingsdagen ej start som förut; avläst blir konflikt. Stryk och återbud går genom samma strykning som «Stryk» (`strikeEntryRow`): dolda överallt, brickan släpps. Inställningar → «Anmälningsstopp och betalning» → «Ordinarie anmälningsstopp». Anmälda: panelen «Avanmälda före tävlingen (N)» (Stryk / Återbud / Låt stå som ej start, per löpare, tvåsteg), en rad under Resultat. Resultat → Efterarbete → «Återbud (ska betala)» med CSV. Anmäld igen i Eventor: «Återställ» (bricka om ledig, variant, tid som efteranmäld, ej start bort med «Ta bort ej start»-beslutet); struken för hand = besked.
  Verifierat: integration `avanmalda-fore-tavlingen` (ny), adr-0170-eventor-sync, steg-27, steg-28, schemadrift, aterstallning, betald-pa-plats; vitest domain (anmälningsstoppet med sommartid), web (lib, race-administrator, i18n); typecheck, lint, knip. Inte provat: webbläsare (390 px), e2e. Översiktens status visar inte panelen.
- 2026-12-05: Kontrollera enheter i klubbytan (ägaren: «kolla alla klubbens sport-identenheter innan en tävling … under klubben»; «skriv att den är experimentell»; migration 0157, bara tillägg). Fliken Enheter → «Kontrollera enheter (experimentell)» (`/organizer/clubs/<id>/enheter`, arbetsläge): ledare och admin ansluter huvudstationen en gång och trycker «Läs nästa enhet» (knapp, mellanslag eller Enter; ingen avfrågning) för varje enhet: kort med kod, läge, serienummer, modell, programversion, batteri (datum, ålder, rått värde), klockans fel och backupminnet, sparas i registret, «Klar – lägg nästa enhet» med ljud, räknare och listan med det som behöver åtgärd överst; läsfel ger «Försök igen»/«Hoppa över». Valen «Ställ klockan efter datorn» (en bekräftelse, skriver till varje enhet) och «Ändra kod, läge, AIR+ eller aktiv tid» per enhet (bekräftelse före → efter); varje skrivning kräver samma serienummer (`expectSerial` i `StationWriteSession`, annars skrivs inget), läses tillbaka och ett misslyckande visas stort. Varning när datorns klocka skiljer mer än 30 s från serverns (`serverTime` i listan). Registret: status I bruk/Reserv/Trasig eller ska bytas, sök på kod, «Inte kontrollerade sedan» (14 dagar), «Bara de som behöver åtgärd», märket «I dag» och «Ladda ner CSV». Huvudstationen (`use-master-station.ts`) och hjälparna (`lib/station-unit.ts`) delas med Läs ut enheter. Experimentell-ruta på svenska och engelska, rålogg, hjälpartikel, `docs/sportident.md` (fortfarande `untested`).
  Tillägg samma dag (ägaren: «stänga på och av air och ställa in hur länge pinnen ska vara på»): AIR+ av/på (läget 0x02–0x04 ↔ 0x12–0x14) och aktiv tid (0x7E–0x7F, minuter, 2 min–95 h) som val före start och per enhet, läses tillbaka; registret sparar aktiv tid (0157 `active_minutes`); SIAC-specialläget (0x01) visas men vilken SIAC-funktion är inte avkodad och skrivs aldrig. Källorna i `docs/sportident.md`. Falsk huvudstation med enhet `FakeSiUnitStation`.
  Verifierat: vitest sportident (station-write, unit-simulator), contracts, web (nya `unit-batch`, `club-device-check`, app-tabs, i18n, hjälpen), integration `klubbens-enheter-2026-12-05` (ny), steg-28, schemadrift, aterstallning; typecheck, lint, knip. Inte provat: riktiga enheter, webbläsare, e2e (`enheter.spec.ts` ej körd; race-sidans beteende oförändrat).
- 2026-12-05: Två rättningar efter ägarens prov inför SBN. (1) En klass med masstart eller lottning gick inte att ta bort («Kunde inte nå servern», serverfel): klassen pekar på sin gällande lottning och lottningens rad på klassen, och `purgeRows` såg en cykel. Samma fel stoppade borttagning av en hel tävling, ett konto och gallringen när klasserna var lottade. Raderna i en sådan cykel tas nu bort i ett enda kommando (`packages/application/src/purge.ts`); test `klass-borttagning-lottning.test.ts` (tom masstartsklass, tom minutstartsklass, hela tävlingen). (2) «Senaste avläsningar» på Tävlingsdagen visar dagen före klockslaget för rader från en annan dag («i går», «2 dec»), t.ex. ej start anmäld i förväg. Verifierat: 28 integrationstestfiler som tar bort något, komponenttestet, typecheck, lint. Inte provat i webbläsare.
- 2026-12-03: Steg S, sammanslagning av sprintkartor förberedd (ägaren: Älvsjö, Långbro och Fruängen till ISSprOM 2019-2; ADR-0219 tillägg; ingen migration). «Läs in vektorfil» tar OCAD- och Mapper-kartor (`mapFileSource`, kräver georeferens): lagren är kartans symboler och översätts till ISSprOM 2019-2 (`symbol-crosswalk.ts`, ISSOM 526.1→521, 529.1→501.1, 421→411/411.1, OCAD-namn som Bandhagen-kartans; utan förslag syns räknat). Kartan klipps till en vald etapp, höjdlagren (101–103) är av som förval, sprintrensning och husmask stängs av och trappor läggs in som ritade. «Foga skarvarna» (`seamPlan`): linjer vars ändar möts vid etappgränsen (riktade bara huvud mot svans), ytor som delas av gränsen och dubbla punkter, inom 3 m (reglage 1–10), i ett ångrasteg. Guiden «Slå ihop kartor» (8 steg: målet, etapperna, läs in per etapp, skarvarna, kurvbilden ur lasern, luckorna, normen, granskning) under Grundkarta, minns per karta i webbläsaren och sätter etappens revideringsdatum ur filnamnets år.
  Verifierat: typecheck, lint, vitest map-revision (754, nya crosswalk- och skarvtester) och web (nya guide- och skarvtester). Inte provat i webbläsare eller med de riktiga kartorna.
- 2026-12-01: Betald på plats och tillagda i O-Tid (ägaren; ADR-0170 tillägg; migration 0156, bara tillägg). Inställningar → «Betalning på plats» (av som förval) visar rutan «Betald på plats» i deltagarkortet och vid efteranmälan, med tid och konto; bara administratören (funktionären 403), servern vägrar kryssa i när valet är av men tillåter ur. Resultat → Efterarbete → «Tillagda i O-Tid (för fakturering)»: alla utan Eventor-/IOF-id med när, hur (efteranmälan, direktanmälan vid avläsningen, okänd bricka, egen anmälan, manuellt) och av vem ur befintliga journaler, struken, Ej start, betald; «Bara obetalda» och «Ladda ner CSV». Krysset följer aldrig med till avläsningspaketet, funktionären, speakern eller startlistan. Hjälpen (Anmälda) nämner att avgifterna faktureras i Eventor.
  Verifierat: integration `betald-pa-plats` (ny) samt schemadrift, aterstallning, adr-0172-functionaries, administrator-registration, adr-0170-race-type/-eventor-sync, adr-0189-anonymisering, steg-21-copy-race, steg-41, avläsningens direktanmälan; vitest domain (ny CSV-test), contracts, database, webbens race-administrator, i18n och race-roles. Inte provat i webbläsare eller e2e.
- 2026-12-01: Appen, två fel från TestFlight bygge 4 (ADR-0227 tillägg «länkar och svep i appen»; ingen migration). (1) Flikraden hoppade vid svep: i appen `overscroll-behavior: none` på sidan, iPhone-appens rader och bottenmarginal utan `env(safe-area-inset-bottom)`, inbyggt iOS `alwaysBounce… = false` och Android `OVER_SCROLL_NEVER`; orsaken (studs eller iOS 26:s fel med fasta element, WebKit 297779) är inte bekräftad på telefon. (2) Länkar till O-Tid med `target="_blank"`/`window.open` öppnades i Safari: `lib/app-links.ts` (regel med enhetstest) byter sida i appen, med fråga när sidan har något igång (`beforeunload`; avläsningen med ansluten station i appen); iOS `OTidLinkDelegate` gör samma sak i `createWebViewWith`. `readout/` orört. Verifierat: typecheck, lint, knip, enhetstester (web 1785), `pnpm build` (avläsningens och Masterminds skal har länkregeln). Swift och Java bara granskade för hand (inget Xcode eller Android SDK). Nästa bygge 5; två nya punkter i provlistan.
- 2026-12-01: Steg R, rättningar efter översynen inför SBN 9 december (ägaren; projektdokumentet `claude/oversyn-infor-sbn-2026-12-01.md`; ingen migration). (1) Reservkartor per klass i gafflade individuella klasser: tävlingens reservinställning räknas per klass (antal; procent av klassens kartor, minst 1) och trycks i de varianter nästa efteranmälda får (`nextCourseVariants`, `mapCountsByVariant`); lediga tider får samma avgörande som efteranmälan; kvittot vid efteranmälan visar varianten. (2) «Flytta starttider» ger klassen en ny lottningspost (START_TIME_SHIFT) så att efteranmälda, direktanmälda och avläsningspaketet får den nya tiden. (3) Utskrift med variant, löpare eller klass stoppas när variantens kontroller skiljer sig från tävlingens (`VARIANT_DIFFERS`, också tryckarens länk; banorna paras på namn); publicerad startlista avvisar «Ordna nycklarna» på servern och «Fördela om jämnt» kräver bekräftelse. (4) Avläsningen: kort session förnyas av readout-package/readouts när under 6 h återstår (ny sessionsrad, högst 3 dygn), «Logga in» i ny flik, varning en timme före, tidsgränser 20/20/10 s (`readout/network.ts`), en direktanmälan som fallerar stoppar bara den brickans senare avläsningar, skärmen hålls tänd (`lib/use-screen-wake-lock.ts`). (5) Servern: tävlingsspärr för laserkörningar 60 min före första start till 150 min efter sista start för tävlingar med minst 20 deltagare (jobben köas, `OTID_GEO_RACE_BLOCK*`); Caddy skickar publika läsvägar till web-public också för inloggade (`@publicread`), speakern med `?staff=1` till web, bara tävlingens funktionärer går före kön; minnestak ca 3,7 GB med `oom_score_adj`, `max_connections=60`; web-poolen väntar högst 5 s, 53xxx och pooltimeout ger 503; hälsokontroll varje minut; «Tävlingskväll» och swap i docs/drift.md. Stafettens `mutate`-anrop fick uttryckliga typer (typkontrollen föll annars efter sammanslagningen).
  Verifierat: typecheck, lint, knip, vitest (domain 739, course-setting, contracts, application, web 1798), hela integrationssviten mot PostgreSQL 16 (203 av 204 filer, 822 test; `administrator-return` kräver en databas med «test» i namnet). Inte kört: `pnpm build`, e2e (`kartbuntar.spec.ts` ändrad men inte körd), Docker/Caddy, webbläsare och telefon. Driftsättning: `sh deploy/update.sh` (Caddy, postgres och web skapas om – inte på en tävlingsdag), swap enligt docs/drift.md, kontrollera `oom_score_adj` och `docker stats` (publikens instanser har nu 384 MB).
- 2026-12-01: Steg A förberett för telefonerna (ägaren; ADR-0227 två tillägg 2026-12-01; ingen migration; **obyggt och oprovat på telefon**). (1) Appen 1.0.0 (bygge 3) med O-Tids ring som ikon och startbild, svenska behörighetstexter och steg för steg till TestFlight och Googles stängda test samt provlistan i `docs/app.md`. (2) Reader BT och kvittoskrivaren i appen genom `@capacitor-community/bluetooth-le` 8.4.0 bakom samma gränssnitt som Web Bluetooth (`readout/bluetooth-api.ts`), så «Anslut Reader BT» finns på iPhone utan Bluefy; `untested` i stödmatrisen. (3) Godkännande av spårningen varje pass och maxtid 2,5 timmar (`TRACKING_RULES`, i webbläsaren, appen och servern), stopp när arrangemanget stängs, spåret bort efter 7 dagar (pass från 2 december), `/integritet` uppdaterad. (4) Magnetstämpling (prov): `magnetStep` i domain, samma regler i `OTidTracking`, ledarens val «Med magnet» med tröskel, mätsidan `/magnetprov`. Verifierat: typecheck, lint, knip, enhetstester, integration `adr-0225-bingo` och `adr-0226-virtuella-kontroller` mot PostgreSQL 16, Kotlin-detektorn kompilerad med kotlinc och lika prov för prov med TypeScript. Inte gjort: Android- och iOS-bygget (inget Android SDK eller Xcode här), allt på telefon.
- 2026-12-01: Sträcktider för gafflad klass samlat (ägaren, inför SBN). Domänens `buildCommonSplitTable`: kolumnerna är kontrollerna som alla godkända passerar efter samma gemensamma kontroller; tiden mellan två sådana räknas oavsett gren och kolumnen märks `forked` med från-kontrollen (en fjäril blir en gafflad sträcka mittkontroll–mittkontroll). Totaltid vid de gemensamma kontrollerna placeras och idealtid räknas. Sträcktidsanalysen har nu Samlat (förval) / Per sträcka / Per variant; resultatlistans «Med sträcktider» visar en gafflad klass i en samlad tabell (rubrik «31–33 gafflad») i stället för ett block per variant. Verifierat: typecheck (domain, web), lint, domänens svit med nya `split-table-common.test.ts`, webbens enhetstester med nya `common-splits.test.ts`. Inte provat i webbläsare med riktiga SBN-data.
- 2026-12-01: Superadmin → «Laserkörningar» (ägaren: se vilka som gör kartor när geo-servern går igång). Nytt avsnitt `?avsnitt=laser` med GET `/api/superadmin/geo-jobs` (`readSuperadminGeoJobs`, bara läsning, `requireSuperadmin`): körningar som pågår/väntar med konto, kartprojekt, namn, rutor, körtid och server; geo-servrarna som finns; månaden per konto (körningar, misslyckade, rutor med kvotens regel `GEO_JOB_COUNTS`, körtid); de 100 senaste. Ingen migration. Verifierat: typecheck (contracts, application, web), lint på ändrade filer, nytt integrationstest `superadmin-laserkorningar` och `organizer-roles` (behörighet per route) mot PostgreSQL 16, webbens enhetstester. Inte provat i webbläsare.
- 2026-12-01: färre punkthöjder och gropar i grundkartan, båda motorerna (ägaren: «känns fortfarande som de sätter ut för många»; ADR-0219 tillägg). Mätt i hela `assembleBaseMap` på bänkens fem kartor: 1,1–2 gånger så många punkthöjder som kartritarna och 40–60 gropar där de har 0–34. Laserns kullar från 1,1 m stigning (förut 0,9 m i otidgeo-rastersteget, 0,82 m i TS och webbens förval; nu lika överallt med 85 % och 70 m²): lika många som kartritarna totalt och fler rätt (Högdalen 54 → 70 %, Tyresta 60 → 76 %). Sänksökningens gropsymbol i skog från 0,7 m och 25 m emellan (förut 0,4 och 15). otidgeos egna gropar står kvar bara där höjdrastret har en sänka (`confirmEnginePits`); Karttapullautins behålls (träffade 10 av 16 i Tyresta). Verifierat: vitest map-revision (743), webbens knoll- och gropptester, `cargo test` (38). Inte kört: en riktig laserkörning.
- 2026-12-01: O-Tids lasermotor öppen igen som «experimentell» (ägaren: «döp otidgeo till experimentell … och öppna igen»). `OTID_GEO_OTIDGEO` förval `on` i `docker-compose.prod.yml`; valet heter «O-Tid, experimentell (egen motor — inte färdigtestad)» och Karttapullautin är förval i panelen, guiden och AI-kopplingens `start_laser_job` (ett jobb utan motor går med Karttapullautin). Verifierat: vitest web (guide, laserpanel) och application. Kräver omstart av web med nya compose-filen.
- 2026-12-01: otidgeo och Karttapullautin ger samma övriga objekt (ägaren: «hanterar inte kärr, punkthöjder, branter och grönt lika bra»; ADR-0219 tillägg). Kärr, branter, berg, diken, spår och laserns kullar räknas redan i samma steg (`otidgeo rasters`) för båda motorerna. Två skillnader rättade: `otidgeo run` satte vegetationens utjämning efter kurvprofilen (Detaljerad 0,65 mot 1,05) och räknade lutningen på annat sätt än `otidgeo veg`, så grönt och gult skilde i 8 % av cellerna på Kungshatt; nu lika (nytt test). Grundkartan: otidgeos avlånga knollar (110) kom ovanpå laserns kullar (584 extra på Utö, sällan där kartritarna har avlånga) och ersätts nu som Karttapullautins knollar. Verifierat: `cargo test` (38), vitest map-revision (742) och webbens knoll- och kandidattester. Inte kört: integration (kräver databas), en riktig laserkörning.
- 2026-12-01: otidgeo tar ut svängarna (ägaren: «dra ut svängarna mer och gör mer som kartritarna»; ADR-0219 tillägg). `forms.rs` `mapper_lift`: en tydlig kulle eller nos vars kärna ligger mellan två nivåer lyfts så att en kurva inom 10 m böjer sig in i den, eller en rund kulle får sin ring; lyft 0,5–1,0 m efter profil (inte Mycket generaliserad), högst 23 % av ekvidistansen; svackor sänks inte (kartritarna drar rakt över dem). Mätt på fem bänkkartor: Detaljerad avviker från nivån som kartritarna (9–11 % av kurvan över 0,5 m mot deras 7–14 %), träffen mot kartritaren upp i Tyresta (0,953 mot 0,947), Gömmaren (0,789 mot 0,774) och Lida, lika i Högdalen och Djurgården; precisionen något lägre (fler ringar). Verifierat: `cargo test` (37), samma bänk. Inte kört: en riktig laserkörning. Spärren ligger kvar.
- 2026-11-30: otidgeo ritar som en kartritare (PLAN K5b, ADR-0219 tillägg 2026-11-30, geo-arbetare 48, ingen migration). Ny kurvyta i `tools/otidgeo/src/forms.rs` (ren grundyta σ 6 m, formerna där det händer efter relativ höjd och yta, slutna sänkor, förstärkning och ring för tydliga små kullar strax under en nivå), utjämning längs linjen i meter i stället för Taubin, hjälpkurvor bara på formerna. Profilerna styr formtrösklarna; `settings.profile` och `form_rise` ersätter `smooth_m`/`taubin` (äldre jobb får profilen ur `smooth_m`). Panelen säger inte längre «0 m kurva jämnas ut». Mätt på fem bänkkartor (Högdalen, Tyresta, Gömmaren, Lida, Djurgården): Normal krokighet 42–67 °/15 m mot 82–115 förut, träff mot kartritaren lika; Detaljerad träffar lika eller bättre. Verifierat: `cargo test` (36, med `OTIDGEO_BENCH_DIR`), typecheck, lint, knip, vitest (contracts, application, map-revision, web), integration `adr-0219-geo` och `adr-0219-ai-laser` mot egen databas. Inte kört: e2e, en riktig laserkörning. Spärren `OTID_GEO_OTIDGEO=off` ligger kvar.
- 2026-11-30: Beskrivningens rubrik i banläggningen (ägaren). Fliken Beskrivning visar samma rubrik som utskriften (tävlingens namn, eller banläggningens egen titel när «Använd filens titel» är vald; `withPrintedTitle`), inte längre .ppen-filens titel. Rubrikraden har en träffyta (`DESCRIPTION_TITLE_REF`): dubbelklick (eller Enter) öppnar fältet «Rubrik»; en egen text sparas med `SET_EVENT` som `title` + `printFileTitle: true` och gäller beskrivningar, kartornas rubrik och {tävling}; tomt, samma som tävlingens namn eller knappen går tillbaka till tävlingens namn. `SET_EVENT` nekar titel över 500 tecken. Ingen migration. Verifierat: typecheck (course-setting, web), lint på ändrade filer, course-setting-sviten, webbens course-setting-tester och nytt `course-setting-description.test.tsx`. Inte provat i webbläsare eller e2e.
- 2026-11-30: O-Tids egen lasermotor (otidgeo) spärrad på servern (ägaren: «spärra så länge, så öppnar vi den när det går bra»; hackiga kurvor, se projektdokumenten `claude/otidgeo-analys-2026-11-30.md` och `claude/plan-otidgeo-lasbara-kurvor-2026-11-30.md`). `OTID_GEO_OTIDGEO=off` (förval i `docker-compose.prod.yml`): `createJob` kör alla nya laserjobb med Karttapullautin, också från AI-kopplingen och «Kör om»; listan bär `otidgeoBlocked` och panelen och guiden visar bara Karttapullautin. Utan värdet (utveckling, tester) är motorn öppen. Öppnas med `OTID_GEO_OTIDGEO=on` i `.env` och omstart av web. Verifierat: typecheck (contracts, application, web), lint på ändrade filer, enhetstest `otidgeo-blocked`, panelens och valens enhetstester. Inte kört: integration och e2e.
- 2026-11-30: Tryckläget, slutprov före tryckarens länk (inte pushat). Papperet läggs bara på kanaler som redan trycks i färgen (> 0 %): K100-svart får ingen cyan, vitt förblir vitt (ADR-0231 beslut 12; `adjustedColor`, `withPaper`). Sidvalet «Bara framsidor/baksidor» visas bara när utskriften har baksidor med något på (servern bortser annars från det); «dubbelsidig, tomma baksidor» i listan. «Använd tryckarens ändringar i tävlingen» (hela profilen, inte bara färgerna). Tryckarens vy: huvudet med «Sparat» står kvar överst, tabellen rullar i sin ruta i 390 px, «Återställ» står inte mellan text och mått. Verifierat: typecheck, lint, lint:dead, enhetstester, integrationstesterna ADR-0231 och steg 65 mot ny databas, build, e2e mot produktionsbygget med utskriftsarbetaren (tryckarens-lank, banlaggning-utskrift, utskrift-bl, utskrift-omtag, banlaggning-pdf, form-sidor, oversyn-tryckytor, tavlingsrad, arbetsyta, navet) och ägarens Högdalen i BL skog 1:10 000: mätt i PDF:en (308.0 och 310.0 0,340 pt/1,403 pt, 309.0 0,42 mm, banan 1,276 pt, färgerna lika tabellens Efter), profilen «Teslin prov» tillbaka i ny länk, arrangörens PDF efter «Använd i tävlingen» ritar likadant som tryckarens.
- 2026-11-30: Tryckläget steg 2b (ADR-0231 beslut 11, PLAN T2b; ingen migration; inte pushat). Tryckaren ändrar nu också punktsymbolernas element (linjebredd, diameter) och «Förstora/förminska», linjernas strecklängd, mellanrum, ändlängd och gruppens mellanrum, dubbellinjen, ramen och symbolerna längs linjen (avstånd och element; 309.0 surdrag, 416.0, 108.0), «Banan» (linjebredd för banans linjer och ringar på papperet, `courseLineScale` 0,5–2, bara ritningen), «Papper» (procentenheter per kanal, läggs på alla färger och banan i CMYK) och «Bara framsidor/baksidor» vid PDF:en. Symboler som inte kan ändras säger varför. Prövas på servern (`fitPrintSymbolOverride`, `printerChangesAllowed`), journalförs per mått, följer med i sparade profiler och «Använd i tävlingen»; arrangörens förhandsvisning ritar banans linjebredd och papperet. Verifierat: typecheck, lint, lint:dead, enhetstester (paket för paket), integrationstestet ADR-0231 mot ny databas, build, e2e mot produktionsbygget med utskriftsarbetaren (tryckarens-lank utökad, banlaggning-utskrift, utskrift-bl, utskrift-omtag, form-sidor, oversyn-tryckytor) och riktiga PDF:er av Högdalen (308.x/310.x 0,08 mm, 309.0, banan 120 %, papper Y −5, bara framsidor). Länkar skapade före detta saknar elementen och de nya måtten: skapa en ny länk. Kvar (T2c): provbit och hopp till kartan, hörn-/start-/slutsymboler, text, e-post.
- 2026-11-30: Tryckläget (ADR-0231, PLAN steg T1 och T2a, migration 0153; inte pushat). «Skicka till tryck» på utskriftssidan (admin): ögonblicksbild av klara tryckjobb, länk `/tryck#<nyckel>` och sexsiffrig kod en gång (bara hasharna sparas, tio fel låser), «Öppna e-post», läget, tryckarens PDF:er, «Använd tryckarens färger i tävlingen», sparade tryckprofiler. Tryckarens sida: färgtabell som i OCAD (CMYK och ljushet, banans violett), fliken «2 Symboler» (kartsymbolernas mått ur grenen `symbolmatt`, «på papperet» i utskriftens skala), förhandsvisning före/efter, sparas automatiskt, «Skapa PDF». Servern läser bara ändringarna och prövar dem (`printerChangesAllowed`, `printSymbolOverridesAllowed`). Profiler hos arrangörsklubben eller kontot («Öppna profil…», «Spara», «Spara som…»).
  Verifierat: typecheck, lint (paket för paket), knip, vitest (alla paket), hela integrationssviten mot ny databas (199 filer, 811 test), `pnpm build`, e2e mot produktionsbygget med utskriftsarbetaren: `tryckarens-lank` (ny), utskriftens specar, `oversyn-*`, `form-sidor`, `navet` gröna; `kartritarens-lank` del 2 kräver docker (inte körd lokalt). Prov med ägarens Högdalen-karta utanför repot: 125 symboler, 64 ändringsbara, PDF med ändrat raster kontrollerad. Kvar (T2b): punktsymboler, streck, dubbellinjer, banans linjebredd, papper.
- 2026-11-30: Två rättningar efter driftsättningen. (1) Banor (`/organizer/banor`) har rubrikerna «Kommande» (närmast först) och «Tidigare» (senaste först); datumbrickan visar året under månaden när loppet inte är i år (`tileYear`, alla listor med brickan: Hem, Träningar, Banor, tävlingslistan och förstasidans rader; inte där rubriken redan har året: Genomförda per månad, klubbarkivet). Kartor sorteras som Hem «Senaste kartorna» (öppna före avslutade, senast använt först). (2) Kartprojektets automatiska bild (ADR-0230 tillägg 2026-11-30, migration 0152 `map_project_auto_picture`): utskriftsarbetaren ritar kartan med projektets ändringar, 640 × 480 WebP, som kartjobbet THUMBNAIL; kartlistan (Kartor, Hem) lägger jobben för projekt utan egen bild (saknad bild, eller kartan ändrad och bilden minst tio minuter gammal; högst 40 i kön, kartjobb går före, på tävlingsdygnet bara saknade och högst två). Egen bild går före; den automatiska följer projektets synlighet och delas med alla bara när projektet är publicerat i Kartbanken med förhandsbild och utan nedladdningsspärr. Avsnittet Bild: «Automatisk bild ur kartan», «Välj egen bild», «Använd automatisk bild». Tom karta: «Ingen bild än». Kartor-rutornas uppgiftsrad bryts och kapas efter två rader (långa filnamn gick in i grannens spalt).
  Verifierat: typecheck, lint, knip, vitest (alla paket), integration `adr-0230-automatisk-kartbild` (ny), `steg-f5-bilder`, `adr-0219-ai`, `adr-0219-ai-laser`, `adr-0219-kartprojekt`, `kartprojekt-radera` (ett köat bildjobb hindrar inte radering), `kartprojekt-nedladdningssparr`; `pnpm build`; e2e mot produktionsbygget med utskriftsarbetaren: bilder (ny: bilden ritas och syns i listan), tata-rader, navet, form-sidor, startsida (grön mot en databas med genomförda lopp), startsidan-kod, oversyn-*, kartprojekt, -rita, -geo gröna; kartprojekt-underlag/-rekning miljöfallen (service worker). Skärmbilder i /tmp/f12/shots. Driftsättning: migration 0152 (ny tabell, rättigheter för otid_print; `deploy/db-roles.sh` uppdaterad), utskriftsarbetaren måste köra; de befintliga projekten får bild när ägaren öppnar Kartor (ca 1–2 s per karta i arbetaren).
- 2026-11-30: Slutverifiering efter sammanslagningen av F9 och översynen (main, inte pushat). Rättat: arbetsytan låstes («ingen behörighet») när telefonen på tävlingsdagen öppnade Sekretariat innan sessionen var läst; valt Förbereda höll inte vid omladdning; kartredigerarens flikar missade klick (raden rullade vid musfokus och flyttade sig med pilens plats); fastställda resultat som tabell per klass (inte kort); förstasidans bandekor fri från rubriken i alla bredder, täta rader i det gula blocket i telefonen (tryckytorna kvar 44 px), Kommande i linje med Genomförda; superadmins och lagringens tabeller rullar i sin ruta också över 1100 px (sidan var 47–978 px för bred); ingen sidfot i arbetsytan i telefonen; lottningens fält i 800 px; tre e2e-specar följer avsedda ändringar (hittbarhet «‹», openStep, vägvalets rubrik).
  Verifierat: typecheck, lint, knip, vitest (alla paket), integration mot ny databas (197 filer, 800 test gröna; `administrator-return` kräver en migrerad databas med «test» i namnet), `pnpm build`, hela e2e-sviten mot produktionsbygget: gröna utom miljöfallen (service worker: lopardatabas, natt-gaffling-masstart test 2, tavlingsfunktioner, traningskvall, banlaggning-falt, kartprojekt-rekning/-underlag; utskriftsarbetaren: lopar-kartor, utskrift-bl/-omtag, banlaggning-pdf/-layout/-mobil; ai-koppling; HSTS). Migrationerna 0149–0151 provade mot en databas på 2ffb937 med data (och föräldralösa besök före 0151). Skärmbilder i /tmp/f10/shots (360/390/700/800/1000/1280, 130 %, engelska; förstasidan i tre lägen 360–1440). Deploy: Caddyfile ändrad (/nytt, /startsida/*) – Caddy måste startas om (`sh deploy/update.sh` gör det). Kvar (små, mätningen): två lila knappar på tävlingssidan med Anmäl dig (rutan i rutnätet och Registrera) och i klubbens Nyheter (Ny träning och Publicera).
- 2026-11-29: F9 förstasidan (ägaren: variant A «Två block», skisserna E01/E02 ersätter D01/D02; ADR-0170 tillägg). Överst två block över hela bredden (`home/home-top.tsx`, `--home-split` 56/44, i telefonen under varandra): lila «Banor, kartor och tid» med Skapa konto (`/organizer?konto=skapa`)/Logga in (inloggad: Till Mitt O-Tid; i appen dolda), banan som dekor; till höger gult «Pågår nu»/«I dag» med dagens lopp, I kväll och Alla tävlingar, annars ljust «Nästa» och «Senaste resultat» (`lib/home-now.ts`, samma data som listan). Nytt (tre nyheter, rutan är länken, utan bild ingen ruta) med ny publik `/nytt` (`listNewsArchive`, Caddy/PUBLIC_PATHS), de tre delarna med skärmbilder 3:2 (`public/startsida/`, `pnpm startbilder` ersätter `pnpm bildspel`, Tallbacken och demonamn), Kommande/Genomförda (fem var), Mer (kartbank, Om, filmer, demo), Ditt O-Tid och målningen. Sidhuvudet: litet sökfält «Sök tävling» och Kartbank (underraden borta), sökikon ≤760 px; sökningen och «Alla tävlingar» är tävlingslistan `/?q=`/`/?visa=alla`. Bildspelet, dess kod, texter och bilder borta. Titel, description och Open Graph med budskapet. docs/form.md «Förstasidan» (lila blocket uttalat undantag).
  Verifierat: typecheck, lint, knip, vitest (web 1754 inkl. nya `home-now`, `home-start`), integration `adr-0230-nyheter` (utökad), `pnpm build`; hela e2e-sviten mot produktionsbygget (116 specar + ny `startbilder`, som bara körs med `pnpm startbilder`): gröna utom miljöfallen som i F8 (service worker: lopardatabas, natt-gaffling-masstart, tavlingsfunktioner, traningskvall, banlaggning-falt, kartprojekt-rekning/-underlag; utskriftsarbetaren: lopar-kartor, utskrift-bl/-omtag, banlaggning-pdf/-layout/-mobil; ai-koppling; HSTS i sakerhetshuvuden); klubbarkiv (sökfältets etikett krockade med sidhuvudets «Sök tävling», nu `exact`), oversyn-tryckytor (blockets länkar 44 px på pekskärm), hittbarhet och konto-inloggning gröna efter omkörning. Skärmbilder i /tmp/f9/shots (pågår, inget pågår, inloggad; 360–1440, 130 %, engelska), mätningen utan avvikelser.
- 2026-11-29: Översynen efter steg F (grenen `oversyn`, OVERSYN.md A1–C). Mejlet om en uppgift leder till Klubb (`/organizer/clubs`, `?konto=skapa` förs vidare till «Skapa konto»). I dag-raden var redan rättad i F8 (orsak: radens `li` som rutnätsobjekt med `min-width:auto` i ett spår utan bredd – inte CSS-ordningen); nytt prov. Festetiketter med «‹ tävlingen» och arket i egen rullruta; `RaceBack`/`BackLink` på arrangemangets sidor (dold i telefonen), `RowMenu` «⋯» i Banor/Klasser, läget följer sidan (`modeForPage`), banläggningens sidor med gemensam `WorkHead`-rad och avsnitt utan ram, `FileInput` på sidans språk, ringarna och exportknapparna i smal bredd, pilen bredvid flikraden, ingen sidfot i telefonens skal, hjälptexter efter de fem flikarna, kartprojektets bild bara för den som ser projektet (ADR-0230 tillägg), arrangemangets bild följer med kopia/återställning/«Ny tävling som den här» (ADR-0187 tillägg; 0151 motiverad där), deltagarens/fastställda resultat och vägval med `RacePageHead` och `Facts`, Anmäl dig i rutnätet, tabeller rullar i stället för att bryta ord, små sidor och färger som variabler (`--select`, `--on-accent-muted`). Ingen ny migration.
  Verifierat: typecheck, lint, knip, vitest (alla paket; `map-project-fill-area` och map-revisions arbetartimeout föll en gång under last, gröna ensamma), integration mot egen databas: `steg-f5-bilder`, `aterstallning` (8/8, också «väntade på omräkning» – felet förut var lokal databas), `steg-21-copy-race`. Inte kört: produktionsbygget och e2e (efter sammanslagningen; utökade skärmbildsspecen i /tmp/f10/spec).
- 2026-11-29: F8 arbetslägena och slutgenomgången – steg F klart. Banläggningen och kartredigeraren (uppbyggnad, verktyg, genvägar orörda): sidflikar och panelflikar enligt «Flikar» (lila linje, Semi Condensed), vald panel som menyn, färgerna som variabler, systemtypsnitt borta; banläggningens sidor, kartredigeraren, arrangemangets egna sidor (import, kartor till starten, festetiketter, ledarens bingo) och Läs ut enheter utan publikt sidhuvud (`data-work-mode`/`data-work-page`; ny `WorkHead`, också i speakern). Inställningar, träningsgruppen och superadmin med avsnittsmeny (`SectionPage` med `hrefFor`/`back`; påminnelsen om klubbarkivet öppnar avsnittet). Kartbanken (D07): rutor med förhandsbild, sök, «Typ», «Fler filter», Rutor | Karta, valen i adressen. «Sidan finns inte» (`app/not-found.tsx`), felsidan i formen. Högst en lila huvudknapp (fest, klubbens Kom igång, PDF-panelen, Ny karta i telefonen). Datum som «sön 29 nov» i listhuvuden, kartor till starten och gruppens tillfällen. ~45 CSS-filer: hårdkodade färger → variabler (nya `--ok-tint`, `--font-mono`), döda klasser borta. Hjälpen: «Meny» → «Mer», Inställningarnas avsnitt. Tidsgränsen i `faces-merge-raster` mäts som snabbaste av tre (800 ms i CI).
  Verifierat: typecheck, lint, knip, vitest (web 1748), `pnpm build`; skärmbilder och mätning av 66 sidor i 360–1440, 130 % och engelska (/tmp/f8/shots, /tmp/f8/measure.jsonl); hela e2e-sviten mot produktionsbygget (117 specar, nya `form-sidor` ersätter `arbetsyta-form`): gröna utom miljöfallen (service worker: lopardatabas, natt-gaffling-masstart test 2, tavlingsfunktioner, traningskvall, banlaggning-falt, kartprojekt-rekning/-underlag; utskriftsarbetaren: lopar-kartor, utskrift-bl/-omtag, banlaggning-pdf/-layout/-mobil; ai-koppling; HSTS i sakerhetshuvuden); klubbtillhorighet och sprak rättade och gröna efter omkörning. Integration (`pnpm test:integration`, 799): gröna utom `aterstallning` «väntade på omräkning» (unik nyckel i result_revision, paketet orört i F8) och `adr-0216-serverrapport` (grön ensam).
- 2026-11-29: F7 arrangemanget och tävlingsdagen enligt skisserna C01–C09. Stegspalten ersätter toppbalken (`race-administrator/shell.tsx`): «‹ Mitt O-Tid», namn och datum («sön 29 nov»), banan med ringarnas tre lägen och lila linje mellan klara steg, verktygen (banläggning, avläsning och speaker i ny flik, Personer, Inställningar), nederst Hjälp, Uppdatera och kontot (`AccountMenu place="side"`); står kvar ned till 641 px (Meny och remsan borta). Telefonen: sidhuvud 48 px (`RaceTopBar`: «‹», namnet, Hjälp, kontot) i arbetsytan och på arrangemangets sidor. Stegens huvud med `Section lead`/`eyebrow` («Steg 1 av 7», rubrik i sidans storlek, en lila huvudknapp till höger, i telefonen först över hela bredden) och «Vidare till …». Banor: Öppna banläggningen som huvudknapp, radens åtgärder som textlänkar, tät rad i telefonen; Anmälda: sök + klass; Publicera: rader med åtgärd + `Facts` (adress, kod; ny enspaltig variant); Tävlingsdagen (C04/C08): Pågår/uppdaterad, Speaker + Öppna avläsningen, definitionsruta, tabell Senaste avläsningar med ✓/✕/▲. Avläsningens skal (C05/C09): raden överst på grå ram, definitionsrutan, beskedet med statusram och 14 px vänsterkant (lika stort som förut), en lila knapp. Speakern (C06): raden överst, «uppdaterad» på blått, tabellhuvud. Kort med ramar borta (Ny bana-formuläret, lottningens gemensamma val, informationen till löparna); extra lila knappar till linjeknappar. Publika listornas verktygsrad tätare i telefonen (första raden 470→380 px i 390 px). Migration 0151 (tillägg): `account_race_visit` städas och får `REFERENCES race(id) ON DELETE CASCADE`; besöket skrivs bara för ett lopp som finns; tabellen fortfarande utanför säkerhetskopian.
  Verifierat: typecheck, lint, knip, vitest (web 1748, database), integration `aterstallning`, `adr-0172-delete-race` (utökad med besöket), `schemadrift`, `purge-set-null-ordning`, `audit-2-2-kontoradering`, `adr-0189-anonymisering`, `kartprojekt-banlaggning`, `steg-68-traningsgrupper`, `adr-0188-anvandarfloden`, `ledarflode-2026-11-12`; `pnpm build`; hela e2e-sviten mot produktionsbygget (116 specar + nya `arbetsyta-form`: steg och tävlingsdag utan sidledsrullning i 360/390 px, högst en lila knapp per steg): gröna utom miljöfallen (service worker: lopardatabas, natt-gaffling-masstart test 2, tavlingsfunktioner, traningskvall; utskriftsarbetaren: lopar-kartor, utskrift-bl/-omtag, banlaggning-pdf/-layout/-mobil/-falt; kartprojekt-rekning/-underlag, ai-koppling, HSTS i sakerhetshuvuden). Skärmbilder i /tmp/f7/shots (före i /tmp/f7/fore). Kvar till F8: Läs ut enheter (stationssidan) har kvar det publika sidhuvudet; Inställningar är en lång sida utan avsnittsmeny.

- 2026-11-29: F6 publika sidor enligt skisserna D01–D09. Publikt skal i rotlayouten: sidhuvudet över hela bredden (ordbilden, underraden, språk, «Mitt O-Tid»/«Logga in»; telefonen 48 px med sök), `main.public-page` (högst 1120 px), sidfoten med samma kant; startsidans eget sidhuvud borta. Startsidan: sökningen med lila Sök, länkraden, Pågår nu som gula rader, Kommande/Genomförda med `ListRow`/`DateTile` och länkarna till höger (bara datorn), Nytt i O-Tid med liten bild. Tävlingssidan: brödsmula, `Facts` (datum, första start, typ, arrangör), rutnätet med vägarna (lila = det som gäller nu), arrangemangets bild (datorn stor, telefonen liten ruta; annars arrangörsklubbens), `visiblePictureUrl` så att en dold tävlingskarta inte ger någon ruta. Listsidorna (resultat, sträcktider, startlista, live) har `RacePageHead` med nya `LinkTabs` och i telefonen «‹ Tävlingen» i stället för sidhuvudet; tabellerna enligt form.md (✓/✕ via CSS, bästa sträcka lila). Inloggningen (D08), kartbanken, Om O-Tid och Personuppgifter i skalet. Datum via `human-date` (`formatRaceDate`/`formatRaceInstant` utan «okt.»). Hubbens data fick eventId, arrangör och klubb (ingen migration).
  Verifierat: typecheck, lint, knip, vitest (web 1747), integration `adr-0172-public-race`, `steg-33`, `steg-29`, `steg-f5-bilder` (utökad), `pnpm build`; hela e2e-sviten mot produktionsbygget (116 specar): gröna utom de som faller av miljön (service worker: lopardatabas, natt-gaffling-masstart andra testet, tavlingsfunktioner, traningskvall; utskriftsarbetaren: lopar-kartor, utskrift-bl/-omtag, banlaggning-pdf/-layout/-mobil/-falt; kartprojekt-rekning/-underlag, ai-koppling; HSTS i sakerhetshuvuden). Nytt test: publika sidor utan sidledsrullning i 360/390 px. Skärmbilder i /tmp/f6/shots.
- 2026-11-29: F5 bilder. Valfri bild på klubb, arrangemang och kartprojekt: tabellen `picture` (migration 0150, bara tillägg; en rad per ägare, främmande nycklar så att bilden följer med vid borttagning), `application/src/pictures.ts`, anrop `…/clubs/{id}/picture`, `…/map-projects/{id}/picture`, `/api/admin/races/{raceId}/picture` och `/api/public/pictures/{sort}/{id}`. Samma gränser och kontroller som nyhetsbilderna (`decodeUploadedImage`, `encodeImageCanvas`), beskärning till 4:3 i webbläsaren (`lib/picture-crop.ts`, `components/picture/`). Bilden syns i Senaste kartorna, Kartor (rutor och rader), kartprojektets huvud (avsnitt Bild), klubbens huvud (Mer › Klubben), klubblistorna och Fortsätt där du var; arrangemangets under Publicera. Kartprojekt: «Använd ett utsnitt av kartan» tar redigerarens ritade kartlager (`?bild=utsnitt`). Regel: «Bilden visar tävlingskartan» döljer bilden för andra än arrangörerna tills alla lopp är genomförda (`eventPictureIsPublic`). Terminsplaneringens väljare använder `Thumb`; `EntryThumbnail` borttagen. Tillägg i ADR-0230 (2026-11-29), docs/form.md «Bilder».
  Verifierat: typecheck, lint, knip, vitest (web, domain), integration `steg-f5-bilder` (ny), `schemadrift`, `adr-0230-nyheter`, `adr-0194`, `adr-0219-kartprojekt`, `kartprojekt-radera`, `adr-0172-delete-race`, `demolage-gast`, `organizer-account`, `purge-set-null-ordning`, `klubbledare`; `pnpm build`; e2e mot produktionsbygget: nya `bilder` (2), `tata-rader`, `navet`, `terminsplanering`, `kartprojekt` (23 av 25; -rekning/-underlag faller i den miljön som i F3/F4), `klubbarkiv`, `oversyn-tryckytor`, `oversyn-arbetsytan`. `aterstallning` faller på F4:s `account_race_visit` (inte F5). Skärmbilder i /tmp/f5/shots. Kvar: bilden på de publika sidorna (F6).

- 2026-11-29: F4 inloggade sidor enligt skisserna (inte avbockad, se nedan). Mitt O-Tid (`organizer-hub/hub-page.tsx`): datum, tre linjeknappar, i dag-raden (gul, högst tre), Fortsätt där du var (kortet med definitionsruta och arbetsytans nästa steg; senast öppnade lopp, annars närmast kommande/senast skapat, eller ett nyare kartprojekt), Kommande, Senaste kartorna (rutor, «Ingen bild än» tills F5), Mina klubbar/grupper, senaste nyheten; tomt konto Kom igång (B02b). Egna sidor: `/organizer/arrangemang` (sök/Typ/Klubb i adressen, Kommande, Genomförda per månad, Mer med återställningen), `/arrangemang/nytt` (formuläret), `/organizer/banor` (Lägg banor-panelen), `/organizer/clubs`, `/organizer/nytt` («+» i telefonens sidhuvud). Kartor som rutnät/rader, `/map-projects/ny`, statistik hopfälld; kartprojektet och Mitt konto med avsnittsmeny (`?avsnitt=`, nya `SectionPage`, `ActionRow`); klubbsidans huvud med «Mer»-flik och sidospalt; träningens sida (B11). Gamla ankare och `/konto#…`/`?google=`/`?radera=` leder rätt. Migration 0149 (tilläggande): `account_race_visit`, sätts av arbetsytan och banläggningen; händelselistan har klubb, första start, karta, antal banor och senast öppnad.
  Verifierat: typecheck, lint, knip, vitest (inkl. nya `hub-rows`, `account-sections`), integrationstester för händelselistan/klubbar/kartprojekt, `pnpm build`; e2e mot produktionsbygget bakom lokal HTTPS gröna: navet, konto-meny, konto-inloggning, kopiera, tata-rader, oversyn-kartor-banor/-arbetsytan/-tryckytor/-forsta-kartan, kartprojekt, kartprojekt-rita, arbetsyta, admin-access, funktionarer, banlaggning-samarbete, hittbarhet, klubbarkiv*, kartor-sammanfoga, enheter, inbjudan, hjalp-banlaggning, aterstallning, banfil-banlaggning, traningsgrupp, terminsplanering, stafett-steg47. Faller i den miljön: konton/klubbtillhorighet (`docker compose`), kartprojekt-rekning/-underlag (som i F3), ai-koppling (kartjobbet tar för lång tid), tavlingsrad (tidsgräns vid «‹ Mitt O-Tid» i telefonens tävlingsrad, ej utrett). Ej körda: övriga specar. Skärmbilder i /tmp/f4/shots. Kvar: hela sviten mot utvecklingsservern innan avbockning; bilder i F5.
- 2026-11-29: F3 grunden byggd (inte avbockad, se nedan). `tokens.css`: `--canvas` vit, `--subtle` #f3f4f2 (menyn, stegspalten, flikraderna, fästa rutor), nya `--now`, `--live`, `--live-ink`, `--accent-hover`, `--font-word` och typskalan `--text-page/-section/-label/-row`. Knappar: utan sort linjeknapp, lila bara med `variant="primary"`/klassen `primary`, `danger` röd kant och text, `selected` för valt läge; ~340 tidigare svarta knappar genomgångna (submit och bekräfta lila, resten linje; verktyg i ban- och kartläget oförändrade). h1 40/26 px och h2 22/18 px Semi Condensed, `Section` med bläcklinje, tabellhuvud i versaler med 1,5 px linje. Ordbilden (`brand/wordmark.tsx`, Poppins Bold) i menyn och publika sidhuvuden (med «Mitt O-Tid»/«Logga in»); menyn och flikraderna markerar med linje, ingen ring. Nya delar i `ui/parts.tsx` (`Facts`, `SectionHeading`, `Tabs` – klubbsidan använder den, `SectionMenu`, `NowBadge`, `LiveBadge`, `Status`, `StepRing`, `Chip`, `SearchField`) och `LinkButton`; stegspalten har ringarnas tre lägen och ▲ för åtgärd.
  Verifierat: typecheck, lint, knip, vitest, `pnpm build`; e2e mot produktionsbygget bakom lokal HTTPS gröna: navet, konto-meny, oversyn-tryckytor/-arbetsytan/-kartor-banor/-forsta-kartan, tata-rader, klubbarkiv*, kartprojekt* (utom två), banlaggning* (22 av 28), avlasning-ko, avlasaren, sprak, demolage, publikt, listor, live, strackanalys och 20 till. Faller också utan ändringen i den miljön (service worker med självsignerat certifikat, utskriftsarbetaren, `docker compose`): kartprojekt-rekning/-underlag, banlaggning-falt/-mobil/-pdf (provat mot bygget före F3), -layout, -nycklar, traningskvall, konton, klubbtillhorighet, startsida (nyheter). De bör köras mot utvecklingsservern innan F3 bockas av. Skärmbilder före/efter i /tmp/f3. Ingen migration.
- 2026-11-28: Riktlinjerna för formen («Kartbladet») överenskomna med ägaren efter skisser av det färdiga läget för alla sidtyper och inskrivna i `docs/form.md`; `apps/web/AGENTS.md` pekar dit. Tillägg i ADR-0170 beslut 2 (ordbilden «o-tid», linje i meny och flikrad, ringen bara i loggan och banans steg). PLAN.md steg F har ny uppdelning F3–F8. Ingen kod ändrad i det här steget.
- 2026-11-28: F2 klart: den täta raden. Nya byggdelar i `components/ui/list-row.tsx` (`RowList`, `ListRow` där hela raden är länken och åtgärder står bredvid, `DateTile` med veckodag/dag/månad, streck för odaterat, flera dagar och hela datumet för skärmläsare, `Thumb` 4:3 med tom plats utan ram, `ListHeading`, `RowBadge`) och `lib/human-date.ts` («ons 9 dec», år bara annat år, «i dag»/«i går», tidszon som argument; enhetstestad). Mina kartprojekt: en rad per projekt utan «Öppna», uppgiftsraden klubb/eget · i dag · ändrade (>0) · roll (inte Ägare) · filnamn bara när det skiljer sig; sökrutan och «Nytt kartprojekt» överst, «Visa avslutade» som textlänk. Klubbarkivet: datumbricka + miniatyr + namn + plats · banor, egna ord som märken (telefonen: i uppgiftsraden), status bara «! Karta saknas»/«Bara karta»; grupper per månad (i år och i fjol), per år och «Utan datum»; sök först, År/Karta + «Fler filter» på datorn, «Filter (n)» i telefonen, egna ord på en rullande rad; valen i adressen (`?ar=2024&ord=natt`, ersätter sessionStorage), 60 rader och «Visa fler». «Inlagd av» och ledaren bort från raden (står på träningens sida). Lagringsrutan under Klubben (beskedet vid 80 %/fullt står kvar överst), raden under klubbnamnet utan megabyte, aktiv flik 3 px banlila.
  Verifierat: typecheck, lint, knip, vitest, e2e nya `tata-rader` (rader, datum, grupper, Filter i 390 px, sökning bortom de 60 första, fem rader inom 844 px, ingen sidledsrullning 390/360, lagringen under Klubben, Bakåt behåller valen, engelska), `klubbarkiv`, `klubbarkiv-kartor`, `klubbarkiv-webbimport`, `oversyn-forsta-kartan`, `oversyn-tryckytor`, `oversyn-arbetsytan`, `oversyn-kartor-banor`, `navet`, `sprak`, `banfil-banlaggning`, `klubbtillhorighet` gröna; `kartprojekt` andra testet grönt, första faller vid «Inbjudan sparad» (två `status`, «Läser klubbmedlemmarna …») också utan ändringen. Skärmbilder 1440/900/390/360 utanför repot. Mitt O-Tid orört (F4). Ingen migration.
- 2026-11-28: F1 klart: det inloggade skalet (`AppShell`/`SignedInShell`) i layouterna för `/organizer`, `/konto` och `/superadmin`, bara inloggad (också gäst). Datorn: vänstermeny 216 px (ikonremsa 60 px vid 641–1100) med loggan, de fem flikarna (ring runt aktiv ikon), Hjälp, språket och kontomenyn nederst; sidfoten i innehållskolumnen, globala sidhuvudet och sidfoten dolda. Telefonen: sidhuvud 48 px med logga eller «‹» till föräldern (`appTabParent`, enhetstestad), rubriken, «?» och kontot (språket i kontomenyn); flikraden 60 px med samma ring. Sidornas egna rader med hjälp/konto borta (Mitt O-Tid, kartprojekten, klubben, arkivposten, gruppen, Mitt konto, Google-flytten); klubbsidans hjälp följer fliken via `useShellHelp`. Superadmin står i kontomenyn på alla bredder. `viewportFit: "cover"` med kanthänsyn i globals.css. Inte i arrangemanget, kartredigeraren eller terminsutskriften; inloggningssidan oförändrad. Verifierat: typecheck, lint, knip, vitest och e2e `navet` (nytt test för skalet), `konto-meny`, `konton`, `oversyn-tryckytor`, `oversyn-arbetsytan`, `kartprojekt`, `klubbarkiv`, `sprak`, `hjalp`, `hjalp-banlaggning`, `tavlingsrad`, `demolage`; skärmbilder i 1440/900/390 px. Ingen migration.
- 2026-11-28: Steg F (form och layout, «Kartbladet») inlagt i PLAN.md efter ägarens beslut; tillägg i ADR-0170 beslut 2. F0 klart: klubbytans flikar i telefonen fick `flex: none` (på pekskärm sätter `globals.css` `min-width: 44px !important` på knappar, och flikarna krympte till 44 px så att orden hamnade på varandra; mätt på otid.berring.se i 390 px). `oversyn-tryckytor` kontrollerar nu att flikarnas ord får plats. Verifierat: e2e `oversyn-tryckytor` mot utvecklingsservern. Ingen migration.
- 2026-11-24: Bildspelet på engelska. `pnpm bildspel` tar alla nio bilderna på svenska (`public/bildspel/`) och engelska (`public/bildspel/en/`, kakan `otid-lang=en` + en-GB); bildspelet väljer bild efter samma språkval som texterna, svensk bild som reserv (`onError`). Ägarens Kungshatt-karta och bana (Bana 1, vägvalet 32–33) i bilderna, tagna ur filer utanför repot (`BILDSPEL_KARTA`/`BILDSPEL_BANOR`/`BILDSPEL_STRACKA`, README; filerna checkas aldrig in). Rättat: starttider på dagtid (första start 50 min före serverns klocka, servern och PostgreSQL under libfaketime på 10:48, webbläsaren följer), Spara-lägets varning borta (beständig lagring i testwebbläsaren), Ungdom A4 1:7 500 liggande «Får plats», grundkartebilden visar en färdig laserkörning (geo-arbetaren med `bildspel-pullauta.mjs`: Tallbackens bild och kurvor som utkast; alltid Tallbacken). Arkivets bilder är olika med Tallbacken men lika med Kungshatt (en bana).
- 2026-11-24: Startsidans bildspel (ägaren: «ta bort Emms bild och ersätt med ett bildspel från programmet»). Den som inte är inloggad ser nio skärmbilder i arbetsordning (grundkartans guide, ritläget med telefonen, vägval runt sjön, fältläget med GPS i stor telefon, layout och tryckfärger, lottning och startlista, avläsning med telefonen, resultat och live i telefonen, klubbarkivet) med rubrik och en mening, sv+en. En bild i taget, byte utan övergång, Föregående/Nästa, punkter (i telefonen «3 av 9»), piltangenter, svep, aria-live och alt-texter; växlar var 5:e sekund, pausar vid hovring/fokus, stannar efter eget val eller Pausa och startar aldrig med prefers-reduced-motion; bara bilden som visas laddas. Den inloggade ser veckans målning med bildtext och sidfotens text som förut (ägaren 2026-11-24).
  Bilderna (`apps/web/public/bildspel/*.webp`, 1440 × 900, 49–167 kB) tas om med `pnpm bildspel` (README): `tests/e2e/bildspel.spec.ts` (hoppas över utan OTID_BILDSPEL) bygger påhittade data – den räknade kartan «Tallbacken» (`bildspel-karta.ts`, ISOM 1:10 000, höjdmodell med sjö och kurvor), demotävlingens löpare, klubbarkiv ur egna zip-filer – och `bildspel-bilder.ts` sätter ihop med telefonen infälld. Djurgårdens natt-KM-karta finns inte i lokala data; vägvalet visas på Tallbacken.
  Verifierat: typkontroll, lint, knip, webbens vitest (290 filer), e2e `startsida` (båda), `startsidan-kod`, `oversyn-tryckytor`, `publikt`, `sprak` mot ett lokalt produktionsbygge bakom HTTPS (`nyheter` mot utvecklingsservern). Inte sett av ägaren.
- 2026-11-23: K8b V10 lugnare ritläge. Raden vid det markerade visas bara med «Visa åtgärdsraden vid det markerade» (tangentdialogen, localStorage `otid-map-context-row`, av som förval); annars högerklick/hjulet (samma lista), tangenterna och «Åtgärder ▾» i statusraden bredvid det markerades namn och mått. Ordningen överallt: Byt till, Duplicera, Ta bort, sedan resten, med tangenterna. Telefonen: raden kvar nederst men smalare (32 px, en rad, fältknapparna ovanför), eftersom långt tryck redan öppnar hjulet och ett tryck utan synlig väg till åtgärderna vore svårare; raden täcker inte objektet.
- Förenkla mer stannade för att toleransen var fast (0,15 mm) och räknades på den redan förenklade formen: andra gången fanns inget att ta bort, och knappen försvann. Nu `simplifyStep` (map-revision): minsta tolerans från förra ×1,6 (minns per objekt så länge punktantalet är detsamma) upp till 0,8 mm och en tiondel av diagonalen; kurvor görs mjuka igen genom punkterna som är kvar; ytor får inte korsa sig själva, ändras mer än en tredjedel eller bli mindre än normens minsta yta. Gäller också flera markerade. Annars «Kan inte förenkla mer utan att ändra formen för mycket.»
- Punkthandtagen: bara en per 14 px längs delen (ändar, den aktiva och den pekaren är nära alltid), mindre när några döljs; alla punkter går att ta tag i. Typer och konstanter ur editorn i `map-project-editor-types.ts` (editorn 795 rader).
- Verifierat: typecheck, lint, knip, vitest (web, map-revision), e2e `kartprojekt-rita` och `-rekning` lokalt mot utvecklingsservern (12 av 13 gröna; «delområde, förslag från Föreslå» faller lokalt också utan ändringen, vid Godkänn). Lokalt skymmer Nexts utvecklingsmärke knappen Tangenter (sattes av under körningen, inte incheckat). Inte sett av ägaren.
- 2026-11-23: G8f Fyll ytor ur flygbilden (ägaren: «flygbildanalys med AI … vilka ytor som är vägar/hårdgjord mark?»; ingen migration). `photo-fill.ts` (map-revision/base-map): rutorna som Fyll över räknar dem (linjer och hårda ytor gränser, markytor inte, glapp 2 m), läge ofylld/markyta/under hus, och inläggningens klippning av markytor mot alla valda rutor på en gång plus rensning under 501/520. `photo-cells.ts`: pixelstatistik per ruta (andel växtlighet ur ExG eller NDVI, mättnad, ljushet, relativ lokal textur, skugga som okänd) → paved/grass/trees/water/unsure med säkerhet; över 2 ha alltid osäker. Gränserna ställda på Lantmäteriets ortofoto över Högdalen (0,26 m, RGB och IR).
  Webben: Grundkarta › steg 3 «Fyll ytor ur flygbilden» (synligt utsnitt eller hela kartan i etapper om 400 m): ortofotot och IR-bilden ritas i 0,25 m och klassas i kartans Worker; utkastet ritas färgat (säkra fyllda, osäkra streckade), kryssruta och symbol per klass (501, 401/403, 405/406/408, 301), «Lägg in» som en ångringsbar grupp (förslag för den som föreslår). «Fråga AI om osäkra rutor» kopierar ett uppdrag: O-Tid anropar inte Claude själv.
  AI-kopplingen: `classify_cells` (kartjobbet PHOTO_CELLS i utskriftsarbetaren, bara ortofoton som når området läses): utan svar rutornas id, klass och säkerhet och en kontaktkarta (160 px per ruta, rosa kant, nummer) med högst 12–24 osäkra rutor; med `answers` (och `accept_confident`) blir rutorna ytor och klippningarna ett förslag (eller införs i AUTONOMOUS).
  Mätt (MCP-läsning): ägarens Liljeholmen och Gröndal har inget ortofoto som underlag, så mätningen gjordes på «Högdalen facit» (skogskarta 1:15 000 med ortofoto och IR, 0,18 km²): 45 rutor, med IR 29 säkra (17 hårdgjorda, 9 träd, 3 gräs) varav ögonmässigt 28 rätt (ett tak + parkering blev hårdgjort, huset saknas i kartan), 16 osäkra (78 % av ytan: en 2,4 ha stor skogsruta, torr äng); alla 7 rutor under kartans 501 blev hårdgjorda. Ca 3–4 s/km² i node. Bilder `/home/claude/dxfwork/flygbild-klassning-hogdalen*.png`.
  Verifierat: typkontroll, lint, knip, vitest (map-revision, application, webbens lib och kartprojekt), integration `adr-0219-ai`, `adr-0219-ai-base-map`, `adr-0219-kartprojekt`. Inte sett i webbläsare, inte provat på en sprintkarta med ortofoto. Kräver serveruppdatering (utskriftsarbetaren).
- 2026-11-23: K8b V11 trappan över ytorna, dubbletter och stora ytor (ägaren, Liljeholmen och Gröndal; ingen migration).
  Färgordningen: sprintmallen har en egen «Brun 30 % (trappa)» direkt under brunt (linjer) och ovanför brunt 50 %, husens grå, olivgrönt, grönt och gult; trappans band (532–532.3) använder den. Mappers ISSprOM 2019-2 har bandet i «Lower brown 30%» under brunt 50 %, så trappan försvann på 501 (O-Tids 501 är brunt 50 %). `planColors` hittar en färg med `distinct` bara på namnet och lägger vita grannar bara på namnet; normkontrollen ger `STAIR_ORDER` («bandet ligger under 501, 501.3 …») och «Rätta» lägger in färgen. Provat med O-Tids rendering (@napi-rs/canvas): bandet syns nu på 501 (pixel 241,205,170 i stället för 501:s 231,176,125).
  Trippelt grönt: grundkartans grönt var kapslat (≥ 406, ≥ 408, ≥ 410), så en fläck 410 utan ljusare kant blev tre ytor med samma kant. `vegetationLayerMask` tar bort en del av 406/408 där under 10 % är lagrets egna celler (geo-arbetaren får det med nästa avbildning; webbens grönt direkt). Ägarens karta: 28 tripletter 406+408+410, 7 par 408+410, 6 par 406+408 (69 av 163 gröna ytor), inga dubbletter med samma symbol bland de gröna.
  `duplicates.ts`: samma symbol ≥ 90 % (ytor, linjer inom 0,15 mm, punkter inom 0,05 mm) och ljusare grönt ≥ 90 % under mörkare. Ägarens karta (MCP, glesad geometri): 406: 34, 408: 35, 521: 397 (hus ur två källor nästan på varandra), 501.1: 1.
  `area-split.ts`: tabell per norm och symbol (`AREA_SPLIT_TABLE`): markytor 3 ha sprint / 20 ha skog, rutnät 150/400 m efter kartans norr, snitt där ytan är smalast, bitar kant i kant med samma punkter; vatten 301–307, 411 och hus delas aldrig. Gäller «Lägg in» och förslag ur grundkartan (också Utvidga), AI-kopplingens grundkarta och Fyll. Ägarens största: 403 6,4 ha, 501 4,7 ha, 401 4,1 ha, 403 3,9 ha, 401 3,5 ha (5 ytor över gränsen).
  Granska › Rätta efter sprintnormen steg 8 «Ta bort dubbletter (N)» med antal per symbol och 9 «Dela stora ytor (N)», Markera på kartan, ett steg att ångra (också skogskartor).
  Verifierat: typkontroll, lint, knip, vitest (map-file, map-revision, webbens map-project och lib, application), integration `adr-0219-kartprojekt`, `adr-0219-ai-base-map`, `adr-0219-ai`. Inte sett i webbläsare. Kräver serveruppdatering; nya geo-avbildningen för grönt ur lasern.
- 2026-11-23: K8b V9 sprintkartor utan kärr i bebyggt och stigar i vägar, trappan som i Mapper (ägaren efter «Rätta efter sprintnormen» på Liljeholmen och Gröndal; ingen migration). `sprint-clean.ts` (kartans mm): bebyggt = inom X m (förval 25 m, reglage 5–60) från 521/522, 501, 501.1 och 520; sankmark (307–310) bort när minst hälften ligger där, diken och små bäckar (305, 306) klipps; stigar (505–507) klipps inne i 501, längs en kant inom 3 m (minst 6 m) eller mitt i en gata mellan två parallella kanter (≤ 8 m på var sida); slutna 501.1-ringar under 0,5 mm² eller smalare än 0,45 mm (≤ 3 mm) bort.
  Inläsningen (`computeCandidates`, också AI-kopplingens grundkarta): kandidatradens kryssruta «Sprint: inga kärr och bäckar nära bebyggt, inga stigar i vägar» med reglage, förval på på sprintkartor; bara laserns, marktäckets och NMD:s kärr och fuktstråk prövas (OpenStreetMaps och huvudkällans vatten står kvar), mot kandidaternas och kartans egna hus, ytor och kanter (Workerns `built` har nu 501 och 501.1).
  «Rätta efter sprintnormen» steg 5–7: Kärr och bäckar i bebyggt (reglage), Stigar i vägar, Små kantringar, var och en med Markera på kartan och Ta bort (ett steg att ångra, klippta objekt RESHAPE + ADD).
  Ägarens karta (MCP-läsning, 25 m): 178 av 186 kärr/diken bort (306: 22, 308: 53, 310: 103) och 2 diken klippta; stigar 68 bort och 105 klippta av 277; 269 små kantringar (Stockholms refuger: «D» och «ɑ» längs gångvägarna).
  532 Trappa och måtten som O-Map Wiki inte anger, som OpenOrienteering Mappers ISSprOM 2019-2 (`ISSprOM 2019_4000.xmap`, edd22fce3ec3): band brunt 30 % (0,4/0,5/0,75/1,0 mm för 1,6/2/3/4 m, 532–532.3), svarta kantlinjer och steg 0,1 mm, steg var 0,5 mm (normkontrollens minsta längd 1,1 mm); 508, 509.1, 509.2, 513.1, 513.2, 522 (kant 0,1 mm), 522.1, 105.1, 501.3 som Mapper. Wikin gäller där den är nyare (521 50 %, 501.1 0,18 mm, 214 35 %). Mappers kantlinjer läses nu rätt (`shift`: mitten på halva bredden plus shift, utåt; förr fel med halva kantens bredd), mallen skriver shift och mittsymbolernas ände och minsta antal.
  Verifierat: typkontroll, lint, knip, vitest (map-file, map-revision, webbens kandidater och sprint-repair), integration `adr-0219-ai-base-map`, `adr-0219-kartprojekt`. Inte sett i webbläsare. Kräver serveruppdatering.
- 2026-11-23: K8b V8 symbolerna efter sprintnormen (migration 0144 `map_project.norm_symbols`, bara en kolumn). Normtabell ur O-Map Wiki med källa per symbol (`symbol-norm.ts`: färgandel, kant, linjebredd, trappsteg; `issprom-symbols.ts`: alla ISSprOM 2019-2-nummer utom banans 7xx; värden som wikin inte anger jämförs inte). Granska › «Symbolerna mot ISSprOM 2019-2» listar avvikelser och saknade normsymboler; ägaren rättar per symbol/alla och lägger till saknade (`norm_symbols`: tillägg skrivs före objekten med id +1000, byten sist och kan lägga in färger, t.ex. svart 50 %; `symbol-replace.ts` i map-file, kontrollerad omläsning; OCAD spärras).
  «Lägg kant runt husen» (`building-outlines.ts`: union av rörande hus, hål med, befintlig rätt kant står kvar) i Granska och kontextraden, efter Fyll och automatiskt vid import/grundkarta när kartans 521 saknar egen kant och 521.1 finns. Sprintmallen: 521 svart 50 % (var 60 %), 214 svart 35 %, 501.1 0,18 mm, alla normens symboler (105.1/105.2, 321, 501.2/501.3, 508, 509.1/509.2, 512.1–512.3, 513.1/513.2, 522.1, 533, 541–545; 509/512/513 ersatta). Sprintkartor: tomtmark med hus över 400 m² blir inte 520 (`privateYardsOnly`), vägar som linjer får ingen symbol.
  Granska › «Rätta efter sprintnormen» (ägaren: «måste jag köra om filen?»): Gå igenom kartan ger antal per steg: 1 symbolerna, 2 kant runt husen, 3 Förenkla trappor (trappsteg som egna 532-linjer → trappor, `stairObjectsPlan`; också i kontextraden för markerade), 4 520 kring flerbostadshus (`apartmentYardKeys`, Markera på kartan, Ta bort). Steg 2–4 ångringsbara via `commitMany`.
  Verifierat: typkontroll, lint, knip, alla enhetstester, integration `adr-0219-kartprojekt` (nytt fall), `schemadrift`. Inte sett i webbläsare. Kräver migration och serveruppdatering.
- 2026-11-23: K8b V7 Fyll över (ägaren, Liljeholmen och Gröndal: «fylla över ytor som skapats och då ta bort dessa på den delen», vägen mellan kanterna). Brytaren «Fyll över ytor» bredvid Glapp (⇧G, egen tangent i dialogen; ⇧F var upptagen), sparas per kartprojekt, förval på för sprintkartor och av för skog (`use-map-project-modes.ts`).
  I läget räknas Magisk fylls ruta bara av linjer och hårda ytor: markytorna per norm (`isGroundArea` i `map-revision/fill-over.ts`: 208–214, 308–310, 401–416 utom 411, 501, 520; ISOM också 527/529; ISSOM 401–420 och 527–529) är inga gränser; allt annat (vatten 301–302, 307, 202/206, 411/421, hus och skärmtak 521/522/526, okända ytor) är gränser och klipps aldrig. Glapp, bryggor, reserven och de stora fönstren som förut på den grafen.
  När ytan läggs in klipps den bort ur alla synliga markytor den överlappar (polygon-clipping, `fillOverCuts`): helt täckt → borttagen, delad → flera objekt (första delen RESHAPE, resten ADD), restbitar under normens minsta yta för symbolen (`areaMinimum`, ur normkontrollens tabeller) eller 1 m² bort. Allt i samma grupp som ytan (en Ångra, förslag för den som bara föreslår, i historiken som vanligt); rensningen under bebyggt (2026-11-22) slås ihop med den utan dubbletter (`map-project-fill-over.ts`, Workerns `fillCuts`).
  Förhandsvisningen skrafferar rött det som klipps och statusraden säger «Fyller över 3 ytor (403, 520)». Dubblettskyddet gäller i läget bara hårda ytor och en markyta med samma symbol som redan täcker hela rutan. Dra över flera rutor räknar klippningen för hela den samlade ytan; telefonens två tryck och en yta ur de stora fönstren (500 m och uppåt) visas först.
  Klippta ytor blir raka linjer (kurvor plattas till), som AI-kopplingens subtract. Släckta markytor klipps inte.
  Verifierat: typkontroll, lint, knip, enhetstester (map-revision 546, webbens lib och kartprojekt 1151; nya `fill-over.test.ts` i båda). Inte sett i webbläsare och inte provat på Liljeholmen och Gröndal.
- 2026-11-23: K4c Huvudkälla (migration 0143 `map_project_primary_source`, bara en ny tabell). En inläst vektorfil (också DWG via geo-servern) kan kryssas som «Huvudkälla» i importpanelen och utkastraden (förval på när lagren är Stockholms, `isStockholmLayer`). När utkastet läggs in eller lämnas som förslag sparas filens namn, täckningsområdet (30 m-rutor kring filens objekt, vidgade en ruta, sammanslagna och klippta mot kartans område; konvext hölje över 5 000 punkter) och slagen ur symbolerna utkastet fick (`primary-source.ts`). Listan «Huvudkälla: … (hus, vägar, …)» står under Grundkarta › Andra sätt med «Ta bort markeringen».
  `mergeBaseMap` (ny parameter `primary`, i webbens guide/laserpanel och AI-kopplingens `apply_base_map`) tar bort OpenStreetMaps hus, vägar (sprint: belagda vägar, gångytor och parkeringar), järnväg, murar och staket inom området före sprintens belagda ytor och husens tomter, så att de härledda följer; linjer klipps vid kanten; stigar, lasern, marktäcket och NMD orörda. Beskedet: «OpenStreetMap: hus och vägar hoppades över inom liljeholmen.dxf.»
  Redan inlagda objekt: ursprung per objekt finns inte, men utkastens beslut (0132) har nycklarna och lagren. Ett objekt räknas som OpenStreetMaps om ett utkast lade till det, dess symbol i det utkastet bara kom ur OSM-lager (inte t.ex. 501 ur både lasern och OSM) och det fortfarande har version 1 (`/osm-origin`). Efter inläggningen frågar raden under kartan «Ta bort OpenStreetMaps hus och vägar inom området? (N objekt)» med objekten markerade; Ja tar bort dem med `commitMany` (ett ångringsbart steg, förslag för Föreslå). Egenritat, ändrat och allt inlagt före 0132 (2026-11-21), som förslag eller via AI-kopplingen räknas bara («N andra objekt … lämnas kvar») och tas aldrig bort automatiskt.
  Verifierat: typkontroll, lint, knip, alla enhetstester (ny `base-map-primary-source`: OSM-hus innanför bort/utanför kvar, stigar kvar, tomter och sprintens belagda yta följer, täckningen, urvalet), integration `map-project-primary-sources` (ny), `map-project-decisions`, `adr-0219-ai-base-map`, `kartprojekt-radera` och hela sviten. Inte sett i webbläsare, inte e2e, inte provat på ägarens Liljeholmen. Kräver migration och serveruppdatering.
- 2026-11-23: K6b-tillägg, trappor ur Stockholms baskarta (ägaren: «ritade trappor ersattes automatiskt av trappsymbol … annars blir det ett virrvarr av streck»; ingen migration). `stairs.ts`: trapplagrens korta raka linjer som ligger parallellt sida vid sida 0,1–1,5 m isär kedjas till lopp (minst tre linjer), lopp efter en vilplan ≤ 3 m i samma riktning slås ihop; en mittlinje i gångriktningen genom stegens mitt (utjämnad), förlängd ett halvt steg, bredden = stegens medianlängd; aldrig under normens minsta mått i kartans skala (ägaren: «uppfyller miniminormen i sprint i bredd»): 0,4 mm bred och tre grafiska steg = 1,2 mm lång, ur normkontrollens tabeller (`lineMinimum`, 532 tillagd i ISSprOM- och ISOM-tabellerna, så normkontrollen nu också prövar trappornas längd). Sidolinjer, konturer och ensamma steg i ett lager med trappsteg ritas inte (räknas i beskedet och lagerraden «N trappor ur M streck»); lager utan steg (OSM-trappornas mittlinjer) som förut. Varianten väljs efter bredden i namnet («Stairway, 1.6 m»). Trappa går före byggnad i Stockholms regler (`ByggnadsanlaggningTrappagy` blev 521). Mallarna: ISSprOM 532 Trappa 1,6 m och 532.1 2,8 m (bara stegen, 0,1 mm var 0,4 mm), ISOM fick 532; ISSprOM 521 Byggnad är nu grå (svart 60 %) med svart kant 0,14 mm i en kombinerad symbol (var helsvart utan kant). Gäller nya kartor; befintliga kartor har sina symboler.
  Verifierat på ägarens fil: 13 950 linjer i tre trapplager → 1 343 trappor av 8 584 steg (1 376 linjer: 1 078 i 532, 298 i 532.1; 691 trappor breddade till 0,4 mm), 5 366 streck ritas inte (1 084 slutna konturer, resten sidolinjer och ensamma steg/par); normkontrollen 1:4 000 ger 0 fel på trapporna; 0,1 s för trapporna, hela importen 0,4–0,7 s. Typkontroll, lint, knip, vitest (map-revision, map-file, webbens kartprojekt). Ej sett i webbläsare.
- 2026-11-23: K6b-tillägg (ADR-0219), Stockholms baskarta som DXF (ägaren, Liljeholmen och Gröndal: «hus kommer fel och fastighetsgränser blir till stigar»; ingen migration). DXF-läsaren läser HATCH (gränsvägar: polylinje med bulge, kanter linje/cirkelbåge/ellipsbåge/spline; vägar inuti vägar blir hål), ARC och bulge i LWPOLYLINE/POLYLINE (`dxf-curves.ts`). Lagernamn som DWG → DXF kortat till 30 tecken känns igen på stadens grupp i början (`stockholm-layers.ts`); Granslinje/Kvarter/Rättighet/Gatunamn/Adress och träden hoppas över som förval (träden fick 418 av sprintreglerna, fastighetsgränserna 505 av skogsreglernas «STIG» i «faSTIGhet»), Regnskydd → 522, Sjö → 301/301.1.
  Verifierat på ägarens fil (30 MB): 2 801 HATCH → 2 774 byggnadsytor + 27 sjöytor, ytorna lika ezdxf:s på 0,1 ‰; överhoppat 4 213 → 1 346 (bara TEXT); parsningen ~0,7 s som förut. Typkontroll, lint, knip, map-revisions vitest. Ett befintligt utkast måste läsas in igen.
- 2026-11-22: Steg M5 larm, flera superadmin och docker-städning (migration 0142, bara check-villkor). Larmen till alla superadmin finns sedan ADR-0216; nytt: larmen **förrådet** (HEAD-prov mot objektlagringen, ofullständiga `OTID_ARCHIVE_*`, mellanlagret oskrivbart) och **geo-servern** (orsaken sparas i `geo_server_state`, `geoServerProblem`; ersätter geo-serverns egna mejl utom reservtypen), samma larm högst en gång per 6 timmar (var dygn) och "löst". Flera superadmin fungerade redan (ingen unik gräns, mottagarna är alla icke spärrade; test med tre): nytt `superadmin.mjs list` och avsnittet "Lägga till en andra superadmin" i docs/drift.md. Docker-städningen: `deploy/update.sh` (pull, up -d, Caddy vid ändrad Caddyfile, städning sist; `prune` för sig) i stället för en tjänst med Docker-uttaget (= root); förklaring i docs/drift.md. Hälsokontrollen v. 47 (349 av 678): koden räknade varje kontroll med disken över 80 % som misslyckad; rapporten skiljer nu fel från varningar (bara disk/backup), visar orsaker per kod och senaste riktiga fel, och docs/drift.md har kommandon för `monitor.log`. Verifierat: typkontroll, lint, enhetstester, integration `adr-0216-serverrapport` (nytt fall med tre superadmin, förråd och geo) och `adr-0219-geo-server` mot lokal PostgreSQL. Inte provat mot riktig objektlagring eller Hetzner. Kräver migration och serveruppdatering.
- 2026-11-22: Steg M7 klubbarkivet räknas mot klubben (ADR-0229 tillägg M7, migration 0141 `club.map_quota_mb` och målet `CLUB` i superadmins logg). Innehåll som en version i klubbens arkiv pekar på räknas mot klubben, inte mot `uploaded_by`; registret avgör, så befintligt arkiv bytte utan att något flyttades och en medlem som lämnar tar inget med sig. Klubbens gräns 2 048 MB (förval) sätts per klubb av superadmin (ny tabell Klubbar under Lagring och laserrutor, tomt = förvalet). Uppladdning, import (innehåll och omgång), Spara i klubbarkivet ur kartprojekt och inlyftet (också automatiskt) prövas mot klubbens gräns; vid taket sparas inget (`scope: "CLUB"`, `CLUB_STORAGE_FULL`, automatiska `CLUB_FULL` som provas igen varje timme). Kopior med samma sha256 kostar kontot ingenting, ändringar räknas mot kontot; totalgränsen gäller konton och klubbar tillsammans. Klubbsidan: «Klubbens lagring» för ledare och uppåt, kartorna störst först, besked vid 80 % och vid taket. Texter på svenska och engelska.
  Verifierat: typkontroll, lint, knip, enhetstester, hela integrationssviten (765) med `m7-klubbens-kvot` (ny) och `ledarflode-arkivering` (nytt fall CLUB_FULL). Inte e2e och inte sett i webbläsare. Kräver migration och serveruppdatering.
- 2026-11-22: Steg M6 rå laserdata (ADR-0229 tillägg M6, migration 0140 `map_project_raw_laser`). Kontrollerat: LAZ hamnar aldrig i databasen, förrådet eller mellanlagret (servern strömmar bara vidare); geo-arbetaren tar nu också vid start bort jobbkataloger som en krasch lämnat och tömmer rutornas förråd vid start och när den slutar. Ny ruta före körningen «Spara även rå laserdata åt mig» (bara med förrådet i bruk, annars en rad om varför; Lantmäteriets villkor vid rutan): geo-arbetaren strömmar en okomprimerad zip av laserfilerna som körningen använde (klippta, annars hela rutor, med LASMIG.txt) direkt till objektlagringen under `raw-laser/` med en försignerad PUT; servern kontrollerar längden, länken (försignerad GET, 7 dygn) visas i körningen för den som lade den och mejlas en gång. Räknas inte mot någon kvot; städningen tar bort filerna efter 7 dygn (en gång i timmen), docs/drift.md föreslår en livscykelregel för `raw-laser/` som reserv. Geo-arbetarens version 41.
  Verifierat: typkontroll, lint (application och webben bara de ändrade filerna: hela körningen dödades av minnesbrist i miljön), alla enhetstester (nya: zip-filen packas upp av Pythons zipfile, signeringen mot AWS eget exempel, städningen av geo-servern), integration `adr-0229-ra-laserdata` (ny) och hela integrationssviten (764), knip. Inte provat mot riktiga Hetzner Object Storage eller en riktig geo-server. Kräver migration, serveruppdatering och ny geo-avbildning.
- 2026-11-22: Steg M4 återskapbart underlag (ADR-0229 tillägg M4, migration 0139: `map_content.recipe`, `evicted_at`, `stored_in = 'GONE'`). Laserns resultatfiler och hämtade bilder (ortofoto LM, markfuktighet, Skogsstyrelsen, WMS) får recept och räknas mot kontots gräns för återskapbart (förval 10 240 MB), inte mot kartlagringens; äldre laserresultat får recept av löparen. Passeras gränsen tas det minst nyligen använda bort ur förrådet direkt efter sparandet (och var 5:e minut), aldrig projekt öppnade de senaste 3 dygnen, projektets senaste klara körning, ej klara körningar eller tävlingars/klubbarkivets innehåll; räcker skyddet inte: «Du har mycket underlag i X och Y …». Orört i 90 dagar (superadminsidan, 0 = av) tas också bort. Ingenting automatiskt på tävlingsdygnet. I projektet: vad som saknas och «Återskapa» (laserkörningen körs om utan laserkvot och tar över sina underlag, bilderna hämtas om och ersätts i samma underlag). Kontosidan visar gränsen, det skyddade och vad som tas bort härnäst. backup.sh räknar 'GONE' som inte saknat.
  Verifierat: typkontroll, lint, alla enhetstester, hela integrationssviten mot lokal PostgreSQL 16 (ny `adr-0229-aterskapbart`; `adr-0219-geo` ändrad: laserns filer räknas nu som återskapbart). Inte sett i webbläsare, inte e2e. Kräver migration och serveruppdatering (inte på tävlingsdygn).
- 2026-11-22: Besöksstatistik i superadmins veckorapport (migration 0138, `visitor-report.ts`/`visitor-stats.ts`, ADR-0216 tillägg). Unika besökare per dygn och steg utan kakor: HMAC av X-Forwarded-For-adress + User-Agent med dygnets slumpade salt (`visitor_day_salt`); efter dygnet räknas hasharna ihop till `visitor_day_count` och tas bort med saltet (första besöket nytt dygn och underhållet varje timme), antal sparas 400 dagar. Steg: `/` och demotävlingen (`OTID_DEMO_RACE`) utan session (web-public, `after()`), gästdemon startad (`/api/demo/guest`), `/organizer` utan sessionskaka; nya konton ur `user_account` (utan gäster). Robotar, tom UA och förhämtningar räknas inte. Avsnittet BESÖKARE per dag och veckosumma; /integritet sv+en; hasharna och saltet tas inte med i dumparna (`deploy/backup.sh`). Verifierat: lint, typkontroll, knip, enhetstester (application, database, web), integration `besoksstatistik`, `schemadrift`, `adr-0216`, `adr-0172-delete-race`. Kräver migration och serveruppdatering (ingen ny env).
- 2026-11-22: Skapa konto: under e-postfältet tipset att använda samma adress som i Eventor (då blir man klubbmedlem direkt om klubben kopplat O-Tid till Eventor, ADR-0209), och samma råd vid Logga in med Google (ägaren valde text B). Svenska och engelska. Verifierat: typkontroll, lint, i18n-testerna.
- 2026-11-22: K8b V6 Text (migration 0137 `map_project.text_symbols`). Textverktyget B (Rita-gruppen, hjulets lista): klick öppnar ett fält vid punkten i kartans skala och vinkel, Enter lägger in ett ångringsbart ADD (Skift+Enter ny rad, lagras som `\n` som i Mapper), Esc avbryter; utan vald textsymbol tas den senast använda, annars kartans första, annars «Kartan har ingen textsymbol». Rita med en textsymbol gör samma. Dubbelklick på en text i Markera eller kontextraden (Redigera text, Byt textsymbol C, Vrid, Ändra textsymbol, Duplicera, Ta bort) ändrar med ett vanligt TEXT-steg (`lib/map-project-text.ts`, `use-map-project-text.ts`, `map-project-text.tsx`).
  Ändra textsymbol (högerklick i symbolpanelen): typsnitt (kartans + Arial/Helvetica/Times New Roman/Verdana, fritt fält, «visas med ersättningstypsnitt»), storlek i mm, färg och kontur ur kartans färger, fet/kursiv, justering; gäller alla texter med symbolen, visas direkt, sparas som projektinställning (bara ägarna, som färgerna; andra ser dialogen spärrad) och ångras i ordning med objektens steg; «Duplicera som ny textsymbol» ger nästa lediga id och nummer (999.0 → 999.1) och väljer den.
  Tillbakaskrivning (`map-file/revision/text-symbols.ts`): Mapper i tre kontrollerade steg – symboltabellen lappas (font family/size/bold/italic, text color, `<framing mode="1">`, kopior sist, `count`), objekten med den vanliga skrivaren (referenserna flyttade lika långt), justeringen som `h_align` på symbolens textobjekt (i Mapper hör den till objektet). Gäller ny kartversion, banläggningens ögonblicksbild och ändringsfilen (.xmap). OCAD: textsymbolerna spärras (dialogen förklarar, servern vägrar); nya/ändrade textobjekt går som förut. Andra symboltyper: bara färgbyten (0120) skrivs tillbaka, inga andra symboländringar.
  Visning: konturen (Mappers framing) ritas nu också för befintliga texter, justeringen bara när projektet satt den (filens texter som förut, vänster), saknat typsnitt ersätts med sans-serif eller serif (Times-liknande namn fick förut sans-serif). Tangent B är nytt förval (sparade egna B behålls).
  Verifierat: typkontroll, lint, knip, vitest (map-file rundtur skriv→läs med radbrytning, vinkel, justering, kopia och kontur; webbens textlogik, kontextraden, tangenterna; alla webbens), integration `adr-0219-kartprojekt` (nytt fall, OCAD-spärren), `schemadrift`. e2e `kartprojekt-rita` med ett kort textflöde (B, två rader, Redigera text) gick lokalt i Chromium; dialogen Ändra textsymbol och textfältets läge vid zoom är inte sedda i webbläsare. Inte öppnat i riktiga OpenOrienteering Mapper (formatet läst ur koden och provat med vår läsare). Kräver migration och serveruppdatering.
- 2026-11-22: Granskningen runda 2 (Gemini, c807c89; ingen migration). Nya fel: vattnet till ramen med flera vattenytor (unionen, inte snittet), kontots raderingsordning med SET NULL-kanter, `ALL`-justeringen som tas ut av en kontrolljustering, OCAD-budgeten räknar texterna, backup.sh:s fel i `find | while` når anroparen, print-workerns felhanterare dödar inte en ny LISTEN-klient, service workern rensar inte skalet efter vila, publika grinden med negativ cache och tak för sessionskontrollerna, klubbens föräldralösa lagerprofiler kan tas bort av admin, ett mejl vid FALLBACK, rekspårets kasserade spår, fyllets `pendingUnder`. Omstrukturering A (ADR-0229 tillägg): uppladdningen till förrådet och filerna görs utanför transaktionen (`OutsideTransactionWork`, transaktionen görs om), globala låset bara för databasarbete, klubbkartans huvud läses med Range. B delvis: säkerhetskopians ZIP och tryck-PDF:en läses efter läs-transaktionen; streaming kvar. Inte buggar efter ny prövning: fjärilsbanans orsak (regel 6), ocd-write-dubbletter, resultatströmmen, changeEntryClassAsAdmin (routen validerar). Verifierat: lint, typkontroll, alla enhetstester, build:shells, hela integrationssviten. Kräver serveruppdatering.
- 2026-11-22: Extern kodgranskning (Gemini, 57 fynd i fem batcher, commit 6b0e982e) verifierad mot nuvarande kod och åtgärdad (migrationer 0135, 0136). Tidtagningen: `ALL`-justeringen flyttar också clear/check (falsk MP), SI-tid kring midnatt, teamsprint vid manuell tid/DNF, stafettens negativa tid efter, CP210x vid USB-stall, stationens stopp under handskakningen, backoff vid 429/5xx för direktanmälan. Databasen: lånad bricka låses (`FOR UPDATE`) mot samtidig avläsning, kontoradering behåller delade körningar och lagerprofiler (SET NULL), `sweepMapContent` med geo-utdata, självanmälans kvot dras efter valideringen, saknade index (CONCURRENTLY), migratorn tar ett lås, färre frågor i publika resultat. Säkerheten: sessionen prövas före strömmande kroppar, headers på inloggade sidor, publikt lastskydd kontrollerar sessionen, lösenordsbyte/återställning återkallar AI-kopplingar, tryck-PDF från jobb bara för admin, UUID-kontroll av fileId, IP-tak på tokenändpunkter. Drift: backup.sh raderar inte alla `.copy` när listan saknas och tar `flock`, print-workerns lyssnarläcka och LISTEN-fel, OCAD-parserns budget, IOF XML-entiteter, `.ppen`-XML:ens ogiltiga tecken, geo-cachens `.del`, tidsgränser och rensad miljö för Karttapullautin, `web-public` får kartprojektets variabler. Frontend: felsidor (error.tsx/global-error.tsx), rekspårets flush, offline-banläggningen sparar vid pagehide, 401/403 stoppar banläggningssynken, service workerns full lagring, Wake Lock/timeout i bingo och virtuellt lopp, Mastermind och /kartlank.
  Uppskjutet: 2.4 och 2.10 (S3/unlink och stora blobbar inne i transaktioner, egen genomgång). Inte buggar: 1.9b, 4.9 (ocd-write), en del av 5.12. Lösenordsbyte loggar nu ut AI-kopplingar. Verifierat: lint, typkontroll, alla enhetstester, hela integrationssviten, build:shells. Inte e2e (inga webbläsare i miljön). Kräver serveruppdatering (inte på tävlingsdygn): migrationer, ny `deploy/backup.sh`, compose (`print-worker` 1024m, `web-public`).
- 2026-11-22: Vattnet i grundkartan (ägaren: «dubbla linjer kring alla öar», «låt vatten gå till kartans ram som standard»; `water-frame.ts`, i `mergeBaseMap`, gäller också redan körda jobb). Marktäckets vattenyta tas bort när minst 30 % av den del som ligger inom körningen täcks av laserns vatten (en strand i stället för två; gölar blir kvar). Vatten som körningens kant skär av fortsätter rakt ut (och hörnen), klipps till kartans område; strandlinjen dras inte längs förlängningen. Laserstranden jämnas mer (sigma 3,5 → 5 m). Verifierat: typkontroll, lint, enhetstester (`water-frame` ny, map-revision och webbens lib). Inte provat på riktig karta. Kvar: luckan mellan två laserrutor i Kungshatts vatten.
- 2026-11-22: Fyll yta med tomtmark, hårdgjord yta eller byggnad (501/520/521/522) tar bort eller klipper markens detaljer och vegetationen under ytan (samma regel som `maskBuilt` vid inläsningen), i samma ångringsbara grupp (ägaren: «berg hamnar ovanpå kvartersmark»; `map-project-fill-under.ts`). Symbolsökningen hittar vardagsord (surdrag → 309, kvartersmark → 520 m.fl., `map-symbol-words.ts`). Verifierat: typkontroll, lint, enhetstester. Kvar: samma rensning när 520 ritas för hand.
- 2026-11-22: Magisk fyll når stora ytor (ägaren: «går det att ändra så att större ytor fylls», havet runt Kungshatts öar). Ett klick på en yta som inte är sluten inom 150 m prövar fönster på 500 m, 1,5 km och 5 km (exakt och med Glapp, högst 250 000 sträckor); hovring räknar som förut. Kartans ram (990) är en gräns, så havet innanför ramen sluts. Verifierat: typkontroll, lint, enhetstester (`map-project-fill-area`, nytt fall). Kvar: vattnet ur lasern når inte ut till kartans ram (körningens yta är mindre) och har en lucka mellan två laserrutor på Kungshatt.
- 2026-11-22: Förrådet snabbare och tåligare (ADR-0229 tillägg 2026-11-22, ägaren: etapper föll med «Arkivet: hämtningen misslyckades (504)»; ingen migration). `uploadToStore` kontrollerar med HEAD (längden) i stället för att läsa tillbaka hela objektet; innehållet kontrolleras av objektlagringen mot den signerade sha256. Anropen till objektlagringen provas igen vid 429/5xx och nätfel (tre försök). Verifierat: typkontroll, lint, enhetstester (`map-archive-store`, `map-cache`), integration `adr-0229-*`, `adr-0224-arkiv`. Kräver serveruppdatering.
- 2026-11-22: «Fördela om jämnt» (ägaren, efter felet med ojämna gafflingar; ingen migration). Vid varningen «Se över före start: … ojämnt fördelad vid gaffling N» under Banor finns knappen per ojämn klass. Beskedet (`POST …/classes/:id/variant-rebalance-preview`) visar vilka löpare som byter, med namn och kod före och efter; «Byt varianterna» sparar genom «Fördela gafflingar» med `rebalance.expectedSnapshotVersion` (annan version = konflikt, nytt besked). `rebalanceCourseVariants` flyttar en löpare i taget så att varianterna och varje gafflingspunkt blir jämna med få byten; avlästa och löpare med resultat flyttas aldrig, strukna räknas inte; fröet bestäms av klassen och versionen så att beskedet och sparandet ger samma byten. Historiken: `CLASS_COURSE_VARIANTS_REBALANCED_BY_ADMIN` med bytena; utskrivna kartor syns som ändringar i Kartor till starten. Verifierat: typkontroll, lint, domänens och webbens enhetstester, integration `gaffling-fordela-om` (ny), `adr-0169-forking`, `gaffling-kodrattning`, `steg-61`, `adr-0191-forked`, e2e `gaffling-fordela-om` (ny). Kräver serveruppdatering.
- 2026-11-22: Flera geo-servrar samtidigt (ägaren: «högst 10 servrar ifall man kör en kurs»; ingen migration). `manageGeoServer` startar en server för varje jobb som väntar utöver de lediga (startande eller utan jobb), alla i samma varv, upp till `OTID_GEO_MAX_SERVERS` (förval 10). Medan någon arbetar raderas lediga servrar efter `OTID_GEO_EXTRA_IDLE_MINUTES` (10); när alla är lediga behåller den som arbetade senast den vanliga tomgången. Spärren mot en ström av servrar räknar nu misslyckade starter (högst tre i timmen). Med servrar igång ger budget eller Hetzner-fel ingen UNAVAILABLE för användarna. Verifierat: typkontroll, lint, integration `adr-0219-geo-server` (nytt fall för två servrar). Kräver serveruppdatering.
- 2026-11-22: Laserjobbens DXF-filer mindre (ägaren: «dxf-filer blir för stora»). Tivedens etapper gav kurvor.dxf 41–56 MB och stup.dxf 77 MB; etapp 3 föll på kontots kvot för kartfiler. Geo-arbetaren förenklar nu varje DXF-linje (Douglas–Peucker 0,2 m, centimeter) innan den skickas (`scripts/geo-slim.ts`, också etapperna i sammanläggningen); Kungshatt-provet: kurvor 26 % av storleken, samma linjer, lager och höjder. Karttapullautins råa brantstreck (branter.dxf, stup.dxf) skickas bara med kryssrutan «Spara Karttapullautins råa brantstreck» under fler inställningar (`cliffs.rawTicks`, ingen migration) eller när det inte blev några brantlinjer. Geo-arbetarens version 40 (en äldre geo-server tar inga nya jobb och byts ut). Verifierat: typkontroll, lint, enhetstester (`geo-slim` ny, laserval, geo-avbildningen). Kräver serveruppdatering och ny geo-avbildning.
- 2026-11-22: Fel från ägarens SBN-test (ingen migration). (1) Löpare som kom in med Eventor-uppdateringen efter att masstarten satts stod utan starttid: ny löpare i en lottad klass får nu tid som en efteranmäld i arbetsytan (`assignLateStartTime`), klassbyte till en lottad klass ger den klassens tid, och `fillMassStartTimes` ger löpare utan tid i en masstartsklass masstartens tid efter Eventor-uppdatering och IOF-import (lagar orörda). Självanmälan får också tid och variant. (2) Varningen «Superion herr, gaffling 1: A 5, B 1»: med fler varianter än löpare jämnade fördelningen bara ut antalet per variant. Nu väljs bland lika använda varianter den som jämnar ut varje gafflingspunkt (`courseVariantForkKeys`, både lottningen/«Fördela gafflingar» och efteranmälan); strukna räknas inte. Redan fördelade löpare ändras inte. Varningstexten: «Se över före start: Superion herr är ojämnt fördelad vid gaffling 1 (5 på A, 1 på B)». Verifierat: typkontroll, lint, domänens och applikationens enhetstester, hela integrationssviten (739), nytt test i `adr-0170-eventor-sync` och skärpt `steg-61-gafflingar-start`. Kräver serveruppdatering.
- 2026-11-21: Om O-Tid uppdaterad (ägaren): inledningen säger att O-Tid håller ihop kartritning, banläggning, sekretariat och träningar; avläsning över Bluetooth (Reader BT, också på iPhone i Bluefy, under utveckling), kvittoskrivare och träningslekarna bland funktionerna; nytt avsnitt «Under utveckling» (Bluetooth-avläsningen, en egen app där tränare kan följa ungdomar i realtid och gå igenom vägvalen efteråt, kartritningen för sprint och skog). Svenska och engelska. Verifierat: typkontroll, lint, i18n-testerna.
- 2026-11-21: Startsidan, för den som inte är inloggad: under sökningen två rader om vad O-Tid är («Ett nytt system för orientering» – kartritning, banläggning, sekretariat och klubbens träningar, gratis i datorn och i mobilen), sedan «Kom igång som arrangör» och «Se filmen» när filmen är inställd (ägaren valde text A). Svenska och engelska. Verifierat: typkontroll, lint, knip, webbens enhetstester.
- 2026-11-21: Steg M3 flytten av befintligt kartinnehåll till förrådet (ADR-0229 tillägg M3, ADR-0216 tillägg M3; ingen migration). Löparen i web flyttar 'DB'-innehåll var 10:e minut kl. 01–06 svensk tid, högst 2 048 MB per varv, aldrig på tävlingsdygnet: delarna till en fil, uppladdat och kontrollerat, raden låst och prövad igen, 'STORE'; delarna bort efter 24 h när objektet kontrollerats igen. Ordning laser, underlag, grundfiler/övrigt, tävlingskartor sist, störst först. Redan arkiverat kontrolleras i förrådet i stället för att laddas upp; arkivets löpare (L5) startar inte med förrådet i bruk. Tävlingskartor i fastspikningsfönstret läggs i mellanlagret och spikas direkt. Återkopplingen gör en återställd äldre dump läsbar. `node superadmin.mjs map-store status|migrate-now [--mb N]`, «Flytta nu» och läget på superadminsidan.
  Backupen: flyttat innehåll bort ur `backups/map-content` (id i `.store-ids`, restore-map-content räknar dem som flyttade), `map_project_job` utesluts, `BACKUP_KEEP_HOURLY` förval 12. docs/drift.md: Flytten, Efter flytten (VACUUM FULL), docker-städning efter uppdatering.
  Verifierat: typkontroll, lint, enhetstester (ny `map-store-migrate`), integration `adr-0229-flytten` (ny), `adr-0229-*`, `adr-0224-arkiv`, `aterstallning`, `adr-0194-klubbarkiv`; backup.sh prune/restore provat mot lokal PostgreSQL. Timdumparnas tabeller inte uppmätta på servern (`map-store status` visar dem). Kräver serveruppdatering.

- 2026-11-21: Startsidan efter skissen F3 och nyhetsflödet «Nytt i O-Tid» (ADR-0230, migration 0134; ägaren godkände). Startsidan: «Hitta din tävling», sökningen (enda mörka knappen, etiketten «Sök tävling» som sökningen faktiskt kan), veckans målning hel med bildtext och länk till konstnären; Pågår nu, Kommande och Genomförda (åtta, sedan «Visa fler genomförda») brett till vänster, tomma avsnitt dolda, rader med datum (i dag med första start), namnet som länk, lopp · arrangörsklubb · typ och små grå följdlänkar (Live, Resultat, Sträcktider, Startlista); «Ditt O-Tid» för inloggade; högerspalten Nytt i O-Tid, filmerna och demon. Rutorna «Mer än tidtagning» borttagna. Telefonen: sökningen, avsnitten, målningen, Nytt, filmerna. Nyheter: superadmin skriver allmänna på /superadmin (och modererar alla), klubbens ledare/administratörer/ägare klubbens under klubbytans flik Nyheter; allmänna syns för alla, klubbens bara för klubbens inloggade medlemmar; högst tre, spalten döljs efter 60 dagar; bild skalad i webbläsaren (WebP/JPEG, högst 300 kB, 16:9, lazy). Kartutsnitt med bana under Genomförda inte byggda (ADR-0230 beslut 7). Verifierat: typkontroll, lint, enhetstester, integrationstesterna `adr-0230-nyheter`, `schemadrift`, `adr-0172-public-race`, behörighetstabellen mot PostgreSQL, e2e `startsida` (ny: nyheter), `startsidan-kod`, `publikt`, `sprak`, `demolage`. Kräver migration och serveruppdatering.
- 2026-11-21: Steg M2 fastspikning (ADR-0229 tillägg, ingen migration). Kartor (race_map, race_map_source och bibliotekets
  karta via race_map_agreement) till lopp vars tävlingsdag i eventets tidszon är i går/i dag/i morgon spikas fast i
  mellanlagret med markeringar `.pinned/<sha256>` (`map-pin.ts`, `pinWindowDays`). Löparen hämtar det som saknas var 5:e
  minut (kontrollerat, loggar antal och MB); uppladdning/byte i fönstret spikas direkt. Städningen tar aldrig det spikade, som
  räknas utanför taket med egen gräns `pin_max_mb` (3 072 MB, bara varning). Superadmin: antal, MB, saknat (rött på
  tävlingsdagen), gränsen bredvid taket. Verifierat: typkontroll, lint, enhetstester (`map-pin`), integrationstester
  (`adr-0229-fastspikning` ny: läsning med förrådet nere, varv som misslyckas, gränsen, läget av). Kräver serveruppdatering.

- 2026-11-21: K8b V4 magisk fyll del 2. Dra över flera rutor med Fyll (musen; fingret bara med «+ ruta» i telefonens statusrad) samlar rutorna och visar dem som en yta; släpp lägger in en ångringsbar yta. ⇧+klick lägger till en ruta, vanligt klick lägger in, Esc tömmer. Sammanslagningen i ren TS (`faces/merge-faces.ts`: gemensamma kanter bort, delning i grannens noder, ringar spåras, hål kvar); öppna och redan fyllda rutor hoppas över och räknas i beskedet (`use-map-project-fill-cells.ts`).
  Reserven vid klick när steg 1 och 2 inte sluter (`faces/raster-fill.ts`, `raster-snap.ts`): bild med 0,2 m rutor (±75 m), linjerna tjockare med halva Glapp (exakt avståndstransform), flood fill, tillbaka mot linjerna upp till 1,5 × radien utan att korsa linjer, kantspårning, Douglas–Peucker 0,1 m, punkter inom 0,3 m fästs på linjerna (linjernas hörn först, deras punkter emellan tas med), punkter utan linje (slutna glapp) tas bort; hål kvar; når bildens kant = öppen; för smala rutor prövas halva radien; tidsgräns 200 ms. Visas streckad orange–blå med «Ungefärlig yta – klicka igen», andra klicket i den lägger in. Mätt i testet: 150 m fönster med 450 linjer ~100–140 ms (750 × 750).
  En ruta som redan täcks av en yta läggs inte in: samma symbol = «redan fylld», annan = «finns redan som X – tryck C» och ytan markeras (C fungerar i Fyll). Telefonen: första trycket visar, andra i samma ruta lägger in. Verifierat: typkontroll, lint, knip, vitest (map-revision och webbens fyll). Inte sett i webbläsare, inte mätt på Älvsjö–Solberga. Kräver serveruppdatering.

- 2026-11-21: Steg M1 förrådet och mellanlagret (ADR-0229, migration 0133; ägarens beslut). `OTID_STORE_MODE=on` (av som förval) laddar upp nytt kartinnehåll till objektlagringen (samma `OTID_ARCHIVE_*` som arkivet), strömmat via en fil i mellanlagret och kontrollerat (längd och sha256) innan raden skrivs med `stored_in = 'STORE'`; inga delar i databasen. Läsningen avgörs av raden: 'DB' som förut, 'STORE' ur mellanlagret (`OTID_CACHE_DIR`, volymen `./map-cache` i web, web-public och print-worker) eller hämtat ur förrådet; tävlingens säkerhetskopia hämtar också därifrån. Mellanlagrets tak (förval 10 240 MB) sätts på superadminsidan (`installation_setting`), utträngning var 5:e minut och efter en skrivning över taket. Backupen hoppar över förrådets innehåll. Superadmin: kontots gräns för återskapbart (`regenerable_quota_mb`), installationens tak och totalgräns, mellanlagrets fyllnad och hämtningar per dygn. Kontots förval 5120 MB. Verifierat: typkontroll, lint, enhetstester, integrationstester (ny `adr-0229-forradet`). Kvar hos ägaren: slå på enligt docs/drift.md "Förrådet och mellanlagret". Kräver migration och serveruppdatering.
- 2026-11-21: K8b V1 – knappar, hjul och lägen i ritläget (ägarens skiss). Verktygsspalten har bara verktyg i grupperna Markera | Rita (Rita, Rektangel, Cirkel) | Fyll (Magisk fyll) | Forma | Granska, hjulet/bara kartan/tangenterna längst ned. Åtgärderna på det markerade ligger i en kontextrad vid objektets ram (följer zoom och panorering, bara det som går, «Byt till» först, tangent på varje knapp; i telefonen nederst), samma lista i hjulet; statusraden dubblerar dem inte. Raden överst: Senaste 1–8 (siffran byter symbol, inte verktyg) och Ångra/Gör om (i telefonen kvar i verktygsraden). Statusraden: Fäst (T, sparas per projekt, förval på för ISSprOM; funktionen i V3), Vinkel (indikator, V5) och Glapp 2/4/8/15 m ([ ], `use-map-project-modes.ts`). Nya förval F/G/E/⇧E/T/⇧T/⇧␣, håll Q = tillfälligt Markera, Esc två gånger = Markera, normens grupper på Alt+0–6; sparade egna tangenter behålls (gamla sparade förval räknas inte som egna, nytt sparformat med bara skillnaderna), raden om nytt förval i tangentdialogen. Hjulet med fasta platser och snärt med högerknappen (`use-map-project-flick.ts`); verktyget heter nu Markera. Verifierat: typkontroll, lint, enhetstester (nya för spalten, hjulets platser, kontextraden och tangenterna). Inte verifierat: e2e och en riktig webbläsare (ingen databas här); e2e `kartprojekt-rita` uppdaterat efter de nya test-id:na. På Windows visas hjulet först när högerknappen släpps.

- 2026-11-21: K8b V2 magisk fyll. När rutan inte är sluten vid 2 m prövas på samma graf (`faces/bridge-gaps.ts`, `faceStages`) hörn som inte möts (förlängningarnas skärning inom Glapp från båda ändarna, 30–150°), rak förlängning till närmaste linje och kortaste bryggan mellan ändar som pekar mot varandra, upp till Glapp (`FillQuery.gapM`, förval 4 m); bitarna är genvägar och korsar inga linjer, och bryggorna får vara högst 20 % av rutans omkrets (`withinBridgeShare`). Rutor som redan är slutna vid 2 m ändras inte. Förhandsvisningen ritar bitarna orange streckade, beskedet säger t.ex. «1 hörn slutet (3 m + 2 m)», Alt+klick fyller bara exakt (`tap(point, exact)`). Steg 2 räknas en gång per fönster och glapp när en ruta är öppen, med tidsgräns 150 ms vid hovring (1 s vid klick). Mätt i testet (225 kvarter med öppna hörn, ~5 000 sträckor): första frågan ~180 ms (steg 1 + 2), sedan ~0,1 ms per hovring. `useMapProjectFill` tar `gapM` (statusradens Glapp, V1). Verifierat: typkontroll, lint, knip, enhetstesterna för map-revision och webben. Inte sett i webbläsare och inte mätt på Älvsjö–Solberga. Kräver serveruppdatering.
- 2026-11-21: K8b V3 Fäst. Ren funktion `lib/map-project-snap.ts`: Workern bygger ett rutnätsindex (sträckor och brytpunkter, typade fält som skickas utan kopia) när objekten ändrats och Fäst är på; frågan går på sidan i pekarens händelse och läser bara rutorna kring pekaren. Ordning: punkt (ändpunkt, brytpunkt, kurvans ankarpunkt, punktobjekt) före skärning före närmaste punkt på linje/ytkant; svaret har typ, punkt och objekt/del/sträcka (för V5). Synliga objekt också låsta, inte släckta eller filens dolda symboler, inte texter, kandidater, underlag eller skisser. Räckvidd 10 px mus, 22 px finger/penna (`snapReachMm`). Inkopplat (`use-map-project-snap.ts`): Rita (klick, dragstart och förhandsvisningens linje; utkastets tidigare punkter fäster, så att ytan kan slutas), Rektangel (alla tre klick), Cirkelns mitt, Lägg till punkt (punkten läggs i fästpunkten på linjen, inte på linjens egen punkt), dragen punkt i Markera (objektet självt utom den dragna punkten fäster) och helt objekt (objektets punkt närmast greppet fästs). Håll Alt = tillfälligt av (Fylls Alt+klick orört). Ihåliga markörer 1,5 px med vit kontur (fyrkant punkt, kryss skärning, ring kant) och «Fäster mot punkt/i skärning/på kant» bredvid Fäst. Utbrutet ur editorn: `map-project-object-bar.tsx`, `use-map-project-walk.ts` (797 rader). Mätt i testet: ~50 000 sträckor, index ~70 ms (i Workern), ~6,5 µs per fråga. Verifierat: typkontroll, lint, enhetstester; knip klagar på `MapProjectDecisionRequest` (från a87c3da, inte V3). e2e oförändrat (fixturen är ISOM, Fäst av). Inte sett i webbläsare. Flera markerade objekt (rutan) fästs inte.
- 2026-11-21: K8b V5 följ kant, vinkellås och Visa ofyllda rutor. Ren geometri i `lib/map-project-draw-assist.ts`, kopplad i `use-map-project-draw-assist.ts`.
  Följ kant: håll Skift i Rita när senaste punkten är fäst på linje/ytkant (V3:s träff) – förhandsvisningen följer samma linje eller ring (sluten: kortare vägen) till pekarens närmaste punkt och klicket lägger in alla punkter; kurvor tätt utplattade som i fästindexet (inte som kurvor). Fästindexet sluter nu ytringar som inte upprepar första punkten. Skift utan pekarrörelse läses också; ensamt Skift är inget kommando.
  Vinkellås: håll ⌘/Ctrl i Rita (och Rektangelns andra hörn): 45°-steg mot förra sträckan, 90°-steg mot kanten startpunkten är fäst på, annars 45°-steg mot norr; med Fäst skärningen mellan låst stråle och närmaste linje (`snapOnRay`). Vinkel i statusraden lyser när låset används (inte längre bara när tangenten hålls). Hovringen får nu `command` (`course-setting-map.tsx`). Markeras ⌘/Ctrl+klick orört.
  Visa ofyllda rutor: ⇧§ (nytt förval, `unfilled`; ° och ½ läses som §) eller knappen under Granska. Workern (`lib/map-project-unfilled.ts`, egen fråga `unfilled`) kör `fillFaces` för synligt utsnitt (högst 600 m, annars «Zooma in»; högst 60 000 sträckor), 500 ms efter att karta/vy ändrats; rutor under 1 m², utanför projektets kartområde eller ute i marken runt kartans yttersta objekt räknas inte. Röd skraffering, räknaren «N ofyllda rutor» i statusraden går till nästa (läsordning). Mätt i testet: 900 kvarter på 600 m ~190 ms.
  Utbrutet: `use-map-project-recent.ts` (editorn 797 rader); `isBoundary` exporteras ur fill-area. Verifierat: typkontroll, lint, vitest (map-project, course-setting; nya tester för följ kant, vinkellås, ofyllda rutor, tangenten). knip: bara den kända `MapProjectDecisionRequest`. Inte sett i webbläsare, inte provat på Mac/Windows-tangentbord, och mätningen på Älvsjö–Solberga i Mapper och O-Tid är inte gjord.
- 2026-11-21: Kartritarens beslut om grundkartans förslag sparas (ägaren: idé 1 «lär av kartritarens egna beslut», migration 0132, bara en ny tabell `map_project_decision`). När ett utkast läggs in skickas källan, inställningarna, hur det lades in (lägg till, utvidga, byt ut), lagren som erbjöds (antal, vald symbol, med eller inte) och nycklarna på det som lades till till `/api/organizer/map-projects/{id}/decisions` (föreslå eller mer, idempotent, högst 2 000 per projekt); ägarna läser listan. Ingen geometri sparas: objektens öden står i ändringshistoriken och utkastet går att räkna fram ur laserjobbet. Facit-sviten (`scripts/learn/suite/`) mätte idé 2 (tränad modell) och 4 (ytor först): ingen slår dagens regler med generalisering i medel över fem kartor, så inget av dem är förval. Verifierat: typkontroll, lint, integrationstestet `map-project-decisions` (nytt). Kräver migration och serveruppdatering.
- 2026-11-21: Steg G1, gafflingarna i banläggningens editor (översynen A1–A9, ingen migration). «Klar» väljer kontrollen där grenarna möts (slinga: gaffelkontrollen) och säger «Fortsätter efter 33» (`finishBranch`). Efter Ta bort blir kontrollen före vald, och utan markering i en gren läggs nya kontroller efter grenens sista. Kontroller som redan finns på banan snäpper (svagare spöke, «Lägg in 43 igen (finns redan i gren C)»); start och mål som förut. REMOVE_SPLIT behåller alltid gren A. Delete eller Ta bort från banan på en gaffelkontroll frågar «Ta bort gren X / Ta bort gafflingen (gren A blir kvar) / Avbryt». En sträcka i flera grenar utan vald gren eller variant ger besked i stället för att tyst välja första; sträckans primitiv bär inte banans kontroll (de är sammanslagna per fysisk sträcka). MOVE_SPLIT END FORWARD flyttar först den omslutande gafflingens ihopgång. Nya varningar EMPTY_BRANCH och SAME_VARIANTS. MCP `course_overview`: unika sträckor ur banans länkar och varianterna. Verifierat: lint, typkontroll, enhetstester (nya `forks-g1`, `course-setting-forks-editor`, `mcp-course-overview`); integrationstester inte körda (TEST_DATABASE_URL saknas). Kräver serveruppdatering.
- 2026-11-21: G2 nycklarna (ADR-0175 tillägg 2026-11-21 b, ingen migration). Banan är utkast eller låst (`Course.forkLetterLock`, `forkLetterUnlockedAt` i dokumentets jsonb och `<otid:letters>`): i utkast får grenarna bokstäver i banans ordning när en gaffling ändras (inga luckor, inga använda; bortvalen följer med), låst = tillägg (c). Servern låser vid tryckjobb med variant, kartbuntslistan, Fördela gafflingar/Byt variant, publicerad startlista, efter Överför och när editorn läser dokumentet; för hand med «Lås nycklarna»/«Häv låset». «Ordna nycklarna» (`RENUMBER_FORK_LETTERS`) med förhandsvisning gammal → ny kod och, i låst bana, det som berörs (`GET …/course-setting/fork-letters`: tryckta kartor, startlista, löpare med namn, bortval). Överför sparar grenarnas bokstäver (`transferredLetters`) och översätter nästa gång tävlingens koder per gren (AE → AD med samma kontroller, inte i beskedet; en borttagen gren ger ny variant). Panelen «Nycklarna» i Varianter, hjälpartikeln «gaffling», i18n sv/en.
  Verifierat: lint, typkontroll, enhetstester (nya `fork-lock.test.ts`; `fork-letters.test.ts` låser banan för tillägg c), integration `nycklar-oversattning` (ny) och de berörda och hela integrationssviten (versionsnumren efter en överföring ändrade i `overfor-borttagen-gren`, `steg-62`, `adr-0198`, `rogaining-poang-overforing`), e2e `banlaggning-nycklar` (ny). Kvar: tävlingens egen baneditor har inte utkast/lås (C4); varianter som ges vid anmälan låser först när editorn öppnas eller vid Överför. Kräver serveruppdatering.

- 2026-11-19: Mastermind med kontroller sparas på servern (ADR-0228, migration 0131; ägaren godkände). Datorn spelar och sparar i webbläsaren som förut och skickar hela läget till `/api/admin/races/{id}/administrator/mastermind` (arrangören och funktionären, bara träningar) tills servern kvitterat; servern slår ihop per spel (gissningarna som union, svaren omräknade ur mönstret) så att flera datorer ser varandras spel. Spelreglerna flyttade till `@o-tid/domain/mastermind` (samma i webbläsaren och på servern). Publik ställning på tävlingssidan bara träningsdagen: lagets namn eller brickans tre sista siffror, status, gissningar och tid, inga mönster. «Spela på egen dator» (ägaren, av som förval, administratören slår på): tävlingssidan får reglerna och knappen «Spela på den här datorn»; en dator utan inloggning spelar med träningens inställningar i samma ställning och ändrar bara sina egna spel (nyckelns hash, spärrar som bingons). Inloggad kan arrangören avbryta ett pågående spel (Avbryt i resultaten och på spelplanen), också från andra datorer. Gallringen tar bort spelen; de följer inte med i säkerhetskopian. Verifierat: typkontroll, lint, knip, alla enhetstester, alla integrationstester (`adr-0228-mastermind` ny; lokalt utom `steg-59-kartfil`, som saknade pg_dump), e2e `mastermind` (utökad: servern, den publika ställningen och spela på egen dator). Kräver migration och serveruppdatering.
- 2026-11-19: Underlagen i kartritningen är släckta när en karta öppnas (ägaren: tända underlag lade sig över kartan, kostade bandbredd och fick mobilen att hänga sig). Tidigare var bara reglagens mätbilder släckta. Egna val per projekt sparas som förut, ett underlag man själv just lagt till tänds, och släckta bilder hämtas först när de tänds eller när fliken Grundkarta syns (reglagen läser dem). `lib/map-project-layer-visibility.ts` med enhetstester. Verifierat: typkontroll, lint, knip, webbens enhetstester. Kräver serveruppdatering.
- 2026-11-18: Granskning av PR #2 (Mastermind med kontroller) och kopplingen till träningen (ingen migration). I en träning finns «Mastermind med kontroller» under Mer i tävlingsraden (också för funktionären) och i sidopanelen bredvid Övning i mobilen; `/admin/{id}/mastermind` leder till skalet med träningens id (som avläsningen). Skalet visar träningens namn, vägen tillbaka och i telefonbredd den smala raden med Byt funktion (`RaceSwitch`, delad med avläsningen); spelen och resultaten sparas i webbläsaren per träning. Överst en hopfällbar förklaring av leken (Joel; öppen tills något spel finns). Stationens anslutning sväljer inte längre fel (bara avbrutet val). Inte gjort (kräver schemaändring): Mastermind som läge bland Bingo/Sänka skepp (kontrollen `bingo_race_mode_check`) och resultaten på servern per träning. Verifierat: lint, knip, typkontroll, enhetstester, e2e `mastermind` (ny), `tavlingsrad`, `avlasaren`.

- 2026-11-18: Granskning av PR #1 (Reader BT, kvittoskrivare): avkortad bit och mer än en bricka i råramarna ger fel (tidigare tyst sista meddelandet), felmeddelandet för bit i fel ordning rättat, tester för godtyckliga delningar, dubbletter, avkortning och fel längd (protokollet har ingen kontrollsumma). En trasig bit visas som misslyckad avläsning (inte bara i loggen); ett annat fel än avbrutet val vid "Anslut Reader BT" visas i stället för att sväljas. Stödmatrisen i `docs/sportident.md` (Reader BT `decoded` för SI9/SI11, resten `untested`), ADR-0168 tillägg. Verifierat: lint, knip, typkontroll, enhetstester, e2e `avlasaren`, `sakerhetshuvuden`.

- 2026-11-18: CI röd sedan e0e7f1c rättad. Next.js 16.4.5 (och 16.4.6) tar bort `content-encoding` ur en route handlers svar, så de publika listorna (resultat, Live, radio, stafett, startlista), som skickades förpackade med gzip ur cachen, gick ut som gzip-bytes utan rubrik och kunde inte läsas (resultatlistan, Live och speakern tomma, e2e `listor`, `live`, `banhemlighet` m.fl.). `cachedJsonResponse` skickar nu JSON med ETag; packningen görs per anrop av Next/Caddy (lite mer CPU per anrop än mätningen i `docs/lasttest.md`). Dessutom knip (oanvänd typ `RaceNavigationResponse`) och `demolage` på 390 px (tävlingsraden döljer sidopanelens räknare; testet läser Anmälda). Servern (1d549c9) påverkades inte. Verifierat: lint, knip, typkontroll, enhetstester, e2e `demolage`, `listor`, `live`, `banhemlighet`, `funktionarer`, `aterstallning` mot utvecklingsservern. Kräver serveruppdatering.

- 2026-11-18: Kvittoskrivare över Bluetooth (grenen `reader-bt`, ingen migration, ingen ny ADR). `apps/web/src/readout/escpos.ts` skriver samma `Receipt` som webbläsarens utskrift som ESC/POS: 32 tecken per rad på 58 mm (48 på 80 mm), Windows-1252 (`FS .` slår av kinesiskt läge, `ESC t 16`) så att åäö, øæ, ü och é skrivs rätt, och QR-koden ritar skrivaren själv (`GS ( k`); ✓/✗ finns inte i teckentabellen och skrivs inte (statustexten räcker). `bluetooth-printer.ts` ansluter över Web Bluetooth (tjänsten 18f0, skrivegenskapen 2af1, som många 58 mm-skrivare har) och skickar 100 byte i taget; bruten förbindelse återställs före nästa utskrift. Avläsningen har valet «Skrivare» (webbläsarens utskrift eller kvittoskrivare via Bluetooth) och knappen «Anslut kvittoskrivare»; skriv ut och automatisk utskrift går dit, och en SI Printer ger 58 mm. Skrivaren ansluts varje gång sidan öppnas. Verifierat: enhetstesterna (utom PostgreSQL), typkontroll, lint och knip; provutskrift och ett kvitto från `escpos.ts` på SPORTidents SI Printer 2 (HS6602M), och avläsning med Reader BT och automatisk utskrift från en demosida i Bluefy på iPhone. Inte provat: den riktiga avläsningssidan med ett lopp.

- 2026-11-17: SPORTident Reader BT (Bluetooth Low Energy) som avläsningsstation (grenen `reader-bt`, ingen migration, ingen ny ADR). Protokollet är uttytt ur en Bluetooth-logg från SPORTident Config (iOS) och provat mot ägarens Reader BT 1000298 med SI9 och SI11; vi skickar bara det appen skickar (starta avläsningsläget `0f 01 01 00 01`, kvittens `10 11 01 00 01`). `packages/sportident/src/reader-bt.ts` avkodar brickans meddelande (bitar `01 a1` sätts ihop, tider som millisekunder sedan söndag 00:00) till samma `SiCardData`; okänd flagga, posttyp eller två mål ger fel hellre än gissning, posttyp 6 (samma som målet på SI11) används inte, SI5/SI6 stöds inte än. `decodeRecordedFrames` känner igen de sparade notifieringarna, så omsändning, administratörens omläsning och otolkade avläsningar fungerar oförändrade. Avläsningen har knappen «Anslut Reader BT (Bluetooth)» där webbläsaren har Web Bluetooth (Chrome/Edge/Opera på dator och Android, Bluefy på iPhone/iPad; inte Firefox eller Safari); ingen automatisk anslutning, och tiderna räknas mot datorns klocka. `bluetooth=(self)` i avläsningsskalets Permissions-Policy. Verifierat: typkontroll, lint, knip, enhetstesterna (utom de som kräver PostgreSQL) och `next build`; styrningen provad i Opera (Mac) och Bluefy (iPhone) mot den riktiga stationen. Inte provat: den riktiga avläsningssidan med ett lopp (ingen databas på datorn).

- 2026-11-18: Tävlingsraden i telefonbredd (ADR-0227 tillägg; ägaren godkände). Inne i ett arrangemang byts flikraden under 640 px mot arrangemangets rad: Förbereda (Banor, Klasser, Anmälda, Start, Mer) eller Tävlingsdag (Avläsning, Sekretariat, Resultat, Speaker, Mer), automatiskt efter tävlingsdygnet och med en växel som håller per arrangemang (`sessionStorage`). Avläsningen och speakern har en smal rad med «Byt funktion». Raden följer rollen (funktionären ser bara sitt); remsan och Meny döljs i telefonbredd. `lib/race-tabs.ts` med enhetstester, e2e `tavlingsrad`. Kvar: provas på riktig telefon. Kräver serveruppdatering.

- 2026-11-18: Next.js 16.4.4 → 16.4.5 (novembers säkerhetsrelease: GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8 m.fl., cachen i `use cache`/Cache Components som O-Tid inte använder) och vitest 3.2.4 → 3.2.6 (GHSA-5xrq-8626-4rwp, bara utveckling). Verifierat: typkontroll, lint, enhetstester, bygget, e2e `navet`; Nexts egen kontroll säger «No security update is needed for Next.js 16.4.5». Kvar i `pnpm audit` (bara utvecklingsverktyg utom fast-xml-parser, låg): tinypool, vite, brace-expansion, picomatch, zod (knip). Kräver serveruppdatering.

- 2026-11-18: Förslag B – flikrad och tätare Mitt O-Tid i telefonbredd (ADR-0227 tillägg; ägaren godkände skissen). Flikraden Hem, Kartor, Banor, Träningar, Klubb nertill för inloggade under 640 px (`components/app-tabs/`, `lib/app-tabs.ts`) i layouterna för `/organizer`, `/admin`, `/konto` och `/superadmin`, inte på publika sidor, i kartredigeraren, banläggningen, speakern, stationerna eller avläsningen; Banor öppnar Lägg banor och Träningar listan i navet (inga listsidor finns). Mitt O-Tid i telefonbredd: låg överrad, valen 2 × 2 med ikon och kort rad, klubbar/grupper/kartprojekt som rader med pil, «Ny här?» längst ned, Superadmin i kontomenyn. Datorvyn oförändrad (Mitt O-Tid i 1280 px pixellik före/efter). Verifierat: typkontroll, lint, webbens enhetstester, e2e `navet` (nytt test för flikraden), `oversyn-tryckytor`, `konto-meny`. Kvar: provas i TestFlight och på Android (skärmens nedre kant). Kräver serveruppdatering, ingen ny appversion.

- 2026-11-17: Översynen av användbarheten, del 7 – första kartan och Lantmäteriet (grenen `oversyn-forsta-kartan`, ADR-0219 tillägg; ägaren: tydligt vilka steg som krävs första gången och sedan för att redigera, och en beskrivning av vad som behövs hos Lantmäteriet som kommer upp när kopplingen saknas). Ny flik «Grundkarta» i kartredigeraren med de tre stegen (steg 1 valfritt, 2 och 3 behövs), förvald för en tom karta; Lager har bara lager och Underlag. «Laserkörningar (avancerat)» är en utfällning sist i guiden, «Till Exportera» står sist i Granska, «Till Delområden» i guiden när området är för stort, «Kartans inställningar» i en utfällning, en «Öppna kartan» på projektsidan. Efter inlagd grundkarta säger guiden «Nästa steg: Rita färdigt» med knapp till Symboler. Lantmäteriet: hjälpartikeln «Så kopplar du Lantmäteriet» (konto på Geotorget, produkterna och vad de används till, var uppgifterna läggs in, vad som går utan), produkttabell på Mitt konto, och ett lugnt besked (`LantmaterietNotice`, `lib/lantmateriet-status.ts`) i guiden, laserkörningarna, ortofotot och Nästa steg när kontot inte är kopplat, behöver sparas igen eller Lantmäteriet säger nej. Fel uppgifter och obeställd produkt går inte att skilja (401/403 i båda fallen). Nya hjälpartikeln «Redigera en karta som redan finns». Inte gjort: Bearbeta in i stegen (K4). Verifierat: grenens CI grön på `afe7a7d`. Ägaren bör kontrollera produktnamnen mot Geotorget.

- 2026-11-17: Översynen av användbarheten, del 6 – tryckytor och förklaringar på pekskärm (grenen `oversyn-tryckytor`). Ny token `--tap` (0 px med mus, 44 px vid `pointer: coarse`) och en global regel som ger knappar, val, fält, flikar, menyrader och ikonknappar minst 44 px på pekskärm; datorvyn är oförändrad (jämförd i 1280 px). Nya `Explain` (tryck på texten eller ett litet «i» fäller ut förklaringen) och `Hint` (dämpad rad) i `components/ui`: 15 förklaringar som bara fanns i `title=` syns nu på pekskärm (listornas 1:a/2:a/3:a, «Sen start», «självreg.», fri start, saknad sträcktid, klubbarkivets skäl, «Importera anmälda», festens brickminne, terminsplaneringen, bingons «Slumpa om»). Mätt i 390 px: startsidan, Om, inloggningen, tävlingssidan, listorna, gruppsidan, Mitt O-Tid, kontot, gruppen, klubbytan, banläggningen och arbetsytan – inga tryckytor under 44 px (`tests/e2e/oversyn-tryckytor.spec.ts`). Kvar: 21 `title=`-förklaringar i banläggningen på datorn och 12 i kartprojektet (se åtgärdslistan); kartprojektet är inte mätt. Verifierat: grenens CI grön på `4d414fa`.

- 2026-11-17: Översynen av användbarheten, del 5 – kartprojektets arbetssteg (grenen `oversyn-kartsteg`, ADR-0219 tillägg; ägaren: «många oklara namn och undermenyer av samma storlek», ritverktygen senare). Lager-fliken har tre numrerade huvudsteg med en rad om vad steget ger och valen indragna under: 1 Hämta underlag, 2 Ta fram grundkartan (guiden först, «Andra sätt» under), 3 Gå igenom utkastet (reglagen). «Kandidater» heter «utkast» överallt, «etapp» heter «delområde» där man väljer område, «Laserdata och Karttapullautin» heter «Laserkörningar (avancerat)», «Generalisering» «Generalisera kartan». Granska står i arbetsordning (Förslag, Normkontroll, Notiser, Rekning, Delområden; Arbetssätt och AI-kopplingen i en utfällning sist). Projektsidan: Nästa steg har fått «Kontrollera och exportera», sektionerna heter Kartan, Exportera (ny kartversion, bara ändringarna, versioner) och Namn och status. Ny hjälpartikel «Från laserdata till färdig karta». Inga paneler sammanslagna eller flyttade: sju förslag på större omflyttningar väntar på ägaren (`claude/oversyn-atgardslista-2026-11-17.md`). Verifierat: grenens CI grön på `626252d`; efter sammanslagningen typkontroll och lint.

- 2026-11-17: Översynen av användbarheten, del 4 – kartprojekt och banläggning (grenen `oversyn-kartor-banor`, ADR-0217 tillägg). Kartprojekt: tillbakalänken «‹» finns kvar i kartredigeraren i telefonbredd (44 px, «Till kartprojektet»), projektsidan har «Nästa steg» (Hämta underlag och grundkarta, Rita och redigera kartan, Lägg banor på kartan – det sista hänvisar till Lägg banor i Mitt O-Tid, ingen direktkoppling finns), Mina kartprojekt har «Öppna» per projekt och «Nytt kartprojekt» överst. Banläggningen: panelfliken «Utskrift» heter «Utsnitt» och «Träning» heter «Träningsformer» (också i bingo-ledarens besked), avstängda verktyg i Alla kontroller säger «välj en bana först» när man trycker, banväljaren klipps inte i 1280 px och överraden ryms i 390 px; layoutens «Lägen» heter «Sparade kopior av layouten» («Spara en kopia») och pilen är «← Tävlingen». Verifierat: grenens CI grön på `f5a8655`; efter sammanslagningen typkontroll, lint och enhetstesterna för bingo och texterna.

- 2026-11-17: Översynen av användbarheten, del 3 – navet och koden (grenarna `oversyn-navet` och `oversyn-kod`; ADR-0209 och ADR-0172 tillägg). Navet heter «Mitt O-Tid» (också i länkarna på startsidan och tävlingssidan) och har fyra val överst: Ta fram en karta, Lägg banor, Skapa träning eller tävling, Min klubb. «Lägg banor» öppnar en panel: fortsätt i ett kommande lopp eller starta en ny Träning «Banläggning <datum>» och gå direkt till banläggningen; klubben gissas aldrig (val krävs när kontot har klubbar). Klubbfrågan är en rad efter första besöket, knapparna i listan står i ordningen Öppna arbetsytan, Banläggning, Kopiera, skapa-knappen följer typen («Skapa träning»), säkerhetskopian ligger under «Mer», och den som saknar tävlingar får en Kom igång-lista med länk till hjälpartikeln. Koden: «Kod för appen: abc234» som liten dämpad rad hos arrangören (Publicera, festens panel, gruppens ledarvy) och på QR-arken – inte på de publika sidorna (ägaren: ska inte förvirra den som inte använder kod); «Har du en kod?» på startsidan visas bara i appen (och vid `?kodfel=`), i normal storlek. Verifierat: grenarnas CI gröna på `6a6b976` och `2fdd4e8`; efter sammanslagningen typkontroll. Main är röd av annat (byggfel i `map-revision/src/base-map/land-cover.ts`, `kartprojekt-geo.spec.ts` om hyggen).

- 2026-11-17: Översynen av användbarheten, del 2 – arbetsytan (grenen `oversyn-arbetsytan`, ADR-0170 beslut 2 tillägg). «Personer» är en egen del (`?del=personer`; Inställningar hänvisar dit), «Övning i mobilen» en egen rad under Banläggning (leder till ledarens sida eller till banläggningens flik Träning, `?flik=traning`), tomläget i Banor har tre jämbördiga val («Lägg banor på kartan», «Ny bana», «Läs in banfil»). Ledarsidorna för Bingo, Sänka skepp och virtuella kontroller säger var övningen slås på i stället för ett rött fel, och deltagarsidan säger «Bingon är inte igång för den här träningen.». I telefonen visar stegraden och klubbytans flikar att de fortsätter i sidled (`components/ui/scroll-row.tsx`), och Meny har alla steg med läge. Texten vid den dekorativa starttriangeln är borta; «Till adminläget» och klubbytans kom igång-knappar håller sig inom 390 px. Verifierat: grenens CI grön på `c4f84c9`; efter sammanslagningen typkontroll, lint och webbens enhetstester. Samtidigt rättat: klubbtillhörighetens e2e-test (rött på main sedan `01ff716`) letade efter «Välj …Älvsjö», men knappen visar kortnamnet OKÄÖ efter kopplingen till Eventor.

- 2026-11-17: `training_raster` kan ge ett utsnitt (min_e, min_n, max_e, max_n i SWEREF 99 TM) av PNG-rastren, högst 2 000 bildpunkter per sida, så att hojd går att läsa för stora kartor (hela Järvsö östra var för stort för ett svar). Prov på släpstigar ur reliefen (Järvsö östra, `claude/slapstigar-prov-2026-11-17.md`); reliefen har synliga skarvar vid etapperna (rad 2 320 och 4 641), ska utredas.

- 2026-11-17: AI-kopplingens `render_view` ritar projektets underlag (ortofoto, «– IR», laserns skuggning) under kartan: `underlays` pekar ut dem med en del av namnet (högst fyra, det sista överst), `map_opacity` är kartans täckning (förval 0,5). Webben slår upp underlagen och kartjobbet läser bilderna med innehållsnyckeln (`loadImage` i utskriftsarbetaren, @napi-rs/canvas). Verifierat: enhetstest med riktig canvas (läge och färg), typkontroll, lint. Kräver serveruppdatering (webben och utskriftsarbetaren).

- 2026-11-17: Släpstigar och spår ur lasern (geo-arbetaren v39, `scripts/geo-tracks.ts`, `spar.dxf` → 507) med glapp som gissas igen (mätt mot kartritarnas stigar och vägar: Lida P 0,48 / R 0,24, Högdalen P 0,47 / R 0,26), och OpenStreetMaps stigar flyttas till fåran de följer i grundkartan (`base-map/path-snap.ts`, ägaren: «stigarna från OpenStreetMap ligger fel … Ofta»); fåror längs vägar och stigar tas bort. Etapperna i en delad körning räknas nu med 50 m marginal (`reach`) och äger bara sin remsa: reliefen i Järvsö östra hade skarvar. ADR-0219 tillägg. Verifierat: map-revision (alla), applikationens enhetstester, integrationstesterna för geo och `apply_base_map`, typkontroll; detekteringen körd på Järvsö östras relief (knappt 3 min). Kvar: serveruppdatering (webb + geo-arbetaren), mätning mot kartritarnas stigar.

- 2026-11-17: Ortofoton med nära infrarött (Lantmäteriets `rgbi`, fyra band; ägaren): det fjärde bandet läses och blir ett eget underlag i falskfärg (IR, rött, grönt; namnet slutar på «– IR»), både för hämtade och egna GeoTIFF. «Tolka flygbild» använder IR-bilden när den finns: NDVI skiljer häll från torrt gräs. Gränserna är inte prövade mot riktiga bilder. Verifierat: enhetstester (band, falskfärg, tolkningen), typkontroll, lint.

- 2026-11-17: NMD (Naturvårdsverkets marktäckedata, 10 m) som källa i grundkartan: servern läser visningstjänstens bild tillbaka till klasser med färgkartan (`map-project-land-cover.ts`, `…/sources/marktacke-nmd`), öppen våtmark blir `sankmark_oppen_nmd` (308) i webben och `apply_base_map`; mätt F 0,67 på Gömmarens öppna kärr (lasern 0,06), 0,27 på Lida. Hyggen som laserskanningen är nyare än tas inte med, och hyggenas hackiga kant generaliseras (`cutRing`). `decodeRgbaPng` läser PNG med palett. Verifierat: map-revision (alla), applikationens enhetstester, webbens lib-tester, typkontroll, lint; integrationstestet för `apply_base_map` har en falsk NMD men är inte kört här. Kvar: provas mot riktiga tjänsten från servern.

- 2026-11-17: Översynen av användbarheten, del 1 – startsidan (grenen `oversyn-startsidan`, ADR-0172 tillägg). «Har du en kod?» överst: formuläret går till den nya publika vägen `/kod`, som slår upp koden och skickar till `/t/`, `/fest/` eller `/g/`; okänd eller opublicerad kod ger «Koden hittades inte», gissningar delar gruppsidans spärr (30 missar i timmen per adress). Raden «Kom igång som arrangör» för utloggade, rutorna är länkar, «Så är O-Tid byggt» borttaget (finns på `/om`, dit GitHub-länken flyttats), målningen efter «Pågår nu» på smal skärm, och i appen lyfts kodfältet fram (`data-otid-app`). Verifierat: grenens CI (verify och båda e2e-delarna) grön på `2b0ca09`; efter sammanslagningen typkontroll och enhetstesterna för koden. Drift: `/kod` står i Caddyfilen – `dc restart caddy` efter serveruppdateringen. Kvar från översynen: projektdokumentet `claude/oversyn-atgardslista-2026-11-17.md`.

- 2026-11-17: Grönt, öppet och halvöppet ur lasern generaliseras som en indelning (`packages/map-revision/src/base-map/vegetation-shapes.ts`, ägaren: «för detaljerade eller blobbiga», «små smala mellanzoner»): kapslade nivåer med gemensam mjuk majoritet, smala delar och mellanband (406 runt 408, halvöppet runt öppet) till grannen, små ytor till grannen, kurvaturflöde, kanter som Douglas–Peucker + Chaikin; öppet ligger en cell under grönt (ingen vit strimma). Samma kod i reglagen (läge 1–10, förval 4, «Generalisering») och i geo-arbetaren (v38, filen kopieras in i avbildningen). Mätt mot Gömmaren och Lida: kant 160–200 m/ha (kartritaren 200–270, förut ~400), grönt 8–10 % (kartritaren 6,5–7 %, förut ~20 %), oförändrad träff. Verifierat: map-revision (alla), webbens lib-tester, typkontroll, lint. Kvar: provas i webbläsaren och på servern (kräver serveruppdatering); ca 12 s för reglagen på 35 km² (huvudtråden); ortofotot används inte än.

- 2026-11-17: Klubbarkivet visar vem som lade in varje träning (namn, datum, från tävling/import/arkivet) och varje kartversion; filtret "Inlagd av" och sökning på namnet (ADR-0194 tillägg 2026-11-17). Verifierat: typecheck, lint, enhetstester för filtret, integrationstester för arkivet och klubbtillhörigheten.

- 2026-11-17: Arrangörsklubben väljs alltid aktivt i Ny tävling (inget förval, "Ingen klubb (eget)" som eget val, fältfel annars); servern gissar aldrig klubben (ADR-0209 tillägg 2026-11-17). Verifierat: typecheck, lint, integrationstesterna för klubbtillhörighet, ledarflödet och klubb/grupp/plan. E2E-testerna uppdaterade men inte körda här.

### 2026-11-17 – Utskriftssidan: sex förtydliganden (ägaren: "fixa alla sex")
- Symbolernas namn i stället för bara nummer i BL-förslaget («Används för Stup (206.0)»; `ColorUsage.names`, `usageSymbolsText`). Beslutade färger visas kompakt, med «Detaljer» för kartbiten, skälen och talen.
- En förhandskontroll: beskedet om utskriften står bara vid «Skapa PDF»; färgdelen visar bara anmärkningar om färgerna. Rutan heter «Skapa PDF» med knapparna «Skapa PDF för tryckeriet» och «Skapa PDF för kontorsskrivare».
- Banans «Dekorfärg» och «Övertryck» visas inte när profilen trycker i CMYK (BL). «Spara i träningen» heter «Spara utskriften» (gäller också tävlingar).
- Verifierat: enhetstester (map-file, course-setting, webbens utskriftskomponenter och i18n), typkontroll, lint, knip. E2e för utskriften: se commit-meddelandet eller CI.

### 2026-11-17 – Utskriftssidan: tydligare färger och PDF-ruta
- Ägaren 2026-11-17: är allt logiskt och tydligt för användaren? Genomgång på skärmbilder av BL-flödet (1280 px). Rättat: banans lila i förhandsvisningen och färgrutorna räknades om med en annan formel än kartan och BL-förslaget (blåviolett i stället för tryckets rödvioletta) – nu samma omräkning överallt (`cssOfCmyk`; `cmykToCss` borttagen).
- Profilens namn stod under «Banans färg» som «Namn»: nu «Profilens namn» bredvid profilvalet. PDF-jobbet hette «Tryckeri (dekorfärger)» också när det var CMYK: nu «Tryckeri» (raden under säger dekorfärger eller CMYK). Hjälpraden lovar inte dekorfärger. Varningen om obekräftade färger står en gång, med färgernas namn (`UNCONFIRMED_RULE`).
- Verifierat: enhetstester (course-setting, application, webbens i18n och utskriftskomponenter), typkontroll, lint, knip. E2e för utskriften kördes när detta skrevs; se nästa rad i loggen eller CI.
- **2026-11-17 – Behörigheter: byta roll och tydligare besked (ägaren).** Rollen byts i listan under Personer med behörighet (rullista per
  rad, `PATCH …/administrator/people`, `changeRacePersonRoleAsAdmin`): samma regler som Lägg till och Ta bort; en behörighet på eventet
  återkallas och en ny skapas (raderna är oföränderliga), banläggningens nivå ändras på sin rad, en väntande inbjudan får den nya rollen
  utan nytt mejl; journalen får `RACE_PERSON_ROLE_CHANGED`. Besked: banläggningen säger varför den inte öppnas (utloggad/utan roll, eller
  en roll utan banläggning), funktionärens arbetsyta förklarar vad rollen ger, klubbarkivets och kartprojektens fel säger vem som kan
  ge tillgång, och en arkiverad banfil utan banor (bingo, Sänka skepp) visas inte som ett fel. Test: integration
  `behorighet-byta-roll.test.ts`, e2e `funktionarer.spec.ts`.

### 2026-11-17 – Gafflingar i banläggningen: gren till, ta bort gren, flytta början och ihopgång, kombinationerna
- Ägaren 2026-11-17 (alla tre delarna): `ADD_BRANCH`, `MOVE_SPLIT` (`fork-edit.ts`), knappar i grenträdet (+ gren, Ta bort gren X, Flytta gafflingen), Gaffling-verktyget på vald sträcka (`splitPlace`). Överföringen ger löpare vars variant försvann (inte avlästa, inte stafett) den minst använda varianten (`reassignVanishedVariants`), och beskedet säger det. ADR-0175 tillägg 2026-11-17.
- Verifierat: course-setting 597 test (nya `fork-edit.test.ts`), webbens editor- och trädtester, hela integrationssviten mot PostgreSQL 16 (168 av 169 filer; `administrator-return` kräver en databas som heter otid_*), typkontroll, lint, knip. Inte provat i webbläsaren.

### 2026-11-17 – PDF:ens färger: övertrycket gäller bara lilan (ADR-0211 beslut 14)
- Ägaren 2026-11-17: gå igenom utskriftsläget så att färgerna blir rätt enligt BL och PDF:erna ser korrekta ut. Fel funnet: kartans färger över banan (blå linjer, brunt, svart) trycktes över kartans ytor, så en blå bäck på gult blev grön och kurvor fick ytans färg, i tryck-PDF:en, kontors-PDF:en och förhandsvisningen.
- Nu ritas hela kartan som i filen, sedan undre lila och kartans färger över banan en gång till med övertryck (kontor: `/BM /Darken`, skärm: `darken`). BL:s tabeller kontrollerade mot BL:s sidor samma dag: lika rad för rad.
- Verifierat: print-pdf-testerna, typkontroll, lint, rendering med poppler (övertryck simulerat). Inte kört: e2e (`banlaggning-pdf` ändrad till Darken), Ghostscript-testerna (gs saknas här), ägarens kartor.

### 2026-11-17 – Lägg in på vald sträcka, också i en gaffling
- Ägaren 2026-11-17 (A, gaffling C/D vid 36): en befintlig kontroll gick inte att lägga in i en gren; med en sträcka vald hamnade den före målet. Nu läggs en ny eller befintlig kontroll in på den valda sträckan, i den gren där sträckan finns (`legCourseControl`; har flera grenar samma sträcka väljs grenen man arbetar i, annars den första).
- Verifierat: enhetstest (gaffling med två grenar), typkontroll, lint.

### 2026-11-17 – Kontrollbeskrivningen: stega mellan kontrollerna, kartan följer med
- Ägaren 2026-11-17: knappen för att godta symbolförslaget var svår att hitta, och kartan borde gå till kontrollen när man går igenom alla för hand.
- Beskrivningsfliken har överst en rad som ligger kvar när beskrivningen rullas: ◀ ▶ (tangent , och .) stegar genom vyns vanliga kontroller i beskrivningens ordning (`stepOrder`/`stepFrom`), och förslaget för vald kontroll står direkt under med «Godta» och «Godta och nästa ▶»; står förslaget redan i beskrivningen visas det i stället. Andra tolkningar fälls ut.
- Ett val i beskrivningen (rad, ruta eller stegning) låter kartan gå till kontrollen (`show`, `centerOn`): mitt i den fria ytan, minst 14 px/mm, aldrig utzoomat.
- Verifierat: enhetstester, typkontroll, lint, e2e `banlaggning-beskrivningsforslag` (utökad: stega, kartan zoomar, "," tillbaka, raden kvar efter rullning) och `kontrollbeskrivning`.

### 2026-11-17 – Namngivna versioner av banläggningen (migration 0130)
- Ägaren 2026-11-17: spara en version med namn och tidpunkt. Fil och versioner har «Spara nuvarande version …» (det osparade skickas först) och «Ge namn …»/«Ta bort namnet» per tidigare version. Namngivna versioner (högst 100) rensas aldrig bort bland de 50 senaste; tidpunkten är versionens egen.
- Migration 0130 (kolumnen `label`, bara tillägg). POST `course-setting/revisions` (`labelCourseSettingRevisionAsAdmin`, rollen EDIT, auditerad).
- Verifierat: integrationstestet steg 62 mot PostgreSQL 16 (5/5), routetesterna, journaltestet, typkontroll, lint, knip. UI:t inte provat i webbläsaren.

### 2026-11-17 – Byt kartfil i banläggningen
- Ägaren 2026-11-17: att byta karta hör hemma i banläggningen, inte bara under Resultat → Karta och vägval. Menyn i banläggningen har «Byt kartfil …» (admin): det osparade skickas först, kartfilen sparas med samma anrop som förut (`course-setting-map-upload.ts`, nu också använt av första uppladdningen), banläggningen läses om och beskedet säger hur många kontroller som hamnat utanför den nya kartan.
- Verifierat: enhetstest (`controlsOutside`), typkontroll, lint, knip. Inte provat i webbläsaren.

### 2026-11-17 – Täta kurvor som underlag i kartan
- Ägaren 2026-11-17: kunna tända den täta kurvbilden svagt i skogen på mobilen och jämföra mot kartans kurvor. Panelen «Underlag för frihandsritning» har «Lägg in som underlag»: kurvorna (lila, ekvidistans valfri) ritas på en genomskinlig PNG i SWEREF 99 TM och läggs upp som ett vanligt underlag (tänds, tonas och sparas i telefonen som de andra).
- PNG med palett (`png-indexed.ts`, CompressionStream): Högdalen A 0,25 m blir 2,4 MB i stället för canvasens 19 MB. Upplösning 0,5 m, grövre för stora områden (`contourLayerResolution`), med råd att välja en etapp.
- Verifierat: enhetstester, typkontroll, lint; bilden ritad i Chrome på Högdalen A:s riktiga markhöjd (4,3 s). Själva uppladdningen och visningen i appen är inte provade.

### 2026-11-16 – Demoläget del 3: Järflotta som mall, ingen utskrift för gäster (ADR-0220 tillägg)
- `OTID_GUEST_DEMO_TEMPLATE=<tävlings-id>`: "Prova arbetsytan" kopierar mallens banor, karta och banläggning till gästens
  tävling och lägger in klasser och 16 påhittade löpare med resultat räknade från nu (`demo-template-race.ts`). Utan mall
  som förut.
- Gästen nekas utskrift, export, nedladdning av banfil, uppladdningar, Eventor och radiokontroller (`guest-demo-limits.ts`).
- Verifierat: typecheck, lint, knip, enhetstester, integration `demolage-mall` och `demolage-gast` (PostgreSQL 16 lokalt).
- Kvar: knapparna visas inte grå för gäster (servern svarar 403); demokartan (kartprojektet) för gäster är inte byggd.
- Ägaren: sätt `OTID_GUEST_DEMO_TEMPLATE=c053a159-893a-48a6-8d02-51ddb494eb64` i `.env`. Ingen migration.

### 2026-11-16 – Underlag för frihandsritning (DXF, GeoTIFF, fältutskrift)
- Ägaren 2026-11-16 efter mejl från Högdalens kartritare: kurvor i hög upplösning, objekt- och vegetationshöjd, export av bara valda symboler (diken, vägkanter, låga former), utskrift för plast med 1 m ekvidistans.
- Ny panel under Laserdata. `map-revision/base-map/drawing-basis.ts` (täta kurvor, småformer, släntkanter, skuggning, etapper ihop, ISOM-lagernamn) och `dxf-write.ts`; webben `map-project-drawing-basis.ts`, `map-project-field-print.ts`, `pdf-jpeg-pages.ts`.
- Provat på Högdalen A:s riktiga markhöjd och vegetation (2,6 km²) i Chrome: DXF med 0,25 m-kurvor och släntkanter 36 MB på 2,4 s, fältutskrift 1:5 000 (4 blad A4) på 1,9 s; vegetationens färger gjorda ljusare efter utskriften.
- Verifierat: enhetstester (drawing-basis, field-print, pdf, GeoTIFF läses tillbaka med rätt läge), typkontroll, lint, knip. Panelen själv och nedladdningen är inte provade i appen, och filerna är inte inlästa i riktiga OCAD.

### 2026-11-16 – AI-kopplingen: större ändringar och snålare svar (tillägg i ADR-0219)
- Ägaren 2026-11-16: «stärka ai-kopplingen så att du får göra större ändringar», «se över så att det inte drar för mycket».
- `propose_changes`: 3 × 3 km i läget AUTONOMOUS (500 m för förslag), ytor med hål (`rings`) och `subtract` (klipp en yta mot andra ytor utan koordinater).
- `list_objects`: `keys`, `max_points` (hela geometrin på begäran, högst 2 000 per objekt och 6 000 per svar) och `brief`.
- Alla verktygssvar skrivs med koordinater på en rad (`mcp-text.ts`): ett svar med geometri blir mindre än hälften så långt.
- Verifierat: enhetstester (`mcp-larger-changes.test.ts`), integrationstester (adr-0219-ai, adr-0219-ai-base-map), typkontroll, lint.

### 2026-11-16 – AI-kopplingen: byt ut ett tema ur grundkartan och städa det bebyggda (tillägg i ADR-0219)
- Ägaren 2026-11-16 (Järflotta): «fylla det hav som saknas på västra delen» och «det som lyser över fel på tomtmark».
- `apply_base_map` har `symbols` (bara de symbolnumren läggs in) och `replace` (kartans objekt med samma symbolnummer tas bort i samma steg; då behövs inte `again`). Svaret har `replaced`.
- Nytt verktyg `clear_built`: punkthöjder, sten, berghäll, sankmark, diken och vegetation tas bort eller klipps i tomtmark, hårdgjord yta, hus och skärmtak (samma regel som `maskBuilt`); utan `propose` räknas ändringarna bara fram.
- Verifierat: enhetstester (`map-project-job-clear-built.test.ts`), integrationstester (adr-0219-ai, adr-0219-ai-base-map), typkontroll, lint. Inte provat mot en riktig karta före serveruppdateringen.

### 2026-11-16 – Filmerna på sidan: två filmer, svenska och engelska
- Ägaren 2026-11-16: en film om banläggning, tävling och klubbyta och en om kartritning, båda på svenska och engelska, ska upp på sidan.
- `NEXT_PUBLIC_MAP_FILM_URL` är filmen om kartritningen, och `_EN` efter namnet ger den engelska versionen av respektive film (utan den visas den svenska). Länkarna står på startsidan, Om O-Tid och i Hjälp; texterna säger inte längre «1 min».
- Verifierat: enhetstester (intro-film, hjälptexterna), typkontroll, lint. Filerna läggs i `media/` på servern (docs/drift.md).

### 2026-11-16 – O-Tid som app, första bygget (steg A1, ADR-0227)

- Ägaren: en riktig app så att GPS:en går med låst skärm. Beslut: skal runt webben som laddas från servern, personligt utvecklarkonto, inget sms, deltagaren väljer delning (A2–A3), maxtid för spårningen.
- `apps/mobile`: Capacitor 8.6.2 för iOS och Android och den inbyggda modulen `OTidTracking` (förgrundstjänst på Android, «När appen används» på iOS, journal på disk, automatiskt stopp, `post`, `signal`). Bygge och provlista i `docs/app.md`.
- Webben: positionskälla med två vägar (`lib/position-source.ts`, `lib/otid-tracking.ts`, `use-app-tracking.ts`). I appen räknas Bingo och virtuella kontroller ur appens journal, läget skickas med appens `post` och plinget går genom appen. I webbläsaren samma anrop som förut.
- Kontrollerat: enhetstester för uppspelningen ur journalen och bryggan, alla enhetstester, lint, typecheck, knip. **Inte byggt och inte provat:** Kotlin och Swift är aldrig kompilerade, inget är kört på en telefon, och webbläsarens väg är inte provad i en webbläsare efter ändringen. Stödet är `untested`.
- Återstår i A1: bygga och prova på telefoner, deltagarvyn sparad i telefonen, sluttid på arrangemanget (maxtiden är nu fyra timmar efter start), texten «Lås inte telefonen» i appen. Idé: stäng av spårningen mellan stämplingarna i appen när stämplingen sker med knapp.

### 2026-11-16 – QR-kod och länk i layouten (tillägg 13 i ADR-0197)

- Ägaren: «Lägg till QR-kod» bland papperets element i Layout. Leder till tävlingens sida (förval), bingons anmälan när bingon med telefonen är på, O-Tid eller en egen https-adress; storlek 15–100 mm (förval 25), adressen kort under (kan ändras eller tas bort). Placeras i ett hörn av papperet som är fritt från kartan, annars nere till höger i kartramen; flyttas och ändrar storlek som andra element.
- Adresserna byggs ur `O_TID_PUBLIC_ORIGIN` och tävlingens korta kod, i editorn och i utskriftsjobbet (sparade med jobbet). Diskret varning när tävlingen inte är publicerad.
- Koden ritas som vektorrutor i svart (processvart, även i tryck med dekorfärger) på vit botten med tyst zon, felkorrigering M.
- Kontrollerat: enhetstester (läsa och skriva, ogiltig adress, platsen, storleken), PDF-test som läser tillbaka modulerna ur PDF:en och jämför med koden (kontor och tryck), integrationstest för adresserna i läget och jobbet, lint, typecheck, knip, alla enhetstester. Inte provat i webbläsaren eller med en telefon mot en utskrift.

### 2026-11-16 – Virtuella kontroller (steg B6, ADR-0226, migration 0129)

- Ägaren: ett tredje läge på bingons grund. Banorna ur banläggningen; telefonen stämplar inom radien (förval 25 m, position ≤ 20 m), automatiskt med tänd skärm eller med knappen «Stämpla». Vanlig bana i ordning, poängbana valfri ordning, duell eller lag med kort kod (först full poäng, tvåan 30 %).
- Telefonen visar kontrollerna som ringar utan karta och position, notiser när någon annan i duellen tar en kontroll; efter Mål mellantider och kartan med spåret. Topplista per bana och duell; ledarsidan med stämplingar och spår.
- Kontrollerat: enhetstester (radie, ordning, poängbana, duell), integrationstest mot PostgreSQL, webbens tester, lint, typecheck, knip, en körning i Chrome med simulerad GPS. Bingo och Sänka skepp är oförändrade. Inte provat i telefon; tidsgräns med avdrag är inte byggd.

### 2026-11-15 – Klubbens ledare administrerar klubbens träningar (tillägg i ADR-0209, migration 0128)

- Ägaren: Ledare och uppåt i arrangörsklubbens klubbyta är ADMIN på klubbens träningar (bara tävlingstypen Träning), härlett i `activeEventAdministrationGrant` vid varje anrop; inga roller kopieras. Första skrivningen per inloggning ger auditposten `RACE_ADMIN_VIA_CLUB_LEADER` (delindex, migration 0128).
- Tävlingssidan och undersidorna: «Till adminläget» (och «Ledarens tabell» för bingo) för den som är admin, hämtat i webbläsaren så att sidorna cachas som förut.
- Ny tävling: fältet Arrangörsklubb (förvalt med kontots enda klubb, annars val, sökning eller Ingen), sparat med Inställningarnas anrop.
- Kontrollerat: integrationstester (LEADER ja, READER nej, vanlig tävling nej, annan klubb nej, slutar som ledare, audit en gång, snabblänken), lint, typecheck, knip, enhetstester. Inte provat i webbläsaren.

### 2026-11-16 – Sänka skepp som lagspel (steg B4b, tillägg i ADR-0225)

- Ägaren: gruppen har «Gemensamma skepp» (samma för alla, ur tävlingens och banans id, ingen migration) och «Egna skepp» (per löpare, utanför de gemensamma och deras grannar). Båda tomma = förval efter rutnätets storlek; det gamla fältet är egna skepp.
- Skottbrädet visar neutrala prickar för hur många andra i gruppen som stått i rutan och skjutit; tävlingssidan visar samma prickar som ett rutnät per grupp. Servern lämnar bara antal per ruta. Sänkta gemensamma står för sig i topplistan och ledarens tabell.
- Kontrollerat: enhetstester (placering, förval, prickar), integrationstest (två löpare har samma gemensamma och olika egna skepp; prickarna), webbens tester, lint, typecheck, knip. Inte provat i telefon.

### 2026-11-16 Knappen «Överför banor till tävling» överst i banläggningen
- Ägaren: knappen ska synas tydligare. Den ligger nu i banläggningens rubrikrad (bara pilen på telefon) och öppnar samma ruta som Fil → Överför till tävlingen …; bara för administratörer och inte för fester.
- Verifierat: typkontroll, lint, webbens enhetstester; e2e-testerna för banläggningen använder knappen (körs i CI).

### 2026-11-16 Halvöppen mark under tomterna
- 404:s vita prickar låg över tomternas olivgröna: grundkartan klipper nu 404 mot tomterna, och nya kartor har prickarna i en egen vit färg under olivgrönt. Äldre kartor ur O-Tids mall får samma färgordning när de läses (template-upgrade.ts; skärm och O-Tids utskrifter, filen skrivs inte om).
- Verifierat: typkontroll, lint, enhetstester (map-file, map-revision, print-pdf).

### 2026-11-16 Tomter ur Lantmäteriets fastighetsindelning
- Laserkörningen hämtar också Fastighetsindelning (STAC-vektor, kontots beställning på Geotorget; zip eller GeoPackage, upp till sex rutor) till `fastigheter.geojson`; bara fastighetsområdenas ytor, inga beteckningar.
- Grundkartan: en fastighet under 3 500 m² med ett hus blir tomt (520, `tomtmark_fastighet`) med fastighetens form; husen där får ingen rektangel, och ingen sankmark läggs på tomten. Utan fastighetsindelning som förut.
- Verifierat: typkontroll, lint, enhetstester, integrationstest för geo-jobben. Inte provat mot Lantmäteriets riktiga tjänst än.

### 2026-11-16 Skog i öppen mark och halvöppen mark (Väddö)
- Fel: geo-arbetarens hål (skog inne i öppen mark) skrevs som egna slutna linjer eller togs bort när kartan hade vatten, och importen gjorde varje linje till en yta; skogen blev 403. Nu läggs ringarna i varandra vid importen (ring-nesting.ts) och hålen behålls.
- Halvöppet ur punktmolnet (geo-arbetaren 37): minst 40 % lågt och 25–60 % träd över 3 m inom 8 m blir 404; klassbilden märker cellerna (alfa 200) så att reglagen behåller dem. Mätt mot sex facitrutor: halvöppet F 0 → 0,37, allt gult F 0,58 → 0,60.
- Verifierat: typkontroll, lint, enhetstester (map-revision, webbens kartlib). Kräver ny laserkörning för Väddö.

### 2026-11-16 Ram, kartans namn och «Skriv ut PDF»
- Märkningen: ramen ligger 5 mm utanför kartans innehåll (aldrig på kartan), kartans namn (ny symbol 992.2, lila) centrerat överst, rutan med loggan nederst innanför ramen. Gäller kartor som får grundkartan efter detta.
- Kartläget: knappen «Skriv ut PDF» lägger kartjobbet MAP_PDF; arbetaren skriver hela kartan med sparade ändringar i kartans skala på minsta A-pappret (eget papper över A0). Fungerar på alla kartor; utan ram blir det bara kartan.
- Verifierat: typkontroll, lint, enhetstester (märkning, papper), PDF av fixtures/maps/vagval.omap renderad och granskad.

### 2026-11-15 – Inga laserstenar i grundkartan, fler hjälpkurvor som förval

- Ägaren: «ta bort stenar om de är så fel». Laserns stenar (`sten`, `stort_block`) låg nästan aldrig där kartritarna har sten (Tyresta 0 av 126, Högdalen 2 av 35 inom 6 m); `mergeBaseMap` lägger inte in dem.
- Ägaren: «kalibrera otid mot mer hjälpkurvor, inte riktigt som Pärs». «Färre hjälpkurvor» har förvalet 4 (förut 5), och i flack terräng 2 (förut 3). Nivå 5 låg på Högdalen/Gömmaren/Djurgården (21/60/37 km mot 17/61/40); Arboga ville 2–3 och Tyresta har 129 km mot O-Tids 52. Inte mätt på nivå 4.
- Kontrollerat: enhetstester, map-revision och webbens tester, typecheck, knip.

### 2026-11-15 – Inga raka streck när OpenStreetMaps stigar fogas ihop

- Ägaren: «en del stigar sluts och får raka streck över kartan» (också en «jätterak stig» i Tyresta). `joinLines` (vector-import) mindes ändar som en hopslagen linje inte längre hade; där tre stigar möttes fogades den tredje på en mittpunkt och linjen hoppade rakt till den andra linjens ände. Nu fogas bara en linje vars nuvarande ände ligger på platsen.
- Kontrollerat: nytt enhetstest (tre stigar i en korsning blir två linjer utan hopp; utan rättningen en), map-revision och webbens tester, typecheck.

### 2026-11-15 – AI-kopplingens grundkarta för stora områden (migration 0127)

- AI:ns apply_base_map svarade Bad Gateway i Tyresta. Serverloggen: `map_project_job_request_check`. Jobbets begäran bär OpenStreetMap, hyggena och jordarterna och blev större än 256 kB. Migration 0127 höjer gränsen till 16 MB (bara en lättnad).
- Kontrollerat: nytt integrationstest (en begäran över 300 kB köas; utan migrationen avvisas den), typecheck.

### 2026-11-15 – Säkerhetskopians larm först vid andra misslyckandet i rad

- `backup.sh` skriver antalet misslyckade körningar i rad i `.backup-status`; `serverProblems` larmar när det är minst två (ADR-0216 tillägg 2026-11-15). Kontrollerat: enhetstest, `status()` provkörd i sh. Gäller när både backup- och webbavbildningen är uppdaterade.

### 2026-11-15 – Tyresta som facit: öppen mark strängare (geo-arbetaren 36)

- Ägaren: «trimma otid mot tyresta». Pär Svenssons karta Norra Tyresta & Södra Storskogen 2025 (OCAD-PDF med GeoPDF-hörn) lästes till klassraster i laserkörningens klipp (6,5 km²; se projektdokumentet tyresta-facit-2026-11-15).
- Öppet ur punktmolnet kräver nu vegetation under 1 m (förut 1,5 m, `OPEN_HEIGHT_M`): Tyresta 150 → 130 ha mot kartritarens 82 (F 0,60 → 0,62), Högdalen A F 0,33 → 0,35, B oförändrat. Geo-arbetaren 36.
- Inte ändrat: tätt buskskikt (Tyresta ville 10–12 %, Högdalen 8 %), 408 (ingen andel skiljer ut kartritarens 408), fukten (0,25/0,4 bäst över sju block).
- Kontrollerat: geo-arbetarens tester, typecheck.

### 2026-11-15 – Bingoorientering och Sänka skepp (steg B, ADR-0225, migration 0125–0126)

- Ägaren (ungdomarnas vinterträning tisdag): Träning-fliken i banläggningen har kortet «Bingo»: rita området (två hörn), lägg till grupper (namn, förslag Grön, Vit, Gul …, rutans sida 100/150/250 m, skala, valfritt eget område och skepp). Varje grupp är en bana utan kontroller; rutnätet och namnen (A1 …) ritas i banpåtrycket och skrivs ut som vanligt.
- «Med telefonen» (bara admin): läge Bingo eller Sänka skepp. Startsidan visar träningen bara under Pågår nu på dagen; `/t/<kod>/bingo` har anmälan utan konto (namn, grupp, Starta), fickläget och topplistan; `/admin/<tävling>/bingo` ledarens tabell med spår eller skott.
- Reglerna (rutor, sträcka, glapp, skepp, skott, poäng) är rena funktioner i `packages/domain` med enhetstester; servern bedömer skotten på nytt. Telefonen sparar loppet lokalt och tar bort det först efter kvittens.
- Kontrollerat: lint, typecheck, enhetstester (domain, course-setting, web), integrationstester mot PostgreSQL 16 (bingo, schemadrift, återställning, publika tävlingar), PDF-prov med fixturkartan, knip. Inte provat i en riktig telefon eller i skogen; ingen Playwright.
- iPhone: ingen position med låst skärm eller dold sida, ingen vibration; ljudet tystas av ljudlöst-knappen före Safari 17.
### 2026-11-15 – Inga ringar eller punkthöjder på kurvorna

- Ägaren (Ornö, bilder): «stödkurvan och vanliga kurvan rakt på varandra … i princip samma ring» och «punkthöjder som ligger på kurvor på konstigt sätt». `chooseHills` ritar inte en höjds ring när minst 30 % av den ligger inom 0,25 mm från en kurva eller hjälpkurva som redan finns (`line-near.ts`), och `settleHills` tar bort punkthöjder vars mitt ligger inom 0,28 mm från en kurva, hjälpkurva eller ny ring (de kommer tillbaka med `unsettleHills`).
- Avståndet är mätt: kartritarna (sex block, 223 punkthöjder) har 0–7 % av sina punkthöjder inom 4,2 m från en kurva, O-Tid 10–19 %. Ringregeln är inte mätt.
- Kontrollerat: nya enhetstester, map-revision och webbens tester, typecheck, knip.

### 2026-11-15 – Fukten kalibrerad mot tre kartritare

- Ägaren: «kalibrera fukten mellan kartorna så att grundvärdena stämmer bättre». Fuktrastren för Högdalen (2 block), Djurgården (2) och Gömmaren (2) mot kartritarnas 308/310, med klippningen mot kärrets botten: blött 0,25 m och fuktigt 0,4 m (förut 0,3 och 0,6) ger F1 0,56 → 0,61 och 6,6 ha blött mot kartritarnas 6,6 ha. Gäller fukt-panelen, laserpanelens och AI:ns körningar och geo-arbetaren (`DEFAULT_DEPTH`, `GEO_JOB_DEFAULTS`, `DEFAULT_MOISTURE`).
- 310 går inte att hitta ur höjden över fuktstråket (ingen gräns över F1 0,13); det fuktiga blir ett smalt band runt det blöta.
- Kontrollerat: webbens och map-revisions tester, integrationstestet för AI:ns laserkörning, typecheck, knip.

### 2026-11-15 – Kärren i sorter, utan dubbla raster

- Ägaren: «kärren ligger också dubbelt i raster … skilja på olika typer av kärr, från otydlig till öppen och misstänkt oöverkomlig». Fukt-panelen (`depthCandidates`) lade fuktigt (310) över blött (308); nu är fuktigt bara det som inte är blött, och ytorna kommer som ytor med hål.
- Ny sort: öppen blöt mark inom 30 m från vatten som ligger högst 0,1 m över fuktstråket blir `sankmark_misstankt_ooverkomlig` (307), som kandidat att pröva i fält. Inte mätt: träningsetiketterna skiljer inte 307 från 308.
- Gäller panelen; grundkartan på servern slår redan ihop kärren (`singleMarsh`) och får ingen 307.
- Kontrollerat: enhetstester, map-revision och webbens tester, typecheck, knip.

### 2026-11-15 – Reglage för gläntor

- Ägaren: «finns inget reglage för gläntor, de borde både kunna hittas mer och göras större, mer mjuka». Grönt-panelen har reglaget «Gläntor» 1–10 direkt under förenklingen (`clearingShape`): 5 som körningen, högre tar med mindre öppna ytor (401, ner till 50 m²) och växer dem upp till 3 m in i vanlig skog (inte i grönt), lägre kräver större. Kanten rundas (Chaikin).
- Mätt i Högdalen A (39 gläntor under 5 000 m² hos kartritaren): klassbildens öppna mark träffar 11 oavsett minsta yta; laserns kronandel (< 15–25 % över 3 m) hittar upp till 27 men med mycket öppet där kartritaren har skog (träff 5–15 %). Ingen ny regel i geo-arbetaren; reglaget är ett redskap för smak.
- Kontrollerat: enhetstester, webbens tester, typecheck, knip.

### 2026-11-15 – Kärren följer kurvbilden

- Ägaren: «kärrmarkeringar går upp över höjdkurvor och ibland över höjder». `marsh-floor.ts`: laserns kärr (`blott`, `fuktigt`) klipps där marken ligger mer än 0,6 m över det lägsta kärret inom 20 m, med mjuk ny kant; rester under 200 m² tas bort. Lantmäteriets sankmark rörs inte. Körs i grundkartan på servern (`assemble.ts`) och i webbens arbetare.
- Mätt i Högdalen (två block, kartritaren som facit): F1 för kärren 0,42 → 0,51 och 0,49 → 0,55; kärren minskar med 30–45 %, 0,2 s per block. Av kartritarens kärr ligger 97–99 % högst 1 m över det lägsta kärret intill.
- Kontrollerat: nya enhetstester, map-revision och webbens tester, typecheck, knip.

### 2026-11-15 – Avlånga punkthöjder (110)

- Ägaren: «avlånga punkthöjder där höjden som generaliserats verkar ha en tydlig form/limpa». `elongated-knolls.ts`: en punkthöjd (Karttapullautins eller laserns) vars höjd i markmodellen är minst 1,7 gånger så lång som bred på halva höjden blir `dotknoll_avlang` (110), vriden efter höjden. En för liten sluten kurva som blir punkthöjd blir avlång på samma sätt (`smallRingsToPoints`).
- `findHills` sparar nu formen för alla höjder från 0,4 m (ringarna börjar som förut vid förvalen); körs i `settleHills`, alltså i webben, i grundkartan på servern och när reglagen ändras.
- Mätt mot tre kartritare (sex block): av deras punkthöjder med en höjd med form intill blir 20 av 45 avlånga avlånga och 11 av 70 runda; två av tre rätt. Höjdsökningen tar 0,8–1,9 s per block.
- Kontrollerat: nya enhetstester, map-revision och webbens tester, typecheck, knip.

### 2026-11-15 – Inga gropar mitt i kärr

- Ägaren (bild på en grop mitt i ett kärr): `marsh-pits.ts` tar bort Karttapullautins gropar (`udepression`, `uglyudepression`) i sankmark (blött, fuktigt, marktäckets sankmark) när grundkartan sätts ihop, och den egna sökningen (`choosePits`) hoppar över gropar i sankmark som är grundare än 1 m.
- Kontrollerat: nya enhetstester, alla map-revision-tester, typecheck, knip. Inte mätt mot kartritarnas kartor.

### 2026-11-15 – Raster och punktmönster förankras i kartan

- Ägaren: «kärren ligger dubbelt i raster». `drawHatch` och punktmönstren i `map-file/src/render/draw-map.ts` lade nätet mitt i varje yta, så två kärrbitar bredvid varandra fick förskjutna ränder. Nätet förankras nu i kartans origo, som i OCAD och Mapper; gäller alla raster och punktmönster (kärr, stenig mark, odlad mark …) i webben och utskrifterna.
- Kontrollerat: map-file-testerna med ett nytt test för ränder i två ytor; typecheck.

### 2026-11-15 – «Kunde inte spara (500)»: stora objekt i kartprojekt (migration 0124)

- Ägaren fick «Kunde inte spara (500). Försöker igen.» i ett kartprojekt. Serverloggen: `map_project_object_state_check` (23514), 97 gånger. En stor yta ur grundkartan var över 1 MB som jsonb. Normens gräns per objekt (20 000 kommandon) ryms inte i 1 MB när ytan har kurvor, så de två gränserna sade emot varandra.
- Migration 0124 höjer gränsen till 8 MB på objektets läge, ändringsloggen och förslagens ändringar (bara en lättnad; synkens begäran får vara 4 MB). Webbläsaren har ändringen kvar och skickar den igen efter uppdateringen.
- Kontrollerat: nytt integrationstest (20 000 kurvkommandon, över 1 MB) som utan migrationen ger samma fel; schemadrift och databasens tester mot PostgreSQL.
- Kvar att tänka på (Idéer): ett fel på en ändring stoppar hela kön i webbläsaren, som försöker om utan slut.

### 2026-11-15 – Lägg på kantlinje i hjulet

- Ägaren: «markera något och säga lägg på kantlinje». Funktionen fanns (Shift+F, «Fyll yta eller gör kant») men bara för en yta, med en linjesymbol vald i förväg och inte i hjulet.
- Hjulet på en eller flera markerade ytor har «Lägg på kantlinje (501.1)». Kantsymbolen är linjesymbolen med ytans nummer i kartans symboler (`lib/map-project-edge.ts`), annars den valda linjesymbolen; saknas båda är åtgärden grå med «välj en linjesymbol först». En linje per ring, ett steg att ångra.
- Kontrollerat: typecheck, eslint, knip, enhetstester. Inte provat i webbläsaren. `map-project-editor.tsx` är 817 rader (över gränsen sedan tidigare).

### 2026-11-15 – Masstart heter masstart, sätts direkt på klassen, och lottningen säger när den inte är sparad

- Ägaren (SBN test, fem klasser med masstart): valen under Start såg ut att gälla («Inställningarna gäller nu 5 klasser») fast lottningen inte var sparad, klasstabellen skrev «Minutstart» för masstart, och masstart på klassen krävde att man först sparade Minutstart.
- Klasslistan från servern har `massStartTime` (klassens gällande lottning är en masstart); klasstabellen skriver «Masstart 19:10». Lagringen är oförändrad (fast starttid + lottning), ingen migration.
- Klassraden: Masstart är ett eget val i Startsätt (ägaren samma dag: «lägga till masstart för en klass, lägga till tiden och se starttiden i deltagarlistan»). Tiden skrivs i fältet under och sparas med «Spara ändringen»; den egna knappen «Sätt masstart» är borta. Går direkt från fri start.
- Lottningen: en gul ruta under klasstabellen när startsättet i tabellen skiljer sig från det sparade («Inte sparat: …») med knappen Förhandsvisa, och texten efter «Använd för alla» säger att inget är sparat än.
- Kontrollerat: typecheck, eslint, knip, enhetstester (web 1261, contracts 235), integrationstesterna för lottning, klass- och banredigering och masstart mot PostgreSQL. Playwright går inte att köra här: `lottning.spec.ts` och `ux-flode.spec.ts` är ändrade genom läsning och prövas av CI.
- E2E-förväntningarna som höll CI röd sedan e8a6bfb och 221dc10 är rättade (c0b2ffd, CI grön, avbildningar byggda).

### 2026-11-15 – Färre hjälpkurvor i ordning efter formen (över förvalet)

- Ägaren: «gör så» (höjdformerna ska stå kvar längst). `formBetweenContours` i `clear-contours.ts`: avståndet uppför till nivån över och nedför till nivån under längs lutningen, som ett tal −1 till 1 (0 = jämn lutning, över 0,5 = avsats eller topp, under 0 = flack fot).
- `formlineLimitsAt` har `minForm`: −1 (prövas inte) till och med förvalet 5, sedan −0,7, −0,4, −0,1, 0,2 och 0,5 på nivå 6–10. En höjdform står kvar också där marken ligger under omgivningen i stort; avståndet till en höjdkurva gäller som förut. Reglagets text säger vad som tas bort.
- Mätt på sex block hos tre kartritare (all kurva på 2,5 m-nivån, dagens regel efterbildad): andelen kvar går från cirka 55 % på nivå 5 till 8 % på nivå 10, och andelen av det kvarvarande som kartritaren ritat från 0,59 till 0,89 och 0,43 till 0,71 (Djurgården), 0,56 till 0,63 och 0,51 till 0,56 (Gömmaren), oförändrat i Högdalen (0,52 → 0,49, 0,38 → 0,40).
- Kontrollerat: typecheck, eslint, knip, enhetstester (map-revision 416, web 1261). Inte provat i webbläsaren eller på riktiga hjälpkurvor ur Karttapullautin (mätningen gäller nivåkurvor ur höjdrastret).

### 2026-11-15 – Små höjder som ring efter formen; hjälpkurvornas läge prövat utan vinst

- Ägaren: «färre punkthöjder och fler små höjder», och hjälpkurvorna «känns väldigt random placerade». Punkthöjdernas regel hoppar över kullar med stor fot i tron att en kurva visar dem, men det gör den bara om en nivå korsar.
- `hill-search.ts`: cellerna tas uppifrån och ner och växer ihop till höjder (union-find i rutor som går omlott); när två möts har den lägre nått sin sadel. `chooseHills`: minst 1 m över sadeln och ringen på halva höjden minst 95 m² (normens minsta höjd i 1:15 000, samma i terrängen på 1:10 000) ger en ring i lagret `contour_hojd` (nästa nivå högst 1,25 m över toppen) eller `formline_hojd`; det kurvorna redan visar tas inte med. `settleHills` tar bort punkthöjderna i ringarna och `unsettleHills` lägger tillbaka dem när kurvorna eller reglaget ändras.
- Workern, `assembleBaseMap` och apply_base_map (svaret har `hills`); panelen «Små höjder som ring (101, 103)» under «3. Justera utan ny körning».
- Mätt mot kartritaren i Högdalen (två block): 11 och 3 nya ringar, hon har en ring på 7 och 3 av platserna; ringarnas F1 0,30 → 0,37 och 0,29 → 0,34; 9 punkthöjder ersattes, hon har 3 av dem. Hennes ringar ligger på halva höjden, inte vid foten, och hennes punkthöjder är mindre än 95 m² där (8 av 8).
- Hjälpkurvorna (försök i Python, inget byggt): 2,5 m-nivån täcker 61 och 49 % av hennes hjälpkurvor inom 5 m, men hennes höjdkurvor följer 5 m-nivån bara till 74 och 56 %, så skillnaden är hennes frihet i stort. Inget mått på formen skilde bitarna hon ritat från andra, varken på 2,5 m eller på 0,5 m-kurvor (AUC 0,39–0,64). Ägarens princip (bara där marken avviker mer än 1/4 ekvidistans från 5 m-kurvorna) sänkte F1 från 0,51 till 0,25: hon ritar hjälpkurvor mest i jämna sluttningar.
- Fler kartor (Djurgården, Gömmaren, två block var, bara höjdraster mot kartritarens karta): av 74 ringar ur regeln har kartritaren en ring på 43, en kurva längs ringen på 25, en punkthöjd på 3 och inget på 3. Förvalet står kvar. Hjälpkurvor: höjdformer mellan kurvorna ritas oftare än jämn lutning på Djurgården (0,82–0,93 mot 0,25–0,43) och Gömmaren (0,55–0,63 mot 0,41–0,45), inte i Högdalen; som enda regel räcker det inte (F1 0,14–0,36).
- Kontrollerat: typecheck, eslint, knip, alla enhetstester (map-revision 414, web 1260), på riktiga höjdraster (Högdalen, Grövelsjön: cirka 1 s per 2,7 miljoner celler).
- Inte gjort: inte provat i webbläsaren eller mot riktiga Karttapullautin-filer i hela kedjan; integrationstester och Playwright inte körda.

### 2026-11-15 – Negativ kurvbild: gropar, lutningsstreck efter höjden och egen sökning efter sänkor

- Ägaren (Grövelsjön, dödisterräng): «mycket negativ kurvbild och den verkar inte alls klara detta». Mätt på 2,3 km²: 101 slutna sänkor på minst 1 m i lasern, 23 korsar en 5 m-nivå; 86 av Karttapullautins små gropar (`small_depression`) blev bitar av höjdkurva.
- `depressions.ts`: `small_depression` → `udepression` (111) i bågens mitt (98 % låg i en lasersänka); `tickDepressions` sätter lutningsstreck på slutna kurvor och hjälpkurvor där marken strax innanför ligger lägre än strax utanför (höjden går före lagrets namn; utan höjd som förut). «Tydligare kurvbild» klipper inte en sluten hjälpkurva runt en sänka.
- `pit-search.ts`: sänkorna fylls i höjdrastret (Priority-Flood; sjöar och mark utan data är utlopp), varje sänka blir en kandidat med djup, yta, form och kant. `choosePits`: gropsymbol (lagret `udepression_laser`) från 0,4 m, ring av hjälpkurva (`formline_grop`, med `lutningsstreck_grop`) från 1 m när kanten rymmer normens minsta grop; det grundkartan redan visar tas inte med. Reglaget «Gropar och sänkor med reglage» under «3. Justera utan ny körning»; valet räknas om när kurvreglagen flyttas.
- Samma i apply_base_map: kartjobbet läser jobbets `hojd.png` (högst 16 miljoner celler, annars står `pits` i `missing`); svaret har `pits` och `slopeTicks`.
- Förvalet mot kartbilden över Grövelsjön: 133 gropsymboler per km² (kartritarens 133, hittade i bilden), var fjärde inom 10 m från en av hennes (slumpen 4 %). Strecken på riktiga data: 111 av 116 sänkringar fick streck, inga på höjder.
- Kontrollerat: typecheck, eslint, knip, alla enhetstester (map-revision 402, web 1256), nya tester för reglerna, Workern, sammansättningen och panelen. Sökningen tar cirka 1 s på 2,7 miljoner celler och cirka 10 s på ett helt blad (24 miljoner), i Workern.
- Inte gjort: inte provat i webbläsaren eller mot riktiga Karttapullautin-filer (bara höjdrastret och nivåringar ur det); integrationstester och Playwright inte körda; ringarnas förval är inte mätt mot kartan (hjälpkurvor går inte att skilja ut i en PNG).

### 2026-11-15 – Saxen i hjulet och verktyget på raden under kartan

- Ägaren: «saxen i hjulet i kartritningsläget och att det står längst ner vilken funktion i hjulet man använder». Hjulet har saxen (Klipp isär) bredvid Redigera, Rita och Cirkel; den väljs som i spalten (det markerade släpps inte).
- Raden under kartan visar «Hjulet: …» med namn, tangent och förklaring för det pekaren eller tangentbordet står på i hjulet, och annars det valda verktygets namn först («Sax · …», «Redigera · …»).
- Kontrollerat: typecheck (web, e2e), eslint, knip, enhetstester i i18n och map-project. Playwright inte kört (rita-testet uppdaterat för raden och saxen).

### 2026-11-15 – Skisslager ur kartfilen, föra över underlag och generaliseringen i delar

- Generaliseringen «Räknar …» för alltid (Alvsjo-Solberga-AI-15): en 501.5-yta med 86 646 punkter gav RangeError i `Math.min(...lista)` i Workern (gränsen är ~80 000 där, provat i webbläsaren), och felet gav inget svar. Nya `minOf`/`maxOf` i map-file ersätter spridningen på punktlistor (generalisering, normkontroll, grundkartan, OCAD-skrivning). Workern svarar nu med ett fel i stället för tystnad.
- Generaliseringen räknas ruta för ruta (60 mm, `generalize-parts.ts`) med «Räknar del N av M», linjerna fogas ihop för hela kartan först; samma ändringar som i ett svep (Solberga: 4 899 mot 4 897, inga dubbletter).
- Skisslager: symboler som är dolda i filen (40 350 av 48 463 objekt i AI-15: CAD-grundkartan 990.x och kontrollunderlaget 900.x) är lagret «Skisslager ur kartfilen», släckt och låst som förval och ritat med filens utseende när det tänds (`showHiddenSymbols` i `drawMap`). Mapper-läsaren läser objektens tagg `Layer` (`layerTags`).
- «Slå ihop och för över»: förslag efter nummer med prefix (990.501.1 → 501.1), namn efter kolon, samma utseende och DWG-lagrets namn (sprintreglerna), filter på lager och «hoppa över det som redan är ritat» (inom 1,5 m, `coveredObjects`); allt som en ändring (`commitMany`).
- Lagerpanelen säger om kartan räknas som sprint- eller skogskarta (efter skalan). Ingen manuell växling: normen avgörs av skalan överallt.
- Kontrollerat: typecheck, eslint, knip, enhetstester (map-file, map-revision, web). Inte provat i webbläsaren efter ändringen.

### 2026-11-15 – L5: arkivet för vilande laserfiler (objektlagring), byggt men avstängt

- Laserkörningars resultatfiler flyttas till en S3-bucket (Hetzner Object Storage) och tas bort från disken; läsningen hämtar tillbaka dem av sig själv (`readMapContent`, `streamMapContentParts`). Bara innehåll som enbart laserkörningar pekar på.
- Regler (ägaren: sju dagar är för generöst): ersatt körning efter 24 h, projekt oöppnat i 3 dygn, och en utrymmesregel (över 500 MB per konto eller 10 GB totalt flyttas det äldsta direkt). Aldrig pågående körningar eller körningar yngre än 6 h. ADR-0224 tillägg 2026-11-15.
- Nytt: `map-archive-store.ts` (egen SigV4, inget beroende), `map-archive.ts` (plan, flytt, återhämtning, städning), `map-archive-runner.ts` (en gång i timmen), migration 0123 `map_content_archive`, `backup.sh` räknar inte arkiverat som saknat, docs/drift.md "Arkivet".
- `OTID_ARCHIVE_MODE` är `off` som förval; `log` skriver bara vad som skulle ha flyttats. Kontrollerat: SigV4 mot AWS exempel, integrationstest med arkiv i minnet (regler, frist, återhämtning, trasig kopia, städning), schemadrift, typecheck, eslint.
- Återstår: inte provat mot riktiga Hetzner Object Storage (ägaren skapar bucket och nycklar); `backup.sh` med arkiverat innehåll är inte provkört; kvoten för arkiverat innehåll och besked i gränssnittet medan en fil hämtas (L6).

### 2026-11-14 – Etapper: sammanläggningen och OpenStreetMap (geo-arbetaren 35)

- «Etappernas bilder har olika upplösning» (Dammsjöhöjden Nora): Karttapullautins kartbild skalas ner per etapp efter antalet rutor och storleken, så etapperna kunde få olika upplösning och sammanläggningen stoppades. Bilderna läggs nu på den grövsta upplösningen (`coarserPng` i `scripts/geo-merge.ts`, medelvärde vägt med genomskinligheten). Geo-arbetaren och `GEO_WORKER_VERSION` 35.
- Guiden: en misslyckad sammanläggning räknas inte som körningen för området; guiden visar «Läs in alla N etapper som en grundkarta» i stället för «Kör igen».
- OpenStreetMap: overpass-api.de svarade 502 från driften. Hämtningen prövar nu reserver (`OTID_OVERPASS_FALLBACK_URLS`, förval overpass.private.coffee och overpass.kumi.systems) vid 429, 5xx, avbruten fråga eller inget svar.
- Kontrollerat: typecheck, eslint, map-revision- och applikationstester, integrationstestet för hämtningen (Postgres).

### 2026-11-14 – Engelska: felbeskeden i webbläsaren

- De cirka 60 felbesked som skapas i webbläsarens kod utanför React (hämtningar, webbläsarens lager IndexedDB, kvitton, inloggningens kontroller, ångra, för stor ändring) följer nu sidans språk via `lib/in-language.ts` (läser `<html lang>`; svenska utan dokument, så servern och testerna är oförändrade).
- Inga felbesked som koden jämför har ändrats (`"Bodyn är för stor"`, `"404"`, `"csrf"`, `"busy"` är kvar). Serverns `throw` och konsolens loggar är kvar på svenska. Kontrollerat: typecheck, eslint, knip, vitest (1250), bygget.

### 2026-11-14 – Engelska: svenska texter i den engelska versionen

- Genomgång av koden och ca 70 sidor på en-GB (projektdokumentet `claude/oversattning-engelska-2026-11-14.md`). Rättat: avläsningskortets «Bricka» och sidtitel, remsan i Mina tävlingar (ny `my-places-en.ts`), sidfoten i arbetsytan, superadmins länkar och tävlingstyper, klubbsidans «Kontrollera alla kartor igen», inbjudan av flera adresser, gruppens publika sida, sidtitlar för opublicerade tävlingar, några felbesked, träningslägets Start/Mål/Passage och festens färgprov.
- Sparade namn ändras inte: färdiga arkmallar, läget «Från Purple Pen» och pappret visas på engelska i visningen (`lib/built-in-names.ts`, med test), och bara när namnet fortfarande är O-Tids eget. URL-parametern `klubb` och remsans platshållare (`{löpare}` m.fl.) är kod och rörs inte.
- Kvar: ett trettiotal felbesked som kastas i webbläsaren (t.ex. «Kartan kunde inte hämtas») är bara svenska. Kontrollbeskrivningarna följer beskrivningarnas språk. Kontrollerat: typecheck, eslint, knip, alla vitest (1241).

### 2026-11-14 – Arboga: passa in en äldre karta mot lasern, byta ut ett tema, förval efter terrängen

- Arboga (klubbens OCAD-karta, 12,7 km² mätt): kurvorna är inte ritade på lasern och hela kartan är skev lokalt (12 m i median). Ett förskjutningsfält ur höjdkurvorna ensamma förbättrar föremål som inte var med: branter 0,22 → 0,33 i lutning, punkthöjder 15 → 27 % inom 5 m från en laserkulle, grönt och byggnader likaså. Stenar går inte att verifiera mot lasern där (träff som slumpen).
- «Rätta kartan med passpunkter» har fått «Passpunkter ur lasern» (`terrainFitPlan`/`terrainNodeCost`/`terrainFitSolve`): kartans höjdkurvor passas in mot `hojd.png` del för del och noderna blir passpunkter för gummiduken. Den som får rita kan flytta objekten direkt i ett steg i stället för hundratals förslag.
- Kandidaternas rad har «Byt ut kartans objekt med samma symboler här»: kurvor mot nya kurvor, grönt mot nytt, i samma steg.
- «Tydligare kurvbild» väljer förval efter terrängen (`suggestedClear`: andelen kurvlängd på mark under 12 %): Arboga 0,47 ger hjälpkurvor 3, ringar 1, utjämning 4 (kartritaren där har 77 % av laserns hjälpkurvor mot 41–64 % i Stockholm).
- Lutningsstrecken följer med när kurvorna byts (`snapTicks`): varje streck flyttas till närmaste punkt på en ny kurva (inom 1,2 mm) och vrids lika mycket som kurvan vridits där; streck utan kurva intill tas bort.
- Verifierat: enhetstester, lint, typecheck; regeln för inpassningen körd på Arbogas riktiga data i webbläsaren (branter 0,22 → 0,31). Inte provat: panelerna i webbläsaren, och att skriva 30 000 flyttade objekt till en OCAD-fil (`OTID_OCAD_WRITE`).

### 2026-11-14 – Kartans märkning: ram, logga och ruta på kartor gjorda nya i O-Tid

- Ägaren: nya kartor ska märkas – ram för minsta A-papper (stående/liggande) i loggans färg, loggan, och en ruta i liten stil om att kartan är gjord med O-Tid (datum, geo-arbetarens version, inställningar), källorna, att den inte är kontrollerad i terrängen, och villkoren (eget bruk fritt; arrangemang kräver samråd med markägare och jakträttsinnehavare enligt SOFT, och klubb med karta över området kontaktas först).
- Nya symboler i O-Tids symbolset: 990 ram, 991 logga, 992/992.1 text; eget lager «O-Tid» som går att släcka. Märkningen läggs in med grundkartan («Lägg in»), en gång, i hörnet med minst innehåll; bara på kartor som har symbolerna (gjorda nya i O-Tid från och med nu).
- Mapper-skrivningen kan nu lägga till nya textobjekt (`omap-write`); OCAD kan det fortfarande inte.
- Verifierat: enhetstester (hela vägen till kartfilen och tillbaka), lint, typecheck. Inte provat i webbläsaren; loggan i kartan är ringen med «tid» i raka streck, inte loggans exakta bokstäver.

### 2026-11-14 – Fel: «karta.webp kunde inte skickas (400)» (Arboga)

- Geo-arbetarens avbildning byggs vid varje push och var nyare än webbservern, som inte tog emot WebP än; arbetaren fick då heller inte veta att jobbet var en etapp. Arbetaren skickar nu PNG när servern svarar 400 på en WebP-bild.
- Verifierat: typecheck och lint. Inte provat mot en äldre server.

### 2026-11-14 – Rita nordlinjer (601)

- Ägaren: «hur lägger man till meridianer?». Panelen «Magnetisk nord» har fått «Rita nordlinjer»: raka, parallella linjer över hela kartan som kandidater, i kartans egen riktning eller mot dagens magnetiska nord (WMM), 300 m emellan (sprint: 30 mm på kartan), en genom referenspunkten.
- `northLineSegments`/`northLineSpacing` i `@o-tid/map-file`; lagret «nordlinjer» föreslås symbol 601 (annars kartans första linjesymbol 601.x).
- Verifierat: enhetstester, lint, typecheck. Inte provat i webbläsaren mot en riktig karta. Omriktningen av hela kartan återstår.

### 2026-11-14 – Tydligare kurvbild (tre reglage) och färre punkthöjder som förval (geo-arbetaren 34)

- Mätt mot kartritarnas kartor över samma laser (Högdalen, Gömmaren, Djurgården): kartritarna svänger 12–27 % mindre på mark under 6 % lutning men lika mycket eller mer i brantare, har 41–64 % av laserns hjälpkurvor (helst där marken är en höjd i stort, få där kurvorna ligger tätt) och 49–453 slutna hjälpkurvor mot laserns 196–613.
- Ny panel «Tydligare kurvbild» under «3. Justera utan ny körning» (`clearContours` i `@o-tid/map-revision/base-map`, höjden ur jobbets `hojd.png`): mjukare kurvor på flack mark (aldrig mer än 1,25 m i höjd, ISOM § 101), färre hjälpkurvor, små ringar av hjälpkurva bort. 0–10, förval 5; ligger ovanpå «Lugna kurvor».
- Förvalen på de tre kartorna: svängarna på flack mark 43→37, 48→43 och 40→34° (kartritarna 33, 40, 34); hjälpkurvor 42→21, 108→60 och 62→37 km (kartritarna 17, 61, 40) med bättre träff (0,32→0,40, 0,47→0,56, 0,53→0,61); antalet punkter i kurvorna halveras.
- Punkthöjdernas förval sänkt (ägaren: «lite högt»): 1,2 m över omgivningen, 85 % av ringen lägre, 15 m emellan (förut 1 m, 80 %, 10 m), i reglaget och i geo-arbetaren (34). Gamla körningar ändras bara via reglaget; det gamla förvalet ligger vid 6–7.
- Grundkartan läses in med förvalen redan pålagda (höjden hämtas med de andra filerna, räknas i Workern), och panelen har knappen före/efter som växlar mellan laserns kurvor och de tydligare.
- Kontrollerat med appens egen läsning (`parseDxf` + `smallRingsToPoints`) på de tre kartornas filer: ringreglagets förval tar 94 av 156, 130 av 217 och 40 av 101 slutna hjälpkurvor (kvar 47, 71, 51; kartritarna 49, 453, 66).
- Verifierat: enhetstester (12 nya), lint, typecheck; regeln körd på de tre kartornas riktiga data i webbläsaren. Inte provat i panelen mot en riktig karta.
- Återstår: olika nivåer för olika delar av en karta (i dag styr lutningen och markformen, inte ett ritat område).

### 2026-11-14 – Bilderna att titta på som WebP (geo-arbetaren 33, migration 0122)
- Ägaren: «om det gör det snabbare är det bra». Geo-arbetaren gör om kartbilden, terrängskuggningen och reliefen till WebP med
  `cwebp` (paketet `webp` i geo-avbildningen); mätt på Ornö södra blir terrängskuggningen 0,75 MB i stället för 4,1 MB.
  Mätvärdena (fuktdjup, vegetationsklasser, berg, höjd) förblir PNG. Utan `cwebp`, eller om WebP inte blir mindre, skickas PNG.
- Migration 0122 (bara lättnad): underlagets typ prövas på formen i stället för en lista. Servern läser WebP-bildens mått
  (`webpDimensions`) bara för geo-arbetarens bilder; uppladdade underlag är PNG eller JPEG som förut.
- Verifierat: enhetstester mot huvuden skrivna av cwebp 1.2.1, integration `adr-0219-geo` (underlag med `image/webp`),
  geo-arbetaren mot en falsk server med riktig cwebp och utan. Inte provat: geo-avbildningens bygge med paketet, och en riktig körning.
- Gäller nya körningar och nya sammanläggningar; befintliga underlag ändras inte. Kräver serveruppdatering (migrering).

### 2026-11-14 – Förenkla de gröna ytorna (reglage)
- Ägaren: «ett reglage som generaliserar gröna ytor mer, så att en sån här form blir enklare redovisad». «Grönt med reglage» har
  «Förenkla formerna» 0–10 direkt under mängden (0 = som förut). Högre sluter vikar (5 m per steg), tar bort armar (3 m per steg)
  och små fläckar, fyller hål (250 m² per steg) och rätar kanten (`simplification`, `smoothMaskWide`, `fillHoles`). Gäller 406, 408
  och 410, som ligger kvar inuti varandra; öppen mark och undervegetation rörs inte. Utan ny körning.
- Verifierat: enhetstester (vik, arm, hål, fläck, stegen inuti varandra) och tid på en bild av Ornö södras storlek (cirka 10 s, som
  förut). Inte sett på en riktig karta: stegens mått är satta med omdöme.

### 2026-11-14 – Etapperna läggs ihop på geo-servern, och kartan öppnas fortare
- Ägaren: «det verkade som den andra tråden inte gjorde ihopläsningen på servern. jag skulle vilja att det var så». När den sista
  etappen i en delad körning är klar köar servern en sammanläggning (`map-project-geo-merge.ts`); geo-arbetaren 32 hämtar etappernas
  filer, klipper dem kant i kant och lägger ihop bilderna (`scripts/geo-merge.ts`). Kvar blir en körning och ett underlag per bild;
  etapperna tas bort och rutorna räknas på den sammanlagda. Går det fel står etapperna kvar. Äldre körningar: «Lägg ihop etapperna
  på servern» i jobbraden. Sjöar som klippts i snittet slås ihop när grundkartan läses in.
- Mätt i webbläsaren (Ornö södra): 17 underlagsbilder, 55 MB, hämtades om vid varje öppning (kartfilernas lager rymmer tre filer).
  Underlagen har nu ett eget lager i webbläsaren (120 filer, 600 MB), hämtas tre åt gången efter den första synken, de som visas
  först. Reglagens bilder (fuktdjup, vegetationsklasser, berg) är släckta från början; egna val sparas i webbläsaren per projekt.
  Jordarterna hämtas först när «Fukt med reglage» fälls ut.
- Verifierat: enhetstester (klippning, DXF, GeoJSON, PNG, ordning), integration `adr-0219-geo`, geo-arbetaren mot en falsk server.
  Inte provat: en riktig sammanläggning på geo-servern, och sidan i webbläsaren efter ändringen.
- Mindre bilder: se «Bilderna att titta på som WebP» ovan.

### 2026-11-14 – Ingen sankmark på sand och grus (SGU:s jordartskarta)
- Ägaren: «markfukten blir rätt hög … med flack mark (tror sandig) … synka mot jordartskartor». SGU:s öppna jordartskarta hämtas
  för rutan (`/sources/jordarter`, `OTID_SGU_JORDARTER_URL`) och sankmark på sand och grus (isälvssediment, svallsediment, klapper,
  flygsand, postglacial sand) tas bort; strandkärr inom 30 m från vatten blir kvar. Berg räknas inte som torrt (myrar i bergsvackor).
- Gäller i «Fukt med reglage» (kryssruta, förvald på), när grundkartan läses in (beskedet nämner hektaren) och i `apply_base_map`.
- Verifierat: enhetstester (klassning, regel, tolkning) och integrationstest (behörighet, kvot, sidor). Inte provat mot riktiga SGU.
- Ändringarna ligger i ADR-0219 (tillägg 2026-11-14).

### 2026-11-13 – Färg per symbol från symbollistan (kartprojektet)
- Ägaren: «byggnader är fortfarande gråa och jag skulle vilja kunna markera lager i listan och kunna justera färgen på dem».
  Varje symbolrad under Lager har en färgknapp («Färg för 521 Byggnad») och en kryssruta (Skift-klick markerar ett spann);
  dialogen har en rullista över kartans färger per färgplats (fyllning, kant …) och en ruta med färgen. Kartan ritas om direkt;
  Spara lägger bytena i projektet, Återställ tar bort dem. Samma byte kan göras på flera markerade symboler (521 och 521.1).
- Lagring: `map_project.symbol_colors` (migrering 0120, bara tillägg) = lista med symbolnummer, färg i filen (`from`) och kartfärg
  (`to`); sparas med samma PUT och behörighet som färgtabellen (ägarna) och uppdaterar `colors_changed_at`. Logiken
  (`withSymbolColorChanges`, `applyMapSymbolColors`) ligger i `packages/map-file/src/revision/symbol-colors.ts`.
- Följer med: i ritläget, i nya kartversioner och i banläggningens karta ur projektet (Mapper-filer, som färgtabellen;
  OCAD-filer skrivs inte än).

### 2026-11-13 – Synliga klipp i ritläget
- Ägaren: «när man klipper linjer så syns det inte på linjen att de blivit klippta». Efter «Klipp isär» (X) blir båda delarna
  markerade (flermarkering, «Ta bort 2 objekt») och de nya ändarna får rosa ringar med en lucka mitt emellan; de ligger kvar
  tills man klickar eller byter verktyg, och beskedet är «Linjen är klippt i två delar.». En markerad linje visar också sina
  ändpunkter med rosa romber (även vid flermarkering, högst 30 objekt). Rena funktioner i `map-project-cut-marks.ts`.
- E2E `kartprojekt-rita.spec.ts` uppdaterad (ny text, Escape efter klippet). Inte körd här.

### 2026-11-13 – Kartprojekt: bjud in utan e-post (klubbmedlemmar och länk)
- Ägaren: «man borde kunna bjuda in klubbmedlemmar i kartprojekt utan mejl». Under Medlemmar finns nu tre sätt: e-postadress
  (som förut), «Klubbmedlemmar» (sök på namn, välj roll, Lägg till; bara konton i en klubb som ägaren är med i, bara namn, aldrig
  e-post) och «Skapa länk» (roll Ändra, Föreslå eller Läsa, 14 dagar, kan användas av flera, kan tas bort; sidan `/kartlank#token=…`).
- Migration 0121 (`map_project_join_link`, bara hashen av nyckeln sparas). Samma behörighet som e-postinbjudan (ägarna); ingen
  ny rolltyp, men en länk ger aldrig Ägare. En länk slutar gälla om den som skapade den inte längre är ägare. Integrationstest
  `kartprojekt-klubbmedlemmar-lank.test.ts`.

### 2026-11-13 – Berg i dagen med reglage (geo-arbetaren 31)
- Ägaren: «borde hitta berg i dagen, t.ex. ute vid havet i Järflotta … ett reglage att klassa fler/färre områden som berg … standardläget ganska restriktivt».
  Geo-arbetaren 31 skriver bergbilden `berg.png` + `berg.pgw` (R ojämnhet i mm, G öppen = 128 + höjd över omgivningen i dm, B avstånd till vatten i m,
  255 = inget) som ett underlag (« – berg»). Panelen «Berg i dagen med reglage (214)» under «3. Justera utan ny körning» väljer ytor med mängd 1–10 (förval 3)
  i webbläsaren (`rock-choice.ts` i map-revision); «Läs in grundkartan» och `apply_base_map` använder regeln med förvalet i stället för berg.dxf:s berg
  (stenar och kullar står kvar; äldre körningar utan bergbild som förut). `berg.dxf` skrivs som förut.
- Inte provat mot riktig körning (Järflotta): reglagets gränser (ojämnhet 0,12 → 0,04 m, strand 0 → 40 m, höjd 1,5 → 0,3 m) är ägarens, inte inställda mot facit.

### 2026-11-13 – Om O-Tid och GitHub: vad som finns, stöd till servern

- Ägaren: «appen är gratis att använda men jag tar gärna emot bidrag till servern». Om O-Tid (sv/en) har ett avsnitt
  «Stöd servern» (`/om#stod`) med Swish (GitHub Sponsors öppnas senare för bidrag utanför Sverige; mejl så länge), och funktionslistan nämner banläggning, kartritning,
  grundkarta ur laser och AI-kopplingen. `.github/FUNDING.yml` ger Sponsor-knappen på GitHub.
- README börjar med vad som finns i appen nu och listar alla paket; repots beskrivning och ämnesord satta på GitHub.
- Kvar för ägaren: GitHub Sponsors, och repots beskrivning och ämnesord (inställningarna går inte att ändra härifrån).

### 2026-11-13 – Ortofoto från valfri WMS (kartprojektet)
- Panelen «Ortofoto från WMS» under «1. Hämta underlag»: adress (förval Göteborgs Stad, CC0), «Läs lagren», lager, upplösning
  (0,25–2 m), hela kartan eller etapp, «Hämta». Servern (`map-project-wms.ts`, `wms-capabilities.ts`, API under `sources/wms`)
  läser GetCapabilities (1.3.0, annars 1.1.1) och hämtar bildrutor (högst 4 000 pixel, högst 16 rutor, en per anrop) med
  världsfil; varje ruta blir ett underlag som «Tolka flygbild» kan läsa. Tillskrivningen står i underlagets namn.
- Skyddet mot interna adresser i `public-fetch.ts` (https, port 443, inga uppgifter, ingen omdirigering, alla adresser
  publika kontrollerade i anslutningens `lookup`, node:https i stället för undici som inte finns som beroende). Kvot som
  markfuktigheten. Ingen migration.
- Verifierat: enhetstester (skyddet, GetCapabilities, rutindelning, felstatus), integration `adr-0219-wms`, typecheck, lint, knip.
- Inte provat: mot den riktiga Göteborgs-tjänsten (inget nätverk i bygget). Servern ska stå utan utgående proxy för publika adresser.

### 2026-11-13 – Belagd yta ur laserns intensitet för sprintkartor (geo-arbetaren 30)
- Geo-arbetaren skriver `belagt.dxf` (lagret `belagd_yta_laser`) när jobbet har `paved: 1`: öppna 2 m-celler med mörk
  intensitet på markträffarna, gränsen anpassad till skanningen (`scripts/geo-paved.ts`). Mätt mot Bandhagen–Hagsätra:
  precision 0,75, täckning 0,52. Sammanfattningen har `pavedHa` och `pavedLimit`.
- Jämna kanter: masken sluts, jämnas ut (gaussiskt, 1,5 celler) och konturen dras vid 0,5 mellan cellerna
  (`scripts/geo-paved-contour.ts`); sedan räta vinklar kring en huvudriktning och rektanglar för kompakta små ytor
  (`scripts/geo-paved-generalize.ts`), med skydd per ring och på helheten (ringarnas yta inom 10 % från maskens).
- Webben (guiden och laserpanelen) och AI-kopplingen sätter `paved: 1` som förval på sprintkartor.
- Grundkartan: filen läses in som ytor med kvarteren som hål och föreslås som 501 (ISSOM 529), inget på skogskartor. Finns
  filen får OpenStreetMaps gator och gångvägar ingen yta med antagen bredd; mittlinjerna följer med utan förslag.
- Verifierat: enhetstester (regeln på konstgjort rutnät, lagerregeln, sammanslagningen), typecheck, lint, knip. Inte provat:
  en riktig körning på geo-servern.

### 2026-11-13 – För stora laserkörningar delas i etapper
- Ägaren 2026-11-13 (hela Järflotta, 30 km², dog två gånger; norra halvan, 15 km², gick på tre minuter): `createGeoJob` delar
  en klippruta över `OTID_GEO_SPLIT_KM2` (förval 16 km², 0 = aldrig) i lika remsor tvärs över den längre sidan, högst åtta.
  Varje etapp blir ett eget jobb ("… – etapp 1 av 2") med rutorna som når den och körs i tur och ordning; `request.split`
  håller ihop dem. Etapperna räknas som en körning mot gränsen för samtidiga körningar, och "Ta bort äldre körningar" behåller
  alla etapper av den senaste klara. Webben och AI-kopplingen säger att området delats.
- Verifierat: lint, typecheck, integration `adr-0219-geo` (nytt fall), `adr-0219-ai-laser`, `adr-0219-geo-server`.
- Inte verifierat: hur skarven mellan två etapper ser ut i en verklig körning (kurvor och vegetation räknas med geo-arbetarens
  marginal, men resultatet är inte granskat), och att grundkartan läggs in utan dubbla linjer i skarven. En ruta som når två
  etapper hämtas och räknas mot kvoten två gånger. Etapperna är delkörningar, inte delområden i lagret Etapper.
- `test/print-layouts-golden.test.ts` faller här också utan den här ändringen; inte undersökt.

### 2026-11-13 – Radera kartprojekt och visa bara aktiva (ingen migration)
- Ägaren: «man behöver kunna radera kartprojekt och välja att bara visa aktiva». `DELETE /api/organizer/map-projects/[projectId]` (`deleteMapProject`, bara ägaren, samma `manage`-prövning som att avsluta): allt som hör till projektet tas bort i en transaktion med `purgeRows` (som när ett konto tas bort), filerna släpps direkt (`otid_map_content_release`, kvoten minskar), `race_map_project_link` försvinner och banläggningen behåller sin kartfil. Kartversioner i klubbarkivet rörs inte. Pågående laserkörningar/kartjobb (QUEUED/RUNNING) hindrar (422 `MAP_PROJECT_BUSY`); inget avbryts åt användaren. Vanlig radering, ingen papperskorg.
- Listan: bara öppna som förval, «Visa avslutade (n)» (localStorage), sorterad på senast använt (`lastActiveAt`), sökruta över 10 projekt. Projektsidan: avsnittet «Radera projektet» med andra steget i sidan. Integritetstexten har en rad om kartprojekt.
- Verifierat: integration `kartprojekt-radera` (4 fall). Inte provat i webbläsare eller med Playwright.

### 2026-11-13 – Steg L4: när ett kartprojekt senast användes (migration 0119)
- `map_project.last_opened_at` sätts i `requireMapProjectForAccount`, som all åtkomst med behörighet går genom (webben,
  AI-kopplingen, export): högst en gång i timmen per projekt och bara om raden inte är låst (`skip locked`), så att en läsning
  aldrig väntar på en ändring. Den som nekas märker inte projektet. Kontots lagringsöversikt visar "Senast öppnat".
- NULL = inte använt sedan kolumnen kom till; arkivet (L5) ska då räkna från projektets senaste ändring.
- Verifierat: lint, typecheck, test, hela integrationssviten mot PostgreSQL 16 (nytt fall i `adr-0219-geo`).

### 2026-11-13 – Steg L2–L3: vad som tar plats och rensning av körningar
- L2: Mitt konto har avsnittet "Lagring för kartfiler" (`/api/account/storage`): använt mot gränsen och en rad per kartprojekt
  med laserkörningar, underlag, resultat och grundfil, störst först, plus "Övrigt". Superadmin ser samma för ett konto ("Visa
  lagring", `/api/superadmin/accounts/[accountId]/storage`). Ett innehåll räknas till den som laddade upp det och till ett
  enda ställe (körningen före underlaget, resultatet och grundfilen), som kvoten.
- L3: "Ta bort äldre körningar" på kontosidan (`POST …/geo-jobs/prune`): avslutade körningar som kontot får ta bort, med
  filer och underlagsbilderna de gav, utom projektets senaste klara. Misslyckade och avbrutna körningar lämnar inga
  resultatfiler (ADR-0224 beslut 8). En körning som föll på serverns fel (`result.fault = SERVER`: geo-servern tystnade,
  resultatet gick inte att skicka eller spara) räknas inte mot laserkvoten.
- Verifierat: lint, typecheck, test, integration `adr-0219-geo` (nytt fall) och nio andra filer som rör körningar, kopplingen
  och superadmin, `organizer-roles` mot PostgreSQL 16. `adr-0189-anonymisering` föll en gång i den samlade körningen och gick
  igenom ensam, med och utan ändringen. Inte provat i webbläsare eller med Playwright.
- Kvar: serverfelet känns igen på felets text (arbetaren säger inte själv vems felet var); knappen finns bara på kontosidan,
  inte i projektets laserpanel.

### 2026-11-13 – Egna gränser per konto och listan "nära gränsen" hos superadmin (migration 0118)
- Ägaren 2026-11-13: alla ska inte få stora konton; superadmin höjer (eller sänker) enskilda. `user_account.map_quota_mb` och
  `geo_tiles_per_month` (NULL = förvalen `OTID_MAP_QUOTA_ACCOUNT_MB` och `OTID_GEO_TILES_PER_MONTH`) går före förvalet i
  `storeMapContent`, återställningen, kontosidans visning och `createGeoJob`.
- Superadminsidan: avsnittet "Lagring och laserrutor" med serverns totala kartlagring, förvalen och konton som använt minst
  70 % av en gräns eller har egna gränser (närmast gränsen först); "Gränser" på varje konto. Åtgärden `SET_ACCOUNT_LIMITS`
  kräver skäl och loggas med från/till; superadmin får sätta sitt eget konto. ADR-0189 tillägg 2026-11-13.
- Verifierat: lint, typecheck, test (contracts, database, web), integration `adr-0172-accounts` (nytt fall) och `adr-0219-geo`
  (egen laserkvot) mot PostgreSQL 16. Inte provat i webbläsare eller med Playwright.
- Kvar: larm till superadmin när ett konto når gränsen. Fortsättningen är PLAN.md steg L (L1 klar) och ADR-0224 (arkiv
  för vilande kartinnehåll, beslutad av ägaren 2026-11-13, inte byggd).

### 2026-11-12 – Användartestet 2026-11-12, tredje omgången: bokstäver, lösenord, arkivering (migration 0113–0115)
- Gafflingar: bokstaven hör till alternativet (ADR-0175 tillägg b och c). Tas ett alternativ bort står de andra kvar (lucka
  tillåts), nytt alternativ får en oanvänd bokstav; bara den vars bokstav försvinner byter variant och står med namn, före
  och efter i besked och historik. Gäller tävlingen, stafetten och banläggningen (bokstäverna sparas i dokumentet och i
  O-Tids .ppen); Överför till tävlingen visar berörda löpare och kräver bekräftelse. Gamla dokument ändras inte.
- Konto: lösenordet skrivs två gånger. Bekräftelselänken i webbläsaren som registrerade (kaka bunden till registreringen,
  en timme) bekräftar utan nytt lösenord; annars som förut (ADR-0205 beslut 11–13). Migration 0115.
- Superadmin: Bekräfta adressen i appen (VERIFY_EMAIL, skäl krävs, loggas; serverkommandot loggas också).
- Ledarflödet: en Träning med arrangörsklubb läggs i klubbarkivet automatiskt när den är klar (förval, rutan kan kryssas
  ur, aldrig två gånger, inte igen efter Ta ur; 0113), arkivposten sparar planens personer (0114), Hämta ur arkivet i
  veckan och Kopiera upplägg från termin (ledare följer med, övriga uppgifter utan person, inga mejl).
- Verifierat: lint, typecheck, knip, enhetstester, hela integrationssviten, ett nittiotal Playwright-tester lokalt.

### 2026-11-12 – Användartestet 2026-11-12: första intrycket, resten av block 1 och ledarflödet
- Första intrycket: Träning är förval, en bana utan klass får en klass i Träning, klockslag som 0725/7.25/18 tolkas
  (`normalizeClock`), kontomenyn finns i arbetsytan, Till startlistan visas bara när den är publicerad, superadminlistan
  säger Obekräftad adress, klubbnamn föreslås i befintlig stavning, demotävlingen är en Träning.
- Block 1: utskriftens rubrik är tävlingens namn, gafflingssättet syns i banläggningen, LÅNAD BRICKA? vid bricka som en
  annan löpare haft, och `natt-gaffling-masstart.spec.ts` (fulgaffling, masstart, direktanmälan, okänd bricka).
- Ledarflödet: träning i en klubbs grupp får klubben som arrangör direkt; ansvarig och uppgift mejlas (konto eller inte),
  uppgifter kan ändras (PUT, klubbens ledare); en ledare vald ur klubbens bekräftade lista gäller direkt, en skriven adress
  väntar som förut; klubbytan kan ta namnet från Eventor (PATCH, klubbens administratör); länk tillbaka till gruppen.
- Behörigheter: nya vägar står i rolltabellens test; okänd bricka mot befintlig anmälan kräver fortfarande ADMIN.
- Inte byggt (kräver migration, se `docs/plan-ledarflode-2026-11-12.md`): automatisk arkivering, personer vid kopiering.
- Verifierat: lint, typecheck, knip, enhetstester, hela integrationssviten, 60-tal Playwright-tester lokalt mot bygget.

### 2026-11-12 – Användartestet 2026-11-12, block 1: rättad kontrollkod i ett gafflingsalternativ
- Fel: en rättad kod i ett alternativ (E 64 → 65) gav alla med AE/BE nya varianter, trots tryckta kartor med koden.
- Regel (`forkingVariantCodeMap` i domänen, tillägg 2026-11-12 i ADR-0175, domain-rules): kontrollföljden som finns kvar
  följs under ny kod; annars behålls koden när den finns kvar, ingen annan följd flyttat dit och gafflingspunkterna är av
  samma slag. Bara den vars kod försvinner får ny variant. Avlästa räknas om mot kodens nya följd.
- Beskedet räknar bara koder som försvinner och säger vilka varianter som får ändrade kontroller (`changedCodes`, sv/en).
- Stafettsträckor oförändrade (följer bara kontrollföljden; samma fel finns där, inte rättat).
- Verifierat: lint, typecheck, enhetstester, integrationstester för gafflingar och banredigering (se slutrapporten).
- A: direktanmäld i en masstartsklass får masstartens tid (`massStartForNewEntry`) i avläsningsvyn med/utan nät (paketets
  `massStarts`) och kontrollvyn; utan nät sparas varianten när avläsningen kommer efter anmälan. Minutstart oförändrad.
- B: kontrollvyns granskning visar löpare, klass, bricka och resultat, varnar och kräver kryss; servern kräver
  `replaceExistingResult` (annars RESULT_EXISTS); historiken säger bricka före/efter och ersatt resultat (auditpost).
- C: koppling i båda vyerna bedöms mot varianten stämplingarna passar (kontrollvyn bytte inte förut); bytet syns i besked,
  granskning, deltagarkort, historik och deltagarlistan. Känd bricka byter aldrig variant (fel karta som förut).
- D: förslaget säger varianten; anmälda med just den varianten först och märkta, i avläsningsvyn och kontrollvyn.
- Verifierat: lint, typecheck, enhetstester, knip, integrationstester (`anvandartest-*`). Playwright inte kört (ingen Docker).

### 2026-11-12 – Användartestet 2026-11-12, block 1: speaker, startsätt, kvar i skogen; veckans målning
- Speakerns "Senast i mål" ordnas och visas på ankomsttiden (som Live), inte på senaste revisionen; en omräkning flyttar ingen.
- Deltagarkortet visar klassens verkliga startsätt (`classStartMethod`), t.ex. Masstart i stället för Minutstart.
- Kvar i skogen: lottad starttid framåt i tiden ger "Inte startat" (`remainsInForest`/`awaitingScheduledStart` i domänen);
  avläsning, radiostämpling (`radioPunched` i rapporten) och registrerad start räknas alltid. Speakern, kontrollvyn och listan.
- Startsidan: veckans målning av Emm Berring (sju liggande, byte natten mot måndag svensk tid, `weekly-painting.ts`,
  bilder i `apps/web/public/malningar/`), texten och länken till portfolion i startsidans sidfot. Bara startsidan.
- Verifierat: lint, typecheck, knip, alla enhetstester och berörda integrationstester på den sammanslagna koden. Inte körd
  här: Playwright (`startsida.spec.ts` är uppdaterad). Kvar i block 1: okänd bricka (masstart, varning, variant).
- Underlag och hela listan: projektdokumentet `utvecklingslista-2026-11-12` (användartestet).

### 2026-11-12 – Användartestet 2026-11-12, block 2: fel som stoppar användaren
- Import (EntryList/StartList) matchar handskapade klasser på namn (`import-class-match.ts`, Eventor-synkens regel);
  saknade klasser avvisas med 422 `CLASSES_MISSING` i stället för 500. "Kan redan vara sparad" visas bara vid nätfel.
- Inbjudan med obekräftad adress: sidan säger vad som saknas och erbjuder bekräftelsemejl; inbjudningslänken bekräftar
  INTE adressen (bedömt osäkert, tillägg 2026-11-12 i ADR-0206). Nekad tävlingssida skiljer inte inloggad, utan behörighet
  och obekräftad adress.
- Fest: startfälten är tomma tills starten är sparad. Inloggning: tillbaka till sidan man var på (`safe-return.ts`).
- Rutter: en GPX som inte täcker någon sträcka ger en upplysning med ruttens och loppets tider.
- Verifierat: lint, typecheck, enhetstester och berörda integrationstester. Playwright körs i CI.

### 2026-11-11 – Hyggen från Skogsstyrelsen efter ålder, fyll, parallell och mätning
- Skogsstyrelsens utförda avverkningar hämtas för grundkartans ruta och delas in efter ålder (färskt 403, sly 407, ungskog
  406, kant 416); laserns grönt tas bort i hyggen som är nyare än skanningen (skanningsdatum ur Lantmäteriets sökning).
- Skogsstyrelsens kartbilder som underlag (hyggen, anmälningar, nyckelbiotoper, trädhöjd); hyggen med reglage för åldern;
  beståndsgränser ur lasern i fyra nivåer i «Grönt med reglage».
- Ritläget: fyll yta eller gör kant (Skift+F), parallell linje (Skift+V), längd och yta för det markerade under kartan.
- Verifierat: enhetstester, integrationstester för geo, E2E geo och rita (falska Skogsstyrelsen). Inte provat mot riktiga
  Skogsstyrelsen (tjänsten nåddes inte härifrån).

### 2026-11-11 – Stenar, berg i dagen, brant i överkanten, generalisering, provruta, grönt med reglage, rektangel
- Geo-arbetaren 7: stenar (204/205) och berg i dagen (214) ur markrastret (`berg.dxf`), branternas linje i överkanten,
  vegetationsklasserna som underlag. Kandidaterna ur lasern generaliseras efter normen före Lägg in (kan slås av).
- Provruta 250 × 250 m vid «Kör om» (mitten eller en etapp), med bara rutorna som når den. «Grönt med reglage» och «Fukt
  med reglage» delar en panel för underlag med reglage (`map-project-raster-panel.tsx`).
- Ritläget: rektangel med räta vinklar (Skift+W), duplicera (Skift+D); fingret flyttar något markerat först efter 250 ms.
- Verifierat: enhetstester (web, map-revision), typecheck, lint, knip, E2E geo, underlag, rita, rekning, banläggning mobil.
  Inte provat: stenar och berg i dagen mot riktig karta; stigar ur lasern skjuts upp.

### 2026-11-11 – Tomter ur OSM och marktäcket, fukt med reglage, diken ur terrängformen
- Tomtmark (520) ur OpenStreetMaps bostadsområden, marktäckets låga bebyggelse och ringar kring hus utanför dem, i tre lager.
- Geo-arbetaren (version 5) skriver fuktdjupet (`fuktdjup.png`, höjd över fuktstråk i 2 cm-steg) och reliefen (`relief.png`)
  som underlag, och diken ur markrastret (`diken.dxf`): raka smala sänkor → 305, krokiga där det är fuktigt → 306.
- Panelen «Fukt med reglage»: gränserna för blött och fuktigt och minsta yta dras i webbläsaren; kandidaterna räknas om direkt.
- Verifierat: enhetstester (diken, fuktdjup, tomter, grundkartan), typecheck, lint, knip, E2E `kartprojekt-geo` (det falska
  markrastret har ett dike). Inte provat: riktiga diken; på Kungshatt-provrutan hittas inga raka diken med förvalen.

### 2026-11-11 – Grundkartan G3: kurvorna fogade och små slutna kurvor som punkthöjder
- DXF:ens höjd läses; kurvor och formlinjer fogas över laserrutornas skarvar per lager och höjd (`joinSeams`).
- Små slutna kurvor under ISOM 2017-2:s minsta mått (kulle 0,9 × 0,6 mm, grop 1,1 × 0,7 mm, formlinje 1,1 mm), med 20 %
  marginal för generalisering, blir små kullar (109) eller gropar (111) efter omgivningen (`smallRingsToPoints`).
- Lager efter källa: ägaren valde att kandidatraden före Lägg in räcker.
- Verifierat: enhetstester (map-revision, web lib), typecheck, lint. Kungshatt-provet 1:10 000: 6 nya små kullar.

### 2026-11-11 – Grundkartan efter ägarens första prov på servern
- Orsaken till «underlaget skars inte» och klumpiga branter: servern körde en gammal geo-avbildning. Nu har arbetaren en version
  (`GEO_WORKER_VERSION` 4); en äldre får inga jobb och dess server tas bort och skapas ny i nästa varv, utan Hetzner för hand.
- Karttapullautin: enkla val (färre/normal/fler) för branter, kurvor, knollar, grönt och undervegetation, `topweight` och
  `greenscale` under Avancerat; «Kör om med andra inställningar» (`rerunOf`) med samma rutor, område och extra källor.
- Grundkartan: fuktigheten följer med också med marktäcket; opasserbar brant kortare än två taggar blir brant; UGLY-knollar
  får inget förslag; grönt blockeras i sluttningar över 35°; tomter (`tomtmark` → 520) inom 20 m från hus upp till 400 m².
- Kandidatraden under kartan: lagren med symbol och antal går att välja bort, Lägg in, Lämna som förslag, Dölj, Byt symboler.
- Ortofoto: en bild som Lantmäteriet nekar (troligen historiska ortofoton, en egen produkt på Geotorget) säger det.
- Verifierat: typecheck, lint, knip, enhetstester (web, map-revision), integrationstester för geo, E2E geo, underlag, rita.
  Inte provat: riktiga historiska ortofoton, tomterna mot riktiga hus.

### 2026-11-10 – Grundkartan G8: källorna utöver lasern, första försöket (marktäcke, OSM, flygbild, fallhöjd, byggnader)
- Ägaren: ingen grundkartefil finns; underlaget är öppna data, OSM, Karttapullautin och flygbildstolkning. «Prova 1–5.»
- Marktäcke och Byggnad: lasersökningen söker också `stac-vektor`; jobbet får `extras`, geo-arbetaren hämtar zip-filen genom
  servern (`/laser/x<n>`), packar upp och läser GeoPackage (`scripts/geo-gpkg.ts`) inom klipprutan → `marktacke.geojson`,
  `byggnader.geojson`. En produkt kontot inte kommer åt hoppas över. Läsningen är provad för hand på den riktiga filen för
  Ekerö (327 objekt i rutan på 24 ms); filen ligger inte i repot (testet bygger en likadan).
- Grundkartan (`lib/map-project-base-map.ts`): jobbets delar och OpenStreetMap för rutan slås ihop utan dubbletter.
- Branterna: `lasclip` skriver ett markraster (1 m); fallet över varje linje avgör 201, 202 eller ingen brant. På testrutan:
  9 opasserbara (476 m) och 10 branter (84 m), största fallet 12 m över ±3 m. Terrängskuggning ur samma raster som underlag.
- Flygbildstolkning (`lib/map-project-photo-interpret.ts`, panelen «Tolka flygbild»): bara prövad på en konstruerad bild.
- Verifierat: enhetstester, integrationstest, E2E `kartprojekt-geo` (falska Lantmäteriet med zip och GeoPackage).
  Inte provat: riktiga `stac-vektor`, riktiga flygbilder, geo-avbildningen på servern.

### 2026-11-10 – Grundkartan G2b: kandidaterna med sina symboler, inlagda i ett svep
- Kandidaterna från en inläsning (grundkartan, en baskarta) ritas av kartans Worker med sina symboler ovanpå kartan, i stället
  för orange konturer; «Dölj på kartan» gömmer dem en stund för att jämföra.
- «Lägg in N objekt i kartan» (den som får ändra): alla blir egna ändringar i en grupp (`commitMany`), sparade en gång;
  Ångra tar bort alla igen. Historiken räknar en grupp som ett steg och kapar den aldrig mitt i (`history.ts`). Kön till
  servern skickas i delar om högst 200 ändringar och 2,5 MB (`sendBatch`), så att stora kurvor ryms. «Lämna som förslag» är kvar.
- Rättat under arbetet: en tom kandidatlista var en ny lista vid varje ritning och fick kartan att ritas om i en slinga.
- Verifierat: enhetstest (historikens grupper, delarna till servern), E2E `kartprojekt-underlag` (lägg in, ångra), `-geo`,
  `-rita`. Inte prövat: tusentals objekt i en riktig webbläsare.

### 2026-11-10 – Sax, vänd riktning och pipett; verktygsspalten i två kolumner (steg K8)
- Klipp isär (X): ett klick på en linje delar den där (vid en brytpunkt eller på sträckan); den andra delen blir ett nytt
  objekt, ett steg att ångra. Vänd riktning (V) för den markerade linjen eller alla markerade linjer (branters taggar byter
  sida). Pipetten (D) gör det markerade objektets symbol till den valda. Alla tre har knapp, tangent och förklaring.
- Klickverktygen ligger i `map-project-click-tools.ts` (editorfilen hålls under 800 rader); spalten har två kolumner i datorn.
- Verifierat: enhetstest (klipp, vänd, hopslagning igen), E2E `kartprojekt-rita`. Två tester föll i en hel körning och gick
  igenom ensamma och upprepade (delområdestestet är känt ostadigt vid första körningen).

### 2026-11-10 – Grundkartan ur laser, G2 och G4: allt på en gång, branterna som linjer
- «Läs in grundkartan» på ett klart Karttapullautin-jobb läser in alla delar tillsammans som kandidater (kurvor, stödkurvor,
  branter, knollar, vatten, våtmarker, vegetation), med brantlinjerna i stället för de korta strecken när de finns.
- Branterna (`scripts/geo-cliffs.ts`): på testrutan blir 8 129 streck 14 linjer (515 m). Källkoden säger att nedför är till
  vänster om varje streck; kontrollerat mot höjdrastret (99,8 % av strecken). Linjerna vänds så att nedför är till höger, där
  brantsymbolens taggar ritas (mallens `tag`), kontrollerat mot höjdrastret (över 90 % av sträckorna).
- Verifierat: `geo-real.test.ts` (riktiga streck, höjdraster och syntetiska fall), enhetstest för valet av filer, E2E
  `kartprojekt-geo`. Inte provat: på geo-servern. Linjerna är kantiga (1 m-raster) och kan göras mjuka i ritläget.

### 2026-11-10 – Kartans färgtabell i ritläget (F1)
- Ägaren: "ställa in färger i kartan … färgtabell". «Kartans färger» under Lager visar filens färgtabell i ritordning; CMYK
  ändras i procent och kartan (och symbolrutorna) ritas om direkt. Ägarna sparar; ändringarna ligger i projektet
  (`map_project.colors` och `colors_changed_at`, migrering 0112, bara tillägg) och grundfilen ändras aldrig.
- Ny kartversion: färgerna skrivs i Mapper-filen som ett eget steg efter objekten (`applyMapColors`: bara `<color>`-raderna
  byts, filen läses om och allt annat ska vara som förut). Bara ändrade färger räcker för en ny version.
- Verifierat: enhetstest på en riktig Mapper-fil, integrationstest (rättigheter, vy, ny version, återställning), E2E.
- Inte byggt: OCAD-filer (vägras med besked), färgerna i serverns egna bilder och jobb, färdiga uppsättningar och ordning.

### 2026-11-10 – Verktygsspalten: förklaringar, en symbol per kommando, slå ihop linjer, byt symbol på flera (steg K8)
- Ägaren: "en förklaring till symbolerna när man drog med musen över", "en symbol för alla snabbkommandon", "hur man slår ihop
  linjer, hur man byter egenskaper på flera". Spalten byggs nu ur en beskrivning (`map-project-rail-tools.ts`); förklaringen
  visar namn, tangent, vad verktyget gör och, när det är grått, vad som behövs.
- Slå ihop (`lib/map-project-join.ts`): linjer med samma symbol kedjas där ändarna möts (0,3 mm), vända åt rätt håll med
  kurvor, hörn och luckor rätt; två markerade binds alltid ihop. Byt symbol på flera: alla markerade med samma form.
  Båda är ett steg att ångra. Markeringen står kvar när en symbol väljs i panelen.
- Verifierat: enhetstest för hopslagningen, E2E `kartprojekt-rita` (alla tio, ett nytt). Inte byggt: klipp isär, vänd
  riktning, rektangel, duplicera, fyll, pipett (inlagt i PLAN.md), och färger/färgprofil (reds ut med ägaren).

### 2026-11-10 – Grundkartan ur laser, G1: klippt till kartan, vattnet, rätt lager
- Ägaren: resultatet blev «helt knas» (våtmark över sjön, inte klippt, kandidater i fel lager). Laserrutorna klipps nu till
  kartans område eller etappen med 50 m marginal (`tools/lasclip`, Rust, byggs in i geo-avbildningen; `clip` i jobbets JSON,
  ingen migrering). Jobbraden visar «Klippt till området, B × H m».
- Vattnet: Karttapullautin säger inte var sjön är, så den blev blöt mark (439 ha → 37 ha på hela Kungshattsrutan) och öppen
  mark (103 → 43 ha). `lasclip` skriver ett raster med mark- och vattenpunkter; `geo-water.ts` gör ytor av luckorna i marken
  som har vattenpunkter (öar som hål) → `vatten.geojson` (301), och fuktigheten och vegetationen undantar vattnet.
- Lagren: `contour_intermed` är varje kurva på halva ekvidistansen (inte stödkurvor) och hoppas över; `cliff4` → 201,
  `uglyudepression` → 111. Formlinjernas val heter det de gör; de elva inställningarna har förval och riktning.
- Verifierat: `geo-real.test.ts` på riktig laserdata och Karttapullautins riktiga resultat (ett test per lagertyp), samma
  test körde hela kedjan lokalt med byggd Karttapullautin 2.15.4 och lasclip; integrationstestet och E2E `kartprojekt-geo`
  (falska verktyg). Inte provat: den ombyggda geo-avbildningen på geo-servern.

### 2026-11-10 – Karttapullautins inställningar i formuläret, och ortofotots besked
- Ägaren: "kan man göra inställningar i Karttapullautin innan körning?" Formuläret hade bara ekvidistans och formlinjer. Nu finns
  "Fler inställningar i Karttapullautin" med de elva övriga som API:t redan tog emot (kurvornas utjämning och formrikedom,
  knollar, branternas trösklar, öppen mark, grönt, undervegetation). Tomt fält = förvalet. Jobbraden visar vilka som användes.
- Hjälptexten säger att hela laserrutorna bearbetas (de klipps inte till kartans område än; inlagt i PLAN.md).
- Ortofoto: en bild som inte gick att lägga till sägs nu i panelen, och beskedet efter en lyckad hämtning säger var underlaget
  ligger och hur det tänds.
- Verifierat: enhetstest för fälten, E2E `kartprojekt-geo` och ortofotot i `kartprojekt-underlag`.

### 2026-11-10 – Ritlägets gränssnitt, R3b: markera flera med en ruta (steg K8)
- Ett drag med musen på tom karta i Redigera ritar en ruta som markerar det den rör vid (`boxTest` i `map-revision/hit.ts`,
  frågan `box` till Workern); en yta som bara omsluter rutan följer inte med, och inte låsta eller släckta lager. Skift+klick
  lägger till eller tar bort ett objekt.
- Markeringen (`use-map-project-multi.ts`): dra inne i rutan flyttar allt, dra strax utanför ett hörn vrider allt runt mitten
  (markören blir en böjd pil och tipset säger det), Delete tar bort allt. Varje objekt blir en egen ändring med samma grupp,
  och gruppen ångras och görs om i ett steg (`HistoryStep.group`).
- Kartan flyttas med mellanslag nedtryckt och drag, två fingrar på styrplattan eller fingret i telefonen. Ett kort tryck på
  mellanslag öppnar hjulet som förut. Tangenterna är utbrutna till `use-map-project-shortcuts.ts`.
- Verifierat: enhetstester (rutan, vridningen), E2E `kartprojekt-rita` (nytt flöde: ruta, flytta, ångra, vrid, Skift+klick, ta bort,
  mellanslag).

### 2026-11-10 – Ritlägets gränssnitt, R2a (steg K8)
- Tangenterna under vänster hand (`lib/map-project-keys.ts`, läser tangentens plats): Q Redigera, W Rita, Skift+E Cirkel, A Lägg
  till punkt, S Ta bort punkt, Skift+A Gör mjuk, Skift+S Förenkla, C byt symbol, R kollad, Z/Skift+Z ångra och gör om. De gamla
  E, P och O gäller inte längre. Dialogen Tangenter (längst ned i verktygsspalten) byter tangent, säger vilket kommando som
  tappade sin, och sparar i webbläsaren.
- Nya verktyg Lägg till punkt och Ta bort punkt (ett klick, även på ett omarkerat objekt), Cmd/Ctrl+klick i Redigera gör båda,
  Backsteg tar bort sista punkten vid ritning (`lib/map-project-point-edit.ts`).
- Symbolrutorna: ett enda rutnät utan rubriker, 30 px, nio i bredd; hela ISOM syns utan att rulla.
- Verifierat: enhetstester för tangenterna och punktklicken, E2E `kartprojekt-rita` (nytt flöde för tangenter och punkter).

### 2026-11-10 – Ritlägets gränssnitt, R1 (steg K8)
- Ägaren: menyerna överst och högerspalten tog för mycket plats, symbolerna hade mycket vitt och gick inte att visa hela. Ny
  uppställning: verktygsspalt med ikoner och tangenten i hörnet till vänster (`map-project-tool-rail.tsx`; rad överst i telefonen),
  en smal rad överst, panelen i fyra flikar (Symboler, Lager, Granska, Bearbeta; innehållet står kvar vid flikbyte), statusrad
  under kartan med det markerade objektets knappar och tipset, och "Bara kartan" (§) som gömmer spalten och panelen.
- Symbolerna: tätt rutnät (förval) efter normens grupper, de senaste överst med siffran, numret och namnet när musen står över.
  Symbolraden överst är borttagen. Symbolbilderna ritas i 64 px över 5 mm (förut 32 px över 8 mm), så de fyller rutan.
- Hjälp i ritläget (ny vy `MAP_EDITOR`, `help-map-project-sv/en`): Så tänker du i ritläget, Släcka, tona och låsa lager, Punkter,
  tangenter och hjulet.
- Hjulet är litet och ihåligt som i Mapper (152 px, hål på 72 px, ikoner i stället för text); kartan syns och nås genom hålet.
  Sparandet överst är en prick (fylld = sparat, tom ring = väntar) och en varning i text först utan nät, vid fel eller när
  ändringar väntat i 20 s.
- Verifierat: `pnpm lint`, `typecheck`, `lint:dead`, `test` (web), E2E `kartprojekt*` och `ai-koppling` (flikarna klickas i testerna).
- Kvar: R2–R5 i PLAN.md. Tangenterna (E, P, O, 1–9) är oförändrade tills R2.

### 2026-11-10 – Översynen: E, D och F (Sonnet 5.5)
- E: importen, fastställda resultat, integritetssidan, godkännandet av AI-koppling, gästraden, sidtitlar och statusnamnen i deltagarpanelerna på
  engelska (nya `import-admin-sv/en`, `ai-en`, `privacy-en`). E1: en språkhjälpare (`languageOfRequest`). E2: språktestet läser `*-en.ts` ur katalogen.
  E4: `language-coverage.test.ts`. E3 (en engelsk fil per svensk) är inte gjord.
- D1: `swedishToday` i domain; fem UTC-datum rättade. D2: datum och tal i ca 25 komponenter följer språket (`useLocale`); datumfältets platshållare.
  D3: `fest` startar i går, `listor` hoppas över 00:00–00:50.
- F: nio döda texter och sju till borttagna (resten av listan i översynen var falsklarm), `unused-keys.test.ts` ser nu även nästlade nycklar och
  nycklar som finns på båda språken. Döda CSS-klasser och knip-undantagen borta.
- Verifierat: `pnpm lint`, `typecheck`, `lint:dead`, `test`, integration (klubbarkiv, kartprojekt, terminsplanering, demoläget), E2E 29 av 32 (3 beror på
  docker eller kartrendering i den här miljön).

### 2026-11-09 – Magnetisk nord, del 1 (ADR-0223)
- World Magnetic Model 2025 i `@o-tid/map-file` (kontrollerad mot pygeomag). Ny karta: tomt fält ger dagens missvisning i
  områdets mitt, och formuläret visar förslaget. Kartredigeraren visar under "Magnetisk nord" kartans missvisning, dagens och
  skillnaden.
- Verifierat: enhet `map-file/wmm`, integration `adr-0219-ny-karta`, E2E `kartprojekt-rita` (ny karta).
- Del 2, att rikta om kartan, kräver att grivationen skrivs tillbaka i kartfilen; väntar på ägaren (ADR-0223).
- Engelska del 36: Google-flytten; hela appen finns nu på engelska.
- Terminsplaneringen: kartan som valdes i planen står först under "Välj karta från klubbarkivet" i träningens banläggning
  (`?race=` till `/api/organizer/club-maps`). Verifierat: integration `adr-0221-terminsplanering`, E2E `kartor-sammanfoga`.
- "Skriv ut terminen" i fliken Planering (utskriften visar bara planen). Verifierat: E2E `terminsplanering` (utskriftsläge).

### 2026-11-09 – Moment och nivåer på träningar (ADR-0222)
- Moment ur en fast lista (Kurvbild, Kompass, Vägval, Stråk …) och nivåer Grön–Svart, plus egna ord, i terminsplaneringen och i
  klubbarkivet; planens följer med vid "Lägg i klubbarkivet". Nivån föreslås ur banornas namn. Migration 0110.
- Arkivets sökning: knappar för nivå (någon), moment och egna ord (alla); fritexten hittar momentens namn. Klubbytans flikar
  följer adressens #flik också utan omladdning.
- Verifierat: enhet `club-archive-align` (filter, förslag, sparat filter), integration `adr-0221-terminsplanering` (planen →
  arkivet), `adr-0194`, `adr-0209`, E2E `klubbarkiv`, `terminsplanering`, `sprak`, `hjalp`.
- Ägaren: migration 0110 (med 0109) när servern uppdateras.

### 2026-11-09 – Steg 69: terminsplanering i klubbytan (ADR-0221)
- Fliken Planering (ledare, administratörer, ägare): terminer vecka för vecka med tomma veckor, planerade träningar (datum, tid,
  rubrik, plats, karta, grupp, ansvarig, anteckning), "Varje vecka till terminens slut" och "Skapa träningen" (den ansvarige blir
  administratör, arrangörsklubben är klubbens organisation). Migration 0109.
- Uppgifter till en medlem eller en e-postadress (mejl på den som ger uppgiftens språk); "Mina uppgifter" på Mina tävlingar visar
  bara de egna, med läsrätt i banläggningen (COMMENT) när träningen finns. Läsrätten tas bort med uppgiften.
- Svenska och engelska, hjälpartikeln "Planera terminen och ge ut uppgifter".
- Verifierat: domän `club-planning`, integration `adr-0221-terminsplanering`, rollmatrisen `organizer-roles`, E2E
  `terminsplanering` (1280 och 390 px), `klubbarkiv`, `sprak`, `hjalp`.
- Ägaren: migration 0109 när servern uppdateras (inte på en tävlingsdag).

### 2026-11-09 – Demoläget del 2: prova arbetsytan utan konto (ADR-0220)
- "Prova arbetsytan" på startsidan (med `OTID_GUEST_DEMO=1`, av som förval): ett gästkonto (migration 0108) med en egen
  övningstävling med påhittade löpare (`seedDemoRace`, samma som `pnpm demo`), inloggat direkt i arbetsytan.
- Gäster nekas som förval i kontosessionen (`allowGuest` bara i tävlingens och banläggningens rollkontroll, förhandsvisningen,
  "vem är inloggad?" och utloggningen); ingen publicering, kartlänk eller mejl. Spärr per IP och timme.
- Gästläget står överst i arbetsytan och vid kontomenyn ("Skapa ett eget konto", "Avsluta provet"); efter ett dygn tar
  underhållet bort kontot med tävlingen. Kontomenyns panel hamnar inte längre utanför vänsterkanten på smal skärm.
- Verifierat: integration `demolage-gast`, enhet `guest-demo-route-handlers`, E2E `demolage` (1280 och 390 px), `konto-meny`, `startsida`.
- Ägaren: sätt `OTID_GUEST_DEMO=1` i `.env` när servern uppdateras (migration 0108).

### 2026-11-09 – Ny startsida (idéerna 2026-11-08)
- Tävlingarna först som förut; den inloggade ser "Ditt O-Tid" (klubbar, träningsgrupper, öppna kartprojekt); alla ser "Mer
  än tidtagning" (sex delar), hur O-Tid är byggt och länken till koden på GitHub. Svenska och engelska.
- Verifierat: E2E `startsida`, `sprak`, `publikt`.
- Demoläget, första steget: `OTID_DEMO_RACE` (kort kod till en publicerad tävling) ger länken "Prova: se en demotävling".
- Licens: MIT (ägaren 2026-11-09), `LICENSE` och README; startsidan säger att koden är fri. Kvar: ägaren sätter demotävlingen
  (natt-KM tills vidare). Att prova arbetsytan utan konto är gjort (demoläget del 2, ADR-0220).

### 2026-11-09 – Engelska, del 1: språkval och de publika ingångssidorna
- Språket ur kakan `otid-lang` (länken English/Svenska i sidhuvudet, `/sprak`), annars engelska bara när webbläsaren inte
  nämner svenska eller nordiska språk. Startsidan, sidhuvudet, sidfoten, tävlingslistan och Om O-Tid (med klubbar utanför
  Sverige och Eventor) finns på engelska; texterna i `i18n/public-en.ts` med samma form (`Texts`).
- Verifierat: enhetstester `language`, i18n-testerna, E2E `sprak`, `publikt`, `hjalp`. Playwright körs med `locale: sv-SE`.
- Del 2 (samma dag): tävlingssidan, start- och resultatlistorna (vyerna, verktygsraden, CSV) på engelska för besökaren;
  klientkomponenterna läser språket ur `LanguageProvider` i de publika layouterna (arbetsytan är svenska). E2E `sprak` (två test).
- Del 3: Live, sträcktidsanalysen (inte vägvalsvyn), löparens resultatsida, självregistreringens formulär och tävlingsinfon.
  `/sprak` är publik (Caddyfile: `dc restart caddy`). E2E `sprak`, `live`, `strackanalys`, `sjalvregistrering*`, `fest`, `traningsgrupp`.
- Del 4: inloggningen, Skapa konto och Mina tävlingar (`organizer-en.ts`, språket i /organizer), bekräftelsen av adressen,
  Glömt lösenordet och mejlen (bekräftelse, återställning, redan ett konto) på det språk sidan visades på.
  E2E `sprak`, `konton`, `konto-inloggning`, `konto-meny`, `aterstallning`, `inbjudan`; enhetstest `mail`.
- Del 5: träningsgruppens sida (med självanmälan) och QR-sidorna. E2E `sprak`, `traningsgrupp`, `publikt`.
- Del 6: vägvalsvyn.
- Del 7: Mitt konto och kontomenyn (rubrik, Google-kopplingen, Logga ut från alla enheter).
- Del 8: festens sida, sträcktiderna och QR-skylten.
- Del 9: AI-kopplingarna och Lantmäteriet på Mitt konto.
- Del 10: Mina klubbar, klubbvalet efter registreringen och klubbsökningen. Mitt konto är nu helt på engelska.
- Del 11, arbetsytan del 1: språket i hela `/admin` (layouten), toppbalken, sidopanelen med delarnas läge, tävlingstyperna,
  Inställningar och Personer med behörighet (`workspace-en.ts`).
- Del 12, arbetsytan del 2–3: arbetsytans egna texter (`raceAdministratorSv`: banor, klasser, anmälda, deltagarlistan, brickor,
  beslut, rättningar, efterarbetet), startsätten, deltagarkortet och klasstabellen (`workspace-admin-en.ts`). Åtgärdernas besked
  får texterna genom arbetsytans tillstånd.
- Del 13: lottningen, startlistans publicering och kvar i skogen (målpersonalens lista).
- Del 14: Eventor, löpardatabasen, banfilen och granskningen av skillnader, ta bort och stryk, Resultaten är klara, Ny
  tävling som den här och gafflingarna (`workspace-tools-en.ts`).
- Del 15: brickans stämplingar i deltagarkortet och rättningarna för hela tävlingen.
- Del 16: rogaining, speakersidan och radiokontrollerna (inställningar, resultatlistan, Live och speakern;
  `workspace-more-en.ts`).
- Del 17: stafetten (klasser, mallar, lag, lagkortet, start, avläsningens lag ute och omstarter; `workspace-relay-en.ts`).
- Del 18: festen i arbetsytan (start, utseende, varor, skyltar, köp, gäster och export).
- Del 19: avläsningen och bardisken (appskalet läser språkkakan, annars webbläsarens språk; `readout/text-en.ts`), också
  kvittot, brickans stämplingar och placeringen vid avläsningen (`placement-text-en.ts`, engelska ordningstal).
- Del 21: de mindre delarna i arbetsytan (banhemlighet, omläsning, beslut att se över, otolkade avläsningar, manuell tid,
  Rätta, start- och återkomsthistorik, konfliktgranskning, fältfel, sträcktiderna i kortet; `workspace-small-en.ts`). Kvar
  i arbetsytan: gafflingsbilden.
- Del 22: lottningens Avancerat, säkerhetskopian och återställningen, kontrollkartan (också publikt) och Läs ut enheter.
- Del 23: Karta och vägval (kartbild, kartfil, georeferens, rutter) och Kartor till starten. Arbetsytan är nu på engelska
  utom gafflingsbilden. Kvar: hjälpen,
  banläggningen och utskriften, kartprojekten och kartredigeraren, klubbytan och arkivet, träningsgruppernas ledarvy,
  inbjudningarna och superadmin.
- Del 24: gafflingarna (banbilden, redigeringen, gafflingssättet, längderna, löparens variant i resultatlistan och
  deltagarsidan, Per sträcka/Per variant i sträcktidsanalysen) i `forking-en.ts`. Arbetsytan på engelska utom några bitar (del 25–26).
- Del 25: de sista bitarna i arbetsytan (Publicera, informationen till löparna, självregistreringen, arrangörsklubben och
  klubbarkivet, banläggningens erbjudande, ta bort tävlingen), sidan för en opublicerad tävling och inbjudningarna (länksidan
  `/inbjudan`, Skicka igen/Kopiera länken, flera adresser). Inbjudningsmejlet är kvar på svenska.
- Del 26: vägvalsanalysen i kontrollkartan (tabellen, kartan, inställningarna, kalibreringen och publiceringen). Arbetsytan
  är nu helt på engelska; banläggningen och dess vägvalspanel är kvar.
- Del 27: hjälpen på engelska (panelen, sökningen med engelska synonymer och artiklarna för arbetsytan, avläsningen,
  kontot, kontrollkartan och vägvalen; `help-en.ts`, `help-more-en.ts`). Artiklarna om banläggningen, utskriften och
  klubbarkivet är kvar på svenska. `help-en.test.ts` kräver engelska citat och listar de svenska knappar som återstår.
- Del 28: banläggningen, grunden (banor, verktyg, vald, varningar, fil och versioner, överföring, objektpaletten,
  samarbetet, notiserna och kartfelen, fältläget utan nät, flytt av delade kontroller, beskrivningsförslag och ringklipp).
- Del 31: utskriften (specialobjekt, förhandsvisning, översikt, färger för tryck, PDF, kartor per ark, en karta per löpare),
  kartritarens länk och sidan /kartfel, banfilen i banläggningen och speakersidans rubrik. Banläggningen är nu på engelska.
- Del 32: banläggningens hjälp på engelska (Kom igång, editorn, varningar, notiser, samarbetet, nivåstödet, fältläget,
  utskriften, papperet, färgerna, PDF:en och kartbytena). Kvar på svenska: klubbarkivets och klubbytans artiklar.
- Del 33: kartprojekten och kartredigeraren (listan, sidan, medlemmar, nya versioner, verktyg, lager, underlag, ortofoto,
  laser, markfuktighet, vektorimport, generalisering, normkontroll, rättning, rekning, notiser och statistik). Rättat även
  kartritarens länk där texten valdes två gånger.
- Del 34: klubbytan och klubbarkivet (träningar, kartor, dubbletter, medlemmar, enheter, kontrollen, importen, Eventor,
  Kom igång, Från klubben) och hjälpartiklarna om klubben och arkivet.
- Del 35: träningsgrupperna, superadminsidan, fältfelen i formulären, beslutsgranskningen och inbjudningsmejlet (på språket
  hos den som bjuder in).
- Del 36: bekräftelsen när Google-kopplingen flyttas. Hela appen finns nu på engelska.
- Del 30: träningsläget, Layout-fliken (överblick, layouter, ark, klasser, lägen) och papperet (texter, bilder, klippning, mallar).
- Del 29: banans egenskaper, kontrollbeskrivningen, varianterna, nivåstödet (Green–Black), utseendet, BL-förslaget och
  förslagens åtgärder i text (flyttade till `course-setting-edits-sv/en.ts`, en post per åtgärd).

### 2026-11-09 – Lagren fas 2: arbetslager och skisslager (migration 0107)
- Arbetslager = egna grupper av normens symboler (tänd, släck, lås, tona); skisslager med linjer på fri hand, punkter och
  texter som inte hör till kartan. Delas i projektet; valen per person.
- Verifierat: integrationstest `adr-0219-arbetslager`, enhetstester `map-project-layer-model` och `map-project-sketch`,
  E2E `kartprojekt-rita` (arbetslager och skisslager) och `kartprojekt-underlag`.
- Kvar: tabell för äldre normers nummer.

### 2026-11-09 – K7: OCAD-kartor lappas bakom flaggan OTID_OCAD_WRITE
- Ny version av en OCAD-karta (version 9+): ta bort (status 0), ändra (på plats eller sist) och lägga till (ledig indexpost
  eller nytt block); kontroll efter skrivningen som för Mapper. Av tills den är prövad i riktiga OCAD.
- Verifierat: enhetstester `revision-ocd` (version 2018, 11 och 9; flaggbitar; nytt indexblock; vägran), integrationstest
  `adr-0219-kartprojekt` (OCAD med och utan flaggan).
- Kvar: prov i riktiga OCAD (ägaren), sedan ta bort flaggan.

### 2026-11-09 – K6b: passpunkter för skannade underlag och för att rätta kartan
- En bild utan världsfil läggs mitt på kartan; passpunkter (bild → karta) rättar den likformigt (2) eller affint (3+), med
  avvikelser i meter. Placeringen sparas som en ny världsfil i kartans koordinatsystem.
- Verifierat: enhetstester `map-project-control-points`, integrationstest `adr-0219-underlag`, E2E `kartprojekt-underlag`
  (sju test) och `kartprojekt-rita`.
- Rätta kartan med passpunkter: likformig, affin eller gummiduk; alla objekt flyttas som förslag (källan PROCESS).
  E2E `kartprojekt-underlag` (rätta kartan), enhetstester `warp`.
- Kvar: sparade försök att jämföra.

### 2026-11-09 – K6b: städning av baskartor (ytor av slutna linjer, trappor av steg)
- Fasadlinjer som sluter sig blir byggnadsytor, samma byggnad som skraffyr och linjer blir en, korta parallella steg i
  trapplagret blir en trapplinje (532). Bara inom samma symbol; antalen syns i importen.
- Verifierat: enhetstester `vector-import` (åtta test).
- Kvar: passpunkter (gummiduk) för skannade kartor och äldre kartor.

### 2026-11-09 – Kartredigeraren: lager efter normen, lås, nedtonat och slå ihop symboler
- Lagren är normens grupper med symbolerna som underlager och ett lager för det som är utanför normen; tänd, släck, lås och
  visa låsta lager nedtonade. Slå ihop symboler med förslag (samma nummer eller namn) och en tydlig förhandsvisning.
- Verifierat: enhetstester `map-project-layer-model`, E2E `kartprojekt-rita` (sex test) och övriga kartprojekt-test.
- Kvar: skisslager och egna arbetslager, tabell för äldre normer.

### 2026-11-09 – K6b del 2: DWG via LibreDWG i geo-arbetaren (migration 0106)
- En DWG-ritning i importen blir ett geo-jobb; geo-servern läser den med LibreDWG (`dwgread -O JSON`, så att skraffyrerna
  kommer med) och ritningen blir GeoJSON som läses in som kandidater. Avbildningen otid-geo bygger dwgread ur källkoden.
- Verifierat: enhetstester `geo-dwg`, integrationstest `adr-0219-geo` (fyra test), E2E `kartprojekt-geo` (falsk dwgread),
  riktig dwgread lokalt på LibreDWG:s exempelritningar (amd64; arm64 korskompilerad).
- Kvar: städning av baskartor och passpunkter.

### 2026-11-09 – K6 del 2: foga ihop linjer, ytor inuti likadana ytor, MCP-verktyg
- Generaliseringen fogar ihop linjer med samma symbol vars ändar möts och tar bort ytor inuti en likadan yta (som förslag).
  AI-kopplingen: `norm_check` med hela normkontrollen och det nya verktyget `generalize` (kan lämna förslag).
- Verifierat: enhetstester `generalize-topology`, integrationstest `adr-0219-ai`, E2E `kartprojekt-underlag`.
- Kvar: kurvavstånd, tunna ytor och sammanslagning av små ytor (kräver prov mot riktiga kartor).

### 2026-11-09 – Kartredigeraren: verktygshjul, symbolrutor, förenkla, mjuk och cirkel
- Högerklick, långt tryck eller mellanslag öppnar verktygshjulet (verktyg, senaste symboler, objektets åtgärder); 1–9 väljer
  senaste symbolerna. Förenkla, gör mjuk, gör rak och cirkelverktyget (O). Symbolerna som rutor.
- Verifierat: enhetstester `shape-edit` och `map-project-shape-actions`, E2E `kartprojekt-rita` (fem test), `kartprojekt`,
  `kartprojekt-underlag`, `kartprojekt-rekning`.

### 2026-11-09 – Kartor till startens baksidor följer banläggningens baksida
- Baksidorna under Kartor till starten (steg 61) använder baksidan som den är inställd i banläggningen (ADR-0213) när den
  finns: samma texter och variabler, så att t.ex. varianten bara står med när baksidan har {variant}.
- Verifierat: enhetstest `map-back-lines`, integrationstest `steg-61-gafflingar-start`.

### 2026-11-09 – Kontrollnumren står still mellan banläggning och utskrift
- En variant (utskriften per löpare) eller del får de automatiska numren där hela den gafflade banan har dem; valet
  "Placera numren för varje variant för sig" under Utseende placerar dem efter variantens egna sträckor.
- Verifierat: enhetstest `overprint` (gaffel där numret annars flyttas; testet fallerar utan ändringen), hela `course-setting`.

### 2026-11-09 – K5c del 3: vegetation ur laserns returer
- Laserjobbet kan också göra ytor av vegetationen: Karttapullautins klassbilder blir öppen mark, tre gröna och
  undervegetation som kandidater (401, 406, 408, 410, 407, 409).
- Verifierat: enhetstester `geo-vegetation`, integrationstest `adr-0219-geo`, E2E `kartprojekt-geo` med vegetationen.
- Provas: gränserna mot riktig skog; SLU som vikt är inte gjort.

### 2026-11-09 – K5c del 2: fuktighet ur laserns markmodell
- Laserjobbet kan också räkna fuktigheten: Karttapullautins höjdraster slås ihop, sänkor fylls, flödet och höjden över
  närmaste fuktstråk avgör blött och fuktigt. Ett eget underlag och kandidater (308, 310, 306).
- Verifierat: enhetstester `geo-moisture`, integrationstest `adr-0219-geo`, geo-arbetaren med riktig Karttapullautin mot en
  falsk O-Tid (två rutor), E2E `kartprojekt-geo` med fuktigheten.
- Provas: tröskelvärdena mot riktiga våtmarker.

### 2026-11-09 – K6b del 1: Stockholms lagernamn och lagermappningsprofiler (migration 0105)
- Importen känner igen Stockholms baskartas och parkkartas lagernamn och föreslår symboler enligt planens utkast; överskottet
  hoppas över. Valen kan sparas som en profil (för kontot eller delad med klubben) och används för nästa fil med samma lager.
- Verifierat: enhetstester `stockholm-layers`, integrationstest `adr-0219-lagerprofiler`, E2E `kartprojekt-underlag` (sju test).
- Provas: utkastet mot riktiga sprintkartor (Älvsjö–Solberga); DWG måste fortfarande sparas som DXF.

### 2026-11-09 – K6 del 1: generaliseringen som förslag
- Kartprojektet → Generalisering: förenkla linjer och ytor med täta punkter (0,05–0,2 mm) och ta bort det som är mindre än
  normen, för hela kartan eller en etapp. Ändringarna lämnas som förslag (källan GENERALIZE) som ägaren godkänner.
- Verifierat: enhetstester `generalize`, E2E `kartprojekt: generalisering som förslag` (import, godkänn, generalisera, godkänn,
  synken visar resultatet), hela `kartprojekt-underlag` och `kartprojekt-geo` mot produktionsbygget.

### 2026-11-08 – K5c del 1: markfuktighet (SLU) som underlag; webbläsartest för geo-kedjan
- Kartprojektet → Markfuktighet (SLU): servern hämtar SLU:s markfuktighetskarta (Skogsstyrelsens öppna WMS) för kartan eller en
  etapp, och den läggs till som underlag.
- E2E `kartprojekt-geo`: markfuktighet, laserrutor, jobbet, geo-arbetaren (med falsk Karttapullautin) mot webben, underlaget och
  kurvorna som kandidater. Verifierat lokalt mot produktionsbygget, plus `kartprojekt-underlag`, integrationstesterna.
- Provas: riktiga SLU-tjänsten (lagrets namn och färger).

### 2026-11-08 – K5b: geo-servern startas och raderas automatiskt hos Hetzner (migration 0104)
- `web` startar en geo-server när geo-jobb väntar (typer och platser i tur och ordning, egen nyckel per server via cloud-init)
  och raderar den efter tomgång, utebliven start eller maxtid. Budget per månad; mejl till superadmin vid reservtyp, när ingen
  typ går att skapa, när budgeten är slut och när en server inte startade.
- Verifierat: typecheck, lint, integrationstest `adr-0219-geo-server` (falsk Hetzner), `adr-0219-geo`.
- Provas: riktiga Hetzner (kräver `OTID_HETZNER_TOKEN`) och att `otid-geo` är publik på ghcr.io.

### 2026-11-08 – K5: geo-arbetaren och Karttapullautin (migration 0103, provas)
- Kartprojektet → Laserdata och Karttapullautin: sök laserrutor hos Lantmäteriet med egna uppgifter, kör Karttapullautin på
  geo-servern; bilden blir underlag, kurvor m.m. läses in som kandidater. Geo-arbetaren (`scripts/geo-worker.ts`, avbildningen
  `otid-geo` för amd64 och arm64) talar bara HTTPS med O-Tid; uppgifterna lämnar aldrig servern.
- Verifierat: typecheck, lint, integrationstest `adr-0219-geo`, geo-arbetaren med riktig Karttapullautin 2.15.4 mot en falsk
  O-Tid (två syntetiska laserrutor, sju resultatfiler), `public-paths`, `vector-import`.
- Provas: riktiga Lantmäteriet (väntar på beställningen), avbildningens bygge i CI. Kvar: K5b automatisk geo-server.

### 2026-11-08 – AI-assistenten: nivåstödets mätningar på servern
- Nytt MCP-verktyg `course_level`: per kontroll och sträcka den uppmätta nivån, regeln, mätvärdena och avvikelsen mot
  banans målnivå, samma som banläggningens nivåstöd. Kartjobbet `COURSE_LEVEL` i utskriftsarbetaren (minst 5 min, 512 MB).
- Ett nytt anrop med samma bana, karta och inställningar hämtar det pågående eller färdiga jobbet.
- `course_overview` listade "Röd" som målnivå; rättat.
- Verifierat: typecheck, lint, `lint:dead`, integrationstest `adr-0219-banlaggningsassistent`.

### 2026-11-08 – Ställa in enheter och klubbens enhetsregister (migration 0102, untested)
- Läs ut enheter → Ställ in enheten: klockan efter datorn, koden och läget; enheten läses igen och sidan visar före och efter
  och om ändringen gick fram. Inget annat skrivs.
- Klubbens enhetsregister: välj klubb på sidan, så sparas varje utläst eller inställd enhet (serienummer, modell, kod, läge,
  batteribyte, backupens antal, klockans fel). Fliken Enheter i klubbarkivet visar listan med batteriets ålder och anteckning.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester (`station-write`), `organizer-roles`, E2E `enheter` (falsk Web Serial).
- Untested: provas med riktiga enheter (rålogg från sidan).

### 2026-11-08 – AI-banläggningsassistenten (migration 0101, ADR-0219 tillägg)
- AI-kopplingen har en ny behörighet, `banlaggning`: Claude listar tävlingarna där kontot får lägga banor, läser banorna (målnivå,
  klasser, längd, stigning, kontroller med beskrivning, sträckor med fågelväg och riktning, varningar) och lämnar notiser märkta
  "AI-granskning:" på bana, kontroll, sträcka eller punkt. Inget ändras i banor, tävling eller resultat.
- Godkännandet visar behörigheterna; äldre kopplingar har bara kartprojekten och kopplas om.
- Verifierat: typecheck, lint, `lint:dead`, integration `adr-0219-banlaggningsassistent`, `adr-0219-ai`, E2E `ai-koppling`.
- Bild av banan på kartan (`render_course`, kartjobb i utskriftsarbetaren, migration 0101: kartjobb för en tävling).
- Kvar: nivåstödets mätningar på servern.

### 2026-11-08 – Läs ut enheter (ingen migration, untested)
- Avläsning → "Läs ut enheter": huvudstationen ansluts med Web Serial och enheten som ligger mot den läses i fjärrläge:
  serienummer, modell, programversion, kod, läge, batteribyte, klockan mot datorn och backupminnet (de senaste 4 000
  stämplingarna) med löparen för brickor i tävlingen och om koden finns på banorna. CSV och rålogg. Inget skrivs till enheten.
- `StationReadSession` i sportident (ren, tål chunkgränser, dubbletter, fel CRC, NAK, avbrott och tystnad).
- Untested: byggt efter öppna beskrivningar (docs/sportident.md); provas med riktiga enheter.
- Verifierat: typecheck, lint, enhetstester (`station-read`), E2E `enheter` (falsk Web Serial).

### 2026-11-08 – Ortofoto från Lantmäteriet med eget konto (K4c del 2, migration 0100, ADR-0219 tillägg, provas)
- Mitt konto → Lantmäteriet: Geotorgets användarnamn och lösenord eller API-portalens nyckel och hemlighet. Sparas krypterade
  (`OTID_EVENTOR_MASTER_KEY`), visas aldrig igen, tas bort med kontot.
- Kartprojektet → Underlag → Ortofoto från Lantmäteriet: sök för kartan eller en etapp, välj bildrutor (nyaste årgången förvald),
  de läggs till som underlag klippta till området. Servern söker och släpper igenom bildens delar (Range, bara Lantmäteriets
  adresser); bilden görs klar i webbläsaren.
- Provas: inte provat mot riktiga Lantmäteriet (adresser och inloggning efter deras guider).
- Verifierat: typecheck, lint, `lint:dead`, integration `adr-0219-hamtning`, `organizer-roles`, E2E `kartprojekt-underlag`.

### 2026-11-08 – Hämta OpenStreetMap till kartprojektet (K4c del 1, ingen migration, ADR-0219 tillägg)
- Importera vektorer → Hämta från OpenStreetMap: hela kartan eller en etapp. Servern frågar Overpass (`OTID_OVERPASS_URL`,
  högst omkring 40 km², 20 hämtningar per konto och timme) och svarar med lager som en vektorfil; svenska lagernamn ger
  symbolförslag (byggnad 521, staket 516, mur 513, gångväg 505, väg 503, vatten 301 …). Kandidaterna lämnas som förslag.
- Ingen egen geo-container ännu: hämtningarna går via webben, tunga processer (K5) väntar på geo-arbetaren.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester (`osm`), E2E `kartprojekt-underlag` (falsk Overpass på port 4343).
- Kvar i K4c: Lantmäteriet med eget konto (ortofoto), NVDB.

### 2026-11-08 – Normkontrollen för sprintkartor (ingen migration, ADR-0219 tillägg)
- Sprint (1:5 000 och större): ISSprOM 2019-2:s minimimått för längder och ytor, passager mellan oframkomliga objekt under
  0,40 mm och öppningar mellan murar och staket under 1,00 mm (ett fel per par, där det är smalast; objekt som rör varandra
  räknas inte). En kort mur som når ett hus räknas inte som fristående.
- Rättat: avståndskontrollen missade par som låg på var sin sida om en rutgräns (också kurvavståndet på skogskartor).
- Verifierat: typecheck, lint, enhetstester (`norm-check`), E2E `kartprojekt-underlag`.

### 2026-11-08 – Kontrollnumren undviker vägvalen (ingen migration)
- Varje sträcka som vägvalens Worker räknar i banläggningen (vald sträcka, banans längd, förbjudna områden) ger bästa vägen och
  alternativen nära kontrollerna (inom 20 mm, förenklade); de sparas i banfilen (`event.routeHints`, åtgärden `SET_ROUTE_HINTS`,
  utanför ångra-historiken, inte i .ppen). Numrens automatiska placering undviker dem, så förhandsvisningen och PDF:en är lika.
- En väg gäller bara så länge båda kontrollerna står kvar; flyttas en räknas den om nästa gång. Placerade nummer flyttas inte.
- Ringkapningen följer fortfarande banans linjer och kartans detaljer, inte vägvalen.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester (`route-hints`), E2E `banlaggning-varningar`, `banlaggning`, `vagval-analys`.

### 2026-11-08 – Masstart direkt på klassen (ingen migration)
- Klassens rad (Redigera): "Masstart kl." för en klass med minutstart; en lottning med masstart för bara den klassen (samma väg
  som Start → Lottning), så att efteranmälda också får tiden. Fungerar i alla typer med startsätt per klass.
- Verifierat: typecheck, lint, E2E `lottning` (masstart, efteranmäld), `redigera-bana`, `arbetsyta` mot driftbygget.

### 2026-11-08 – Byt namn på banor och importerade klasser (migration 0099)
- Banor: namnet i formuläret Namn, längd och stigning (också gafflade banor); ett namn som redan finns avvisas. Inget räknas om.
- Klasser från Eventor eller IOF XML får döpas om: källans namn sparas (`class.source_name`) och syns på raden, en ny hämtning
  från Eventor skriver inte över det egna namnet, "Använd importens namn" går tillbaka.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester (`source-sync-diff`), integration `adr-0169-class-edit`, `steg-25-competition`.

### 2026-11-08 – Layouten: fria typsnitt, textfärg, kopiera element, karta per löpare på banans papper (ingen migration)
- Papperets texter: typsnitt (Roboto, Roboto Condensed, Inter, Crimson Text, Bebas Neue, Creepster, Nosifer, Permanent Marker; OFL/Apache,
  samma TrueType på skärmen och inbäddat i PDF:en), kursiv, spärrning och färg (t.ex. grå baksida); Purple Pen får typsnittets namn.
- Kopiera markerade element (logotyper) till andra banor. Kartritningen syns alltid under Arrangera och i kontomenyn.
- Rättat: en karta per löpare utan mall skrev alla banor på A4 stående; nu får varje bana sitt eget papper (stående/liggande).
- Verifierat: typecheck, lint, `lint:dead`, enhetstester, E2E `banlaggning-pappersrum` och `kartprojekt-underlag` mot driftbygget.
- Kvar (ägaren 2026-11-08): numren och ringkapningen undviker vägvalsanalysens troliga vägval, eget uppladdat typsnitt (t.ex. licensierad Zombies Brainless).

### 2026-11-08 – Normkontrollen (del av K6, ingen migration, ADR-0219 tillägg)
- Läget Normkontroll i panelen: ISOM 2017-2:s minimimått mot kartan med ändringarna (×1,5 på 1:10 000), i Workern.
- Kurvor för nära varandra, korta fristående linjer, små och smala ytor, små kullar; romber på kartan och Visa i listan.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester (`norm-check`), E2E `kartprojekt-underlag` (normkontroll).
- Kvar: ISSprOM:s symbolmått för sprint, passager mellan oframkomliga objekt.

### 2026-11-08 – Underlagens ordning, Shapefile och klippning (ingen migration)
- Ägarna ändrar ordningen mellan underlagen; genomskinligheten ändras bara av den som får ändra underlaget.
- Importen läser Shapefile (också i .zip) med koordinatsystemet ur .prj, och klipper linjer och ytor mot kartans kant.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester (`vector-shape`, `vector-import`, importens filer), E2E `kartprojekt-underlag` (3).

### 2026-11-08 – Etapper med revideringsdatum (migration 0098, ADR-0219 tillägg)
- Delområdena får ett revideringsdatum (ägarna och den som fått området; klart utan datum ger dagens).
- Lagret Etapper (bara på skärmen) färgar dem efter åldern, med förklaring i panelen.
- Verifierat: typecheck, lint, integration `adr-0219-forslag`, E2E `kartprojekt-underlag` (etapper).
- Kvar: nytt underlag bara för en etapp (med geo-arbetaren).

### 2026-11-08 – K4b: vektorer som kandidater (ingen migration, ADR-0219 tillägg)
- GeoJSON och DXF läses i webbläsaren; ett symbolval per lager med förslag ur namnen; koordinatsystemet ur filen eller koordinaterna.
- Städning: utanför kartan, dubbletter, korta stumpar, brutna linjer slås ihop, slutna linjer blir ytor; kandidaterna syns på kartan.
- Lämnas som förslag med källan IMPORT (högst 200 per förslag), räknas inte i statistiken.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester, integration `adr-0219-rekning`, E2E `kartprojekt-underlag` (2).
- Kvar: DWG, Shape, lagerprofiler och klippning (med geo-arbetaren, K4c).

### 2026-11-08 – K4a: egna underlag (migration 0097, ADR-0219 tillägg)
- Egna underlag i kartprojektet: GeoTIFF, eller PNG/JPEG med världsfil; webbläsaren skalar ned och läser läget och EPSG ur filen.
- Panelen Underlag: visa/dölj (för sig), genomskinlighet (för projektet), ta bort (den som lade till eller ägarna); bilderna i kartcachen.
- UTM (WGS 84 och ETRS 89) i `map-file`; rättat att innehållets frigöring inte kände till kartprojekten.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester, integration `adr-0219-underlag` (2), E2E `kartprojekt-underlag`.
- Utan nät: listan sparas i webbläsaren (tas bort vid utloggning); omladdningen provad mot driftbygget.
- Kvar: ordningen mellan underlagen; K4b och K4c.

### 2026-11-08 – K3b: frivilliga topplistor och statistik (migration 0096, ADR-0219 tillägg)
- Den egna kartstatistiken per projekt och totalt per säsong (rekad yta, km och timmar, kollade, notiser, nya/ändrade/borttagna, godkända förslag, klara delområden) med märken.
- Topplistan i projektet: ägarna slår på och väljer namnen, var och en väljer "Visa mig i topplistorna"; bara för medlemmarna; sorteras på rekad yta.
- Claudes förslag räknas inte som personens; inget nytt spelas in.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester, integration `adr-0219-rekning` (5), E2E `kartprojekt-rekning` (2).
- Kvar: klubbens och hela O-Tids topplistor (beslut om namn utanför projektet).

### 2026-11-08 – K3: rekningen, fältet och snabbare redigering (migration 0094–0095, ADR-0219 tillägg)
- Rekningens status (ej rekat, passerat, kollat) och täckningen räknas i kartans Worker ur GPS-spåren; siktavstånd per symbolgrupp, krympt i tät vegetation; delområdenas framsteg, "Godkänn passerade" och "Markera kollad".
- Spår från fältläget (sparas i telefonen och skickas del för del) och GPX-filer; bara medlemmar ser dem; tas bort med kontot och räknas vid utloggningen.
- Mobilen: position (visa, följ), punkt här, gå en linje, menyerna på en rad; kartsidan och projektet utan nät (`/map-project-sw.js`).
- Redigeringen: böja en sträcka, punkter på kurvor, dubbelklick lägger till eller tar bort, styrpunkterna, Flytta hela.
- Rättat: klippningen i Layout (arket ärver huvudlayoutens papper), beskrivningen sparas som papperet.
- Verifierat: typecheck, lint, `lint:dead`, enhetstester, integration `adr-0219-rekning` (3), E2E `kartprojekt-rekning`, `kartprojekt-rita` (4), `kartprojekt` (2), `banlaggning-layout`, `banlaggning-pappersrum`.
- Tillägg: notiser med foto i kartprojektet (migration 0095), också utan nät; omladdningen utan nät provad mot driftbygget.
- Kvar: ägaren provar i terrängen.

### 2026-11-08 – K2: AI-kopplingen, Claude ser och läser kartan (migration 0093, ADR-0219 tillägg)
- O-Tid är inloggningsserver (OAuth 2.1: metadata, dynamisk registrering, PKCE S256, nycklar med rotation och återkallelse vid återanvändning) och MCP-server på `/api/mcp` (JSON, utan sessioner); godkännandet på `/oauth/authorize` med vanlig inloggning; Mitt konto → AI-kopplingar.
- Verktygen `list_map_projects`, `map_overview`, `render_view`, `render_compare`, `list_objects`, `norm_check` (grundläggande) och `propose_changes` (alltid förslag med källan AI, högst 200 operationer inom 500 × 500 m; Läsa kan inte).
- Kartjobben (`map_project_job`) görs av utskriftsarbetaren i en barnprocess (`drawMap` på `@napi-rs/canvas`), väckt med `pg_notify`; `otid_print` får kön och kartprojektens objekt; `/api/mcp` och `/.well-known/*` går till de publika instanserna.
- Rättat: falska Eventor bytte dagens datum två gånger (fixturens stafettdatum är 2026-11-08), CI röd sedan K1.
- Verifierat: typecheck, lint, `lint:dead`, alla enhetstester, integration `adr-0219-ai` (2) och hela sviten, E2E `ai-koppling`, `kartprojekt-rita` (3), `kartprojekt` (2), `eventor`.
- Återstår för ägaren: köra `sh deploy/db-roles.sh setup` efter uppdateringen och koppla Claude (docs/drift.md, AI-koppling).

### 2026-11-08 – K1 klart: samarbetet i editorn och nya kartor (migration 0092, ADR-0219 tillägg)
- Editorn: arbetssätt, förslag (streckade, borttagningar som kryss, Visa/Godkänn/Avvisa/Dra tillbaka), verktyget Delområde med kartritare och läge; Föreslå ritar och får beskedet; borttagning skickar objektets punkt.
- Nya kartor: O-Tids symbolset ISOM 2017-2 och ISSprOM 2019-2 (`map-file/template`, egna tabeller, inte Mappers GPL-filer), `newMapFile` med SWEREF 99 TM och grivation = missvisning − meridiankonvergens; 0092 `map_project.area`; `POST …/map-projects/new`; formuläret Ny karta (GeoJSON eller mittpunkt och storlek); editorn passar in och ritar området.
- Verifierat: typecheck, lint, `lint:dead`, alla enhetstester (nya: `new-map`, områdets inmatning, skalornas överensstämmelse), integration `adr-0219-ny-karta` (2), `adr-0219-forslag`, `adr-0219-kartprojekt`, `schemadrift`; E2E `kartprojekt-rita` (4) och `kartprojekt` (2). Varje symbol ritad och granskad på skärmbild.
- Återstår för ägaren: prova editorn, kontrollera symbolsetet mot normen och öppna en ny karta och en ny version i Mapper.

### 2026-11-07 – K1: arbetssätt Gemensamt/Huvudkartritare, förslag och delområden (grenen k1-forslag, migration 0091, ADR-0219 tillägg)
- 0091 (bara tillägg): `map_project.mode`, `map_project_area`, `map_project_proposal`, `map_project_proposal_edit`, `map_project_edit.proposal_id`/`accepted_by`.
- Rollen Föreslå (`SUGGEST`); regeln direkt eller förslag (`editRoute` i map-revision, enhetstestad) avgörs bara på servern; ändringens valfria `point` för borttagning.
- Synken gör ändringar som inte får göras direkt till ett förslag per anrop (`PROPOSED`, `openProposals`); klientens `proposed` och `keepOpenProposals`.
- Förslag: lista, skapa med anteckning, godkänna (samma väg som synken, gjord eller krock), avvisa, dra tillbaka. Delområden: CRUD för ägarna, status för den som fått området; nollställs när personen eller kontot tas bort.
- API: `…/[projectId]/areas`, `areas/[areaId]`, `proposals`, `proposals/[proposalId]`, `mode` med PUT på projektet.
- Verifierat: typecheck (contracts, map-revision, application, database, web), lint, `lint:dead`, enhetstester, databasens tester, integration `adr-0219-forslag` (4), `adr-0219-kartprojekt` (5), `schemadrift`.
- Återstår: ritytan (förslag streckade, listan att godkänna, områden på kartan) i editorn.

### 2026-11-07 – K0 rättat: kartprojekt ägs av sina medlemmar, klubben valfri (migration 0090, ADR-0219 tillägg)
- Granskningen mot planen: projekten krävde en kartversion i klubbarkivet och klubbens administratör, vilket stänger ute nya kartor (Kungshatt) och vanliga konton. Ägaren valde "konto, klubb valfri".
- 0090 (bara lättnader): `club_id`/`base_version_id` nullbara, `base_file_name`, `base_source`, resultatens eget innehåll och filnamn (`map_project_output.content_sha256`, `file_name`, `version_id` nullbar).
- Eget projekt från en kartfil (`POST /api/organizer/map-projects/upload`, formuläret i Mina kartprojekt); från arkivet får alla som läser det starta. Nya versioner sparas i projektet och laddas ner (`…/outputs/[outputId]`); "Lägg också i klubbarkivet" för klubbens administratörer.
- Konto: ensam ägare av ett eget projekt med andra medlemmar kan inte ta bort kontot; ensam medlem tar projektet med sig.
- Verifierat: typecheck, lint, `lint:dead`, databasens tester, integration `adr-0219-kartprojekt` (5, nytt: eget projekt) och `schemadrift`; E2E `kartprojekt` (2, nytt: eget projekt).

### 2026-11-07 – Steg K0: kartprojekt och säker tillbakaskrivning (grenen k0-kartritning, ADR-0219, migration 0089)
- Kartfilen: läsarna anger varifrån varje objekt kom (`readMapFile(…, { sources: true })`); `applyMapRevision` lappar Mapper-filer (bara ändrade `<object>`, `<objects count>`, ångra-historiken bort vid ändring), läser om och kontrollerar objekt för objekt, tom sats ger samma bytes; OCAD vägras tills K7. `MAP_READER_VERSION` 3.
- T2: OCAD 8:s ytsymbol saknar FillOn/BorderOn, så strukturfälten ligger 2 byte tidigare (ocd/layout.ts, symbols.ts, testbyggaren).
- Paketet `map-revision` från den pausade grenen på main med kartfilens riktiga `ObjectRef` (plats + hash) och `toChangeSet` (bara det som skiljer).
- Kartprojekt (0089): `map_project` från en kartversion i klubbarkivet, egna medlemmar (Ägare/Ändra/Läsa, klubbens administratörer som ägare), inbjudan med e-post (slaget `MAP_PROJECT` i invitation_link), synk per objekt med krockar, "Skapa ny kartversion" (ny version av samma karta, `map_project_output`), export som Mapper-fil eller GeoJSON. Versioner och innehåll som ett projekt använder tas inte bort (`dropUnusedCreated`, `sweepMapContent`).
- Webben: API under `/api/organizer/map-projects`, enkel projektsida (grundversion, filer, medlemmar, ny version), "Starta kartprojekt" i Kartor, remsan Mina kartprojekt. Ritningen är K1.
- Verifierat: lint, typecheck, test, `lint:dead`, integration `adr-0219-kartprojekt` (behörighet, inbjudan, synk, krock, dubblett, avslutat, ny version, export, kontots borttagning) och hela integrationssviten; E2E `kartprojekt`.
- Återstår: ägaren provar tillbakaskrivningen på en riktig Mapper-fil (öppna resultatet i Mapper); de pausade grenarna kan tas bort.

### 2026-11-07 – Begrepp, namn och två sanningar (grenen c4-begrepp, C4, ingen migration, ingen ny ADR)
- Ordlista i `docs/domain-rules.md` (tryckyta/utsnitt/kartram, layout/ark/justering, Kartor per ark, Mall för papperet, notis/svar/kommentar, Medlem = `READER`); UI-texter som blandade mall-orden rättade; ADR-0194/0196 "läsare" → Medlem.
- `LayoutTemplate*` heter `SheetLayout*` i koden (`sheet-layout.ts`; print-sheets förra `SheetLayout` → `PrintSheetsLayout`); lagrade namn kvar med kommentar.
- Inbjudningar tas på ett ställe (`account-arrival.ts`: alla vid ankomst, bara tävlingens och dess grupps när en tävling öppnas); behörighetskontroller tar inga klubbinbjudningar (ADR-0188 ändrat).
- Inbjudningarnas roller per slag i kontraktet (`invitationRoleFits`), trådformatet oförändrat. En `attachGoogleIdentity` för inloggning, koppling, flytt och kommando.
- "Vem ser vad" på `PUT …/clubs/[clubId]/access` (ADR-0209 ändrat). Rogaining: med banläggning är poängen skrivskyddade på tävlingssidan och servern vägrar dem (ADR-0170 ändrat).
- En regel för årsmappar: `yearOfYearFolder` i domänen ("2019 04-02 Skogen" är ingen årsmapp; ADR-0194 ändrat).
- Tester: c4-begrepp.test.ts, rogaining-poang-overforing (C4-fallet), invitation-roles, year-folder, folder-name, organizer-roles.

### 2026-11-07 – Småfel och två ägarbeslut (grenen d-smafixar, migration 0088, ingen ny ADR)
- Återställningen ger ingen annan konto behörighet: adresserna i kopian får vanliga inbjudningar, svaret bara antalet (ADR-0187).
- Migration 0088: `race_person_invitation.actor_account_id` och `invitation_link.issued_by` utan nyckel; inbjudan och länken överlever avsändarens borttagning (ADR-0188/0206). Drizzle utan `.references` som migrationen.
- Kartritarlänkens "Åtgärdat" skriver inte över kontots stängning (ADR-0214). Klubb, grupp, konto, superadmin och Eventor-kopplingen prövar inloggning/behörighet före kroppen (401 i stället för 400/422).
- Livesidan hämtar igen direkt efter en väckning under pågående hämtning. CSS `:global(.site-footer)` och `button:global(.secondary)`.
- Utskrift, Layout och Kartfel hämtar kartfilen med sha256 och webbläsarens lager (`cachedMapFile`, som banläggningen).
- E2E väntar på kartans `data-drawn`. Bortvalda varianter i kontrollerna, ringarnas gap och IOF-längden (ADR-0198). `scripts/` typkontrolleras och lintas.
- Ägarbeslut: klubbarkivets bilder och kartkontroller sparas av medlemmar som ser dem (ADR-0194/0196/0210); ett konto som bara loggar in med Google tas bort efter en ny Google-inloggning (`prompt=login`, `auth_time` ≤ 5 min, ADR-0205).

### 2026-11-07 – Dela upp för stora filer (grenen c3-dela-filer, C3, ingen funktionsändring, ingen migration)
- Schema: `planning.ts` (620 r.) → `planning.ts` 283 + `course-setting.ts` 159 + `print.ts` 71 + `map-content.ts` 110; samma exporter ur `schema.ts`. Gemensam `bytea` i `schema/types.ts` (clubs och party använder den efter C2).
- Banläggning: `types.ts` (652) → `document-types` 342, `edit-types` 162, `check-types` 79, `overprint-types` 83 (`types.ts` återexporterar). `paper-items.ts` (779) → `paper-items` 455 (modell, kontroll, arv), `paper-text` 96 (variablerna), `paper-sheet` 236 (arket, klippningen).
- IOF: `export-result-list.ts` (798) → 122 + `result-list-types` 176, `-xml` 154, `-person` 329, `-team` 43. Fastställande: `result-finalization-basis.ts` (746) → 457 + `result-finalization-load` 165 (läsningen) + `-projection` 160 (frusen projektion, metadata).
- Web: `entry-actions.ts` (538, 24 useState) → 47 + `entry-card-actions` 257, `entry-class-actions` 108, `entry-identity-actions` 78, `entry-registration-actions` 115. Avläsningen `readout/app.tsx` (856) → 398 + `use-station` 140, `use-readout-queue` 148, `use-readout-registration` 42, `use-current-verdict` 37, `use-readout-sound` 39, `verdict-panel.tsx` 150.
- Adminroutes: `allowedMethods` (47 villkor) är en tabell per åtgärd; samma svar för alla 141 åtgärder (jämfört med den gamla funktionen). Tjänsteobjektet i `race-administrator-route-context.ts` (249 r.) är kvar: testerna ersätter tjänster i det och en uppdelning per ruttgrupp ger importcykler.
- Banläggningens editor (811 efter B5) → 776 + `use-suggestion-review.ts` 55. `course-setting-print-page.tsx` (371) orörd.
- Verifierat: lint/typecheck/test i berörda paket, schemadrift, fastställandets integrationstester, race-roles, E2E avlasaren, avlasning-ko, fest, lopardatabas och banlaggning-samarbete lokalt; knip. Efter C2: avläsningen använder `formatDuration` direkt (vidareexporten i `evaluate.ts` borta).

### 2026-11-07 – En hjälpare per sak (grenen c2-hjalpare, ingen migration, ingen ADR)
- `foldForSearch` i domain ersätter sex accentvikningar (ø→o, æ→ae, ß→ss överallt; hjälpsökningen gav förut æ→a). `plural()` i `i18n/plural.ts` ersätter tio kopior och de raka inline-ternärerna.
- Tidsformat i domain: `formatDuration` (ersätter `formatRunningTime` i avläsningen; skalet byggt, 67 byte mindre), `formatClockTime`, `formatHourMinute`, `zonedDate`, `formatDayMonthTime`.
- contracts: `sha256HexSchema`/`SHA256_HEX_PATTERN`, `ANY_UUID_PATTERN` (lika lös som de gamla kopiorna), `SHORT_SESSION_LIFETIME_MS`. domain: `CLUB_ROLE_RANK`. database: `bytea` i `schema/types.ts`.
- `distance`, `nearestOnSegment`, `distanceToSegment`, `polylineLength` i map-file (banläggning och vägval).
- `adminFetch` (CSRF + credentials) ersätter tio `csrf()`-omslag. UI: `Dialog` (fyra dialoger), `CopyButton`/`copyText` (tre kopieringar), `Disclosure` (elva `<details>` med `styles.disclosure`), samma DOM och CSS.
- Verifierat: lint, typecheck och enhetstester i berörda paket; avläsningsskalet byggt.

### 2026-11-07 – Stora kartor laddar snabbare (grenen b5-stora-kartor, ADR-0218, ingen migration)
- Mätt med en syntetisk skogskarta (50 000 objekt, 11 MB OCAD): tolkningen 0,2–0,35 s, att läsa en tolkad karta ur IndexedDB 0,4–1 s (därför ingen sådan cache), hämtningen och ritningen dominerar. Siffror före/efter i ADR-0218.
- Kartfilen sparas i webbläsaren per sha256 (IndexedDB `otid-map-cache`, tre filer, töms vid utloggning); andra öppningen hämtar inget. `map/source/<sha256>` ger `private, max-age=86400, immutable`, ETag och `Vary: Cookie`; 304 efter behörigheten.
- Rumsligt index i `drawMap` (`cull`, bara banläggningens Worker): inzoomat planeras 17 % av objekten, bilden blir densamma. Workern startar under hämtningen och samma vy ritas inte två gånger. "Läser kartfilen … 43 %" under hämtningen.
- Servern: kartväljaren utan frågor per klubb, dubblettförslagen med namnen normaliserade en gång (400 kartor 12,8 → 1,9 s) och sparade per klubb, kartbuntarna grupperade en gång.
- Verifierat: enhetstester (index, cache, adress/ETag, förlopp, kartbuntar, dubbletter), prestandatest för tolkningen, integrationstester (steg-59, adr-0210 med frågeräkning, 0189, 0194, 0196, 0209), E2E `banlaggning-kartcache`.

### 2026-11-07 – Layout fas 3: papperet bara i Layout (grenen b3-layout-fas3, ADR-0217, ingen migration)
- Papperets redigering flyttad från utskriftssidan till Layout-fliken (`LayoutSheets`): banor, baksidan per löpare, kartbytets delar, översikt, papper och kartram, Kartor per ark, papperets element, beskrivningen. Utskrift har bara vad, antal, färger och PDF/skrivare, och visar arken utan redigering.
- "Papper och kartram" i en annan layout än huvudlayouten visar layoutens skala och "Ändra i layouten".
- Sträckavbrott per layout: `PrintLayout.legGaps`, edit `SET_LAYOUT_LEG_GAPS`, rader i "Justera för 1:…"; "Ta bort justeringar" tar dem också.
- `paperUndoFor` behåller `part` vid ångra av SET_PAPER_LAYOUT och DELETE_PAPER_TEMPLATE (test `course-setting-paper-undo.test.ts`).
- Specarna pappersrum, utskrift-omtag, kartbyte, hittbarhet, löparkartor, utskrift och layout arbetar i Layout-fliken; hjälpen ändrad och hjälpknapp i Layout.
### 2026-11-07 – Teststabilitet och behörighetstester (grenen c6-tester, C6, inga produktändringar)
- E2E: `readExercise`/`expectVerdictFor` i `tests/e2e/helpers.ts` väntar på "Bricka <nr>" för just den brickan, sedan status och "Sparad."; alla specar som läser av med övningsstationen använder den (20 specar).
- `placering.spec.ts`: Adas tider från en och samma hela sekund (gav ibland "+4:59"). `live.spec.ts`: Live väntar 20 s (en väckning under en pågående hämtning tas först vid nästa hämtning, 10 s med öppen ström).
- `waitForTimeout` i flödet ersatt med tillstånd: `mapSettled` (kartan ritad och stilla), `courseSettingInPhone` (posten, kön och ångra-historiken i IndexedDB före omladdning), festens hämtning, kartfilens uppladdning. Kvar: `ux-flode` före breddmätningen (två "Hämtar …" stod kvar i CI), väntor före skärmdumpar bakom E2E_SCREENSHOT_DIR, Högdalen-testerna, pekgesternas 16 ms och notisens foto (ingen synlig signal).
- `stafett-steg47`: `compileRoutes` hoppas över mot driftbygget (E2E_BASE_URL).
- Nytt `apps/web/src/lib/organizer-roles.test.ts`: tabell över vad ägare/admin/ledare/medlem i klubben, ledare/medlem i gruppen, utomstående, superadmin, utloggad och importnyckeln får på varje route och metod under organizer/clubs, organizer/groups, account, club-import och superadmin (81 metoder, ~650 anrop mot en egen PostgreSQL-databas; körs när TEST_DATABASE_URL finns). En route som saknas i tabellen fäller testet. Inga felaktiga behörigheter hittades; Google-routes prövas inte (inte inställt i testet).

### 2026-11-07 – Död kod bort och knip i CI (grenen c1-dod-kod, ingen migration)
- Gamla versionsscheman (resultOutcomeV1–V8, storedResult*V4/V6, publicResult*V1–V6, V9-alias) bort; gällande namn kvar. `publicResultListResponseSchema` är format 7.
- Oanvända exporter, konstanter och ~150 exporterade typer bort; `distributeRelayVariants` och `encodeCaptureWalNdjson` flyttade till testerna.
- Döda Drizzle-tabeller (`shortenedCourseClassTransfer*`, `mapContentParts`; SQL-tabellerna kvar), Google-kakans gamla format, `POST …/maps/{mapId}/merge` (ADR-0210 ändrad).
- 82 oanvända i18n-nycklar och 18 CSS-modulklasser bort; `i18n/unused-keys.test.ts` kräver att varje toppnyckel används.
- `pnpm lint:dead` (knip 5.60, `knip.json`) körs i CI-jobbet verify. Undantag med kommentar i `knip.json` (B4-filer, pg, typsnitt).
### 2026-11-07 – Layout som egen flik (grenen b3-layoutflik, ADR-0217, ingen migration)
- Flikarna Banläggning | Layout | Utskrift. Layout: överblick banor × layouter (telefon: lista), layouterna (papper, skala, mall, Kartor per ark), arket öppnat (utsnitt, klippning, papperets element, kartbytets delar, "Justera för 1:7 500": dra nummer, ringavbrott per kontroll, "Ta bort justeringar"), klasstabell med massval, lägen (spara, jämför, återställ, ångra).
- Modell: `event.layouts`, `layoutSheets`, `classLayouts`, `mainLayout`, `layoutStates`; huvudlayouten är banans fält och den enda i .ppen. Utskriften räknar arket genom `layoutDocument` (golden-test: gamla dokument ger byte-identisk PDF). Läget "Från Purple Pen" vid inläsning.
- Kartor till starten delar grupperna per layout (reserver och tryckantal per layout); löparkartor och PDF-jobbet tar arkets layout.
- Utskrift: alla ark i en layout, klasser, provark (ett av varje) och antal (anmälda + reserver eller eget); B2:s färgdel orörd.
- Verifierat: enhetstester (course-setting, domain, contracts, application, web-lib), integration `adr-0217-layout-kartbuntar`, E2E `banlaggning-layout`.
- Återstår: papperets redigering finns kvar också på utskriftssidan (specarna pappersrum, utskrift-omtag, kartbyte, hittbarhet, löparkartor och utskrift använder den; baksidan per löpare och kartbytets delmål finns bara där). Sträckavbrott per layout.
### 2026-11-07 – Städrundan C5: databasen, säkrare migrationer och schema (grenen c5-databas, migration 0087, ändringsmeningar i ADR-0186 och ADR-0189)
- Spärrens scope räknas inte längre upp i ett CHECK (skrevs om sex gånger): listan står i `ACCOUNT_REQUEST_THROTTLE_SCOPES` (schema/accounts.ts), `throttleKeyHash` vägrar andra, databasen kräver bara formen. Klubbens roller behåller sitt CHECK (ändrat en gång, sluten lista).
- K4: `training_group_invitation.actor_account_id` utan främmande nyckel; ett borttaget konto tar inte med sig gruppinbjudningar till andra.
- Bekräftelselänken skriver inte `salt_hex`/`verifier_hex` (nullbara, steg 1). Steg 2 (DROP COLUMN) under Idéer.
- `club_map_merge`/`club_map_duplicate_dismissal` får inga nycklar (målet kan gå upp i en senare sammanslagning och komma tillbaka; `purgeRows` skulle radera klubbens historik via `user_account`); skälet i schema/clubs.ts och ett test.
- Nya tester: `schemadrift.test.ts` (Drizzle mot `information_schema` efter alla migrationer, undantagslista), `c5-databas.test.ts`, kedjad sammanslagning i `adr-0210`. migrations/README.md: journalens ordning är körordningen, nya sist, undantaget i 0079 stängt.

### 2026-11-07 – Serverrapport, larm, mindre säkerhetskopior, belastningstest (grenen b4-serverrapport, ADR-0216, migration 0085)
- Veckorapport söndag kl. 19 och larm (disk, kartkvot, backup, hälsokontroll, minne; högst ett per sort och dygn, "löst" när det gått över) till superadmin via mail.ts, från `web` (`lib/server-watch-runner.ts`, `application/server-report.ts` + `server-status.ts`). Tabellerna `server_sample`, `server_notice`, `server_notice_log`. `node superadmin.mjs server-report` visar rapporten.
- `monitor.sh` skriver `./status/monitor.log`, `backup.sh` `./backups/.backup-status`; `web` monterar `./backups` och `./status` skrivskyddat (compose). Inget nytt i `.env` krävs.
- Backup: kartinnehållet en gång per innehåll i `./backups/map-content`, miniatyrer och kartkontroller utesluts, 24 timdumpar; `sh /backup.sh restore-map-content` efter pg_restore. Dump och återställning provade lokalt (md5 lika, även omtagen dump).
- `pnpm load-test` (N samtidiga tävlingar via API:t) och bedömning för CX23 i docs/drift.md.
- Tester: `server-report.test.ts` (16), `adr-0216-serverrapport.test.ts` (integration), `server-watch-runner.test.ts`; CI kör `server-report` i driftjobbet.

### 2026-11-07 – Förenklade färger för tryck (grenen b2-tryckfarger, ADR-0215, ingen migration)
- Ny förvald profil "Kartans egna färger" (`map-own`): kartfilens färger i normens ordning utan att någon gör något. En tävling som valt en profil behåller den; en som aldrig valt får normens ordning i nästa PDF.
- "Färger för tryck": en statusrad ("Färger: kartans egna, i normens ordning (32 färger, 3 över banan)") med "Visa", lägena "Kartans egna färger" och "Tryck hos BL". BL visar bara de tveksamma färgerna (ingen säker rad eller fel sida mot normen) och "Godta alla säkra".
- Profilval, banans färg, färgordningen, BL:s hela lista, tabellen för hand, förhandskontrollen och JSON under "Avancerat" (stängt). Ett lagrat eget val visas som "Egna inställningar (Avancerat)".
- Fliken Utskrift använder `COURSE_PRINT_SCALES` (också 1:3 000).
- Verifierat: enhetstester (`course-setting-print-colors-mode.test.ts`, `course-setting-print-colors.test.tsx`), print-pdf-testerna oförändrade; E2E `banlaggning-pdf` (statusrad, Avancerat stängt, `map-own` i jobbet), `utskrift-bl` och `hittbarhet` väljer BL med radioknappen.
### 2026-11-07 – Ostadiga E2E: avläsningen väntar på sin egen bricka (grenen c6-flaky-e2e, testfel, ingen produktändring)
- `stafett-steg47.spec.ts` (lag 1 "deltog i omstart" placerad först) och `listor.spec.ts` (Eva Sjö saknades per klubb) hade samma orsak: testet godtog förra löparens "GODKÄND" och "Sparad." som besked för nästa bricka. Övningsstationen tar ur en bricka som sitter i när nästa sätts i, så den sista brickan (eller en mitt i) blev aldrig avläst: lag 2 var ute på sträcka 3 och laget i omstart ensamt godkänt.
- Testen väntar nu på "Bricka <nummer> · …" i beskedet före status och "Sparad.". Placeringen efter omstart är rätt: nytt integrationstest i `adr-0174-stafett.test.ts` med E2E-testets läge (fart 97/94 %, omstart flyttad till hel minut mellan växlingarna).

### 2026-11-07 – Drift: publika sökvägar, beroenden, hälsokontroll (grenen a2-drift, ingen migration, ingen ny ADR)
- Caddy: `/g/…` (träningsgrupperna), `/icon.svg`, `/apple-icon.png`, `/manifest.webmanifest` och `/icons/…` till publikens instanser. Listan står en gång i koden (`PUBLIC_PATHS`, `apps/web/src/lib/public-paths.ts`); testet kräver att Caddyfiles `@public` är samma, att varje sida med `publicDb` är publik och att inget av admin, konto, arbetsytan eller deras API:er är det. ADR-0177 har en mening om det.
- Beroenden: `@playwright/test` 1.55.0 → 1.55.1 (GHSA-7mvr-c777-76hp, hög; samma Chromium 140). 1.63 och 1.65 fäller `banlaggning-falt`: omladdningen utan nät når inte service workern (1.63), kompassen ger 0 (1.65, Chromium 158) – eget arbete, next 16.4.4 (inte 16.4.5: den tar bort `content-encoding` från route handlers svar, och de förpackade gzip-svaren i `public-race-cache.ts` blir oläsliga; 16 E2E föll), pg 8.23.1, jose 6.2.15. `pnpm audit` 19 → 18 fynd (kvar: vitest/tinypool/vite, brace-expansion, minimatch i utvecklingsverktygen).
- Hälsokontrollen i `docker-compose.prod.yml`: web, web-public och web-public2 frågar `/api/health` var 30:e sekund (timeout 5 s, start_period 120 s, retries 10) i stället för `/organizer` och `/om` var 5:e. `up -d` väntar därför upp till ~30 s längre på varje steg (web, sedan publikens instanser).
- docs/drift.md: Caddyfile-ändringar kräver `docker compose -f docker-compose.prod.yml restart caddy` (filen är monterad som enskild fil); tabell över miljövariablerna som saknas i `prod.env.example`.
- Servern: `git pull && dc pull && dc up -d && dc restart caddy` räcker; inget mer krävs.
### 2026-11-07 – Saknad skala för banan är kartans, också i .ppen (grenen a6-tryckskala, ADR-0211 beslut 13)
- En ny bana och en bana ur IOF XML får ingen skala inskriven; `readPpen` läser `print-scale` lika med kartans skala som saknad. `writePpen` skriver kartans skala tillbaka (A3), så Purple Pen får samma `<options>`.
- Tester: `print-scale-default.test.ts` (ny bana, banfil, rundtripp med fixturen och med en annan skala); A3:s rundtripptest förväntar nu ingen skala efter återinläsning.

### 2026-11-07 – Kom igång i klubbytan (grenen b1-kom-igang, ändringsmening i ADR-0209, ingen migration)
- "Kom igång" överst i klubbytan för ägare och administratörer: koppla till Eventor med klubbens API-nyckel, bjud in fler ledare/admin, kartor eller import, Vem ser vad (förval). Försvinner vid koppling + minst en karta; "Dölj" i localStorage per klubbyta. En ny klubbyta säger "Nästa steg: koppla klubbytan till Eventor".
- "Be klubbens Eventor-administratör koppla" (i kortet och i kopplingsrutan): text att kopiera eller öppna i e-post utan mottagare; ingen nyckel i texten.
- Var nyckeln finns: Eventor → Klubb → Klubbinställningar (Eventors guide: Club → Club settings) i kopplingsrutan, hjälpen och tävlingens Eventor-ruta (`EVENTOR_KEY_PLACE`). Ny hjälpartikel "Kom igång med klubbytan".
- Verifierat: enhetstester (`lib/club-start.test.ts`), `klubbtillhorighet.spec.ts` (kortet för ägaren, inte för medlemmen, dialogen, Dölj).

### 2026-11-07 – Bortvalda varianter påverkar inte banläggningen, en regel för banans längd (grenen a6-bortvalda, ADR-0198 tillägg 12)
- B5: "sträcka/kontroll i förbjudet område" och nivåstödet räknar bara kontroller och sträckor i varianter som används (`activeParts`, `activeControlOrders`).
- Banans längd: `courseLength` (fast längd först, annars längsta kvarvarande variant, eller den valda varianten) i banlistan, beskrivningen, utskriftens rubrik, `$(CourseLength)`, `{längd}` och överföringen. Rubriken, makrot och `{längd}` räknade förut med bortvalda.
- B11: krysset (förbjuden väg) spärrar så stort som det ritas (1,06 × figurskalan) i stället för fasta 1,5 kartans mm.
- Väntar på A3: att en ny eller importerad bana inte får något förval för skalan (saknas = kartans skala) läggs på när ppen-write behåller `<options>` utan skala.
- Verifierat: enhetstester (course-setting, application) och nya tester som fallerade före.
### 2026-11-07 – Städrundan A1: säkerhet och personuppgifter (grenen a1-sakerhet, migration 0084, ingen ny ADR)
- Säkerhetskopian: förhandsvisningen säger inte vilka adresser som har konto (hemmagjord zip var ett kontoorakel); personer "Från klubben" följer med utan adress och kopplas per referens (ADR-0187, ADR-0209).
- Klubbytan: fritext som liknar namnet bara i en Eventor-kopplad klubbyta och mot klubbens namn; medlemslistan bara för ägare och admin, läsare och ledare ser sin egen rad, inget konto-id.
- Inbjudningsmejlens spärr (mottagare och avsändare, timme och dygn) i `account_request_throttle`, så att en borttagen tävling inte nollställer den (ADR-0206, migration 0084).
- Ny registrering av obekräftad adress: namnet skrivs över och länken minns sitt namn (`email_verification_token.display_name`, ADR-0205).
- Kartritarsidan: svar med konto som "Banläggaren"/"Kartritaren" utan namn och tid (ADR-0214 beslut 4).
- Utloggningen spärrar alltid sessionen på servern (exakt Origin räcker utan CSRF-kakan); "Du är utloggad" först efter svaret.
- CSV: `toCsv`/`csvCell` i `@o-tid/domain` (BOM, `;`, formelskydd) också för festen och "Kontrollera kopplingen". Varning en gång om X-Forwarded-For saknas i https-drift; inbjudans `next` får inte börja med `//`.
- Verifierat: lint och typecheck (per paket), enhetstester, integration (`aterstallning`, `adr-0186`, `adr-0194`, `adr-0206`, `adr-0209`, `adr-0214` utom ett test som fallerar också på main).
### 2026-11-07 – Städrundan A4: konton och klubbar (grenen a4-konto, ändringsmeningar i ADR-0205 och ADR-0209, ingen migration)
- Koppla Google-konto: egna klubbsvar (utan `decided_by`) räknas som tomt konto, så en dubblett som svarat på klubbfrågan går att flytta; konto i bruk utan lösenord ger beskedet "Glömt lösenordet först" (`?google=upptaget-utan-losenord`).
- Välj karta från klubbarkivet: bekräftade medlemmar ser klubbens kartor (samma medlemskap som övriga ställen), prövningen på en gång och utan sammanslagningshistorik.
- Ta bort kontot vägras för ensam ägare av klubb eller ensam ledare av träningsgrupp; Mitt konto listar dem.
- Eventors medlemslista: tillbakadragandet använder hämtningens konfiguration; adresserna normaliseras som kontots (NFC), också i `verify`-kommandot.
- Kartritarens länk: "Inte åtgärdat" öppnar inte en notis som ett konto har stängt.
- Verifierat: integration (`adr-0205-google-koppla`, `adr-0210`, `adr-0172-accounts`, `adr-0209`, `adr-0214` utom ett tidsberoende test som fallerar också på main), enhetstester, lint, typecheck.
- Återstår: `training_group_invitation.actor_account_id` har FK, så kontoradering tar andras gruppinbjudningar (kräver migration).
### 2026-11-07 – Städrundan A3: tryck (grenen a3-tryck, ändringar i ADR-0184, ADR-0203 och ADR-0211, ingen migration)
- PDF-jobbet: kartbytets del och "Dubbelsidigt" följer med från förhandsvisningen (förut hela banan en gång per del och aldrig dubbelsidigt utan löpare); delar vänds alltid på långsidan.
- Servern filtrerar bort bortvalda gafflingsvarianter ur jobbet och säger det i notiserna.
- Normens färgordning: vita specialobjekt (white-out) och bilder ritas under banan, och kartans färger över banan ritas inte i dem, i PDF:en och förhandsvisningen.
- .ppen: automatisk tryckyta (0,0,0,0 som Purple Pen) läses tillbaka utan rektangel; `<options>` skrivs alltid, med kartans skala när banan saknar egen.
- Ringklipp också för kartor med egen skala i jobbet. Sträckans fasta avbrott räknas från kontrollens mitt (test fixerar konventionen, ingen kodändring).
- Verifierat: enhetstester (course-setting, print-pdf, application, web), integration `steg-65-tryck`, lint och typecheck per paket, provark-PDF (syntetisk karta) renderad med pdftoppm och Ghostscript.
### 2026-11-07 – Städrundan A5: tävlingsdag, stafett, rogaining, klubbarkiv (grenen a5-tavlingsdag, ingen migration)
- Flytta banorna: okänt koordinatsystem (OCAD 8, OCAD 9–11 utan kod) ger alltid "kontrollera själv" (`UNKNOWN_CRS`), aldrig "Georefererad".
- IOF XML-banor: poängbanans förvalda poäng (koden/10) skrivs som `Score`; ADR-0190 ändrad.
- Kartor till starten: listan per klass skiljer stafettens sträckor (`leg` i grupp och kontrakt); rogaining ingår som ogafflade grupper. ADR-0213 ändrad.
- Stafett: ny fast variant skriver om sträcklöparnas variant med ny version och auditpost; avläsningens paket ger sträckans fasta variant när löparens saknas. ADR-0174 ändrad.
- Använd igen: kartan och kartavtalet i samma transaktion. Gruppens bibliotek: "senaste version" i arkivets ordning (året först).
- Kontrollera kopplingen: död varning "samma startnummer" borttagen. Dubbletter: pappersytan kräver namnlikhet eller gemensam träning. ADR-0210 ändrad.
- Verifierat: enhetstester, integration (`adr-0174-stafett`, `adr-0194-klubbarkiv`, `adr-0213-stafett-kartor`, `adr-0210-kartor-sammanfoga`), lint, typecheck.

### 2026-11-05 – Länken till kartritaren och redigera egna notiser (grenen kartritare-lank, ADR-0214, migration 0083)
- Kartfel → "Dela med kartritaren" (den som får ändra): länk med 256-bitars nyckel, bara hashen sparas, visas en gång med "Kopiera länken"; "Begränsa tiden" (förslag tävlingsdagen + 7), "Visa tävlingens namn", "Senast öppnad", "Stäng av länken", "Skapa ny länk".
- `/kartfel/<nyckel>` utan konto: kartan (kartfilen ritas i webbläsaren) med kartfelen och löpnummer, listan, tråden, svar, "Åtgärdat i kartan"/"Inte åtgärdat", "Min position". Inga banor, kontroller, foton eller deltagare. Ogiltig/avstängd/utgången länk: samma besked.
- Svaren går via tävlingens instans och syns direkt i Kartfel och editorn (banläggningens ström). Spärr per IP och länk, Origin + eget huvud på skrivningar, journalposter, no-index, Caddy.
- "Redigera" på egna notiser och svar (bara den som skrev), "(ändrad …)", tidigare text i historiken, 409 vid samtidig ändring.
- Verifierat: enhetstester (domain, application, web med routetestet för länkens routes), integration (`adr-0214-kartritarens-lank` och hela sviten), lint, typecheck, Playwright `kartritarens-lank` i 1280 och 390 px.
- Återstår: kartritaren skapar kartfel och redigerar sina svar med länken (inte byggt).

### 2026-11-04 – Färgordningen i trycket rättad (grenen tryck-fargordning, ADR-0211 beslut 11, ingen migration)
- Orsak till vita skivor och vita streck på ägarens provtryck (Stockholm by Night, ISOM): allt vitt lyftes över banan om det låg över den lägsta "över"-färgen (Svart för odlad mark), men grönt för punkter och vägkanternas svart ligger under; glorian täckte ringen och järnvägens vitt låg över strecken.
- Normen bestämmer bara sidan; inom sidan gäller kartfilens ordning. Vitt över banan bara om det ligger över all svart och inget under banan ritas över det. Svart för odlad mark med rastren under banan. Vitt aldrig med övertryck eller multiplicering.
- Skog: numren i undre lila som förval (kurvorna korsar dem); "Kontrollnummer och texter överst" som val. Sprint som förut.
- Kontors-PDF:en: tävlingsprofilens färgordning och kartans färger över banan med /BM /Multiply; tryck-PDF:en oförändrad (/OP, /OPM 1). Rad om Acrobat och Förhandsvisning under knappen; förhandsvisningen ritar övre vitt utan multiplicering.
- Verifierat: enhetstester (course-setting, print-pdf med påhittad gloria-, järnvägs- och kurvkarta och Ghostscript, web), lint, typecheck, hela Playwright-sviten i CI (`banlaggning-pdf` provar kontors-PDF:ens multiplicering); före och efter med pdftoppm.
- Återstår: provtryck hos tryckeriet med ägarens karta.

### 2026-11-04 – Löparkopplade kartor (grenen lopar-kartor, ADR-0213, ingen migration)
- Löparens variabler på papperet: {namn} {startnummer} {klubb} {klass} {starttid} {variant} och för stafett {lag} {lagnummer} {sträcka}; platshållare med en rad i banornas förhandsvisning.
- "Baksida med löparens uppgifter": dubbelsidigt i samma PDF (baksidan redigeras på arket som "Baksidan (per löpare)", förvalet som Kartor till startens baksida, `SET_RUNNER_BACK`) eller separat körning.
- "Vilka som skrivs ut": alla, klasser, löpare (sök på namn eller nummer) eller lag med alla sträckor eller en sträcka; framsida och baksida följer urvalet.
- Stafetten i Kartor till starten: en klass per sträcka med lagens varianter, efter de individuella; lag och sträcka i listan och på kartorna.
- "Kontrollera kopplingen": PDF-sida, Nr, Namn, Klubb, Klass, Lag/Sträcka, Bana, Variant, Starttid; sortering, filter, fyra varningar, förhandsvisning per rad, CSV; länk från Kartor till starten.
- Verifierat: enhetstester (course-setting, domain, contracts, print-pdf med fram/bak för tre löpare, web), lint, typecheck, Playwright `lopar-kartor` lokalt.
- Återstår: IOF-exporten av lagens gafflingar (utanför uppdraget).

### 2026-11-04 – Nivåstöd omkalibrerat (grenen nivastod-2, ändring i ADR-0212, ingen migration)
- Stämt mot 238 märkta banor ur klubbens träningsbank (lokalt, committas inte) och Djurgårdens natt-KM: öppen mark är en yta (bara kanten är ledstång), föremålets storlek väger mer, stignätets korsningar och likvärdiga vägval (inom 10 %) är nya mått och regler, genandet räknas först vid 50 %.
- Banans nivå är två tredjedelar-punkten med spridningen; en park i 1:15 000 är skogsnorm (bara 1:4 000/1:5 000 är sprint i nivåstödet).
- Märkta banor inom ±1 steg 90 % (exakt 47 %, före 39 %), nivåerna i rätt ordning; Djurgården Gul–Orange (före Vit–Gul). Siffrorna i ADR-0212.
- Verifierat: enhetstester (course-setting, web), lint, typecheck, Playwright `banlaggning-nivastod`. Återstår: nattval saknas i tävlingen, så "Natt: upplevs svårare" visas inte.

### 2026-11-04 – Koppla Google-konto, kontomenyn och Mina tävlingar (grenen google-koppla, ADR-0205 tillägg, migration 0082)
- Mitt konto → "Koppla Google-konto": Google-kontot kopplas till kontot också med en annan adress (bunden till sessionen, `email_verified`); "Ta bort kopplingen" vägras utan eget lösenord.
- Kopplat till ett tomt konto (dubbletten): sidan `/konto/flytta-google` säger vad som händer, lösenordet bekräftar, dubbletten tas bort och loggas; används kontot vägras det. Superadmin: `superadmin.mjs google move <källa> <mål> [--delete-source-if-empty]`.
- Kontomenyn (namnet/initialerna) på alla inloggade sidor: Mina tävlingar, Mina klubbar, Mina grupper, Mitt konto, Logga ut; utloggningen rensar webbläsarens tävlings- och persondata och varnar när ändringar väntar på nät. "Logga ut från alla enheter".
- "Kom ihåg mig på den här datorn" (av som förval): annars tolv timmar och en sessionskaka.
- Mina tävlingar: Mina klubbar och Mina grupper som remsa överst (roll, antal, väntar på bekräftelse, Ny klubbyta/Ny grupp); tidigare tävlingar ihopfällda, sökningen gäller dem också.
- Verifierat: se slutrapporten (enhet, integration `adr-0205-google-koppla`, Playwright `konto-meny` 1280/390).

### 2026-11-04 – Utskriften putsad (grenen utskrift-omtag-2, ADR-0211 beslut 10, ingen migration)
- Dev-överläggets "1 Issue": dubbla React-nycklar för en banas kartbytesdelar i översikten. Rättat; utskriftens E2E fäller nu på sidfel, `console.error` och svar ≥ 400 (`browserErrors`), vilket också hittade en 404 för en nyss uppladdad bild (visas nu ur webbläsarens kopia).
- "Layoutmall" heter "Kartor per ark" och står bredvid nya "Papper och kartram"; "Mall för papperet" heter likadant i panelen och översikten.
- Redigera arket: arken först, panelerna bredvid (datorn) eller under (telefonen); en mening och "?" per panel; Klippning, Vitt, Uppgifter och Mitt bibliotek hopfällda.
- Papper, riktning, marginal, tryckyta och överlapp på arket; kartramen flyttas och ändrar storlek på arket. Editorns flik Utskrift länkar dit.
- Verifierat: enhetstester (web, nya `course-setting-sheet-frame`), lint, typecheck, Playwright `utskrift-omtag` lokalt; övriga utskriftsspecar i CI.

### 2026-11-04 – Nivåstöd (grenen nivastod, ADR-0212, ingen migration)
- "Nivå" i banans egenskaper (Grön … Svart, förslag ur klasserna med SOFT:s tabell); sparas i dokumentet, inte i .ppen, följer med ny .ppen.
- "Bedöm nivån" och "Bedöm alla banor" bara på begäran, i vägvalens Worker (samma motor och tabell; ny väg längs stigar `LegInput.follow`).
- Mätning ur kartans symboler: avstånd till ledstänger, föremålets storlek, angreppspunkt, inläsning; längs vägvalet andel på ledstänger, längsta bit utan, byten, lönar det sig att gena, kurvläsning. Regeltabell `LEVEL_LIMITS` med skäl och tips per regel.
- Panelen med märken i nivåns färg, skäl, tips, "Visa på kartan" och "Visa förslag på kartan"; "Inaktuell – bedöm igen"; "Nivåmarkeringar" under Visa; notiser i Varningar bara med "Visa avvikelser mot nivån i Varningar". Sprint: inte tillämpligt.
- Hjälpen: "Nivåstöd – grön, vit, gul …" och en guide per nivå med SOFT:s banlängder.
- Verifierat: enhetstester (course-setting, route-choice, web), integration `adr-0212-nivastod`, lint, typecheck, Playwright `banlaggning-nivastod` (1280/390).
- Återstår: stämma av gränserna mot banor med kända nivåer.

### 2026-11-04 – Utskriften om (grenen utskrift-omtag, ADR-0211, ingen migration)
- Ringklippen över detaljer följer med till förhandsvisningen och PDF:en (`printSheetGroups` fick aldrig detaljgapen; nu `printDetailGaps` i servern och samma Worker som editorn).
- Sträckorna slutar 0,35 mm utanför ringar, start och mål (ISOM 705; Purple Pen har inget mellanrum), inställbart under Utseende.
- Färgordningen efter normen (ISOM/ISSprOM) med undre och övre lila, övertryck på färgerna över banan och multiplicering i förhandsvisningen; asfalt och byggnadsytor ligger under banan. Numren undviker hus och svarta linjer; placerade nummer på ett hus ger en notis.
- "Skala för banan" i banans egenskaper; fliken Utskrift visar den.
- Utskriftssidan: Färger för tryck i ett flöde (kompakt rad, kort, "Justera färger för hand"), Skriv ut med skrivaren och PDF:en bredvid varandra, översikten med ett kort per ark, mallen på markerade eller alla banor.
- Papperet direkt på arket: markera flera, fästning med hjälplinjer (Alt fritt), rutnät, justera/fördela, lager (ordning, lås, dölj), dubbelklick skriver i texten, ram, linje, "Vitt på utskriften", Gör om. Mallen bär papper, riktning, marginal och vita ytor.
- Verifierat: enhetstester (course-setting, print-pdf, application, contracts, web), lint, typecheck, PDF-tester (ringklipp, ordningen per norm, mellanrum, ramar, vita ytor). Playwright `utskrift-omtag` (1280/390) och de ändrade utskriftsspecarna i CI.
- Återstår: vridning, kartramen direkt på arket, papperet i editorns flik Utskrift (mallen bär det), editorn i normens färgordning.

### 2026-11-04 – Inbjudningar med e-post (grenen inbjudan-mejl, ADR-0206, migration 0073)
- Med `OTID_SMTP_URL` mejlas varje ny inbjudan (klubbarkivets medlemmar, tävlingens Personer med behörighet med banläggningens roller, träningsgruppen och "Från klubben"): vem, till vad, rollen i ord och en länk `/inbjudan#token=…` (14 dagar, bara hashen sparas).
- Länksidan: "Skapa konto" (adressen låst) eller "Logga in"; efter inloggningen eller bekräftelsen hamnar personen på klubben eller tävlingen. Länken ger ingenting själv; bekräftelsen hoppas inte över (beslut 4).
- Listorna: "skickad …"/"inte skickad", "Skicka igen" (ny nyckel, spärrad) eller "Kopiera länken" utan e-post; borttagen inbjudan ger "Inbjudan gäller inte längre". Flera adresser på en gång med sammanfattning.
- Spärrar per avsändare (100/h, 300/dygn) och mottagare (3/h, 10/dygn); "Från klubben" visar aldrig adressen och kan inte kopieras.
- Verifierat: enhetstester (mejltexten, adresserna, hjälpen, routernas roller), integration `adr-0206-inbjudningar` och `adr-0209-klubbtillhorighet`, lint, typecheck; Playwright `inbjudan`. Återstår: provning mot riktig SMTP.

### 2026-11-04 – Kontot: ingen loop mellan bekräftelse och återställning, lösenordet två gånger, Logga in med Google (grenen konto-inloggning, ADR-0205, migration 0072)
- Orsaken till loopen från klubbmötet 2026-11-03: bekräftelselänken krävde registreringens (felskrivna) lösenord och skickade tillbaka till inloggningen; efter fem fel spärrades adressen från IP-adressen, och återställningen nollställde bara spärren utan IP-adress, så det nya lösenordet gav "För många försök" och den gamla länken "ogiltig".
- Bekräftelselänken bevisar adressen och personen väljer lösenordet där; redan bekräftad eller gammal länk ger ett nästa steg (Logga in / Glömt lösenordet). Återställningslänken bekräftar alltid adressen och loggar in där den öppnas; ett nytt lösenord häver spärren.
- Lösenordet två gånger med besked direkt och ögat (registrering, bekräftelse, återställning, byte). Mejlen säger samma sak.
- Logga in med Google (PKCE, state, nonce, JWKS via `jose`) när `OTID_GOOGLE_CLIENT_ID` och `OTID_GOOGLE_CLIENT_SECRET` är satta; koppling på `sub` (0072). Alla inloggningsvägar tar inbjudningar och Eventor-listan (`acceptOnLogin`).
- Hjälpen: Skapa konto, Glömt lösenordet, Logga in med Google. Drift: docs/drift.md (Inloggning med Google, steg i Google Cloud Console).
- Verifierat: se slutrapporten för grenen. Återstår: Google-klienten på servern (ägaren) och provning mot riktiga Google.

### 2026-11-04 – Kartbanken för alla medlemmar som förval (grenen kartbank-forval, ändring i ADR-0209, migration 0079)
- Ägaren: kartorna döljs bara som undantag. "Kartbanken (kartfiler, Använd igen, nedladdning) får användas av" har förvalet "Alla medlemmar" (först och förvald) med tipset "Välj Ledare och admin om kartorna inte ska delas med alla medlemmar"; `CLUB_AREA_DEFAULTS` och kolumnens förval.
- Migration 0079: befintliga `LEADERS` blir alla medlemmar utom där en administratör valt det (journalen `CLUB_ACCESS_CHANGED`); godtas i ett steg eftersom ingen driftsatt server har 0076.
- Hjälpen (`bekrafta-medlemmar`) säger det nya förvalet. Testerna `adr-0194`, `adr-0210` och `klubbarkiv` bjuder åter in en vanlig medlem för Använd igen; `adr-0209` och `klubbtillhorighet` provar båda valen och migrationen.
- Verifierat: se slutrapporten för grenen.

### 2026-11-03 – Klubbtillhörighet (grenen klubbtillhorighet, ADR-0209, migration 0076)
- Klubblistan från Eventor (`organisation`, `node superadmin.mjs clubs refresh|import|sync`, högst en gång per dygn), sökning utan accenter med kortnamn och initialer.
- "Vilken klubb tillhör du?" efter registreringen och Mitt konto → Mina klubbar; en egen anmälan ger ingenting.
- Klubbytan: fliken Klubben med "Koppla till Eventor" (klubbens nyckel, krypterad), medlemslistan som HMAC av adressen med automatisk bekräftelse, Väntar på bekräftelse, Vem ser vad (arkivet och kartbanken; ägare och admin alltid allt), rollen Ledare.
- "Från klubben" i tävlingens personer, klubbytans medlemmar och träningsgrupper (namn, aldrig adresser). Byggt utan grenen inbjudan-mejl (den var WIP): mejlavsändaren skickas med när den är med.
- Tävlingens arrangörsklubb, "Lägg i klubbarkivet"/"Ta ur klubbarkivet" (dubbel administratör, banhemligheten, inga personuppgifter) och påminnelsen i Resultat.
- Verifierat: enhetstester (domain, eventor, hjälpen), integration `adr-0209-klubbtillhorighet` och `adr-0194`, lint, typecheck; Playwright `klubbtillhorighet` (1280/390). Återstår: provning mot riktiga Eventor (organisationslistans förälder/land och medlemslistans adressfält).
### 2026-11-03 – Kartarkivets dubbletter och versioner, och kartan ur klubbarkivet (grenen kartor-sammanfoga, ADR-0210, migration 0077)
- "Möjliga dubbletter (n)" i Kartor-fliken (ägare och administratörer): par av kartor jämförs på georeferensens överlapp, namnet (utan accenter, år, datum och ord som ny/rev/version/kopia), kartytan, symbolerna, skalan och gemensamma träningar (`map-duplicates.ts` i domänen); grupperna är "Troligen samma karta" eller "Kanske samma" med skälen. Fingeravtrycket sparas vid kontrollen i webbläsaren; servern läser inga kartfiler.
- "Slå ihop till en karta" (välj vilken som behåller namnet), "Inte samma karta" (sparas per par), "Slå ihop markerade" och "Ångra sammanslagning" under Historik så länge kartan är oförändrad. Bara metadata: innehållet, kvoten och träningarnas versioner är orörda; journalförs.
- Varje version har ett år (filnamnet, mappen, årsmappen, datumet, uppladdningen; går att skriva in), nyaste först, "5 versioner, 2014–2023". Kartan har beskrivning och kartritare; "Kopiera till alla versioner" och "Från kartan" med förhandsvisning.
- "Välj karta från klubbarkivet" i Skapa tävling och i banläggningens start: samma väg som Använd igen (bara bilden skickas, rättigheterna följer med); `mayUseClubMap` är det enda beslutet om vem som får använda kartan.
- Gränserna provade lokalt mot klubbens riktiga OCAD-filer (inga namn eller filer committade). Verifierat: se slutrapporten för grenen.

### 2026-11-03 – Kartbyten: delar, dubbelsidigt och överlapp (grenen kartbyte-delar, ADR-0203)
- Delar som Purple Pen (`course-parts.ts`): kartbytet sist i en del och först i nästa, ritat som start; numren fortsätter; eget kartbyte sist döljs; `part-options show-finish`; specialobjekt per del.
- Fliken Utskrift: "Kartbyten" med "Del" (Hela banan / Del 1 / Del 2 …), egen tryckyta per del (`<print-area part="n">` i .ppen, "Som banans igen") och "Visa överlapp" (Ingen / Sista sträckan / Hela föregående del).
- Utskriften: en karta per del med delens beskrivning, tryckyta och papper (ärver banans; "Alla sidor" = alla delar); "Dubbelsidigt" lägger del 2 på baksidan, tom baksida vid udda antal, förval när kartan vänds. Överlappet tonat 35 % utan nummer (PDF: dekorfärgen med andel 0,35).
- Utskriftssidans sparanden går genom `saveOnLatest` (ett tyst nytt försök på senaste versionen); profilvalet och beskrivningen som dras på arket visar "Ändringen sparades inte – försök igen" när det ändå inte gick.
- Verifierat: enhetstester (`course-parts` mot Purple Pens mapexchange-filer och CourseView-tester), print-pdf `parts-pdf`, hjälptestet, lint; Playwright `banlaggning-kartbyte` (1280/390).
### 2026-11-03 – Årsmappen följer med (grenen arkiv-webbimport-2, ändring i ADR-0204)
- Väljs en årsmapp (2019, "2019 träningar") direkt, i kommandot eller i webbläsaren, blir den sökvägens första del och träningarna behåller året (`pathInChosenFolder`). Hjälpen och fältets tips säger att en enda årsmapp går bra.
- Förvalet för ledarnas namn är konstanten `LEADERS_BY_DEFAULT` (med, som förut); kommandot har också `--med-ledare`.
- Verifierat: se slutrapporten för grenen.

### 2026-11-03 – Banfil som banläggning: ägarens svar (grenen iof-foljd)
- Längden: en banfils längd sparas aldrig som fast längd; den räknas ur lägena så att en flyttad kontroll ändrar den. Skiljer filens längd mer än 50 m sägs det en gång ("Banfilens längd för A var 4,2 km, uppmätt 4,0 km.").
- Beskedet om varianter som blev egna banor står kvar tills det stängs (övriga besked försvinner som förut).
- Rogaining: ett tomt poängfält på en poängbana betyder kodens första siffra (tiotalet, som tävlingens `defaultRogainingPoints` och IRF:s regel C9); summan räknar så. "Överför till tävlingen" i en rogaining tar med poängen per kod (`controlPoints`, null = förvalet); ändrade poäng är egna rader (Kontroll, Poäng) och prövas mot avlästa löpare; Kontroller & poäng kan ändra efteråt. Hjälpen: ny artikel Rogaining, editorns rad.
- Fest: oförändrat (bara utskrift, ingen överföring).
- Verifierat: enhetstester (course-setting, application diff och överföring, webbens lib och hjälp), integration `rogaining-poang-overforing`, typecheck och lint.

### 2026-11-03 – Importen till klubbarkivet i webbläsaren (grenen arkiv-webbimport, ADR-0204, ingen migration)
- Fliken Import: "Välj mapp" (webkitdirectory), "Välj filer" (zip eller lösa filer) och dra och släpp av mappar/zip; kort besked på telefon. Kommandot och nyckeln hopfällda under "För den som kan Git: kommandoraden".
- `@o-tid/club-archive` läser en abstrakt källa: samma läsning, plan, rapport och uppladdning för disken (kommandot) och File/Blob (Blob.slice, DecompressionStream, WebCrypto). PDF, startlistor och bilder öppnas aldrig och skickas aldrig; kartor över 75 MB läses inte och sägs i förhandsgranskningen.
- "Förhandsgranska" = `--dry-run` (nytt/finns redan, kvoten, det som inte skickas, problem, "Ladda ner rapporten"); "Importera" med förlopp ("Karta 3 av 12", "Träning 50 av 212") och "Avbryt"; idempotent omkörning. "Ta inte med ledarens namn ur [hakparenteser]" = `--utan-ledare`.
- Inloggningen i stället för nyckeln: `/api/organizer/clubs/{id}/import/…` med Origin och CSRF, rollen administratör; samma tjänster som nyckelns väg. Kontrollfrågan tar valfria `importKeys` och svarar `knownEntries`.
- Verifierat: se slutrapporten för grenen. Hjälpartikeln `arkiv-import` skriven om kring webbläsaren.

### 2026-11-03 – Färre varianter, ägarens svar (grenen gaffling-urval-2, tillägg i ADR-0198)
- "Begränsa varianter" har sätt: förval "Ta bort de längsta" med 3 (1 till alla utom en), bara bland varianter som är längre i alla avseenden än en som blir kvar, längs vägval när den är räknad; "Längst i alla avseenden (alla)" och taken finns kvar. Förhandsgranskningen säger skälet.
- Tävlingens baneditor: en sparad struktur tar inte med bortvalda varianter och bortvalen följer med till nya banversionen; ett bortval som slutar stämma sägs i förhandsgranskningen och tappas inte. En IOF-banfil utan bortval tar inte heller tillbaka dem.
- Utskrift per löpare: bortvalda varianter skrivs inte ut (inte heller som reserv) och sägs som problem. Hjälpen Färre varianter uppdaterad.
- Verifierat: enhetstester (domän, application, webbens variant- och utskriftslogik, hjälpen), integration adr-0198 med baneditorn; Playwright i CI.

### 2026-11-03 – Varningar som går att godta (grenen varningar, ADR-0199)
- Nivåer: fel (samma kod, kod saknas, start/mål saknas, kontroll i förbjudet område, sträcka utan laglig väg), varningar och notiser; grupperade per sort med antal, fel först. Fliken räknar bara fel och varningar som inte är godtagna.
- Förbjudna områden: fågelvägen genom ett område är ingen varning när vägvalet (med spärrarna) går runt – i stället "Fågelvägen korsar ett förbjudet område – vägvalet går runt (+182 m)" i Vald sträcka. Inget vägval = fel; inte räknat = notis. Bara de sträckorna räknas, i vägvalens Worker med gemensam tabell (banans längd, vald sträcka), viker för dem; i telefonen bara med fliken öppen.
- Samma sträcka på flera banor/varianter = en rad ("A, B, C: …"). Godta, "Godta alla n" per sort, "Godtagna (n)" med Ångra; sparas i `event.acceptedChecks` (`SET_ACCEPTED_CHECKS`, ångra och versioner), gäller tills något byts ut eller flyttas mer än 25 m. Följer med vid ny .ppen. Fel som stoppar tidtagningen går inte att godta.
- Visa: "Kollade kontroller", "Notiser" och "Markera varningar" (per webbläsare, på som förval, också i fältläget). Fältraden i telefonen: vald kontroll och "Kollad av …" kortas, statusen går ned under raden på 390 px. Hjälpen (Varningar, Alla kontroller) beskriver godta, spärrarna och Visa.
- Verifierat: lint, typecheck, enhetstester (paketet `check-accept`, webbens `course-setting-checks`, hjälpen), Playwright `banlaggning-varningar` lokalt med skärmbilder 1280/390 (också fältläget utan nät), hela sviten i CI.

### 2026-11-03 – Banfil utan .ppen blir banläggning, sparbesked, fest och rogaining (grenen ppen-fran-iof)
- IOF XML CourseData (3.0 och 2.0.3) utan .ppen blir banläggningsdokument (`readCourseLayout` i iof-xml, `courseDataDocument` i course-setting): kontroller med koder och lägen, start, mål, passager, kartbyte, poängbanor med poäng, banornas ordning, stigning, klasser som undertitel. Lägena är kartfilens mm rakt av (som .ppen; provat mot klubbens OCAD-kartor, 0,5–0,7 m). Varianter blir gafflingar eller slingor när varianterna blir exakt filens; ger gafflingarna fler varianter väljs de som saknas bort (ADR-0198, så en banfil ur O-Tid med bortvalda varianter blir samma bana); annars egna banor med en rad i beskedet. Filens längd blir fast längd bara när den skiljer mer än 50 m. Inga beskrivningar (förslaget körs inte).
- Använd igen med bara banfil öppnar banläggningen med banorna; Banor → Banfil erbjuder banorna i banläggningen när tävlingen har kartfil (en befintlig ersätts efter frågan och blir tidigare version).
- Sparande utanför editorn: `saveOnLatest` (senaste versionen, ett tyst nytt försök vid konflikt) och en rad "Ändringen sparades inte – försök igen" med Försök igen (`SaveFailed`). Används av Banfil-erbjudandet; startsidans .ppen-inläsning säger nu till vid konflikt. Utskriftssidan (pappersrum) orörd. En ersatt banläggning behåller utskriftsprofiler, mallar, papperets mallar (ADR-0197), ringklipp och träning.
- Banläggning syns för fest och rogaining (sidopanelen, Mina tävlingar, Banor); läget har tävlingstypen (`raceType`), rogaining ger nya poängbanor, festen saknar Överför till tävlingen och förklarar varför.
- Verifierat: enhetstester (course-setting med Purple Pens exporter marymoor/relay/mapexchange som tur och retur, iof-xml, webbens lib), integration steg-62, typecheck och lint. Playwright `banfil-banlaggning` (Använd igen, dra starten, omladdning, Banfil ersätter efter frågan; rogaining och fest), skärmbilder 1280/390.
- Hjälpen: artiklarna ”Purple Pen, OCAD och IOF XML”, ”Kom igång: från Purple Pen till tävling” och ”Sparande, versioner och ångra” säger hur banfilen blir banläggning, vad sparbeskedet betyder och vad som gäller för fest och rogaining.
- Kvar: banfilen flyttas inte till en nyare kartversion vid Använd igen (som förut); Purple Pens kartbyte vid en vanlig kontroll står inte i IOF XML.

### 2026-11-03 – Papperet, ägarens svar (grenen pappersrum-2, ADR-0197 punkt 11)
- Varje element på papperet har "Sidor": "Första sidan" (förval) eller "Alla sidor"; en bana på flera sidor får elementen med "Alla sidor" på varje sida. Beskrivningen bara på första.
- Klippningen: banan (kontroller, start, mål, sträckor, nummer) står alltid hel; markeringar utanför syns inte (punktsymboler efter sin punkt, områden och linjer klippta vid kanten); "Visa markeringar utanför utsnittet" (förval av). Samma i förhandsvisningen och PDF:en.
- Hjälpen ("Papperet", "Mallar för papperet och klippning av kartan") säger båda.
- Verifierat: enhetstester (`paper-items`, print-pdf `paper-pdf`), hjälptestet, lint, Playwright `banlaggning-pappersrum` utökad (1280/390).

### 2026-11-03 – Flytta en delad kontroll långt (grenen flytta-kontroll)
- Som Purple Pen (QueryEvent.ShouldWarnAboutMovingControl, bara beteendet): när en vanlig kontroll dras mer än 50 m i terrängen i en bana och kontrollen finns i någon annan bana frågar editorn "Flytta i alla banor (n)" (banornas namn, förkortat), "Ny kontroll bara i [banan]" eller "Avbryt". Inte i Alla kontroller, inte när kontrollen bara finns i banan, inte för piltangenter/1 m-knapparna och inte för start, mål, passage och kartbyte (ingen kod; samma plats för alla banor, en egen start görs med Ny start). Gränsen räknas i hela meter (precis 50 m frågar inte) och väljs i Inställningar (10–100 m, i webbläsaren).
- Ny åtgärd `NEW_CONTROL_IN_COURSE` (paketet, kontraktet, samarbetets touches/refs/id-översättning, förslagens text): ny kontroll med nästa lediga kod (upptagen kod vid uppspelning: nästa lediga) ersätter kontrollen i de angivna banans kontrollerna; gaffling, slinga och poäng står kvar, numret får förvalt läge. Beskrivningen kopieras inte (ett nytt läge är ett nytt objekt; tom beskrivning syns i kontrollerna, som i Purple Pen). Ett steg för ångra, gör om och samarbetet.
- Bortvalda varianter (ADR-0198, känns igen på kontrollkoderna): "Ny kontroll bara i" byter koden i banans bortval till den nya, så att ett bortval inte tyst försvinner; "Flytta i alla banor" ändrar inga koder och rör inte bortvalen.
- Fjäril (samma kontroll flera gånger i följd eller slingans mitt) ritas som en ring: alla förekomster i banan byts och frågan säger det. I en gafflad banas variant där bara en förekomst syns byts bara den.
- Fältläget: "Flytta hit" ställer samma fråga (dialog som ryms i 390 px). "Kom ihåg för den här sessionen" (sessionStorage per tävling) hoppar över frågan med senaste valet; "Fråga igen" i Inställningar.
- Överförda tävlingar: oförändrat – banläggningen förs över för hand med banfilens granskning, där den nya koden syns som en ändring i banan.
- Verifierat: enhetstester (paketet `new-control-in-course`, webben `course-setting-move-shared`, `help-sv`), CI grönt med alla webbläsartester mot driftbygget, också nya `banlaggning-flytta-kontroll` (1280/390); `banlaggning-mobil` och `banlaggning-beskrivningsforslag` svarar nu på frågan där de flyttar långt. Hjälpen "Kontroller och banor" beskriver frågan.

### 2026-11-03 – Färre gafflingsvarianter (grenen gaffling-urval, ADR-0198, migration 0064)
- Banläggningen: panelen Varianter i fliken Banor (fågelväg, längs vägval på begäran i vägvalens Worker, kontroller, skillnad mot kortaste i m och %), kryssruta per variant och "Begränsa varianter" (längst i alla avseenden, högst X % längre, högst N) med förhandsgranskning; skyddet behåller en variant per kontroll och sträcka. "8 varianter, 4 används (4 bortvalda som längre)".
- Bortvalen sparas på banan (`UPDATE_COURSE.excludedVariants`: kod och kontrollkoder), så autosparande, ångra och versioner gäller; .ppen kan inte bära dem (Purple Pen har bara `relay-branch`), så de skrivs i `<otid:variants>` och följer med när en fil från Purple Pen läses in om varianterna finns kvar.
- Bortvalda räknas inte i sammanfattning, kontroll, IOF XML eller utskrift och förs inte över; tävlingen får bara de behållna (lottning, fördelning, stafett och exporter oförändrade). `forkingReadiness` räknar bara behållna; arbetsytan visar antalet bortvalda.
- Avläsningen: banversionen bär de bortvalda (`course_version.excluded_variants`); `excludedVariantsFitting` ger beskedet "passar BDF, som är bortvald" i avläsningen, kvittot, deltagarkortet och listan. Inget byts och ingen döms ut tyst.
- Utjämnad bana och utjämnad stafett: varnar (panelen vid stafettlag, tävlingens rättvisekontroller), stoppar inte.
- Verifierat: se slutrapporten för grenen.

### 2026-11-03 – Hjälp för banläggning, vägval och klubbarkiv (grenen hjalp-banlaggning, bygger på steg 37)
- Hjälp i banläggningens rad överst (bara "?" under 900 px), på sidan före editorn, utskriftssidan, kontrollbeskrivningarna, klubbarkivet (flikarna och en träning) och i kontrollkartan. Panelen visar först den öppna flikens artiklar (fältläget först på telefonen), sedan banläggningen i stort; i kontrollkartans läge Vägval vägvalens.
- 39 nya artiklar i `help-course-setting-sv.ts`, `help-print-sv.ts` och `help-archive-route-sv.ts` (Kom igång ×2 som numrerade steg, kartfil och .ppen, verktygen, gaffling, objekt, egenskaper, beskrivning och förslag, varningar, notiser, fältläget, utan nät, kollat, utskrift, beskrivningen på kartan, papperet och dess mallar/klippning (efter pappersrum), BL, PDF, samarbete, versioner, förslag, utseende, överföring, vägval ×6, kontrollkartan, arkivet ×6); Träning utökad.
- Artiklarna länkar till varandra (`[text](#id)`); sökningen har synonymer (kartdef, ppen, gafflingar, hänga/utsättning, tryck/utskrift/pdf, offline) och ställer rubrikträffar först; "tryck på" räknas inte som tryck.
- Små "?" (`HelpLink`) vid kalibreringen av farterna, BL-förslaget, gafflingen (Gaffla här och Vald), beskrivningens plats på arket, papperet, importen till arkivet och vägvalen för vald sträcka.
- "Se filmen (1 min)" i hjälpens fot och på /om när `NEXT_PUBLIC_INTRO_FILM_URL` är satt (layouten lägger adressen på body vid förfrågan).
- Tester: `help-sv` (varje citat finns som UI-text, länkarna går till artiklar, varje flik i editorn och arkivet har artiklar, Kom igång 5–8 steg), `help-search` (synonymer, vyernas ordning, efterfrågad artikel först), Playwright `hjalp-banlaggning` (1280/390).
- Återstår när grenarna ppen-fran-iof, gaffling-urval, varningar och flytta-kontroll slås ihop: lägg till stycken i artiklarna `purple-pen`, `gaffling`, `varningar` och `kontroller-banor`.

### 2026-11-03 – Papperet ("paper space"), steg 2 (grenen pappersrum, ADR-0197, migration 0063)
- Förhandsvisningen har "Papperet: texter, bilder och klippning" per bana: text med variabler ({bana} {klass} {längd} {stigning} {tävling} {datum} {skala} {ekvidistans} {variant}), storlek, fet, justering, vit bakgrund; bild (PNG/JPG/SVG→PNG, högst 2 MB, en gång per sha256 i `course_setting_paper_image`) med låsta proportioner och täckning; skalstock ur banans utskriftsskala; nordpil. Allt förankrat i ramens eller arkets hörn (`paper-items.ts`, `event.paperLayouts`).
- På arket: markera, dra, handtag för storleken, pilar 1 mm (Skift 5 mm), Delete, Escape/klick på tomt papper, Ångra och Ctrl+Z. 390 px: fälten i ett ark nere på skärmen. Ändringarna visas direkt och sparas en i taget.
- Klippning (rektangel eller polygon, utanför vitt eller tonat) läggs på kartans pass (träningens ritning), så förhandsvisningen och PDF:en ritar den; banan klipps inte. Editorn visar inget av papperet.
- Mallar för papperet (`event.paperTemplates`, `PUT/DELETE_PAPER_TEMPLATE`): banor ärver, ändringar per bana (`OVERRIDE`), dolda mallelement, på alla valda banor; kontots bibliotek (`course_setting_paper_template`) för andra tävlingar.
- PDF:en ritar elementen som vektorer (bilderna med ExtGState för täckningen). .ppen: texter → textobjekt med Purple Pens makron, bilder → bildobjekt, beskrivningen även på automatisk plats; vid inläsning följer papperet med och O-Tid:s egna objekt (och en beskrivning exakt på automatisk plats) tas bort.
- Verifierat: lint, typecheck, enhetstester (course-setting `paper-items`, print-pdf `paper-pdf`), integration `adr-0197-pappersrum`, Playwright `banlaggning-pappersrum` (1280/390) och de befintliga utskriftsspecarna.
- Kvar: klubbarnas mallar (klubbarkivet har ingen plats för delade inställningar), SVG som vektor i PDF:en, bilderna i säkerhetskopian, dra på telefonen (siffrorna räcker).

### 2026-11-03 – Hittbarhet efter ägarens användning (grenen hittbarhet)
- Banläggning i arbetsytans sidopanel/remsa och Meny, som knapp i Mina tävlingar (ägare, administratör, banläggare) och sessionen säger banläggningens nivå; den som bara har banläggningen skickas dit. Editorns tillbaka: "← Tävlingen"/"← Mina tävlingar", Fil har Utskrift och Kontrollbeskrivningar.
- Kontrollbeskrivningen på kartan hör till papperet (`paper-layout.ts`, `event.paperLayouts`, `SET_PAPER_LAYOUT`): på för varje bana, automatiskt i ett fritt hörn med varning när den täcker banan, dras/ändras på arket i förhandsvisningen (piltangenter också). Ritas inte i editorn; Purple Pens `descriptions` tolkas som platsen och skrivs tillbaka vid export. Mallens gamla plats gäller bara utan utplacering.
- BL-förslaget: status som märke, valt som nedtryckt knapp ("✓ Godtagen"), Ångra, besked vid raden; panelen monteras inte om när kopian skapas (beskedet försvann).
- Kepsens förklaring står under hela banan; poängbanans fasta längd visar inte "0,0 km".
- Klubbarkivet: Ny klubb med fältfel (tomt, för långt, finns redan `NAME_TAKEN`); importen hämtar klubben ur nyckeln (`GET /api/club-import/token`), `--club` valfritt och kontrollerat, svenska fel för 401/404, dold nyckel vid frågan; träningssidan säger att arkivet bara visar och har Använd igen under kartan.
- Rättat: starten gick inte att ta i en kopia ur arkivet – kartan passades in under verktygsraden (nu bredvid den, `fitBounds` med `insets`) och bara triangelns kontur träffade (nu inuti också). BL-godkännandet sparades på en gammal version och avvisades tyst (utskriftssidan sparar nu en sak i taget på senaste versionen).
- Verifierat: lint, typecheck, enhetstester (paketen, webben), integration klubbarkiv, Playwright `hittbarhet` och `klubbarkiv` (1280/390).

### 2026-11-03 – Klubbarkivets kartor syns (grenen kartarkiv-kartor, ADR-0196, migration 0062)
- Kartfilen: OCAD 8, 9, 10 och 11 läses och ritas (`OcdVariant`); OCAD 6–7 säger "OCAD 7 stöds inte. Öppna kartan och spara den i nyare OCAD eller i Mapper." Windows-1252 i äldre filer.
- IOF XML 2.0.3 CourseData läses till samma modell som 3.0 (längd ur lägena när CourseLength saknas). Banfilens sammanfattning räknas ur filen när den sparade är tom.
- Kartor-fliken: bild av senaste versionen, "Fungerar · OCAD 11.2" eller skälet per version, "Kontrollera alla kartor igen". Träningarna har en bild med längsta banan. Ritas i en administratörs webbläsare och sparas (högst sex kartversioner per besök automatiskt).
- "Ändra rättigheter" i kartans kort och på träningens sida. Träningens sida säger varför kartan inte kunde ritas.
- Verifierat: map-file mot klubbens prov (OCAD 8 ×2, 9 ×2, 10 ×2, 11 ×3 ritade och granskade som PNG), iof-xml mot två 2.0.3-filer, integrationstest adr-0196, Playwright `klubbarkiv-kartor` (1280/390).

### 2026-11-03 – Färdiga avbildningar, servern bygger inte (grenen snabbare-bygge, ADR-0195)
- Arbetsflödet `Avbildningar`: efter grön CI för en push till main byggs `ghcr.io/joelberring/otid-web` och `otid-backup` (amd64, taggar sha, kort sha, main; GHA-cache). Andra grenar bygger utan att lägga upp.
- `docker-compose.prod.yml`: `${OTID_IMAGE:-ghcr.io/joelberring/otid-web}:${OTID_TAG:-main}` (backupen likadant); `build:` kvar som reserv med lokala namn. CI-jobbet production bygger från commiten med lokala namn.
- Docker-bygget hoppar över typkontrollen (`OTID_SKIP_BUILD_CHECKS=1` → `typescript.ignoreBuildErrors`), Nodes heap 1,5 GB, BuildKit-cache för pnpm-lagret och `.next/cache`. Lokalt `pnpm build` och CI verify kontrollerar typerna som förut.
- Uppmätt (`next build`, 2 vCPU, processträdets RSS): förut 153–162 s, topp 2,7 GB och 2,2–2,3 GB i en minut under typkontrollen; nu 90 s med samma korta topp i slutet av kompileringen; med varm cache 11–14 s och 1,2 GB.
- docs/drift.md: Uppdatera (pull i stället för build, låsa `OTID_TAG` inför tävlingen, tillbakagång), reserven med 3 GB swap. Ägaren gör paketen publika efter första publiceringen.
- Ej provat här: Docker-bygget lokalt (Docker Hub nås inte från den här miljön); bygget provas av CI-jobben production och Avbildningar på grenen. Publiceringen körs först när arbetsflödet finns på main.

### 2026-11-02 – Träningsläge i banläggningen (grenen traningslage, ADR-0192)
- Modell `document.training`: avsnitt per bana (från–till) med korridor (kantig/mjuk, bredd per sträcka), bälte med filter (bara kurvbild m.m.), fönster och utan karta; utanför hela/vitt/tonat/filter; ritade områden; sista säkra per sträcka; stjärna, linje, keps (1a/1b, gemensam karta som förval, A/B som val) och kartbitar. `PUT_TRAINING` med touches, ångra och id-översättning; .ppen i `<otid:training>` (egen namnrymd, Purple Pen hoppar över).
- Symbolfilter efter ISOM 2017-2/ISSprOM 2019-2 (okända nummer efter namnet), förval och val per symbol. Kartan ritas i pass med klippning och dolda symboler (`drawTrainingMap`) i editorns Worker, förhandsvisningen och PDF:en; tonat = lägre andel av samma dekorfärg.
- Editorn: fliken och knappen "Träning" med formerna som kort, avsnitten i följd med markering vid bytet (text med pil eller tvärstreck), "Visa träningen" för före/efter. Utskrift: stjärnans uddar, kepsens A/B, kontrollantens karta och kartbitar (`PIECES`).
- Verifierat: lint, typecheck, test (paketen och webbens lib, ny `training*`), PDF med dekorfärger och klippning (fixturen och Högdalen via `OTID_REAL_MAP`: 126 symboler, 1 i Övrigt), Playwright `banlaggning-traning` (1280/390).
- Spegelvänd karta (kortet Spegel, ADR-0192 beslut 12) i förhandsvisningen och PDF:en; formernas svenska taggar `TRAINING_TAGS` (beslut 13) för klubbarkivet.
- Rättat: ändringar som gick genom utkastet (ny bana, flytta kontroll …) tappade `document.training`; knappen Träning fäller upp panelen på telefonen.
- Ej gjort: roterad karta (PDF:ens transform saknar rotation), kepsens etiketter i beskrivningen.

### 2026-11-03 – Loggan och "Banläggning och tidtagning för orientering" (grenen logga)
- Ägarens logga (variant B): lila ring med "tid" i Poppins Bold som kontur (`scripts/logo/generate.py`, `components/brand/`), före "O-Tid" i det gemensamma sidhuvudet (28 px; tagline dold under 420 px) och på startsidan (40 px). Färgen `--logo` (#a626ff); appen är bara ljus, så #c77dff används bara i `icon.svg` i mörkt läge.
- Favicon 16/32 och `icon.svg`: ring med punkt. `apple-icon.png` (180, vitt), `manifest.ts` med 192/512 och maskerbar 512 i `public/icons/`.
- Startsidan: länken "Se vad O-Tid kan (film, 1 min)" bara med `NEXT_PUBLIC_INTRO_FILM_URL` (läses vid förfrågan, docs/drift.md).
- Verifierat: enhetstest för adressen, publikt och hjalp i Playwright, skärmbilder 1280/390 ljust och mörkt.

### 2026-11-02 – Banläggningens luckor mot Purple Pen (grenen banlaggning-egenskaper, ADR-0190)
- Banans egenskaper i fliken Banor: vanlig/poängbana (inte med gafflingar), stigning, fast längd (tom = uträknad), poäng per kontroll i poängbanans lista med summa, ordningen med upp/ned och dra. `UPDATE_COURSE` tar `kind` och `null`, ny `SET_POINTS`; `PUT_OBJECTS.courseOrder` gör att ångra av en flytt bara rör ordningen (och ångra av ett namnbyte inte flyttar tillbaka andras flytt).
- Utskriftens rubrik visar stigningen; beskrivningen och `$(CourseLength)`/`$(CourseClimb)` hade redan längd och stigning. Banfilsjämförelsen: egen rad för ändrad längd eller stigning (`SET_COURSE_MEASURES`, räknar inte om), ny ordning ger inga rader.
- Ångra efter omladdning: historiken (högst 200 steg) i IndexedDB bredvid offline-posten, per konto; steg som någon annan ändrat sedan dess läggs inte tillbaka; bort vid utloggning, 403 och byte av dokument.
- "Ladda ned IOF XML (banor)" under Fil: som Purple Pens ExportXmlVersion3 (varianter med CourseFamily, klasser, Position med georeferens); Purple Pens tre förväntade exporter blir likadana utom stafettlagens `TeamCourseAssignment` (inte portad). OCAD förklaras i hjälpen (läser IOF XML), inget eget format.
- Längd längs vägval bredvid fågelvägen (Workern räknar banans sträckor på begäran).
- Rogaining och poängbanor: mål är mål, stämplingar efter målstämplingen ger aldrig poäng (`ignoredAfterFinish`, kvittot, resultatmotorn 0.7.0). Ingen migration.
- Verifierat: lint, typecheck, enhetstester; Playwright `banlaggning-egenskaper` (stigning, fast längd, ordning med ångra, ångra efter omladdning, poängbana med poäng, gafflad bana nekas, IOF XML, längd längs vägval, överföringens rad Stigning, 390 px utan sidledsscroll) lokalt på main 9443fda; efter ombaseringen på a8eae07 CI grönt (lint, typecheck, enhets- och integrationstester, webbläsartesterna mot driftbygget); skärmbilder 1280 och 390 px granskade.
- Ej gjort: stafettlagens varianter i IOF-exporten; IOF:s XSD finns inte i repot (exporten av Purple Pens 151 testfiler validerad mot IOF.xsd med xmllint utanför repot); OCAD-importen inte provad i en riktig OCAD; en borttagen stigning nollställs inte i tävlingen.

### 2026-11-02 – Rätta, klubblistor och städning (grenen ratta-listor, ADR-0191, migration 0047)
- Rätta: deltagarkortets panel "Rätta" har allt som ändrar en löpares resultat (status, manuell tid, godkända kontroller, omläsning, byt bricka, byt klass, variant; de fyra tidsrättningarna av en stämplad mål-/starttid under Mer, nu för kortets löpare). Avläsning och Resultat har "Rätta en löpare", alla Öppna visar Rätta; Avläsningens verktyg för hela tävlingen under "Mer: verktyg för hela tävlingen". Inventeringen står i ADR-0191.
- Listorna: klubbfilter i start- och resultatlistor (arbetsytan och publikt, `?klubb=` i adressen, klubben i utskriftens rubrik) och vyn "Klubbar" (startande, fullföljda, ettor–treor, totalt, CSV). Samma publika data, så bricka, varianter före start och noindex som förut.
- Import av anmälda under Anmälda (alltid synlig länk); Inställningar hänvisar dit; importsidan går tillbaka till Anmälda.
- Död kod: `importIofXml`, `changeEntryClass`, `recalculateEntry` bort, testerna via produktionsvägen (`production-paths.ts`); också `resultHistory`, `isForkedCourseVersion`, `changeEntryClassSchema`, `publicPoolOfDatabase`, `Toolbar` (`Select` kvar, klubbarkivet använder den). Kvar (bara testernas läshjälp): sex `list…/get…AsAdmin`-funktioner, se ADR-0191 beslut 4.
- FORKED steg två: migration 0047 skriver om `race.race_type` till STANDARD, återställning ger STANDARD. 0047 står sist i journalen (efter 0059–0061 från main), så nya och befintliga databaser kör den i samma ordning. Steg tre (senare driftsättning): ta bort FORKED ur `race_type_check` och kontraktet.
- Verifierat: se slutrapporten för grenen (typecheck, lint, enhetstester, berörda integrationstester, Playwright `ratta-listor` m.fl.).

### 2026-11-02 – Klubbarkivet (grenen klubbarkiv, ADR-0194, migration 0059–0061)
- Klubb med ägare/administratör/läsare och inbjudan per adress (samma svar med och utan konto); `training_group.club_id` för klubbens grupper senare.
- Kartorna är logiska med versioner i `map_content` (ADR-0189, en gång per sha256, upp till 100 MB, arkivet räknas i borttagningen); rättigheterna hör till kartan. Slå ihop, flytta version, ny version (strömmad). Gruppens kartbibliotek kan peka på klubbens karta och visar när en nyare version finns.
- Arkivet: sök och filter (år, karta, tagg, ledare, läge), träningen med banan ritad på kartversionen den gjordes med, originalen, "Använd igen" (Ny träning eller gruppens tillfälle, kartan pekar på arkivets innehåll, .ppen som i banläggningen, CourseData som banfil); senaste versionen förvald och "Flytta banorna" jämför georeferensen (samma, via koordinaterna eller förskjutning för hand).
- Importen på ägarens dator: `pnpm archive-import <mapp> --dry-run` och med `--server --club` och importnyckeln; zip läses som ström (ZIP64), bara kartor/.ppen/CourseData, dubbletter en gång, .ppen:s karta löses i mappen, på namnet i arkivet eller "karta saknas"; idempotent.
- Verifierat lokalt: paketets enhetstester (mappnamn, taggar, skip, kartgrupper, .ppen-referenser, zip, provkörning), kontraktet, webbens lib, integration `adr-0194-klubbarkiv` (+ steg-68, adr-0188/0189, aterstallning), Playwright `klubbarkiv` (provkörning, import två gånger, filter, karta, inbjudan, Använd igen) med skärmbilder 1280/390.
- Kvar: kartor över 60 MB kan inte bli tävlingens kartfil; CourseData flyttas inte till en ny kartversion; grenen bygger på lagring-integritet (ADR-0189).

### 2026-11-02 – Lagring och integritet efter granskningen (grenen lagring-integritet, ADR-0189, migration 0044–0046)
- Kartbilder och kartfiler lagras en gång (`map_content`/`map_content_part`, sha256, delar om 1 MiB); tävlingar, kopior, träningstillfällen, biblioteket och återställningar pekar på samma innehåll, som en utlösare tar bort med sista referensen (också purge). Kvot per konto (2048 MB) och server (20480 MB) via env med besked i MB. Säkerhetskopian oförändrad; `otid_print` läser innehållet (migrationen och db-roles.sh).
- Steg två (gamla rader och dubbletter): `node superadmin.mjs map-content move` när den nya versionen fungerar; kolumnerna image/file tas bort senare.
- Uppladdningen strömmas till databasen (Next 16.4 buffrar inte `/api/`): 60 MB fil + 30 MB bild ökade processens minne ~35 MB (mätt), förut hela bodyn och kopior.
- "Anonymisera" på deltagarkortet: namn, klubb, Eventor-id och externa id bort ur anmälan, journalerna, publicerade listor, fastställandet och inlästa IOF-filer; resultat och sträcktider kvar som "Anonym deltagare". Brickans nummer stannar i avläsningarna (oföränderliga). Valfri gallring `OTID_RETENTION=anonymize|delete` (förval av, 24 månader) i webbens underhåll en gång i timmen.
- Säkerhet: inloggningsspärren per adress och IP; nya gruppkoder med slumpad del och 30 missar/timme per IP; gruppens ledare och medlemmar sparas för adressen (samma svar med och utan konto).
- Verifierat lokalt: typecheck, enhetstester, nya integrationstester (adr-0189-kartinnehall, -anonymisering, -sakerhet) och de berörda (steg-59, -65, -68, -21, -27, -28, -46, aterstallning, adr-0186/0188); db-roles setup/check/rollback mot en egen databas med egna rollnamn.
- Kvar: registreringen utan SMTP säger att adressen finns (ADR-0186 täcker bara läget med e-post); befintliga gruppkoder behåller sin korta kod; nedladdningen av kartfilen läses i minnet (60 MB) som förut.

### 2026-11-02 – Användarflöden efter granskningen (grenen ux-flode, ADR-0188, migration 0043)
- Lottning: "Gemensamt för klasserna" (startsätt, intervall, klassernas första start, vakanser) med Använd för alla/valda, kryssruta för alla, nya lottbara klasser ikryssade; förhandsvisningen en rad per klass med löparna bakom ett klick (10 klasser/300 löpare: 887 px i stället för ~25 000). Första start sätts i Lottning och sparas med lottningen; Inställningar visar den och länkar dit (typer utan lottning skriver den där som förut).
- Datumet kan ändras efter lottningen: förhandsvisning, bekräftelse och flytt av fasta starttider, lottningar (ny lottningspost) och stafettstarter med samma klockslag i samma transaktion, journal per löpare; avläsning, radiostämpling, incheckning eller resultat stoppar.
- 390 px: Banor och Klasser som kort; Playwright kontrollerar att ingen del av arbetsytan går utanför skärmen.
- Klasser från banfil/Eventor får lottad start i Tävling (fri i Träning, Liten tävling, Rogaining, Fest); gafflad klass med löpare utan variant är "Inte klar".
- Texter: Kartor till starten länkar till utskriften per löpare, inga interna ord, bricka i stället för pinne, rätt hänvisningar, datum ÅÅÅÅ-MM-DD i alla formulär (Ny träning, kartans avtal, festen, omläsningen).
- Banläggningen: hela fliknamn på datorn, telefonens fyra flikar och resten under Mer; Kollad/Notis här bara i fältläget (Kollad i fliken Kollat annars); Sparat och Ångra en gång i mobilen.
- "Tävling med gafflade banor" ingår i Tävling (FORKED alias för STANDARD; steg två: skriv om raderna och ta bort värdet). Personer med behörighet svarar likadant med och utan konto; behörigheten sparas för adressen (`race_person_invitation`) och tas vid inloggning, bekräftelse, Mina tävlingar eller första besöket på tävlingen.
- Verifierat: lint, typecheck, test, test:integration (ny adr-0188-anvandarfloden), Playwright ux-flode (ny), lottning, lottning-avancerad, tavlingsinfo m.fl. lokalt; skärmbilder före/efter i 1280/390 px.
- Ej gjort: rättelseverktygen (senare punkt); träningsgruppens medlemmar avslöjar fortfarande om en adress har konto (samma lösning kan användas där).

### 2026-11-02 – Arrangörens säkerhetskopia och återställning (grenen aterstallning, ADR-0187, migration 0041–0042)
- "Exportera tävlingen" (JSON v1, gick inte att läsa in och saknade bl.a. avprickningen, kortbaneöverflyttningen, begärandenas journaler och festen) är ersatt av "Ladda ner säkerhetskopia": zip med `manifest.json` (formatVersion 2, sha256 per fil), en JSON per tabell och binärdata (kartfil, bild, foton, GPX) som egna filer. Alla tävlingens tabeller utom fyra uttryckligen uteslutna (integrationstestet jämför med katalogen).
- Aldrig med: konton, lösenord, sessioner, Eventor-nyckeln; kontonas id är slumpade referenser, behörigheter följer med som e-post (`personer.json`). Inställningar säger när kopian tas, att den har personuppgifter och när den senast laddades ner (`race.last_backup_at`, journalen utan namn).
- "Återställ tävling från säkerhetskopia" (Mina tävlingar, inloggat konto): strikt kontroll (zip-gränser, zod per rad efter katalogen, sha256, okänd formatversion/kolumn med begripligt besked), förhandsvisning, sedan en NY tävling med nya id (också inuti JSON/XML), opublicerad, radio av; personerna kopplas på e-post eller lämnas bort. Idempotent (`race_restore_request`).
- Verifierat: lint, typecheck, test (zip-läsaren), test:integration (ny `aterstallning`: samma publika lista, sträcktider, IOF-lista, fastställande och teamsprint efter återställning; felaktiga filer; de nio testerna som läste JSON-exporten läser nu zip), Playwright `aterstallning` (nedladdning, fel fil, förhandsvisning, återställning, samma publika lista och sträcktider; skärmbilder 1280/390 granskade).
- Uppföljning: inaktuella resultat förblir inaktuella (manifestets `staleResultRevisions`, utlösaren i migration 0042 behåller en avvikande hash bara med `otid.restore`). Avläsningsdatorns kö skickas aldrig till den återställda tävlingen; avläsningssidan visar väntande avläsningar för en annan tävling och kan ladda ner dem. Provat: samma sats till den återställda avvisas på samma server och blir en dubblett med samma resultat på en ny.
- Kvar: stora kopior nära 200 MB är inte provade mot webbens minnestak.

### 2026-11-02 – Säkerhet, integritet och drift efter översynen (grenen sakerhet-drift, ADR-0186, migration 0040)
- Beroenden: next 16.4.3, sharp 0.35.5, fast-xml-parser 5.11.2, nodemailer 10.3.1, drizzle-orm 0.45.4, zod 4.6.7; `images.unoptimized`; Mapper avvisar DOCTYPE. Kvar i `pnpm audit --prod`: playwright 1.55.0 (bara test).
- Inget publikt om löpare indexeras (robots.txt, X-Robots-Tag, meta); HSTS. Varianten (startlista, IOF XML, stafett) och kartbilden publikt först efter start, val under Publicera → Före start; bricknummer av för nya tävlingar.
- Behörigheter från andra kräver bekräftad e-post; registrering och glömt lösenord svarar likadant och arbetar efter svaret; `superadmin.mjs verify`.
- Drift: roller otid_owner/otid_app/otid_print (`deploy/db-roles.sh`, provad mot kopia med data, i CI före alla specar), hemligheter bara i web, egen `migrate` med dump före, backup dygnet runt + valfri restic, `monitor` med bevakningspingar, disk > 80 %, utskriftsjobb i barnprocess med tidsgräns, KONFIGURATIONSFEL i loggen, fasta bildversioner, CI `contents: read`.
- Verifierat: lint, typecheck, test, test:integration (ny adr-0186-sakerhet.test); rollerna, migrering 0038–0040 som ägare, dump/återställning och tillbakagång mot kopia med data; Playwright sakerhetshuvuden, banhemlighet, konton, listor, tavlingsinfo lokalt; CI grönt med alla specar efter rollövergången.
- Ägaren: SMTP behövs för att nya personer ska få behörigheter utan `verify`; följ docs/drift.md (Databasroller, Kopia utanför servern, Bevakning).

### 2026-11-02 – Tävlingsdagen robust efter översynen (grenen tavlingsdag-robust, ADR-0185, migration 0038–0039)
- 500 loggas utan personuppgifter; databas nere ger 503; transaktioner görs om vid 40001/40P01. Avläsningen skickar om 502–504 med växande väntan, håller bara vid upprepat 400/404/409/500, statusraden säger "Servern svarar inte".
- Brickregler i `card-assignment.ts`: inaktiv historik hindrar inte, 409 säger vem som har brickan, "Byt bricka med …", okänd avläsning kopplas och räknas i alla vägar.
- Direkt CourseData efter avläsning går banfilens väg (eller avvisas med hänvisning); EntryList visar vem och vad som skiljer, brickbyten bekräftas.
- IOF: rad och element i felen, Person.Id utan EntryId, ISO-8859-1. Migrationsregeln i AGENTS.md: två steg, CONCURRENTLY, inte på tävlingsdagen.
- Verifierat: lint, typecheck, test, test:integration (nya: tavlingsdag-brickor, tavlingsdag-import), Playwright avlasning-ko, brickbyte, lanad-bricka, sjalvregistrering-tavling.
- Återstår: eget källslag med ögonblicksbild för anmälningsfiler i synken; ett resultat som bygger på den andras bricka står kvar tills löparen läses ut.

### 2026-11-02 – Banläggningens sparande, utan nät och samarbete (grenen banlaggning-sparande, ADR-0181 beslut 9)
- Sparandet i omgångar (500 åtgärder/1 MB); 413 halverar, 400 läser om och försöker igen, bara en ensam för stor eller oläslig åtgärd stryks med besked. Routen ger 413.
- Servern lagrar touches ur skillnaden (`diffTouches`), så strukturändringar krockar; ångra per fält (`eventFields`). Integrationstest med två samtidiga.
- Kön skickas efter ändringarna med id översatta; servern avvisar notiser/bockar på kontroller som inte finns (409). Posten i två delar, lagringsfel i statusraden, kopian bort vid utloggning och 403.
- Fel visas i stället för att sväljas (vägvalens spärrar, banpåtrycket, ringklipp, förslag, beskrivningar och varianter i utskriften); ringklippen följer med ny .ppen; describeEdit komplett; fältets variantväljare.
- Kopia av tävling: banläggningens behörigheter och notiser bara med `includePeople`, aldrig i träningsgruppens tillfällen.
- Vägvalets Worker startas när en sträcka väljs (Högdalen: kartans Worker 20 MB, vägvalets 48 MB, mätt i Node). `circleArcs` och arkvalet (`printSheetGroups`) i paketet.
- Verifierat: lint, typecheck, test, test:integration och alla 77 Playwright-specar (ny: banlaggning-sparande) gröna i CI; lokalt lib-, paket- och integrationstesterna för grenen, specen mot dev-servern. steg-65:s rensningstest räknar från nu (dess fasta tidpunkt hade passerats). Återstår: minnet på en riktig telefon.

### 2026-11-02 – Banläggningens editor mer som Purple Pen (grenen banlaggning-ux, ADR-0180 beslut 14)
- Objekt i verktygsraden (och bakom "Mer") öppnar en palett i fyra grupper med ikoner ritade av kartans ritare; obligatorisk passage ("Obl. passage", tooltip) skiljs från valfri; kartbyte och bild (uppladdning) läggs därifrån.
- Vridhandtag för obligatorisk och valfri passage (5°-steg, Skift/andra fingret fritt), "Vrid efter sträckan", en ny passage i en bana vrids efter sträckan; ny ändring `SET_CONTROL_ORIENTATION`.
- Duplicera bana (`DUPLICATE_COURSE`, med gafflingar, nummer, tryckyta och specialobjekt); båda nya ändringarna i samarbetet, kontraktet och förslagens text.
- Kontroller utanför banan syns svagt med kod och fångas med ett klick i ringen ("Lägg in 45"; Alt/"Alltid ny" ger ny); "Visa andra banor svagt".
- Kontrollistan i Banor visar gafflingen som träd (grenar bredvid varandra, klick = arbeta i grenen), "Gaffla här" (2/3/4 grenar, slinga), Nästa gren, bokstäver på kartan, varianter med antal och bild.
- Ta bort bana frågar om kontrollerna som blir oanvända (ett ångra-steg); oanvända i Alla kontroller ritas grå streckade, filter, antal och "Ta bort alla oanvända".
- Verifierat: lint, typecheck, test (paketet: kopia, vinkel, uppspelning och rundresa till .ppen; webben: fångst, vridning, grenar, alla 16 specialobjekt); Playwright banlaggning-objekt-gaffling (ny, skärmbilder 1280/390 granskade), banlaggning, -utskrift, -mobil, -samarbete, -falt, -utseende och kontrollbeskrivning gröna lokalt; CI grönt.

### 2026-11-02 – BL-profiler och förslaget att godkänna (grenen bl-profil, ADR-0183 beslut 7)
- "BL skog" och "BL sprint" (tabellerna kontrollerade mot BL:s sidor 2026-11-02, källa och datum i profilen, tomma celler tolkade och märkta); ny tabell = ny profilversion, de gamla låsta och markerade som ersatta.
- Förslaget per kartfärg (namn, OCAD-id, CMYK, användning via `colorUsage`, ordning): säker, bekräfta, tvetydig. Godkännandet i förhandsvisningen: färgrutor före/efter, kartbit per färg, hela kartan före/efter med reglage, lagren som bild; beslut sparas i tävlingens kopia, kartfilen orörd.
- PDF med BL: CMYK (banan 35/95/0/0 som processfärg), banan i kartans färgordning under brunt, svart och 100 % blå (valbart); förhandskontrollen visar obekräftade färger och stoppar passmärket.
- Högdalen (BL skog): 20 säkra, 12 att bekräfta, 2 tvetydiga, 8 oanvända; banan hamnar under brun höjdkurva, grön punktsymbol över banan blir varning.
- Verifierat: lint, typecheck, test (Högdalen via `OTID_REAL_MAP`), test:integration, Ghostscript-rendering av ordningen (Högdalen/SBN26_2 före och efter: samma linjebredd, banan under brunt och svart); CI grönt med Playwright utskrift-bl mot driftbygget. Högdalen-varianten (`OTID_E2E_SBN_DIR`) grön lokalt med delbilder i 1280/390 px (jämförelsen, lagren, säker, bekräfta, tvetydig med "Välj BL-rad" utfälld), inget utanför skärmen.
- Återstår: provtryck hos BL; webbläsarens utkast lägger inte banan i färgordningen.

### 2026-11-02 – Förslag på kontrollbeskrivning ur kartfilen (grenen beskrivningsforslag, ADR-0180 beslut 13)
- Paketet: tabell ISOM 2017-2/ISSprOM 2019-2 → IOF 2018 D (namnet som reserv), regler för G (sida, fot/uppe på, kant, hörn in/ut, ände, del, mellan; väderstreck från nordlinjerna), C (flera likadana), E (raserad, djup, sank, stenig), F bara korsning/förgrening; säkerhet, förklaring, högst tre förslag.
- Webben: kartans Worker räknar; beskrivningspanelen visar förslaget som symboler med Godta, Godta alla tomma och alternativen, markerar objektet på kartan; kontroller utan D förhandsvisas ljusare ("förslag"); fältläget har raden "Förslag: … Godta". Allt via SET_DESCRIPTION.
- Ägarens filer: SBN26_2.ppen har inga D-rutor, så träffsäkerheten mot ägarens beskrivningar går inte att mäta. Mot min avläsning av kartan: Högdalen D rätt i 24 av 24 entydiga kontroller (8 av 32 oklara), Djurgården 16 av 16 (7 oklara). G kunde inte prövas mot facit.
- Verifierat: lint, typecheck, test (paketet 26 regeltester, webbens lib), ägartestet med `OTID_REAL_MAP`/`OTID_REAL_MAP_PPEN`/`OTID_REAL_MAP_FACIT`, Playwright banlaggning-beskrivningsforslag, banlaggning, banlaggning-mobil lokalt; CI grönt. Idé: ägaren skickar en .ppen med egna beskrivningar, så kan D och G mätas på riktigt.

### 2026-11-02 – Notiser: rita, kartfel och ta bort (grenen notiser, ADR-0181 beslut 8, migration 0037)
- Notiser tas bort (den som skrev eller den med ändra; svar och foto med; genom telefonens kö; andra editorer ser det). Ritning i notisen (`SKETCH`, ≤ 20 delar/1 000 punkter): dra eller klicka, ett finger ritar och två flyttar kartan, färg per slag, "är fel"/"ska vara här"; ritningen är markeringen och väljs på kartan, aldrig i utdata.
- Slaget kartfel (bara punkt eller ritning), filter öppna/klara/alla och slag i listan och på kartan; "Rita kartfel" under Mer i fältläget.
- `/course-setting/map-errors`: utskrift/PDF och GeoJSON (georefererad med `crs`, annars kartans mm) utan banor, koder, bannamn eller vem; slumpvis förskjutet utsnitt, varning nära kontroll (inte med som förval), foto av som förval.
- Rollen Kartritare (`COURSE_MAP`/nivå MAP): bara kartfilen och kartfelen (utan bana och foto) på `/map-errors`, svarar och markerar klart; aldrig dokumentet (integrationstest).
- Återstår: GeoJSON i OCAD inte provad med riktig fil; ägaren provar ritläget i terrängen.

### 2026-11-02 – Banans utseende och etiketten vid kontrollen (grenen utseende, ADR-0180 beslut 12)
- `SET_APPEARANCE` skriver om `<course-appearance>` som Purple Pen bara när något ändrats; mm på papperet per skala och varningar mot ISOM 2017-2/ISSprOM 2019-2; konfliktnycklar per fält.
- Inställningar → Utseende: snabbval (standard, förstorat 1:10 000, ISSprOM:s ring, 3,0 mm nummer), fria kvoter, skalning, avbrott vid sträckor, tabell per skala.
- Banor → Vid kontrollen: Nummer/Kod/Nummer och kod (1, 31, 1-31), poäng bara för poängbanor, samma för alla stafettbanor eller banor; texter som Purple Pen (3/7-31, 31(30)).
- Verifierat: lint, typecheck, test (Purple Pens 151 filer fram och tillbaka med ändrat utseende), Playwright banlaggning-utseende lokalt (1280/390), CI grönt med test:integration och alla specar. Återstår: ägaren provar en riktig nattbana; centrumpunkt, typsnitt och vit kant runt numren finns inte i O-Tid.

### 2026-11-02 – Steg 65: PDF för tryck med dekorfärger och övertryck (grenen steg65-pdf, ADR-0184)
- Paketet `print-pdf` (pdf-lib + fontkit, MIT): arken ur steg 64 som PDF utan omräkning; kartan som vektorer via `drawMap` med en PDF-kontext (`MapDrawingContext`, ingen dubbel geometri), ett Form XObject per utsnitt; Roboto/Roboto Condensed (OFL) inbäddade som delmängd.
- Färger: kartans dekorfärger som `/Separation`/`/DeviceN` (typ 4) med filens CMYK och övertryck (kartläsarna behåller nu separationerna), banan i profilens dekorfärg ("Purple") med /OP /op /OPM 1, vitt som knockout, skärmarker i `/All`; lägena tryckeri, tryckeri med kartan i CMYK och kontorsskrivare. Baksidor upprätt med /Duplex DuplexFlipLongEdge.
- Servern: kön `course_setting_print_job` (migration 0036), `print-worker` som egen process (nice 19, CPU-vikt 64, 384 MB, pool 2, SKIP LOCKED, livstecken), bara admin, 3 aktiva per tävling, 2 000 sidor/150 MB, PDF:er 7 dagar och utanför säkerhetskopian. Förhandsvisningen: förhandskontrollen mot PDF:ens förmåga, "Skapa PDF för tryck/kontorsskrivare", jobblista och nedladdning.
- Verifierat: lint, typecheck, test, test:integration (steg-65-tryck: avläsning på <2 s medan arbetaren skriver 1 800 sidor), Playwright banlaggning-pdf; qpdf --check, poppler och Ghostscript tiffsep: lilan på egen plåt. Högdalen/SBN26_2: 40 sidor 6 s 5 MB; 300 löpare med baksidor 4,8 s, 5,7 MB, 130 MB minne.
- Inte verifierat: provtryck, PDF/X/ICC (stöds inte), RIP:ar och Acrobats förhandsvisning. Undre lila ritas efter kartan (övertryck gör det lika i plåtarna, inte på kontorsskrivaren).

### 2026-11-01 – Steg 64: banpåtryck och utskriftslayout (grenen steg64-tryck, ADR-0180 beslut 11)
- Paketet: Purple Pens 16 specialobjekt tolkade bredvid `raw` (orörda om fälten inte ändrats, annars skrivna som Purple Pen) och ritade enligt CourseObject.cs och ISOM 2017-2/ISSprOM 2019-2 (korsraster 0,2/1,2 mm, gräns 0,7/1,0 mm, undre lila för passage, gräns, första hjälpen, vatten); beskrivningen på kartan med `layoutDescription` (också i spalter); figurerna i Purple Pens målningsordning (WHITE … COURSE). Siffrornas em-höjd nu som Purple Pen (5,57 mm för 4 mm siffror).
- Ändringar ADD/MOVE/UPDATE/DELETE_SPECIAL och SET_PRINT_AREA (också i samarbetets uppspelning: specialobjektens id översätts); tryckytan `printArea` per bana och för Alla kontroller, `allControlsPrintScale`.
- `layoutCoursePage`: papper, tryckyta (automatisk som Purple Pen eller fast ram), utskriftsskala, flera sidor, rubrik, variant per sida; bara data (kartklipp, transform, figurer med färgroll) för förhandsvisningen och steg 65.
- Editorn: verktyget Objekt (O) och flikarna Objekt (rita yta/linje med klick och Enter/Klar, ett klick för text, passage och beskrivning; banor, text, storlek, färg, spalter) och Utskrift (papper, riktning, marginal, skala, tryckyta, ram på kartan att dra). Förhandsvisningen `/course-setting/print`: kartan ur Workern (300 dpi) och påtrycket som SVG, en @page per pappersstorlek, raden om utkast.
- Verifierat: lint, typecheck, test (med `OTID_REAL_PPEN`=SBN26_2), test:integration (101 filer, 413 tester); Playwright banlaggning-utskrift (ny, och med ägarens filer via `OTID_E2E_SBN_DIR`), banlaggning, banlaggning-samarbete, banlaggning-mobil, kontrollbeskrivning gröna; skärmbilder av Högdalen/SBN granskade.
- Spärrar (ägarens krav): `routeBarriers` ger banans förbjudna/farliga områden, konstruktioner, gränser och förbjudna vägar som spärrar och valfria passager som öppningar; motorn rastrerar dem som BLOCK/CROSSING i samma rutnät (`LegInput.barriers`, bakåtkompatibelt). Editorn och kontrollkartans vägval skickar dem (kontrollkartan läser banläggningens dokument om det finns); analysen räknas om när ett objekt ändras. Ny varning LEG_THROUGH_FORBIDDEN. SBN26_2: sträckan genom området 534 m utan spärren, 716 m runt med den (bild i scratchpad).
- Utskriftsprofil, layoutmallar och en karta per löpare (ADR-0183 skriven): kartans färger per OCAD-färg utan att kartfilen ändras (`drawMap` colorAdjust), förhandskontroll, mallar med flera kartor per A4/A3, platshållare, logotyp, remsa och skärmarker; per löpare ur kartbuntarna med baksida eller remsa och kontroll av varianter och antal. Telefonen: Objekt och Utskrift bakom "Mer" (main 7046e91).
- Återstår: steg 65 (PDF med dekorfärger, övertryck, PDF/X/ICC); en sida per bana-del (`part`) och bilder via editorn finns inte; textbredder är uppskattade; varningen prövas inte mot kartfilens egna förbjudna områden (709/520).

### 2026-11-01 – Kartritningen: stolpar och färger (grenen kartritning, paketet map-file)
- Linjesymbolernas punktsymboler ritas: OCAD hörn/start/slut/sekundär (flaggorna i 870) och primär med slutlängd, antal per ställe och jämn fördelning; Mapper strecksymbol (streckpunkter, flagga 32), start/slut och mittsymboler. Kraftledningarnas stolpar (510/511) syns nu, liksom brons vingar, staketens och murarnas tecken. OCAD:s luckor (x 8 huvudlinje, x 4/y 4 kantlinjer) och ytornas stängande kantsträcka ritas rätt.
- Skärmfärgen ur CMYK med Purple Pens SWOP-tabell (BSD, notis i `swop-table.ts`) i stället för (1−c)(1−k): grön C80 Y100 blir (12, 177, 75), inte neon. Mappers naiva RGB ersätts; egen RGB behålls. CMYK orört. Purple Pen visar dessutom kartan i 70 % styrka som standard; övertryck simuleras inte (som Purple Pen som standard).
- Verifierat: map-file lint/typecheck/test, real-map (Djurgården OCAD+Mapper, Högdalen), rot typecheck/test, Playwright kartfil och banlaggning; före/efter-bilder på Högdalen och Djurgården granskade.

### 2026-11-01 – Steg 68: träningsgrupper (grenen steg68-grupper, ADR-0182)
- Migration 0035: `training_group` (kod i länken /g/<kod>, synligheten med standard länk/förnamn/bara ledarna, poängserie, mall), `training_group_member` (LEADER/MEMBER, läggs till med e-post), `training_group_series`, `training_group_request`, kartbiblioteket (`training_group_map`, `_source`, `_course_setting`) och `race_map_agreement`; `event.training_group_id`/`_series_id`. Inga nycklar från gruppen till tävlingar eller konton (purge följer nycklarna). Klubb med flera grupper: en tabell och en nullbar kolumn senare.
- Behörighet: `activeEventAdministrationGrant` ger en ledare ADMIN på gruppens tävlingar (efter egen ägare/admin, före funktionär); därmed `requireRaceRole`, banläggningen, förhandsvisningen och kopian. Gruppens tillfällen har inga egna administratörer. Att ta en tävling ur gruppen kräver en egen roll på evenemanget.
- Ny träning ur mall/förra/valt tillfälle via `copyRaceContent` (+ loppets inställningar och starttid); upprepning skapar alla i förväg, "Ångra framtida" tar bort framtida orörda (inga anmälda, inga avläsningar) med purge. Vanlig kopia av en ledare hamnar i gruppen; andras blir fristående.
- Kartbiblioteket KOPIERAR bild, kartfil och banläggning (in och ut), säkrast mot borttagning; avtalet följer som kopia per tävling och uppdateras när biblioteket ändras. Utgånget/"inte publik visning" spärrar kartbilden publikt (och därmed vägvalskartan, GPS-rutterna) tills admin väljer "Visa publikt ändå"; utgånget eller "bara träning" för en tävling stoppar ny träning tills ledaren går vidare.
- Namnen: gruppens val gäller gruppsidan och tävlingens egna publika sidor (de cachade listorna: resultat, stafett, mellantider, Live, startlista, deltagarsidan; fastställda listor, GPS-rutter, kontrollkartan); IOF XML publikt 404 utom vid fullt namn; inställningen ingår i innehållsversionen. Gruppens tävlingar listas inte på startsidan; "bara medlemmar" gäller också tävlingens sidor (privat cache). /g/ är noindex (robots.txt, X-Robots-Tag, meta).
- Deltagare känns igen på namnet (närvaro och poäng ur publicerade resultat); självanmälan på gruppsidan för dagens träning minns förra anmälan i telefonen.
- Verifierat: lint, typecheck, test, test:integration (101 filer, 413 tester; uppgraderingstestet steg 28 behövde de nya kolumnerna), Playwright traningsgrupp (ny), arbetsyta, publikt, kopiera, sjalvregistrering och sjalvregistrering-tavling gröna i dev; CI grönt (66 specar mot driftbygget); skärmbilder 1280/390 granskade.
- Återstår: inte provat av ägaren med en riktig grupp; säsongen räknar om alla tillfällens resultat vid varje visning (högst 60).

### 2026-11-01 – Steg 67: fältläget i mobilen (grenen steg67-falt)
- Kollad per kontroll i egen tabell (migration 0034 `course_setting_inspection`, PUT/GET `course-setting/inspections`), inte i dokumentet: bankontrollanten (läsa och kommentera) får bocka, en bock ger ingen version, inget förslag och ingen konflikt, en ny .ppen tar inte bort bockarna, och .ppen/banpåtryck/överföring är orörda (integrationstest). Den senaste vinner med tiden från telefonen (avbockning står kvar som rad); export ja, kopia nej. Diskret bock på kartan (orange om kontrollen flyttats efter kollen), fliken Kollat med "Ej kollade".
- Fältraden: Kollad, Notis här (kameran öppnas direkt, `capture="environment"`; vald kontroll eller positionen), Lista, Offline. Kompassens kon (`deviceorientationabsolute`, iOS `webkitCompassHeading` med lovfrågan), Följ släpper när kartan dras, ±m och varning över 15 m. Läsa och kommentera ser raden utan flyttknapparna.
- Utan nät: editorns osparade åtgärder (med versionen de bygger på och requestId för den som var på väg) och en kö med notiser (foton) och bockar i IndexedDB (`otid-course-setting`; ersätter localStorage-kopian), raderas först när servern svarat. Sidan öppnas ur telefonen utan nät eller utloggad; "Utan nät – N ändringar väntar", "Nätet är tillbaka: …" och avvisat i klartext; utloggad: logga in i ny flik, sidan skickar sedan (CSRF läses vid varje anrop).
- "Spara kartan för offline" (storleken visas): kartfilen i IndexedDB (används också med nät när sha256 stämmer) och service workern `/course-setting-sw.js` med scope `/admin/<tävling>/course-setting` (bara sidan och `/_next/static/`, aldrig API eller publika sidor; avläsningens `/readout/` orörd). Workerns filer: startas via blob när sidan styrs, annars styr ingen service worker dem.
- Verifierat: lint, typecheck, test, test:integration (100 filer, 408 tester); Playwright banlaggning-falt (ny), banlaggning-mobil, banlaggning-mobil-kartan, banlaggning, banlaggning-samarbete gröna i dev; banlaggning-falt med omladdning utan nät grön mot driftbygget bakom HTTPS lokalt och i CI (a27d58f, 65 specar). Utan nät i Playwright = `setOffline` + route som avbryter allt (setOffline gäller inte service workerns anrop); omladdningen utan nät provas bara mot driftbygget (dev-servern startar inte ur service workern).
- Återstår: ägaren provar i terrängen (iPhone och Android: kompassen, kameran, flygplansläge och omladdning, en riktig kartfil på 20–60 MB).

### 2026-11-01 – Steg 66: samarbete i banläggningen (grenen steg66-samarbete)
- Behörighet för banläggning per person och tävling (migration 0033 `course_setting_grant`, ändra/föreslå/läsa och kommentera), given under Inställningar → Personer som andra roller; `requireCourseSettingAccess` och tabellen `COURSE_SETTING_ROUTES` i race-roles.ts avgör alla banläggningens routes och kartfilens GET; ägare/admin har ändra, överföring och arbetssätt kräver admin. Resten av tävlingen nås inte (ingen roll på eventet). Mina tävlingar visar loppet med "Öppna banläggningen".
- Åtgärder i stället för hela dokument (`POST course-setting/edits`): paketets `replayEdits` (tillägg i `packages/course-setting`, med `PUT_OBJECTS` för ångra) spelar upp på aktuell version, översätter nya id, avvisar det som någon annan ändrat sedan (`course_setting_change`, den första vinner) och det som bygger på avvisade; samma requestId ger samma svar. Editorn ombaserar osparade åtgärder och ångra-historiken (`lib/course-setting-sync.ts`).
- Notiser (`course_setting_note`, svar, öppen/klar, foto ≤ 2 MB förminskat i webbläsaren) på punkt, kontroll, sträcka eller bana; markeringar som går att dölja; aldrig i banpåtryck, beskrivning, .ppen eller överföring (integrationstest jämför utdata). Förslag (`course_setting_suggestion`): förslagsläge för den som föreslår, granskning streckad ovanpå banan, godkänn helt/delvis eller avböj. Arbetssätt (Huvudbanläggare/Gemensamt) i lådans Inställningar.
- Ström per tävling (`course-setting/events`, SSE): ny version, notiser, förslag, arbetssätt och närvaro. Ett nav i processen utan databasfrågor (allt inloggat går till `web`, ADR-0177), så avläsningen påverkas inte.
- Arbetsytan i helskärm (ägarens önskemål): smal rad överst (banväljare, sparstatus, ångra/gör om, Fil-meny, helskärm), verktygsrad med ikoner och tangenter, låda med flikar (fäll ihop, dra bredd, varje flik skrollar), blad nerifrån under 900 px med fältläget (på 390 px namnet bara på vald flik), kryss i vald kontroll; rutan med vald kontroll bara med Välj (annars hamnade klick på den); vägvalens alternativ som lista (klick markerar linjen).
- Sidouppdraget (404 på POST map/source i dev): anropet nådde aldrig routen – Next (Turbopack) svarade med sin 404-sida och loggade "Failed to find Server Action" medan den kompilerade annat. Gick inte att framkalla med curl. Klienten skickar nu om en sådan 404 (inte appens JSON-404) och specarna förvärmer banläggningens routes.
- Verifierat: lint, typecheck, test, test:integration (99 filer, 407 tester; migrationen är 0033 efter main:s 0032_tomt_loppnamn), Playwright banlaggning-samarbete (två–tre användare, skärmbilder 1440×900 och 390×844 granskade), banlaggning, banlaggning-mobil, banlaggning-mobil-kartan, kontrollbeskrivning, kartfil, vagval-analys; CI grönt på 7afb4b1. Utvecklingslägets dubbla laddning monterade om editorn (ett klick försvann); rättat.
- Återstår: inte provat av ägaren med flera personer på riktigt; foton bara provade i tester.

### 2026-11-01 – Tomt loppnamn (gren tomt-loppnamn)
- Etapp/lopp är valfritt på riktigt: tomt sparas som "" (inte "Lopp 1") vid skapande, i Inställningar och vid kopiering; kontrakten tar emot och tål tomt.
- `raceTitle`/`raceDetails` i domänen: evenemangets namn och loppets bara när det finns, på alla rubriker, publika sidor, listor, utskrifter, kvitto, speaker och kartbuntar. Mina tävlingar: ensamt lopp utan namn visar datumet, flera "Lopp N".
- Migration 0032: skapandeförsökens loppnamn får vara tomt; det enda loppet i ett evenemang som heter exakt "Lopp 1" får inget namn (versionen räknas upp).

### 2026-11-01 – Ringklipp i banpåtrycket (grenen ringklipp, ADR-0180 beslut 10)
- Valbart i `event.circleCutting` (skrivs inte till .ppen): överlapp (bågen inne i den andra ringen bort, kraftig överlappning behåller en hel ring, högst hälften per ring, också målets inre) och detaljer (`detailCircleGaps`, symboltabell ISOM 2017-2/ISSprOM 2019-2, högst en fjärdedel, inte vid sträckorna, gap per ringstorlek).
- Webben: kartans Worker räknar detaljgapen 400 ms efter senaste ändringen (Högdalen/SBN26: 34 ringar 6–60 ms, första gången med index 70–210 ms); kryssrutorna och "Gör klippen fasta (för Purple Pen)" i egen komponent, sju rader i editorn.
- Verifierat: lint, typecheck, test (överlapp också över Purple Pens 151 testfiler); ägarens karta med `OTID_REAL_MAP`/`OTID_REAL_MAP_PPEN`; före/efter-bilder granskade; Playwright banlaggning (med kryssrutorna och fasta klipp) och banlaggning-mobil gröna.
- Idé: ringar med tre gap ser splittrade ut i översikt; ett tak på antal gap per ring kan prövas.

### 2026-11-01 – Vägvalsmodellen (grenen vagval-modell, ADR-0179)
- Kurvpassage = ekvidistans × (climbFactor 8 + descentFactor 3) / 2 (descentFactor minst 0,5); lutningsfaktor 0,2 ur kurvtätheten i marken, inte på stig/väg; passerbara branter/vallar/staket 2–15 m per passage.
- Alternativ upp till 25 % sämre, högst fyra, tydligt skilda; ±15 % gäller "ungefär lika". Ritningen: blå bästa väg, numrerade streckade alternativ ("1 · +8 %") med vit kant.
- Högdalen A 8–9 (OTID_SBN_DIR, SBN26_2.ppen): bästa vägen följer stigen runt kullen i stället för vit skog nedanför den; över kullen +13 % (ungefär lika).
- Verifierat: route-choice lint/typecheck/test, pnpm typecheck, pnpm test, Playwright vagval-analys och kontrollkarta; 1,5 km i Djurgården 0,88 s (last 3,8), lika snabbt som före ändringen.

### 2026-11-01 – Fältläget, snabbversion (grenen faltlage-snabb; hela fältläget är steg 67)
- Min position (WGS 84 → kartans mm med kartfilens georeferens, som kartans Worker nu skickar med), Flytta hit (medel under 5 s, avvikare > 2 × medianen kastas), pilar 1 m; under 700 px kartan på hela skärmen med stora knappar och "Uppgifter" (F, G). Permissions-Policy `geolocation=(self)` på `/admin/:raceId/course-setting`.
- Osparade ändringar ligger i localStorage tills servern sparat och erbjuds vid nästa öppning; statusen säger "Inte sparat – försöker igen". Logiken i `lib/course-setting-field.ts` och `-geo.ts` med enhetstester.
- Verifierat: lint, typecheck, test; Playwright banlaggning-mobil (390 × 844, fejkad position, nätfel och återställning) och banlaggning gröna. Inte provat på en riktig telefon i skogen.

### 2026-11-01 – Steg 63: kontrollbeskrivningar (paketet steg63-paket, webben steg63-webb, ihopslagna i main)
- Paketet: symbolerna ur Purple Pens `symbols.xml` (201, 2004 och 2018, sv/en/nb/fi/de; 20 kB gzip), `layoutDescription` och `describeControl` som Purple Pen (11 + 13 jämförelser tecken för tecken), SET_DESCRIPTION/…_TEXT_LINE.
- Editorn: beskrivningen för vald bana/variant (eller Alla kontroller) i spalten bredvid kartan, ritad som SVG ur `layoutDescription` och symbolernas figurer (vända rätt, i mm); rad ↔ kartval åt båda hållen, rutorna nås med Tab.
- Väljaren (C–H och riktningsraden "all"): `symbolsForBox`, ikon och namn på valt språk, sökning på namn/id, senast använda överst (i webbläsaren), "Ingen", fri text bara i F (paketet avvisar text i G, som Purple Pen), pilar/Enter/Escape. Textrader före/efter (`SET_DESCRIPTION_TEXT_LINE`); banans egna textrader visas men ändras inte.
- Kontrollens textbeskrivning (`describeControl`) i Vald-rutan. Inställningar: standard (SET_EVENT), språk (paketets fem) och visningssätt.
- Språket ligger i dokumentet (`event.descriptionLanguage` ↔ .ppen `<descriptions lang>`, SET_EVENT); visningssättet i webbläsaren.
- Utskrift `/admin/[raceId]/course-setting/descriptions` (bara admin): banor och varianter, symboler/text/båda, 5–7 mm, kopior; tätt i kolumner på A4 (`@page` utan marginal, 8 mm kant) med skärmarker; "Skriv ut" och "Ladda ned SVG" per bana. Bara svart.
- Verifierat: lint, typecheck, test; Playwright kontrollbeskrivning och banlaggning gröna. Ostadigt: uppladdningen av kartfilen gav 404 (POST map/source i dev-servern) i 2 av 6 körningar, i båda specarna; samma fel som steg 62 noterade, inte utrett.

### 2026-10-31 – Steg 62: banläggning – .ppen och editorn (paketet steg62-paket, webben steg62-webb, ihopslagna i main)
- `packages/course-setting`: .ppen in/ut utan förlust (Purple Pens 151 läsbara testfiler, nu fixturer i `fixtures/purplepen`), ändringar, varianter portade från Purple Pens QueryEvent (SBN26_2.ppen = SBN26_1.xml i namn och kodsiffror), kontroller, banpåtryck med Purple Pens mått; 201 tester.
- Migration 0031 `course_setting` (dokument, version, ändrad av/när, inläst .ppen orörd) och `course_setting_revision` (högst 50; autosparandet behåller en version per 10 min, alltid vid inläsning/återställning). Spara med `expectedVersion` (409 med aktuell version), lås per tävling, inte tävlingen (ADR-0177). Med i adminexporten och kopian, aldrig publikt.
- API `administrator/course-setting*` (läge/spara, import, versioner, återställ, originalfilen, överför); bara admin, skrivningar med CSRF.
- "Överför till tävlingen": dokumentet blir en `CourseFileProjection` som Purple Pens IOF-export (familj + Purple Pens variantkod, längd till 100 m, klasser ur undertiteln, MapPosition, Position med kartfilens georeferens) och går genom banfilens förhandsvisning och `applySyncAsAdmin`. Ägarens SBN26_2.ppen ger samma banor och varianter som SBN26_1.xml (manuellt, filen inte committad).
- Editorn `/admin/[raceId]/course-setting` (länk under Banor): kartfilen ritad i en Worker per vy, banpåtrycket i eget lager, zoom/panorering/nyp, banlista, verktyg (välj/flytta, ny kontroll/start/mål/passage, lägg in, brytpunkt), gaffling/slinga, flytta nummer, ångra/gör om, tangenter, autosparande med konfliktbesked, kontrollerna i klartext, vald sträckas vägval (route-choice-workern), .ppen in/ut, tidigare versioner.
- Logiken i `lib/course-setting-*` (kartvy, träff-test mot `ref`, editorns tillstånd, autosparande, texter) med enhetstester; fixturen `fixtures/course-setting/kartfil.ppen`.
- Verifierat: lint, typecheck, test, test:integration (97 filer, 401 tester), Playwright banlaggning, kartfil, kontrollkarta, vagval-analys. Ostadigt: banlaggning föll en gång av fem vid uppladdningen av kartfilen (okänd status, nu loggad); kartfil en gång när tävlingen skapades (kall dev-server).
- Återstår/ej gjort: stafettlagens varianter (Purple Pens relay-teams) förs inte över; banläggningen i editorn är bara provad i Playwright, inte av ägaren på en riktig bana.

### 2026-10-31 – Steg 60: vägvalsanalys (motorn steg60-motor, webben steg60-webb, ihopslagna i main)
- `packages/route-choice`: standardtabell (ISOM/ISSprOM + egna tumregler), kostnadsmodell, rutnät per sträcka (2 m / 0,5 m sprint, större ruta
  vid behov), A* med 16 grannar och två fält, stråk ≤ 5 %, upp till 3 alternativ, stigning ur höjdkurvorna, ±15 % → "ungefär lika", kalibrering.
- Migration 0030 `race_route_choice` (inställningar, publicerade bästa vägar med kartfilens sha256). Worker räknar i webbläsaren; servern lagrar.
- Kontrollkartans läge "Vägval": tabell, summa, varningar, karta med bästa väg, stråk och alternativ; inställningar, kalibrering, "Visa bästa vägval publikt".
- Djurgården H21, 20 sträckor: OCAD och Mapper samma besked (±10 m); 3 vägval, 13 tydligt bästa, 4 ungefär lika; ingen saknar väg.
- Prestanda: 1,5 km i terräng (≈ 690 000 celler) 0,66–0,90 s i Node på 2 kärnor; kostnadsmodellen 0,1–0,2 s.
- Kalibreringen bara provad på syntetiska spår; branter/vallar/staket som går att passera kostar inget extra ännu.
- Verifierat: lint, typecheck, test, test:integration (96 filer, 397 tester), Playwright vagval-analys, kartfil, kontrollkarta, strackanalys, banhemlighet, kartbuntar.
- Ostadigt: strackanalys föll två gånger i en serie av flera specar (kartbilden syns inte inom 15 s, rad 115) men går igenom ensam; inte utrett.

### 2026-10-31 – Steg 61: gafflingar till start och karta (agent C, gren steg61-gafflingar)
- Domän `map-bundles.ts`: en plan (`planMapBundles`) för tryckantal (löpare + lediga tider med efteranmälans variantregel + reserv i
  procent eller antal), kartbuntslistan (startnummer i startordning, per starttid eller per klass och variant) och baksidorna
  (`mapBackPages`: avdelare per variant, sidor = tryckantal) och ändringar sedan utskriften (`mapPrintChanges`). `wrongMapVariants`
  (fel karta, samma matchning/neutralisering som bedömningen) och `forkingReadiness` (kontrollen före tävlingen).
- Migration 0029: `map_print` (senaste utskriften per tävling och lista med läget då) och `race.map_reserve`.
- Webben: sidan Kartor till starten (länk under Start när någon klass är gafflad; funktionären läser och skriver ut, reserven kräver
  admin), baksidor med A4/A3, riktning, textens läge, spegling och provsida. Variantkod även i startlistan per starttid och per klubb
  (skärm och CSV). Fel karta i avläsningens besked och kvitto, deltagarkortet ("Godkänn på BD" via `changeEntryVariantAsAdmin` med
  orsaken i auditposten) och Anmälda-listan. Kontrollraden under Banor. IOF StartList skrev redan varianten (verifierat).
- Verifierat: se slutrapporten (lint, typecheck, test, test:integration, Playwright `kartbuntar` + gafflingar/avläsning/listor).
- Kvar: utskriften av baksidorna är bara provad i webbläsarens förhandsvisning, inte på papper mot tryckta kartor.

### 2026-10-31 – Steg 59: läsarna (agent A, gren steg59-lasare)
- `packages/map-file`: `readMapFile` för OCAD 12/2018+ och Mapper v9 till modellen i `model.ts`; georeferens SWEREF 99 TM, lokala zoner och RT 90 2,5 gon V
  (Lantmäteriets räkneexempel och 14 kontrollpunkter < 1 mm; RT 90 bara rundresa). 200 slumpfiler per format hänger inte.
- Djurgården 2025 (`OTID_REAL_MAP_DIR`, filerna committas inte): OCAD och Mapper ger samma 10 877 objekt och samma geometri per symbol; banfilens
  25 kontroller via kartfilens georeferens inom 0,07 m (OCAD) och 0,36 m (Mapper) från `Position`. Läses på < 0,5 s.

### 2026-10-31 – Steg 59: kartfilen i webben (agent B, gren steg59-webb)
- Skärmritning i `packages/map-file/src/render` (`drawMap`, `renderSize`): färgordning, ytor med raster/punktmönster (tonad yta när
  mönstret är för tätt), linjer med alla streck/dubbellinjer/upprepade tecken, punkter, text och kombinerade symboler; förenklingar på svenska.
- Webbläsaren läser och ritar i en Worker (`lib/map-file-worker.ts`, `OffscreenCanvas` → PNG, 8/10/12 px/mm, ritar om mindre över 30 MB)
  och räknar tre hörn till WGS 84 så att `race_map`s georeferens används. Uppladdningen (multipart) sparar `race_map_source` (migration 0028)
  och ersätter `race_map` i en transaktion med auditpost; ny kartbild tar bort kartfilen. Originalet bara till admin; Caddy 100 MB för sökvägen.
- Kontroller med `MapPosition` placeras på kartfilens mm (domänen `layoutControlMap` med `mapFile`), annars "Banfilen verkar inte vara gjord på
  den här kartan" och dagens ordning; samma på den publika vägvalskartan. Djurgården 2025 (OCAD och Mapper) med Natt-KM:s banfil: alla 25 på kartan.
- Verifierat: lint, typecheck, test, test:integration (94 filer), Playwright kartfil, kontrollkarta, strackanalys, banhemlighet, sakerhetshuvuden.
- Kvar: banläggarens kartfil i Banor (bara hänvisning från kontrollkartan); registerfärg och text längs linje förenklade.

### 2026-10-27 – Steg 57: placering vid avläsningen (agent I)
- Kvittot från servern har `placement` per godkänd avläsning: "2:a av 12 i mål · +2:14 efter Ada Ek", "Leder · 1:05 före tvåan",
  stafett "Laget 3:e av 12 efter sträcka 2 …" och "Sträcktid 23:10 · 4:e av 10 på sträckan …"; märkt preliminärt.
- Räknas i `web` ur den senast räknade arrangörs-/stafettlistan (`latest` i cachen) med avläsningarna sedan listan började
  räknas inlagda (`lib/readout-placement.ts`); domänen `readoutStanding`/`relayReadoutStanding`. ADR-0177 beslut 10.
- Avläsningsrutan och papperskvittot visar raden; utan nät "Placering visas när nätet är tillbaka".
- Lasttest (docs/lasttest.md): kvitto p95 514 → 589 ms, p99 1 007 → 812 ms, 150/150 med placering.
- Verifierat: lint, typecheck, test, test:integration (93 filer), build; Playwright placering, avlasaren, kopiera, avlasning-ko,
  stafett, stafett-steg50, gafflingar, rogaining, lanad-bricka, traningskvall, tavlingsfunktioner gröna en i taget;
  funktionarer 2 av 4 (fel i speakerns "Senast i mål" och i createRace, inte i avläsningen).
- Kvar: klassnamn matchas mot listan (två klasser med samma namn rankas ihop); teamsprint med utläsning efter sista
  sträckan placeras efter löparens första sträcka.

### 2026-10-27 – Steg 58: tävlingar över midnatt (agent A)
- Tävlingsdygnet till kl 12 dagen efter (`inRaceDay`): stämplingar efter 00:00 är tävlingens; "annan dag", radiopollern och övningsstationen följer det.
- Klockslag nära masstart/första start/klassens start (`parseRaceClockNear`): omstart 00:30 efter masstart 22:00 blir natten efter (stafettformulär, Start, lottning, starttid, rättad tid).
- Avläsningsskalet läser om kön innan beskedet visas (tidigare kunde "0 väntar" vara gammalt bredvid beskedet).
- E2E: tävlingen alltid i Stockholm, tävlingsdagen = startens datum (`raceStartedAgo`), kvitto per avläsning (`expectSaved`), `E2E_FAKE_CLOCK` för webbläsaren.
- CI-felen: de sista avläsningarna saknades (stafettens lag 2, listornas Eva); troligen kön, men inte återskapat lokalt med falsk klocka eller strypt processor.
- Övningsbrickan dras ur 400 ms efter stationens senaste svar (inte efter isättningen): med falsk klocka föll stafett-steg47 annars med "lästes inte färdigt" när webbläsaren hackade.
- Tester: domän `race-over-midnight`, webb `readout` (hackande utläsning), integration `steg-58-over-midnatt`, Playwright `avlasning-ko`; listor och stafett-steg47 med falsk klocka vid 21:59, 23:30, 00:10, 13:00 (TZ=UTC, driftbygget). Verifierat: lint, typecheck, test, test:integration, build, alla Playwright-specar en i taget (fest och tavlingstyper mot driftbygget: utvecklingsservern dödades av minnesgränsen).
- Kvar: fem specar med `ongoingRaceTimeZone`; ADR-0178.

### 2026-10-26 – Steg 54: tävlingen först (agent F)
- ADR-0177: `web` (tävlingen) och `web-public` + `web-public2` (publiken) bakom Caddy (`deploy/Caddyfile`, inloggade alltid
  till `web`), `cpu_shares` och minnestak, separata pooler med tidsgränser för publiken, lastavlastning (`lib/public-load.ts`).
- Avläsningen läser bara löparens/lagets del (`loadRaceSnapshot` med scope); stafett utan flygande omstart låses per lag.
  Arrangörens resultatlista cachas per version och Kvar i skogen delas i 2 s, båda med ändringsgenerationen i nyckeln.
- Efter CI:s driftjobb: tillträdet cachas inte (avpublicering/döljande syns direkt), en ändring i arbetsytan räknar upp
  generationen (Kvar i skogen och listorna räknas om, ingen äldre lista); publikt, konton, statusval, funktionarer 5 × gröna.
- Mätt (`docs/lasttest.md`): 1 000 besökare + målrusning: kvitto p95 6,8 → 0,68 s, arbetsytan p95 4,0 → 0,69 s, publiken
  p95 under 5 s men uppdatering p50 5 s (före 2,6 s). 25-manna 300 lag: kvitto p50 26,6 → 2,0 s, p95 91 → 11 s.
- `/om`: "Hur stora tävlingar klarar O-Tid?". Verifierat: lint, typecheck, enhets- och integrationstester (ny
  `steg-54-tavlingen-forst`), bygget, Playwright i utvecklingsläge och mot Caddy med tre produktionsinstanser (17 specar).
- Kvar: Docker-läget (`cpu_shares`, `mem_limit`, tre webbtjänster) provas först i CI:s driftjobb; tät 25-manna når inte 1 s.

### 2026-10-26 – Steg 55: bana utan klass (agent G)
- "Ny bana" kräver inte längre klass: utan klassnamn sparas bara banan (kontrakt, `createManualCourseClassAsAdmin`, journalens `class_id` NULL i `0027_bana_utan_klass`, audit `MANUAL_COURSE_CREATED_BY_ADMIN`). Startsätt och rogaining visas först med klassnamn; knapp och besked följer.
- Fälten i "Ny bana" och "Ny klass" linjeras överst (`fieldRowTop`), också när ett fält visar fel. Kontrollerat på 1280 och 390 px.
- "Ny klass" på en gafflad bana (tom grundföljd, bara varianter) avvisades som konflikt; nu går den att välja.
- Verifierat: lint, typecheck, enhets- och integrationstester (bana utan klass, omspelning, dubblettnamn, ändring, gaffling, klass, stafettsträcka, kontrollkarta), bygget, Playwright `bana-utan-klass` och specarna som använder formuläret.

### 2026-10-26 – Steg 56: stafettformuläret (agent H)
- "Ny stafettklass"/"Ändra stafettklass"/"Nytt lag": fel vid fälten (`relay-form-validation.ts`, `relay-fields.tsx`), sammanfattning överst, fokus på första felet; nekat sparande visas i formuläret, upptaget namn vid klassnamnet.
- Ingen klassbana i formuläret: "Bana sträcka N" krävs, snabbval "Samma bana på alla sträckor"; servern sätter klassens bana till sträcka 1:s och sparar alla sträckors banor (ADR-0174 beslut 10). Lagkort, publika resultat och startlista visar bana per sträcka när banorna skiljer sig; klasstabellen visar sträckornas banor.
- Mallar som en rad med val (vanlig, teamsprint, ungdom, linjestafett) med besked; "Fler inställningar" öppnas av mall eller fel. Tider 18:30, 18.30, 1830.
- Verifierat: lint, typecheck, enhetstester (web 410), integration (382, nytt fall i `adr-0174-stafett`), bygget; Playwright `stafett-steg56` (ny) och `stafett`, `stafett-steg47/48/50`. Kvar: arbetsytans startlista visar fortfarande klassens rubrikbana (sträcka 1:s) för stafett.
### 2026-10-26 – Steg 51: lasttest (agent C)
- `docs/lasttest.md`: scenarier, uppställning (produktionsbygget, PostgreSQL 17, cgroup 2 kärnor/4 GB), resultat och gränser; skripten i `scripts/lasttest/`.
- Före: 100 besökare på 3 000 löpare mättade CX23 (publika anrop 30 s, avläsningspaketet kom aldrig).
- Rättat: publika listor en gång per tävlingsversion (`lib/public-race-cache.ts`, gzip/ETag, versionsnyckel), stora listor inte i sidan, SSE samlar och väcker efter uträkningen, sidorna sprider hämtningen och hämtar mer sällan med öppen ström.
- Rättat: stafettsynk bara för laget utan flygande omstart (25-manna 1,1–1,6 s → 0,33 s per avläsning), starttidsflytt bara för klassen (15 s → 1–2 s), `= any()` i stället för `inArray`, omförsök vid 40001, två webbinstanser (`web2`) bakom Caddy.
- Efter: 300 besökare p95 0,5–0,95 s publikt, uppdatering p95 4,0 s; kvitto p95 1,3–1,7 s (målet 1 s nås inte); 500 besökare p95 1,2–1,5 s.
- Verifierat: lint, typecheck, enhets- och integrationstester (ny `steg-51-lasttest`), bygget, Playwright publikt/live/listor/stafett/gafflingar; `funktionarer.spec.ts` fallerar på speakern även på main ac2e06d.
- Kvar: avläsningen läser hela avläsningspaketet (se Idéer); 25-manna med täta växlingar; docker-läget i `server.sh` och `web2` i drift är inte provade (inga bilder i miljön).
- Efter sammanslagningen med main (steg 50, 52, 53): CI:s driftjobb såg inaktuella publika listor (live, stafett 47/48, listor, gafflingsbild). Rättat i cachen: äldre lista bara när enbart nya resultat kommit in och då märkt `x-otid-stale` (sidan hämtar igen efter 3–4 s), annars väntar anropet på den nya listan; uträkning från före en ändring görs om; sidorna läser versionen direkt; reserven med öppen ström 10 s. Provat med två produktionsinstanser bakom en lastbalanserare (least_conn och slumpvis).
- Live inom 5 s med två instanser: instansen som bara får hämtningarna lyssnar nu på resultatströmmen och räknar om i förväg, väckningen ger alltid den nya versionen, äldre lista direkt bara om högst 1 s gammal, ny hämtning efter 1,5–2,5 s. Mätt bakom Caddy 2.11: avläsning till Live 0,5–2,0 s (förut upp till 5 s), också under full last.
### 2026-10-26 – Steg 53: snabbare utläsning av nyare brickor (agent E)
- SI10/11/SIAC och SI6 läses block för block efter antalet stämplingar i block 0 (som MeOS); SIAC läser också block 1.
  20 stämplingar: 2 svar (SIAC 3) i stället för 5 eller 8; vid 4 800 baud ca 0,6–0,9 s i stället för 1,4–2,3 s.
- Oväntat svar (NAK, fel block, tidsgräns, fel bricka, block som inte går ihop) ger "alla block" direkt för samma bricka och
  en post i felsökningsloggen. Inställningen "Snabb utläsning av SI10/11/SIAC" (på) kan stänga av det.
- Felsökningsloggen har nu `notes`: stationens inställningar, utläsningssätt, svar och ms per bricka.
- Tester: `packages/sportident/test/fast-read.test.ts` (plan, reserv, bit för bit, natt-KM), webb `readout.test.ts`,
  Playwright `avlasaren`. Bara provat med den falska stationen; ägaren provar SIAC, SI10, SI8 och SI5 på riktigt.

### 2026-10-26 – Steg 52 del 2: kontrollkartan (agent D)
- Banor → "Kontrollkarta" (dialog): belastning (färg, storlek, tabell; planerade eller stämplingar) eller en bana/variant med linjer och nummer. SVG utan bibliotek, kartbilden under när den är georefererad.
- Lägen: WGS 84, annars kartlägen (MapPosition mm + Map/Scale, sparas nu vid inläsning, kopiering och synk; migration 0026).
- Deltagarkortet och den publika deltagarsidan (när banorna är publika): "Visa på kartan" med saknade, fel ordning och ur funktion.
- Tester: domän `control-map`, iof `parser`, webb `control-map`, integration `steg-52-kontrollkarta`, Playwright `kontrollkarta`.
- Playwright `gafflingar` faller i den här miljön även på main (75ce9d9) vid deltagarkortets resultat; inte undersökt vidare.

### 2026-10-26 – Steg 52 del 1: banhemlighet (agent D)
- Ny regel (ADR-0176, `courseSecrecy`): banorna är publika när alla ej strukna har resultat eller beslut, när resultaten är fastställda eller när arrangören valt "Visa banorna publikt nu" (`race.courses_public_at`, migration 0026, auditpost, går att ångra).
- Innan dess publikt: ingen gafflingsbild i resultatlistan och på deltagarsidan och ingen bana på vägvalskartan. Variant och sträcktider står kvar.
- Arrangören och funktionärerna ser allt, även på de publika sidorna när de är inloggade (svaret cachas då inte delat). Läget visas under Publicera.
- Tester: domän `course-secrecy`, integration `steg-52-banhemlighet` och `adr-0171-map-routes`, Playwright `banhemlighet`.

### 2026-10-26 – Steg 50: teamsprint med utläsning efter varje sträcka (agent A)
- Förval som MeOS (`class.relay_readout_mode`, migration 0024): utläsningen går till löparens första sträcka utan resultat och bedöms mot stämplingarna efter förra utläsningens mål; ingen växlingskontroll behövs. Steg 48:s sätt är ett val.
- Dubblett = omläsning; tidigare måltid eller alla sträckor utlästa blir okänd utläsning med besked. Glömd utläsning: växlingskontrollen om den finns, annars banorna i tur och ordning och "Utläsning efter sträcka X saknas".
- En sträcka som saknar start (föregående saknar växling) räknas som ute, inte felstämplad. Delningen räknas ur sträckornas resultatrevisioner.
- Avläsningens besked "Lag 12 Ek – sträcka 3 (Ada Ek, andra sträckan)"; lagkortet visar varje sträckas utläsning; övningsstationen har en bricka per sträcka.
- Rättat: teamsprint vid okända utläsningar (journalens brickkoppling hör till brickan) och omläsning; löpare, växlingskontroll och utläsningssätt kan ändras när lag finns.
- Tester: domän `team-sprint-steg50`, integration `adr-0174-teamsprint-utlasning`, Playwright `stafett-steg50`; `stafett-steg48` provar valet efter sista sträckan.

### 2026-10-26 – Steg 48: flera löpare per sträcka och teamsprint (agent A)
- Parallella sträckor (migration 0022: `relay_leg.runners`, växlings- och godkännanderegel, `entry.relay_leg_order`): FIRST/LAST, ALL/ANY.
- Teamsprint: växlingskontroll per klass, brickan på löparens första sträcka (`entry.relay_card_entry_id`), avläsningen delas i resultatmotorn; saknad växling ger besked.
- Lagformulär, lagkort, resultatlista ("växlade"), avläsningsskalet (alla sträckor på brickan), mallen Teamsprint.
- IOF EntryList TeamEntry (Leg, LegOrder) importeras; LegOrder i resultatlistan; startlistan tar flera löpare per sträcka.
- Rättat: klassynken upprepas tills starterna är stabila (avläsning i omvänd ordning, teamsprintens sista sträcka); stafettens skrivningar får 64 KiB (25 sträckor gick inte att spara med 4 KiB).
- Tester: domän `relay-steg48`, integration `adr-0174-flera-lopare`, Playwright `stafett-steg48`.
- Kvar: Eventors `TeamSequence`; teamsprintdelar i okänd-bricka-lösningen och omläsning; ändra löpare/växlingskontroll bara innan lag finns.

### 2026-10-25 – Steg 47: stafett på riktigt (agent A)
- Bana per sträcka (`relay_leg.course_version_id`, migration 0021, underlagshash per sträcka), AllowedOnLeg i IOF, banan per sträcka i startlista/export.
- Ändra stafettklass med besked och omräkning; ändra/ta bort/stryk lag, hela laget ej start, byt variant per sträcka.
- Omstart: flyttad tid räknas om, flygande omstart (ledarens växling + gräns), klassynk under lås per klass, SOFT TR 5.8.2 som förval.
- Rättvis gaffling (utjämnad/fulgaffling) med kontroll per lag i lagvyn; funktionärsvy för omstarter; radio, Live, speaker och vägval för sträcklöpare; 30 sträckor.
- Tester: domän `relay-steg47`, integration `adr-0174-stafett` (25 × 300: avläsning 0,35 s, publik lista 0,25 s), Playwright `stafett-steg47`.
- Kvar: längd per variant (kräver steg 49:s variantlängd). Två Playwright-test behöver sex timmar av dygnet: tävlingen läggs i New York-tid när det inte ryms i Stockholm.
### 2026-10-25 – Steg 49: gafflingar som struktur och bild (ADR-0175)
- Domän `course-forking.ts`: enkel gaffling och fjäril (Purple Pen fork/loop) i följd, varianter med OCAD/Purple Pen-koder, härledning ur banfilens varianter, graf, rättvisa per gafflingssätt (Utjämnad/Fulgaffling, stoppar aldrig), längd ur lägen; `buildLegSplitTable` (sträcktider per kontrollpar).
- Migration 0023: `course_version.forking`, `course.forking_mode`, start/mål-lägen, `course_variant.length_meters`, `control.latitude/longitude`. Redigera bana tar en struktur: löparna behåller kontrollföljden under ny kod, försvunna får ny variant genom fördelningen; omräkning i samma transaktion.
- Banor: bilden (SVG) med anmälda/avlästa per gren, Gafflingssätt, längd och skillnad per variant, "Gaffla banan", "Redigera gafflingar" (klick på kontroll/sträcka i bilden, fält per alternativ, varianterna direkt), "Gör om till struktur".
- Publikt: "Visa gafflingar" i resultatlistan och på deltagarsidan; sträcktidsanalysen per sträcka (förval) eller per variant; banan på vägvalskartan.
- Tester: domän `course-forking`, `split-table`; iof-xml `parser`; webb `forking-diagram`; integration `steg-49-gafflingsstruktur`, `adr-0171-map-routes`; Playwright `gafflingsbild` (ny), `gafflingar`, `stafett`, `listor`, `strackanalys`.
- Kvar: gaffling inuti fjäril går inte att bygga; banan ritas inte på en egen karta i arbetsytan.

### 2026-10-25 – Steg 44: rättelser efter genomlysningen (stopp och fest)
- Speakern: strukna löpare filtreras i urvalet av de 25 senaste (gav 500). Migratorn bokför per tagg (ny kolumn `tag`; äldre rader matchas på `when` eller hash och får taggen), kör varje saknad migration i journalordning oavsett `when`; journalens `idx` är nu 0..n (0014–0018 numrerades om).
- Manuella beslut följer med vid omräkning (banredigering, starttid, lottning): beslutet tas bort och läggs på nytt ovanpå den nya tekniska revisionen (`carryManualDecisions`), med samma innehåll (manuell tid: måltiden står kvar, starten följer den kända starten). Godkännande som inte behövs längre tas bara bort. "N löpare har manuella beslut" i banändringens besked. Placeringar och "Resultaten är klara" fungerar efter banredigering (motor #2 och #8).
- Fest: `card_readout.simulated` (0019, ifylld ur råmeddelandet); övningsstationens köp räknas inte i summeringen, CSV eller fest-sidan, bardisken varnar. "Ta bort incheckning/utcheckning" (admin, `party_presence_void`, auditpost); samma målstämpling checkar inte ut igen. Personalens läge gäller en utläsning. Dubbelstämpling mot senast räknade köpet (0/4/8/12 s → 2 köp). Självregistrering på en pinne med köp avvisas ("gå till bardisken"). Namnrutan 20 s med kö.
- Tester: domän `decision-carry`, `party`; webb `party`; integration `steg-44-migrator`, `speaker-board`, `adr-0169-course-edit`, `administrator-start-time`, `entry-changes`, `steg-40-fest`, `steg-41-sjalvregistrering`; `migration-journal`. Verifierat: lint, typecheck, test, test:integration (340, med `--testTimeout=60000`), build, Playwright `fest`, `sjalvregistrering`, `redigera-bana`, `manuellt`, `lottning`, `avslut`.
- Beslut utan avläsning (manuell tid för tappad bricka, brutit, disk) läggs på nytt när de bygger på ett äldre underlag; i en klass med lottad start följer den manuella tidens start den nya starttiden.
- Risk: "Ta bort in-/utcheckning" är bara för admin (som ångra köp). `notRecalculatedCount` blir alltid 0 och kan tas bort ur kontrakten. Integrationstester med 5 s-gräns faller under last (tre agenter samtidigt).

### 2026-10-25 – Steg 45: rättelser efter genomlysningen (avläsning, regler, drift)
- Avläsningskön: 400/404/409 skickas om en och en och hålls åt sidan ("Försök igen"), 429 väntar; resten av kön går. Stationsklocka > 6 h fel: datorns klocka (clockSource device) och besked.
- Otolkade avläsningar (SiTimeError): råramarna skickas till `uninterpreted-readouts` (råmeddelande, parser_status uninterpreted), "Ladda ner listan"; Avläsning → "Otolkade avläsningar" läser om med datorns klocka eller angiven tid (ny avläsning, okänd bricka under Okända brickor).
- Regler: rättad starttid/manuell tid efter tidsjustering (`preparedReadoutTimes`); omräkning tar aldrig en avläsning som någon annans resultat bygger på (NO_READOUT); "Beslut att se över" (deltagarkort, kopplingskvitto, Efterarbete) när ett beslut döljer en senare avläsning; station ALL = alla enheter; disk/utom tävlan ovanpå manuell tid; utom tävlan på rogaining.
- Migration 0020 (station ALL, index card_readout(race_id, read_at)). Drift: backup varje timme 08–23 (48 + dagsbackup, atomärt), `sh /backup.sh dump`, scp, återställning, misslyckad migrering, build före up -d, swap, loggstorlek.
- Tester: webb `readout`, `clock`, `failed-readouts`, `decision-review`; domän `station-corrections`, `decision-review`, `manual-decision`, `rogaining`; integration `steg-45-rattelser`, `steg-31-lanad-bricka`, `entry-status-times`.
- Motor 0.6.0: vid lika många matchade kontroller väljs stämplingar mellan start och mål (oröjd bricka); "Godkänd, men inga sträcktider" i avläsningens besked.
- Kvar: otolkade avläsningar stoppar inte "Resultaten är klara"; varningen för godkänt utan sträcktider finns bara på avläsningssidan.

### 2026-10-25 – Steg 46: rättelser efter genomlysningen, säkerhet och integritet
- Huvuden: nosniff, Referrer-Policy och X-Frame-Options DENY på alla svar (`next.config.ts`); strikt CSP med nonce på Next-sidorna (`src/proxy.ts`, `lib/content-security-policy.ts`, rotlayouten renderar vid förfrågan); avläsningen/bardisken får serial/usb på `/admin/{id}/readout` och `/readout/`. Inga sidor bäddas in, så inga undantag. Playwright `sakerhetshuvuden` läser de riktiga huvudena.
- Fest: "Visa namn på den publika sidan" av för nya fester (`partyShowsPublicNames`); formuläret och fest-sidan säger "Dina köp visas med ditt visningsnamn på den här sidan." när namnen visas.
- /integritet och /om: fest, självregistrering och IP-hash, bricknummer i startlistan, live och sträcktider, noindex, lagring och radering.
- Tävling: självregistrerade märks "självreg." i den publika startlistan (enklast och syns direkt; att vänta på bekräftelse kräver ett nytt flöde), 100 per tävling och dygn, "Stryk alla självregistrerade som inte läst ut" under Anmälda (förhandsvisning, auditpost per deltagare, idempotent).
- Spärrar: HMAC med `OTID_THROTTLE_SECRET` (reserv `DATABASE_URL`, inget behöver läggas till i drift), rader äldre än två dygn rensas vid skrivning; inloggningen spärras också per IP (30 fel/15 min). Spärren per e-post var redan tidsbegränsad (15 min).
- Bardiskens namn och klubb normaliseras; hjälpen och Personer med behörighet säger att funktionären ser fullt namn och kan ladda ner CSV.
- Tester: domän `party-public-names`, integration `steg-46-sakerhet` (+ `steg-41` med namn på), Playwright `sakerhetshuvuden`, `sjalvregistrering-tavling`, `fest`, `sjalvregistrering`.

### 2026-10-24 – Steg 42: fest – Eventor-nyckel, kvällens sträcktider och QR-skylt
- Fest-typen visar Eventor-nyckeln och löpardatabasen under Inställningar (utan tävlingsval och import).
- "Kvällens sträcktider" (`#stracktider`) på `/fest/{kod}`: en rad per gäst med köp (flest först, vid lika tidigaste första köpet), In, varje köp ("21:14 Margarita" med färgprick per grupp/vara), Mål och "+18:30" sedan förra händelsen; Totalt = antal köp och tid från incheckning (eller första köpet) till utcheckning (eller senaste köpet). Bara köp som räknas (`partyLedger`: start, dubbelstämpling, ångrade bort). Rullar i sidled med namnet fast; var 10:e sekund.
- Namn bara visningsnamnet via JavaScript; namn av ger "Gäst N" (numrerade efter när gästen först syntes). Kontraktet `splits` är strikt (bara `guestNumber`, valfritt `name`, tider, varunamn, grupp); `superRefine` avvisar namn när namnvisning är av.
- Raden under rubriken: "Registrera din pinne" utfällbar (knapp med aria-expanded, stängd, bara när självregistreringen är öppen), länk "Kvällens sträcktider" och tre rader om hur man betalar (i18n).
- QR-skylt `/fest/{kod}/qr` (A4 stående, @page, 100 %): rubrik och logga i festens utseende, QR till `/fest/{kod}`, adressen och hur man betalar, inga namn; samma grind, X-Robots-Tag och robots-meta. "Skriv ut QR-skylt" i fest-arbetsytan.
- Tester: domän `party` (sträcktider, sortering, Gäst N), webb `party-splits`, integration `steg-40-fest` (steg 42, båda namnlägena utan bricka/fullt namn/belopp), Playwright `fest` och `sjalvregistrering`. Verifierat: lint, typecheck, test, test:integration (330), build. Skärmbilder granskade på 390 och 1280 px.
- Risk: "Summan dras från ditt klubbkonto" är ett antagande i texten (`party-public-sv.ts`); ändra om betalningen sker på annat sätt. Ett köp efter utcheckningen står före Mål-kolumnen.

### 2026-10-24 – Steg 41: självregistrering på tävlingsdagen
- "Tillåt självregistrering på tävlingsdagen" (`race.self_registration`, migration 0018, av som standard): sparas via Inställningarnas anrop med auditpost; i fest-arbetsytan och under Inställningar (inte stafett).
- "Registrera din pinne" på `/fest/{kod}` och `/t/{kod}` utan inloggning (`/api/public/races/{id}/self-registration`, publika grinden + tjänstens egen kontroll: på, publicerad, tävlingsdagen i tävlingens tidszon; en fest även natten efter till kl 06). Exakt Origin, 4 KiB-body, spärr 20 per 10 min per IP (hashad) och 300 per dygn per tävling, dolt fält som fälla, normaliserade namn (60/80 tecken), auditpost med källa PUBLIC_SELF_REGISTRATION utan IP.
- Upptagen bricka (aktiv koppling eller festgäst med namn) avvisas, inget skrivs över. Fest: gästen namnges (även en okänd avläsning), bardisken känner igen brickan vid nästa hämtning (5 s). Andra typer: ny deltagare i vald klass med brickan; en okänd avläsning bedöms direkt (UNKNOWN_READOUT_RESOLUTION).
- "Självregistrerad" i deltagarlistan och gästlistan; festen har "Koppla bort pinnen" (admin, auditpost). Deltagare ändras och stryks som vanligt.
- Fest: visningsnamn (smeknamn, högst 40 tecken, förval förnamn + efternamnets första bokstav) i formuläret, bardiskens namnruta och arbetsytan; den publika sidan, det publika API:et och kiosken visar bara visningsnamnet. Arbetsytan och CSV har fullt namn och visningsnamn i egna kolumner.
- Tester: domän `party` (visningsnamn), integration `steg-41-sjalvregistrering` (6), `steg-40-fest` (visningsnamn publikt), Playwright `sjalvregistrering`. Verifierat: lint, typecheck, test, test:integration, build, Playwright `sjalvregistrering`, `fest`, `publikt`. Skärmbilder granskade på 390 och 1280 px.
- Utseendet "Centrum OK 20 år" (förinställningens röda som huvudfärg, `partyLook`): rubriker och stora siffror i Poppins Bold (`@fontsource/poppins` 5.2.7, SIL OFL, självhostad, bara 700 latin/latin-ext), centrumröd #AE1917 i rubrikband och kortens rubrikrader, grönt #62C83A bara i staplar och dekor, mörkgrön #2E7D18 för grön text, #F2F2F2 med vita kort, röd topplist på kioskens bekräftelse. Kontrast mätt (vit på rött 7,1:1, rött på vitt 7,1:1, mörkgrönt 5,2:1/4,6:1). Andra fester och tävlingssidor oförändrade. Playwright `fest` kontrollerar Poppins.
- Risk: spärren per IP slår till om många gäster delar lokalens wifi (20 per 10 min). Löpardatabasens förslag i bardiskens namnruta visar fortfarande fulla namn när man söker.

### 2026-10-24 – Steg 40: fest-läge med bardisk (Centrum OK 20 år)
- Tävlingstypen "Fest" (PARTY, migration 0016): delarna Fest, Publicera och Inställningar. Varor = kontrollenheter med kod, namn och pris (öre, prishistorik så att gamla köp behåller priset). Köpen räknas fram ur avläsningarnas stämplingar (`domain/party.ts`): varukod efter festens start, samma stämpling som läses ut igen ger ett köp, samma kod igen är ett nytt köp men inom "Dubbelstämpling inom (sekunder)" (förval 5) ett. Startstämpling checkar in, målstämpling checkar ut; bardiskens in-/utcheckning är egna rader (idempotenta på enhet + löpnummer). Ångra köp är en ny rad med orsak och auditpost. Gäst = egen tabell bricka → namn per fest (ingen entry: festen har inga klasser eller banor och ingen bedömning).
- Bardisken = avläsningssidan för en fest (samma station, Web Serial/WebUSB, automatisk anslutning, ljud, avläsningskö): ett fönster i automatiskt läge (första utläsningen "Välkommen", sedan nya köp och kvällens summa, "Inga nya köp" med neutral ton, mål = "Utcheckad"). Okänd bricka: namnruta med förslag ur löpardatabasen och kvällens gäster; exakt brickträff sparas direkt ("Inte du? Ändra"). In-/utcheckning och namn köas i IndexedDB (`otid-party`). "Personal" (bekräftelse, 30 s) har Checka in, Köp/verifiera och Checka ut, stationsknappar och länkar. Hela skärmen.
- Arbetsytan: start, dubbelstämpling, namn publikt, utseende (förinställning Centrum OK 20 år, logga PNG/JPEG ≤ 1 MB), varor, köp med summa per person, in-/utcheckade, varning för nästan full SI5/SI8/SI9, ångra (admin), CSV (UTF-8 med BOM, semikolon). Funktionären köper, sätter namn och checkar ut men ändrar inte varor och ångrar inte.
- Publik sida `/fest/{kod}` (från `/t/{kod}`): siffror, vad som säljer bäst, köp per kvart, senaste köpen, rolig statistik; namn bara via JavaScript, belopp och bricka aldrig. X-Robots-Tag (next.config), robots-meta och robots.txt bara för `/fest/` och `/api/public/parties/`.
- Förinställningen "Centrum OK 20 år" (rubrik Jubileumsbaren, röd/grön, prislistan 31–38 läggs till efter bekräftelse om koden saknas), grupp per vara (migration 0017, "Drinkar totalt") och "Skyltar till enheterna" (etiketter 45 × 30/60 × 35/90 × 45 mm, A4, 100 % skala).
- Tester: domän `party` (14), webb `party` och `help-sv`, integration `steg-40-fest` (5), Playwright `fest`. Verifierat: lint, typecheck, test, test:integration (323), build, Playwright `fest`, `traningskvall`, `tavlingstyper`, `avlasaren`, `hjalp`. Skärmbilder granskade på 390 och 1280 px.
- Risk: provat bara med övningsstationen, inte med riktig station och SIAC på plattan. Gamla stämplingar på oröjda brickor kan fylla SI5/SI8 (30) – ha en töm-enhet vid ingången.

### 2026-10-21 – Steg 38: avsluta tävlingen
- Rotorsak H12: fastställandet frös bara beslut i en fast lista; manuell tid, godkända kontroller och rättad tid (revision utan avläsning) föll igenom till "kan inte kontrolleras" (`INVALID_RESULT_REVISION`). Med omläsning (steg 36) ligger ett sådant beslut kvar ovanpå. Nu fryses alla beslut (`frozenManualDecisionCauseSchema`).
- Hinder per löpare: "Resultaten är klara" listar vem (t.ex. "H21: Dan Borta har inget resultat …") med "Öppna" till deltagarkortet.
- "Bekräfta felstämplad" (valfri orsak) och "Ta bort bekräftelsen": beslut som revision (MANUAL_MISPUNCH_CONFIRMATION, migration 0015) med auditpost, ligger kvar över ny avläsning och omräkning. Bekräftade (och manuell tid som felstämplad) räknas inte som att titta på; obekräftade stoppar inte, "N felstämplade är inte bekräftade" visas som information.
- Brutit, disk, utom tävlan och deltog utan tid behåller avläsningens start och sträcktider fram till sista stämplade kontrollen (utan mål räknas de om ur avläsningen), utan tid och placering: publikt, sträcktidsanalys, deltagarkort och IOF (DidNotFinish/NotCompeting med SplitTime).
- Tester: domän `manual-decision`, kontrakt, `iof-xml`, integration `steg-38-avslut` (H12, hinder, bekräftelse, sträcktider, hel klubbtävling med IOF mot XSD via xmllint när IOF_XSD är satt), Playwright `avslut`. Verifierat: lint, typecheck, test, test:integration, build, Playwright `avslut`, `listor`, `statusval`, `manuellt`, `omlasning`.
- Risk: 0015 har `when` 1798819200000; steg 37:s 0013 måste få högre `when` om den slås ihop efter att 0015 körts (se steg 36).

### 2026-10-21 – Steg 37: Om O-Tid, kontakt och hjälp
- `/om` (utan inloggning): vad O-Tid är, beta och gratis, hur det är gjort (Joel Berring med AI-stöd, Next.js/TypeScript, PostgreSQL, egen server), elva tekniska funktioner kontrollerade mot koden (bricktyperna med förbehåll: inte alla provade i skarpt läge), kontakt och skapa konto.
- Sidfoten "O-Tid · beta · Frågor: otid@berring.se · Om O-Tid · Personuppgifter" på publika sidor (layouten) och längst ned i arbetsytan (länkar i ny flik), dold vid utskrift; avläsningssidan har ingen. Adressen bara i `lib/contact.ts`; `OTID_CONTACT_EMAIL` har den som förval (/integritet visar alltid en adress).
- "Hjälp" i arbetsytans toppbalk (även på 390 px), på Mina tävlingar och på avläsningssidan: modal `<dialog>` vid högra kanten med sökfält, stegets artiklar först, sedan resten; Esc (även med text i fältet) och Stäng stänger, fokus tillbaka till knappen. 15 artiklar i `i18n/help-sv.ts` med vyer.
- Tester: `help-sv` (varje citerad knapp/väg finns som UI-text, 3–8 meningar, varje vy har artiklar), `help-search` (å/ä/ö, versaler, alla ord, vyn först), Playwright `hjalp`. Verifierat: lint, typecheck, test, build, Playwright `hjalp`, `arbetsyta`, `publikt`, `avlasaren`, `traningskvall`, `funktionarer`. Skärmbilder granskade på 390 och 1280 px.
- Risk: hjälptexterna måste hållas i takt med UI; testet fångar ändrade knappnamn men inte ändrat beteende.

### 2026-10-21 – Steg 39: lokalt stoppade avläsningar avkodas på nytt
- Natt-KM: SIAC-avläsningarna med skräpstämplingar (kod 0 ur block 1) stoppades i webbläsaren (LOCAL_INVALID) och kom aldrig till servern, så "Läs om från rådata" hade inget att läsa om. `requeueLocallyInvalid` avkodar nu sådana avläsningar på nytt från råramarna (`decodeRecordedFrames`, samma tidsreferens som vid avläsningen och tävlingens tidszon) och lägger dem i kön med samma löpnummer. Går ramarna inte ihop ligger avläsningen kvar; inga stämplingar hittas på.
- Tester: `readout/requeue` (3, med kvällens riktiga block, bricknumret utbytt). Verifierat: lint, typecheck, webbtester.

### 2026-10-20 – Steg 36: läs om avläsningar från rådata
- Avläsning → "Läs om avläsningar från rådata" (bara admin): varje deltagares avläsning (den resultatet bygger på) avkodas på nytt från originalets råramar (`sportident` `decodeRecordedFrames`) med stationens klocka/offset ur nyttolasten och tävlingens tidszon. Övningsstationen och simulatorn läses inte om; ej start hoppas över. Listan visar bara ändrade (bricka, deltagare, stämplingar/status/tid före → efter) och "går inte att läsa om" (fel CRC, saknade block); "Spara och räkna om" för valda, konflikt om något ändrats.
- Lagring: nytt råmeddelande (`transport` `sportident-reread`, enheten = originalets råmeddelande, nyttolasten pekar på originalet och avläsningen den ersätter), ny `card_readout` (lästid + 1 ms så att den blir brickans senaste) och revision med orsaken READOUT_REREAD (migration 0014) för samma deltagare (`evaluateReadoutForEntry`); auditpost per omläsning. Original och råmeddelanden ändras aldrig.
- Manuella beslut ligger kvar ovanpå och visas i förhandsbeskedet med hur de tas bort. Deltagarkortet: "Avläsningen kan läsas om från rådata" + "Läs om".
- Tester: `sportident` `recorded` (5), integration `steg-36-omlasning` (natt-KM 14 stämplingar, OK 53:23; rätt avläst och övning listas inte; trasiga ramar; manuellt beslut; behörighet; idempotens), Playwright `omlasning`.
- Risk: migratorn hoppar över en migration med lägre `when` än den senast körda; slås steg 35:s 0013 ihop efter att 0014 körts måste 0013 få ett högre `when` (testdatabaserna här saknade 0009 av just det skälet och skapades om).

### 2026-10-20 – Steg 36 (brådskande): nio ramar från station som skickar alla åtta block
- Efter steg 34 gav en BSM8 som skickar alla åtta block detektering + 8 block = 9 råramar, men avläsningens schema tillät högst 8: avläsningen markerades "rejected" (`LOCAL_INVALID`) i webbläsaren och skickades aldrig. Schemat tillåter nu 12 (detektering, åtta block, uttagsram, marginal); samma schema används vid mottagningen.
- Avläsningssidan prövar vid laddning om lokalt avvisade avläsningar mot det nuvarande schemat; giltiga läggs tillbaka i kön som väntande med samma löpnummer (servern har aldrig sett det) och skickas som vanligt.
- Tester: `readout/requeue` (omprövning, samma löpnummer, skickas), integration `steg-36-nio-ramar` (9 och 12 ramar tas emot oförändrade, 13 avvisas).

### 2026-10-20 – Steg 35 (del 3, steg 35 klart): ljud vid avläsning
- Avläsningssidan: tre korta toner i C-dur uppåt (0,3 s) vid Godkänd och tre i a-moll nedåt vid felstämplat, maxtid, okänd bricka och fel i avläsningen (Web Audio, OscillatorNode, ingen ljudfil). Ett ljud per besked; övningsstationen låter också.
- AudioContext skapas/återupptas vid första klicket (anslutknapparna eller var som helst på sidan); efter en automatisk anslutning utan klick visas "Ljudet hörs när du har klickat någonstans på sidan."
- Kryssrutan "Ljud vid avläsning" (på som standard, sparas i localStorage med try/catch).
- Tester: `sound` (dur/moll, längd, val, lagring), Playwright `avlasaren` (tonerna fångas vid övningsstationens avläsningar, avslaget ljud ger inga toner, valet står kvar efter omladdning). Verifierat för hela steget: lint, typecheck, test, test:integration, build, Playwright `statusval`, `avlasaren`, `traningskvall`, `manuellt`, `listor`, `live`, `lanad-bricka`, `lopardatabas`. Ljudet på riktig läsplatta provas av ägaren.

### 2026-10-20 – Steg 35 (del 2): avläsaren ansluter själv
- Avläsningssidan sparar en lyckad anslutning (Web Serial eller WebUSB, tillverkare/produkt/serienummer, localStorage) och ansluter själv när sidan öppnas (när tävlingsdatan är inläst) och vid `connect` (stationen sätts i), till en redan godkänd enhet (`getPorts`/`getDevices`, CP210x). Flera godkända: den senast använda, annars får funktionären välja. "Ansluter automatiskt till stationen …" och "Sluta ansluta automatiskt"; manuell frånkoppling pausar till nästa gång sidan öppnas. Befintliga `connectPort`/`BAUD_RATES` återanvänds.
- Tips om en egen flik; länkarna Hantera tävling och Resultat öppnas i en ny flik.
- Tester: `station-memory` (val av enhet, lagring, blockerad lagring), Playwright `avlasaren` (tomma listor, utan Web Serial/WebUSB). Måste provas av ägaren med riktig station på dator och läsplatta.

### 2026-10-20 – Steg 35 (del 1): fler statusval
- Deltagarkortets "Ändra status" (det enda stället där en löpares status sätts; kontrollvyn, deltagarlistan och kvar i skogen öppnar kortet, avläsningssidan och starten sätter ingen status utom ej start) har nu Ej start, Brutit, Diskvalificera, Utom tävlan och Deltog utan tid även utan avläsning. "Öppna" i kontrollvyns Kvar i skogen.
- Domänen: disk och utom tävlan utan avläsning ger ett utfall utan tid; "Deltog utan tid" (NT, tidigare "utan tidtagning") går med och utan avläsning och har aldrig tid. Ingen migration behövdes (orsakerna och databasens villkor fanns).
- NT visas "Deltog" sist i klassen (efter ej start), exporteras och fastställs som IOF NotCompeting utan tid (Finished betyder "inte kontrollerad"). Ett gällande beslut utan avläsning räknas som i mål i kvar i skogen.
- Tester: domän `manual-decision`, integration `steg-35-fler-status` (+ ändrade `entry-status-overlays`, `entry-status-did-not-start`), Playwright `statusval`. Verifierat: lint, typecheck, test, test:integration, build, Playwright `statusval`, `traningskvall`, `manuellt`, `listor`, `live`.

### 2026-10-20 – Steg 34: SIAC från station som skickar alla åtta block (fel på natt-KM)
- Natt-KM: två SIAC blev felstämplade med "gamla stämplingar" fast brickan var tömd. Råloggen från en av brickorna (avläst i efterhand) visade att BSM8:an skickade block 0–7 för "alla block"; O-Tid tog de fem första som 0, 4, 5, 6, 7 och läste block 1 (brickans inställningar) som stämplingar.
- `sportident`: blocken placeras efter blocknumret i svaret (`cardImageBlocks`), läsningen av "alla block" (SI6, SI10/11/SIAC) slutar vid block 7 eller åtta svar, och tas brickan ur efter stämplingsblocken räcker det som kom. `decodeCard` vägrar en ofullständig bild i stället för att tyst ta färre stämplingar. Falska stationen kan skicka alla åtta block (`eightBlocks`).
- Tester: `siac-eight-blocks` (7, med kvällens riktiga block, bricknumret utbytt), `decode`. Verifierat: lint, typecheck, test, build, Playwright `traningskvall`, `lanad-bricka`.
- Kvällens två avläsningar: läs om brickan (otömd) efter uppdateringen, eller ange tiden manuellt.

### 2026-10-20 – Steg 33 (tillägg): uppdatera startlistan löpande
- Start → Publicera startlistan: "Uppdatera startlistan löpande" (av som standard, migration 0012, sparas via Inställningarnas anrop med auditpost). På: `getPublicStartList` ger samma projektion som en publicering men läst nu (`live: true`, samma strikta kontrakt och grind, bricka bara när den visas, ingen IOF-länk); sidan hämtar om var femte sekund. Statusraden säger "Uppdateras löpande", Publicera/Avpublicera döljs.
- Av igen: besökare ser den senast publicerade listan (ingen ny ögonblicksbild skapas); statusraden visar då "har ändrats sedan dess" och Publicera.
- Typer utan Start-steg (Träning, Rogaining) har ingen publicerad startlista och därmed inget val.
- Tester: integration `steg-33-tavlingsinfo` (ny anmäld syns bara när valet är på), Playwright `tavlingsinfo`.

### 2026-10-20 – Steg 33: tävlingsinfo och bricka i startlistan
- Inställningar → "Information till löparna": "Kort info om tävlingen" (ren text, högst 1000 tecken, radbrytningar behålls), "Första start" (TT:MM, bara information: påverkar inte tävlingsklocka, lottning eller starttider) och "Visa bricknummer i den publika startlistan" (på som standard). Migration 0011 (kolumner på `race`, på även för befintliga tävlingar), auditpost i `RACE_SETTINGS_SAVED_BY_ADMIN`.
- Infon visas överst på tävlingssidan (/t/{kod}) och i arbetsytans Start-steg (Avläsning för typer utan Start), för admin och funktionärer. Tomma fält visas inte.
- Den publicerade startlistan har aktiv bricka i ögonblicksbilden; `getPublicStartList` tar bort den när inställningen är av (gäller direkt, även redan publicerad lista). En ändrad bricka syns efter ny publicering. Live, resultat, speaker och IOF-exporten är oförändrade.
- Tester: kontrakt `start-list-publication`, web `lists`/`public-start-list-route`, integration `steg-33-tavlingsinfo` (+ `steg-28` lägger till kolumnerna för den gamla databasen), Playwright `tavlingsinfo`, `listor` (publika listan visar nu bricka).

### 2026-10-20 – Steg 32: avläsning på läsplatta (Android) via WebUSB
- Chrome på Android ser inte stationens CP210x-chip som serieport ("Inga kompatibla enheter hittades"). `device-transport/src/webusb-cp210x-port.ts`: CP210x över WebUSB med samma styrkommandon som Linux `cp210x.c` (IFC_ENABLE, SET_BAUDRATE, SET_LINE_CTL 8N1, SET_MHS DTR/RTS, PURGE), samma gränssnitt som en Web Serial-port, så att `WebSerialTransport` och avläsningen är oförändrade.
- Avläsningssidan: "Anslut via USB (läsplatta)" på Android (eller utan Web Serial); en annan app som håller stationen ger ett tydligt besked. `usb=(self)` i avläsningens Permissions-Policy.
- Tester: `webusb-cp210x-port` (4). Verifierat: lint, typecheck, test, build, Playwright `traningskvall`. Måste provas av ägaren på riktig platta med riktig station (iPhone/iPad går inte: ingen WebUSB i iOS).

### 2026-10-20 – Steg 31 del A: rättningar för hela tävlingen (del A klar)
- A1: Avläsning → Rättningar för hela tävlingen → "Justera tid för en station" (Start, Mål eller Kontroll med kod, Tidigare/Senare, minuter och sekunder, Varför) → "Visa vad som händer" → "Spara och räkna om". Migration 0009 (`race_station_correction`, bara borttagning får skrivas), domänens `prepareReadoutForEvaluation` är enda stället där justeringen läggs på brickans tider, paketet till avläsningen har justeringarna, underlagshashen tar med aktiva rättningar (oförändrad utan). Manuellt rättad tid räknas inte om (antal i beskedet). "Ta bort" räknar om tillbaka; borttagna står kvar som historik.
- A2: "Kontroll ur funktion" (kod, Varför): koden krävs inte på någon bana, även gafflade; stämplingen ger ingen sträcktid och sträckan räknas från kontrollen före; deltagarkortets sträcktider visar "Ur funktion", IOF-exporten utelämnar kontrollen. Ersätter den gamla strykningen per klass (`class-control-neutralization.ts`, utan gränssnitt): kod, tabell och `result_revision.control_neutralization_id` borttagna i 0009 (underlagshashen oförändrad). Banredigeringen fungerar som förut.
- A3: Start → Startlistan → "Flytta starttider" (Klass, Senare/Tidigare, Minuter, Varför): alla tilldelade tider i en klass med minutstart (även gemensam start; inte stafett) flyttas och de avlästa räknas om; beskedet påminner om att publicera startlistan igen. Ångra = flytta tillbaka. Lottningens vakanta tider (oföränderliga) flyttas inte.
- A4 (motor 0.5.0): oröjd bricka – stämplingar > 12 h före avläsningen och kontrollstämplingar > 10 min före clear/check räknas inte (bara den inledande följden i brickans minne; check efter startstämplingen används inte; start/mål bara 12 h-regeln). `card_readout` får `check_punched_at`/`clear_punched_at` (ifyllda från rådatan). Avläsningens besked och deltagarkortet: "N gamla stämplingar räknades inte (brickan var inte tömd)", även vid godkänt; stämplingslistan märker dem "före check, räknas inte".
- A5: Resultat → Efterarbete → "Räkna om hela tävlingen" → "Visa vad som händer" (antal, statusbyten) → "Spara och räkna om".
- Tester: domän `station-corrections` (11), `evaluate-card-readout`/`course-variants`/`course-edit` (ur funktion), integration `steg-31-tavlingsdag`, `adr-0169-result-basis`, Playwright `tavlingsdag-rattningar`, `redigera-bana`, `traningskvall`.

### 2026-10-20 – Steg 31 B4: samma bricka hos två löpare
- `application/src/card-reuse.ts`: har brickans deltagare redan ett resultat från en annan avläsning av brickan och brickan använts i ett nytt lopp efter den avläsningens mål (start- eller kontrollstämpling senare), sparas ingen revision; avläsningen blir okänd. Exakt dubblett och samma lopp med ändrad tid fungerar som förut.
- Kontrollvyn → Okända brickor: "Brickan har redan lästs ut för X … lånad bricka?"; koppla till annan anmäld eller direktanmäl (brickan flyttas, X:s resultat står kvar) eller välj X ("samma löpare", den nya avläsningen gäller). Avläsningssidan: samma varning (säker vid en tidigare annorlunda avläsning här eller när servern svarat okänd, annars "Servern kontrollerar"), anmälan/koppling med `borrowedCard`, och "Det är samma löpare – använd den nya avläsningen". Utan valet skrivs den förstes resultat aldrig över.
- Omräkning (deltagare, klass, banändring, klassbyte) utgår från deltagarens egen avläsning och bedömer den för just deltagaren (`evaluateReadoutForEntry`), utom när deltagaren fått en annan bricka sedan dess.
- Tester: integration `steg-31-lanad-bricka` (4) och banändring i `adr-0169-course-edit`, avläsning `already-read-out` (2), Playwright `lanad-bricka`.

### 2026-10-20 – Steg 31 B5: avläsningens robusthet
- Avläsningssidan: tid som inte går att placera med stationens klocka prövas med datorns; går det inte heller sparas bricka, tid och råramar i webbläsaren och visas under "Brickor som inte kunde tolkas". En avläsning som ger serverfel (5xx) skickas om en och en och hålls sedan åt sidan ("N avläsningar kunde inte skickas" + "Försök igen") så att resten av kön går fram. Övningsstationen varnar på tävlingsdagen. Deltagarkortet: "Räkna om från avläsningen" även utan resultat.
- Tester: `readout.test` (kön vid serverfel), `participant-status-choices`, Playwright `manuellt` (varningen) och `traningskvall`.

### 2026-10-20 – Steg 31 B: nödlägen för en löpare (B1–B3)
- Domänen (`manual-decision.ts`, ny `manual-time.ts`, `entry-readout.ts`): beslut ligger på varandra som en stapel och följer med över senare avläsningar och omräkningar, även rättad mål- och starttid (förut ersattes de). Nya orsaker `MANUAL_TIME`, `MANUAL_CONTROL_APPROVAL`, deras återtaganden och `MANUAL_RESULT_REMOVED` (manuellt resultat utan avläsning borttaget), migration 0010. Nya beslut bygger på senaste tekniska bedömningen under besluten (inga återvändsgränder efter ett återtagande). Resultatmotorn är oförändrad.
- Deltagarkortet: "Ange tid manuellt" (måltid/starttid/löptid som klockslag, status, orsak, förhandsbesked "Löptid 45:00, godkänd."), "Godkänn saknade kontroller", "Ta bort manuell tid"/"Ta bort godkända kontroller", orsaken visas i kortet, "Manuell tid" i deltagarlistan. Brutit och ej start går utan avläsning; "Godkänn manuellt" kräver orsak.
- Tester: domän `manual-time` (10), integration `steg-31-manuellt` (3) och uppdaterade förväntningar (återvändsgränder borta), Playwright `manuellt`.

### 2026-10-20 – Steg 30: Live för publiken (steg 30 klart)
- `/t/{kod}/live` (länk från tävlingssidan och resultatlistans rubrik), `GET /api/public/races/{id}/live` bakom samma grind (`publicRaceAccess`, opublicerad/dold ger 404). `application/src/public-live.ts`: ren `projectPublicLive` över den publika resultatlistan, radiotiderna och när resultatet kom in (första avläsningen); kontraktet `public-live.ts` är strikt utan bricka, interna id:n, orsaker och strukna.
- Sidan: Senast i mål (namn, klubb, klass, tid, "1:a"; felstämplad som "✗ Felstämplad" utan placering), Ledare per klass med "▲ Ny ledare" i 5 min, radiopassager ("passerade Radio 1 6:12, 2:a"), "Uppdaterad 21:03:12" och lugnt besked utan nät, tomläge "Inga målgångar än – sidan uppdateras av sig själv". Uppdateras med resultatströmmen + hämtning var 5:e s (gemensam `usePublicRaceData`).
- Följ: ☆/★ vid löpare i Live och resultatlistan, klubb i "Per klubb" och "Följ en klubb" i Live; "Följer" överst. Bara `localStorage` (`lib/follow-store.ts`); fungerar inte lagringen gäller valet i minnet och en varning loggas.
- Tester: enhet `public-live-projection` (7), `follow-store` (3), `public-live-view` (3), `public-live` (2), listorna (stjärnor); integration `steg-30-live` (2); Playwright `live` (ny), `publikt` (Live bakom grinden).
- Verifierat: install (frozen), lint, typecheck, test, test:integration (70/290), build, Playwright `live`+`publikt`, `radio`+`traningskvall`, `listor` gröna (`live` föll en gång när radiodelen lästes in på nytt efter ifyllnad; testet fyller nu i tills formuläret håller värdena). Skärmbilder 1280/390 granskade (Följer smalare på bred skärm, klassetiketten i linje med ledaren).

### 2026-10-20 – Steg 29: löpardatabas från Eventor (steg 29 klart)
- Löpardatabas per Eventor-klubb (migration 0008, `runner_database*`), hämtad med tävlingens sparade nyckel (`cachedcompetitors` med klubbens och tillagda klubbars id, eller hela Sverige; `/api/organisations`) och ersatt i en transaktion; Inställningar → Eventor → Löpardatabasen: uppdatera, fler klubbar, "Ta med hela Sverige (stor hämtning)", radera. Bara admin uppdaterar/raderar; admin och funktionär får förslag; inget publikt (`/integritet`, `docs/security-privacy.md`). Dataminimering: födelseår, kön, klubb, bara SI-brickor; auditposten bara antal.
- Adapter: strömmande, härdad läsning element för element (`eventor/src/stream.ts`; gränser 32 MB klubbar, 256 MB hela landet, 5 min), IOF 3.0 CompetitorList och Eventors äldre OrganisationList (typ 1/2/3 = förbund/distrikt/klubb är vår tolkning; alla typer behålls).
- Avläsningspaketet: `runnerLookup` (egna och tillagda klubbars löpare, högst 10 000, egen klubb först, och klubbarna) och `readOutEntryIds`; hela landet söks på servern när nätet finns. Mätt: 10 000 löpare = 1,53 MB JSON; 40 000 löpare hämtas och sparas på 9 s.
- Okänd bricka (även offline): namn och klubb fylls i ur databasen, domänens `rankClassesByCourseFit` (gafflingarnas bästa-passning) förväljer klassen ("Passar H21 (Lång) …"), anmälda utan bricka eller utan avläsning i de klasserna föreslås överst ("Koppla brickan till Anna Ek"); kopplingen köas som direktanmälan (`target: "EXISTING_ENTRY"`, utfall `LINKED`, idempotent). Namnfält föreslår löpare och klubbfält klubbar, även i Ny deltagare; Eventors person- och klubb-id sparas på deltagaren för IOF-exporten. Övningsstationen kan läsa en bricka ur löpardatabasen.
- Tester: adapter `competitors` (10), domän `class-course-fit` (5), avläsning `runner-lookup` (4), integration `steg-29-lopardatabas` (6), route-behörighet, Playwright `lopardatabas`; falska Eventor svarar på de nya adresserna.
- Verifierat: install (frozen), lint, typecheck, test, test:integration (69/288; `steg-28` läser nu migrationerna ur journalen), build, Playwright alla 20 specar gröna i sex grupper (ny `lopardatabas`; `tavlingsfunktioner` förväljer nu klassen); efter omförsök under last: `funktionarer`/`tavlingstyper` (speakern som tidigare), `traningskvall`, `gafflingar`; `radio`+`redigera-bana` omkörda efter att utvecklingsservern dödats (minnesbrist). Skärmbilder 1280/390 granskade (för bred förslagsknapp på 390 px rättad). Måste provas av ägaren mot riktiga Eventor: hela landets `cachedcompetitors` (storlek, tid) och `/api/organisations` (format och `OrganisationTypeId`).

### 2026-10-20 – Steg 28: vanlig PostgreSQL i stället för PostGIS (steg 28 klart)
- `postgres:17` (alla arkitekturer) i stället för `postgis/postgis:17-3.5` + `platform: linux/amd64` i dev-compose, drift-compose (db och backup) och CI. Samma PG 17 och PGDATA `/var/lib/postgresql/data`: befintlig volym används som den är. Efter `git pull`: säkerhetskopia, `docker compose up -d postgres` byter bild, datan finns kvar, `pnpm db:migrate` (README).
- `CREATE EXTENSION postgis` borttagen ur baslinjen (migratorn jämför `created_at`, inte innehåll, så körda databaser påverkas inte). 0007: `DROP EXTENSION IF EXISTS postgis` (utan CASCADE; inget använder PostGIS) och, bara vid glibc-byte (bullseye → trixie), REINDEX av tabellerna + `REFRESH COLLATION VERSION`.
- Provat på en kopia av en databas från main (PostGIS, 6 lopp/21 anmälda, sorteringsversion 2.31) med PostGIS-filerna borttagna från servern som i `postgres:17`: 0007 körs, data identisk (md5), inga varningar. Integration `steg-28-utan-postgis` (ny databas utan tillägg; uppgradering utan förlust).
- Playwright: `radio`, `listor`, `strackanalys`, `tavlingsfunktioner` kör tävlingen i `ongoingRaceTimeZone()` (Stockholm, men New York 23–02 i Stockholm) i stället för att falla efter midnatt; ingen klocka fryses, fungerar mot driften i CI. `docs/drift.md`: serveralternativ (Hetzner CX23/CAX11, Oracle Always Free, e2-micro, Cloudflare Tunnel) och DNS-exempel.
- Verifierat: install (frozen), lint, typecheck, test, test:integration (68/282, utan PostGIS på servern), build, `docker compose config` (dev, prod), Playwright `radio`, `listor`, `strackanalys`, `tavlingsfunktioner` gröna både med tvingad New York-tid och i Stockholm, `traningskvall` grön (`tavlingsfunktioner` fick inget svar från klassändringens rutt vid kall utvecklingsserver: rutten värms nu i förväg, grön kall). Inte provat: riktig Docker-bild och ARM-server (ingen Docker här); CI-jobbet `production` är grinden.

### Äldre loggen

Loggen till och med 2026-10-19 ligger i `docs/archive/STATUS-logg-till-2026-10-19.md`.

## Idéer (inte i planen än)

- 2026-12-05: en sparad «uppsättning» för en tävling: koppla klubbens kontrollerade enheter till tävlingens kontroller och bocka av dem vid utsättning och insamling (Kontrollera enheter visar i dag bara vilka som kontrollerats i dag).

- 2026-11-15: när synken i ett kartprojekt svarar 500 på en ändring försöker webbläsaren om utan slut och allt efter den väntar.
  Servern kunde svara per ändring (avvisad med skäl) och webbläsaren visa vilket objekt det gäller, så att resten sparas.

- 2026-11-15: sökningen efter sänkor (`findPits`) tar cirka 10 s i webbläsaren på ett helt kartblad. Den kan flyttas till
  geo-arbetaren och sparas som `gropar.geojson`, som kullarna, så att grundkartan läses in lika fort som förut. En tätare
  höjdmodell ur punktmolnet (0,5 m) skulle visa fler av de minsta groparna än 1 m-rastret.
- Ägaren 2026-11-08: **engelska** i hela appen (språkval från början; texterna finns till stor del i `i18n/*-sv.ts`, men svensk
  text ligger också direkt i komponenterna). Den engelska guiden ska säga att verifierade klubbar bara finns via svenska
  Eventor, att fler länder kan gå att lösa och att förslag mejlas till O-Tid (`OTID_CONTACT_EMAIL`, förval otid@berring.se).
- Ägaren 2026-11-08: **ny förstasida**: tävlingar och resultat stort, men personanpassad för den som är inloggad och kopplad
  till en klubb; tydligare att appen gör mer än tidtagning, hur den är byggd, vilka program som körs i den och att koden är fri.
- Ägaren 2026-11-08: **demoläge** utan inloggning: en demotävling på en demokarta (t.ex. Kungshatt) att klicka runt i.
- Ägaren 2026-11-08: **omriktning mot magnetisk nord** (deklinationen ändras): deklination ur WMM (NOAA, fri), alla objekt
  vrids kring referenspunkten, nordlinjerna ritas om raka och parallella, och banor och kontroller knutna till kartversionen
  följer med så att gamla banor inte hamnar fel. WMM också som förval i "Ny karta".
- Ägaren 2026-11-08: **underlag utan svenskt API** (K4): ladda upp laser (LAS/LAZ), höjdmodell och ortofoto (GeoTIFF),
  vektorer och georefererade bilder själv; samma behandling som det hämtade.
- Ägaren 2026-11-08: **etapper** (delområdena, K4–K6b): ett revideringsdatum per etapp i ett lager som inte skrivs ut men kan
  öppnas; nytt underlag (t.ex. vegetation) hämtas och körs bara för en etapp.
- Ägaren 2026-11-08: **normkontroll i kartritningen** (K6): symbolerna enligt ISOM 2017-2/ISSprOM 2019-2 och ett läge som går
  att slå på och av som visar brott mot normen på kartan (avstånd mellan kurvor och andra linjer, minsta storlekar och
  längder, luckor, linjebredder i utskriftsskalan).

- Inomhusorientering (ägaren 2026-11-08), i både banläggning och kartritning: rita kartan ur PDF-ritningar (tolka och
  generalisera), våningsplan som lager ovanpå varandra i rätt läge, banor med numrerade trapphus och avspärrningar, och
  vägvalsmotorn mellan våningarna via trapphusen (svårt att lägga och prova inomhusbanor utan den).

- Tvåstegsregelns steg 2 för migration 0087 (städrundan C5), i en driftsättning efter den med 0087: `ALTER TABLE email_verification_token
  DROP COLUMN salt_hex, DROP COLUMN verifier_hex` (och kolumnerna ur schema/accounts.ts). Ingen kod läser eller skriver dem sedan 0087.
  INAKTUELLT 2026-11-12: kolumnerna används igen (bekräftelse i samma webbläsare, ADR-0205 beslut 11–13). Ta inte bort dem.

- Steg 54: en utläsning i 25-manna gör 84 databasfrågor i följd (individuell 38); under last väntar varje fråga på
  processorn. Färre frågor (lagets sträckor, starter och resultat i en fråga) skulle ge snabbare kvitto vid täta växlingar.
- Steg 54: Kvar i skogen och "Kvar att läsa ut" skickar hela tävlingen (1,7 MB för 3 000 löpare, 4 MB för 25-manna) varje gång.
- Steg 51: resultatlistan är 411 kB packad för 3 000 löpare och hämtas hel; en lista per klass skulle minska trafiken.

- Import av "Exportera tävlingen" (`otid-race-export` v1) till en ny tävling; ångra strykning; Eventors "struken" som strykning i stället för ej start.

- Start: incheckningsappen (offline, krypterad lista) togs bort i steg 18 (halvfärdig, nåddes bara via funktionärskoderna). Funktionären sätter startläget
  online under Avläsning → kvar i skogen; avprickning direkt i startlistan (per starttid) och offline vore bättre vid starten.

- Radio: mellantider för stafettens sträcklöpare; speakerns klassfilter även för radioklasser; radiostämpling som starttid vid fri start.

- Vägval: justera tidsförskjutning mellan GPS-klocka och stationer per rutt; georeferens från KMZ eller världsfil (OCAD) i stället för tre punkter;
  kontrollernas lägen från banfilens koordinater; sträcktidsanalys för stafett (per sträcka); uppladdning av flera GPX-filer matchade på namn.

- Rekning med flera ritare: nu stegen K0–K7 i PLAN.md (ADR-0219).

- Stafett: bana per sträcka finns bara via en gafflad bana (variant per sträcka). Det fastställda resultatets IOF-export skriver inte lag än. Kvar i skogen räknar även sträcklöpare som inte startat.

- Gafflingar: en klass som byter till en gafflad bana (Redigera klass) får inga varianter automatiskt; "Fördela gafflingar" gör det. (Rättat steg 61: IOF StartList och ResultList skriver varianten som bana, "Lång-AC".)
- Klassbyte till en lottad klass ger inte automatiskt en vakant tid; arrangören anger tid som förut.
- Fastställande jämför beslutsrevisionens bana med klassens: en disk som ligger kvar efter banändring kan ge "fel bana" där. Pröva i steg 8.5/8.6.
- …

## Färger för tryck som tabell (grenen `farger-tabell`, 2026-11-30)

- Arrangörens "Färger för tryck" har samma tabell som tryckaren (Före/Efter/CMYK/Ljusare %, kolumn BL-rad), «Fyll i från» (Kartfilen, BL skog, BL sprint) och en statusrad som alltid säger vad som gäller, hur många PDF:er som gjordes med äldre färger och att tryckarens länk följer. ADR-0215, tillägg 2026-11-30.
- Ändringar skrivs som tryckarens rader `{ match: { ocadIds }, cmyk, lighten }`; lika med ifyllt värde tas bort. Gamla `colorDecisions` gäller som förut.
- Kontrollnummer och texter överst är förval i skog (`numbersOnTopOf`). Jobblistan har valfri `profileKey` (ingen migration).
- Verifierat: typecheck, lint, knip och enhetstesterna. E2E-specarna (utskrift-bl, hittbarhet, banläggning-pdf/-utskrift) är omskrivna men inte körda; inget provat i webbläsare.

## Tryckarens länk följer tävlingen (2026-11-30, «levande bas», ADR-0231 beslut 13)

- FÖRE i tryckarens tabell, hans PDF och «Använd tryckarens ändringar» bygger på arrangörens profil i tävlingen nu, inte ögonblicksbilden; ingen ny länk behövs när färgerna ändras.
- Tryckarens ändringar sparas som ändringar i ny kolumn `course_setting_print_link.changes` (migration 0154, bara tillägg) och läggs ovanpå; hans rader vinner.
- Gamla länkar: ändringarna härleds ur `profile` mot `base_profile`. Basen går inte att räkna fram (dokument/profil borta): ögonblicksbilden.
- Texter: rad vid tryckarens tabell och i arrangörens panel (sv/en).
- Verifierat: enhetstester (`print-link-base.test.ts`), integrationstestet för länken mot lokal PostgreSQL 16, schemadrift, `pnpm typecheck`, `pnpm lint`.
- Kvar: inte provat i webbläsare eller e2e. `print-layouts-golden.test.ts` (application) faller redan på grenens bas, inte rört.

## Räta upp kartan (grenen `rata-upp-kartan`, 2026-12-01, ADR-0223 del 3)

- Banläggningen visar kartan vriden (`event.mapRotation`, `SET_MAP_ROTATION`, kan ångras); kartfilen ändras inte. Förslag ur nordlinjerna (601) eller georeferensen; panel i dialogen Byt kartfil (bara admin).
- Vriden karta i editorns och utskriftens Worker, vägval, kartfel-sidan, PDF/tryckarens PDF, banbilder och nivåmätning. Georeferensen följer med (GPS i fältläget, IOF XML, GeoJSON).
- .ppen i kartfilens mm med vridningen i `otid:map-rotation`; överföringen till tävlingen och arkivets IOF XML i kartfilens mm.
- Kvar: notiser/kartfel ligger i de mm de skrevs i (vrids inte med), kartritarens länk och tryckarens färgförhandsvisning visar kartfilen ovriden, bingon ritar på tävlingens kartbild (ovriden), en nedladdningsskyddad karta (rasterbild) kan inte rätas upp.
- Inte provat i webbläsare eller e2e.

## Vit kant runt kontrollnumren (grenen `vit-kant`, 2026-12-01, ADR-0215 tillägg)

- Utskriftsprofilens `numberOutlineMm` (0,05–1 mm, förval 0,2): vit kontur under varje kontrollnummer i samma lager, i PDF:en (`1 Tr`, knockout), arkens förhandsvisning och tryckarens länk (får ändras där).
- Kryssruta «Vit kant runt kontrollnumren» med bredd under Färgordning i «Färger för tryck» och under Banan hos tryckaren (sv/en).
- Verifierat: enhetstester (profil, lager, PDF-operatorer, förhandsvisning), typecheck, lint, hela testsviten. Inte provat i webbläsare eller e2e; serverns banbilder (MCP) har ingen kant.

## Löpardatabasen som zip och jobb (grenen `lopardatabas-zip`, 2026-12-01, ADR-0170 tillägg)

- `cachedcompetitors` med `zip=true&version=3.0`, uppackad medan den kommer (egen zip-läsare); okomprimerat svar godtas också. Gränser 128 MB packat/512 MB uppackat, 10 min för hela landet.
- Uppdateringen är ett jobb i serverprocessen (migration 0155 `runner_database_job`): POST svarar direkt, webben visar «Hämtar från Eventor …», «Packar upp … N löpare», «Sparar …» och utfallet; ett jobb per klubb, avbrutet efter 20 min.
- Verifierat: enhetstester (zip-läsaren, klienten), integration `steg-29-lopardatabas` och schemadrift mot PostgreSQL 16, typecheck, lint, hela testsviten.
- Inte provat: riktiga Eventor (zip-svarets form, hela landets storlek och tid), e2e och webbläsare.

## Banans sida per färg och «Passager överst» (2026-12-02, grenen over-under)

- Färgtabellen har kolumnen «Banan» (Över/Under, förvalet markerat) per kartfärg; valet sparas i profilens `courseSides` och gäller PDF:en, förhandsvisningen och tryckarens länk (hans val före arrangörens). ADR-0215 tillägg 2026-12-02.
- Förvalet (snittpunkten) är oförändrat: vägfyllning m.fl. raster täcker korsande objekt i filens ordning; för SBN väljs vägfyllningen Under för hand.
- Kryssrutan «Passager överst» (`passagesOnTop`, saknas = på) i skog.
- Verifierat: typecheck, hela testsviten, integration adr-0231 och steg-65 mot PostgreSQL. Inte provat: e2e och SBN-kartan i webbläsare.

## Papperets kant, marginal och skrivarens kant i layoutläget (2026-12-02, grenen pappersmarginal)

- Arket i Layout visar papperets kant (heldragen), «Marginal (mm)» (streckad) och 5 mm skrivarkant (prickad, `PRINTER_EDGE_MM`), 1 px grått, bara på skärmen; elementets egenskaper varnar när det ligger utanför den prickade linjen.
- Verifierat: enhetstester, typecheck, lint, hela testsviten (golden-testerna orörda). Inte provat i webbläsare eller e2e.

## Löpare med egen layout (2026-12-03, grenen lopare-layout)

- Layout-fliken har rutan «Löpare med egen layout»: sök deltagare, välj layout (t.ex. A3 1:7 500); sparas som `event.runnerLayouts` (deltagarens id → layout, `SET_RUNNER_LAYOUTS`). ADR-0217 tillägg 2026-12-03.
- Löparens karta blir en egen grupp i Kartor till starten och en egen rad i tryckantalet i kartor per löpare; följer med i jobbet och tryckarens länk.
- Verifierat: enhetstester, typecheck, lint, hela testsviten (golden-testerna orörda), integration adr-0217/0231, steg-61/62/65 och banläggningens sparande mot PostgreSQL. Inte provat: e2e och webbläsare.

## {bricka} på kartan per löpare (2026-12-03, grenen bricka-variabel)

- Ny löparvariabel `{bricka}`: deltagarens aktiva egna bricka (tom vid hyrbricka eller ingen) från Kartor till starten till kartan, PDF-jobbet och tryckarens länk; i variabellistan och hjälptexterna. ADR-0213 tillägg 2026-12-03.
- Verifierat: enhetstester, typecheck, lint, hela testsviten, integration adr-0217/0213/0231, steg-61/65 mot PostgreSQL. Inte provat: e2e och webbläsare.

## Ärvd klippning följer terrängen (2026-12-04, grenen klipp-skala)

- Ett ark i en annan layout som ärver huvudlayoutens klippning får den omräknad via kartans mm (ADR-0217 tillägg 2026-12-04); går ramen inte att räkna ut ärvs ingen klippning och arket säger det.
- Verifierat: se commit (enhetstester, typecheck, lint, hela testsviten; golden-testerna orörda). Inte provat: e2e och webbläsare.
