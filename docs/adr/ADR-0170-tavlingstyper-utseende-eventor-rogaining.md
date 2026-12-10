# ADR-0170: Tävlingstyper, nytt utseende, Eventor och rogaining

Status: beslutad 2026-10-04 av ägaren (Joel). Kompletterar ADR-0168 och ADR-0169. Beslut 1 ändrat av ADR-0188 beslut 5:
"Tävling med gafflade banor" är en del av Tävling (gaffling följer av banorna).

## Bakgrund

Efter steg 8–11 klarar O-Tid träning, lottning, gafflingar och stafett, men
ägaren upplever arbetsytan som rörig: alla funktioner syns för alla
tävlingar, start och resultat är svåröverskådliga, det går inte att få listor
på olika sätt, navigeringen i toppen försvinner när man rullar, speakern
behöver en egen sida och utseendet känns inte tillräckligt tydligt och tätt.
Klasser, deltagare och banor måste kunna läsas in från Eventor och banfiler och
uppdateras över tid.

## Beslut

### 1. Tävlingstyp styr vad som syns
När tävlingen skapas väljer arrangören typ: **Träning**, **Liten tävling**,
**Tävling**, **Tävling med gafflade banor**, **Stafett** eller **Rogaining**.
Typen bestämmer vilka delar av arbetsytan som visas och vilka förval som
gäller (startsätt, lottning, speaker, Eventor). Typen kan ändras under
Inställningar; inga data försvinner, bara synligheten ändras. Funktionerna
finns kvar i en gemensam kärna – typen är en vy, inte en egen kodväg.

### 2. Utseende och navigering
- Arbetsytan får ett fast skal: en ljus sidopanel (mobil: en remsa överst) som
  alltid syns, ritad som en bana – start, kontroller och mål – där varje steg
  är en del av tävlingen med sin status. En fast toppbalk visar tävlingen och
  läget (avläsning, kvar i skogen).
- Ett gemensamt, återhållsamt formspråk: vitt, gråskala och svart text.
  Färg används bara där den gör något tydligare: status (grön godkänd, röd
  felstämplad), orange för det som behöver åtgärdas och en enda accentfärg
  (banlila) för markerat val och fokus. Typsnittet Barlow och Barlow Semi
  Condensed (självhostat via npm), täta tabeller med tabellsiffror, få och
  konsekventa komponenter.
- Speakern är en egen sida som kan öppnas i ett eget fönster eller på en
  skärm och uppdateras av sig själv.
- Ändrat 2026-11-17 (översynen av användbarheten): under banan står Banläggning, "Övning i mobilen" (för administratören:
  alltid i Träning, i andra typer utom fest när en övning är på; leder till ledarens sida eller till banläggningens flik
  Träning), Personer (personer med behörighet, egen del i stället för ett avsnitt i Inställningar, `?del=personer`) och
  Inställningar. Mobilens remsa visar med toning och pil att den fortsätter, och Meny har alla delar med status och raderna
  under banan. Behörigheterna på servern är oförändrade.
- Ändrat 2026-11-28 (översynen av layout och form, projektdokumenten `claude/oversyn-layout-och-form-2026-11-28.md` och
  `claude/oversyn-layout-del2-risker-2026-11-28.md`; ägaren: «ser bra ut i stort», «bygga allt nu», «hela sidan ska ha samma
  känsla»): formspråket «Kartbladet» ersätter «vitt, gråskala och svart». Innehållet står på vitt och den grå tonen hör till
  menyn. Huvudknappen är banlila, högst en per vy, och en knapp utan angiven sort är en linjeknapp. Två färger tillkommer med
  var sin uppgift: gult för «i dag» och «pågår» (alltid en fylld rad med orden, aldrig textfärg) och blått för live. Grönt,
  rött och orange betyder som förut godkänd, fel och åtgärd, och status bärs aldrig av färg ensam. Tre skal: publikt,
  inloggat (datorn: vänstermeny med Hem, Kartor, Banor, Träningar, Klubb, som ikonremsa i mellanbredd; telefonen: samma fem
  i flikraden och ett sidhuvud med bakåtplats) och arbetsläge (kartredigeraren, banläggningen, speakern och avläsningen fyller
  fönstret utan meny). Inne i ett arrangemang ersätter banan med stegen vänstermenyn. Listor har en gemensam tät rad (datum
  eller bild, namn, en rad uppgifter) där hela raden är länken. Bilden på klubbsidor, arrangemang och kartprojekt är valfri
  och kan vara ett kartutsnitt, en logga eller ett eget foto; egna bilder får visas publikt, och en bild över hela kartan
  visas först efter tävlingen (banhemligheten, ADR-0176). Tävlingsdagens skärmar får samma form, men avläsningens stora
  besked och kravet att de läses i stress, regn och mörker gäller som förut. Byggs som PLAN.md steg F.
  Tillägg samma dag efter ägarens genomgång av skisserna av det färdiga läget: riktlinjerna står i `docs/form.md` och
  gäller före det som sägs ovan där de skiljer sig. Ordbilden är loggan och «o-tid» i Poppins Bold bredvid. Menyn och
  flikraden markerar aktiv sida med en lila linje; ringen finns bara i loggan och i banans steg (ägaren: två nästan lika
  ringar i olika lila «skaver»). Loggans lila används bara i loggan och ordbilden.
  Slutnotering 2026-11-29 (steg F8, sista delsteget): alla sidor är genomgångna mot `docs/form.md` i 360–1440 px, med 130 %
  och på engelska; ett e2e-test (`form-sidor`) håller ingen sidledsrullning och högst en lila huvudknapp per vy. Banläggningen
  och kartredigeraren behöll sin uppbyggnad och fick flikarnas och färgernas form; arrangemangets egna sidor, banläggningens sidor
  och Läs ut enheter står utan det publika sidhuvudet. Långa sidor fick avsnittsmeny (Inställningar, träningsgruppen, superadmin)
  och kartbanken rutor med förhandsbild och filter i adressen. Hårdkodade färger är variabler där det är samma färg; kartans
  egna färger (banans tryck på kartan, nivåfärgerna, bingons mörka läge, utskrifterna) står kvar.
  Tillägg 2026-11-29 (steg F9, förstasidan; ägaren valde variant A «Två block», skisserna E01/E02 som ersätter D01/D02):
  förstasidans huvudbudskap är vad O-Tid är – «Banor, kartor och tid. För orientering. Lägg banor, rita kartor och ta tid – från
  träningskväll till tävling. Gratis.» – lika stort som det som pågår nu. «Hitta din tävling» är inte längre rubriken; sökningen
  är ett litet fält i sidhuvudet och leder till tävlingslistan. Målgruppen är nu främst nya arrangörer och klubbar, men sidan ska
  fungera för löpare, publik och befintliga användare, och på sikt mest för dem: blockens proportioner är en variabel. Uttalat
  undantag från regeln om lila ytor: det lila blocket överst på förstasidan är en fylld yta, bara där (`docs/form.md`
  «Förstasidan»). Bildspelet togs bort; de tre delarna har riktiga skärmbilder med påhittade data. Nyheterna står kvar (Nytt).

### 3. Listor
Start och resultat får en verktygsrad med vy (startlista per klass, per
starttid/startfålla, per klubb; resultat per klass, med sträcktider, per
klubb), utskrift och export (IOF XML, CSV). Utskrift är egen layout, inte
skärmlayouten.

### 4. Eventor och banfiler, även uppdateringar
Klasser och anmälningar (med bricka) hämtas från Eventor med klubbens
API-nyckel, som sparas krypterad på servern. Banor kommer från banfilen (IOF
XML från OCAD, Purple Pen, Condes). Båda kan läsas in igen när som helst:
appen visar skillnaderna (nya, ändrade, strukna) och arrangören godkänner dem.
Ändringar som påverkar resultat går genom samma besked och omräkning som
"Redigera bana" (ADR-0169). Detta lyfter Eventor ur parkeringen i ADR-0168.

Tillägg 2026-12-01 (löpardatabasen, PLAN.md steg 29; ägaren: «bygg det»): «Ta med hela Sverige» föll eftersom allt
gjordes i ett enda anrop från webbläsaren (arbetsytan avbryter anrop efter 15 s) med okomprimerad export.
- `cachedcompetitors` hämtas med `zip=true&version=3.0` (som MeOS; IOF XML 3.0 är samma format som vi redan läser, provat
  2026-10-19 utan `version`). Zip-filen packas upp medan den kommer med en egen strömmande läsare (`eventor/src/zip.ts`:
  lokala filhuvuden, stored/deflate med `zlib.createInflateRaw`, datadeskriptor, ZIP64, CRC och storlek kontrolleras;
  första `.xml`-filen). Ett okomprimerat XML-svar godtas också; typen avgörs av de första bytesen («PK»). Gränser: hela
  landet 128 MB packat och 512 MB uppackat, klubbar 32 MB; tidsgränsen för hela landet är 10 minuter.
- Uppdateringen är ett jobb i serverprocessen: POST kontrollerar behörighet (admin, CSRF), tar klubbens rad i
  `runner_database_job` (migration 0155; ett jobb per klubb, `run_id` byts vid varje start) och svarar STARTED direkt.
  Läget (RUNNING/DONE/FAILED, steg FETCHING/UNPACKING/SAVING, antal löpare, utfall) står i tabellen och webben frågar
  var 2:a sekund. Ett jobb som stått RUNNING i mer än 20 minuter räknas som avbrutet och får startas om; det gamla
  jobbet sparar då inget. Löparna skrivs i omgångar i en transaktion, så att den gamla databasen finns kvar tills den
  nya är klar. Bara projektionen (inte XML-texten) hålls i minnet. Ingen kö som tål omstart: avbryts servern startar
  administratören om. Inte provat mot riktiga Eventor (zip-svarets form och storlek).

Tillägg 2026-12-01 (betald på plats och tillagda i O-Tid; ägaren: «kunna kryssa i betalt på plats och kunna få en lista vilka
som lagts in manuellt och när (och av vem)»; beslutet 2026-11-02: en valfri ruta per tävling, starten hanterar aldrig betalning).
Avgifterna faktureras i Eventor och O-Tid sparar fortfarande inga avgifter eller belopp (`eventor/src/parse.ts`).
- Lagring (migration 0156, bara tillägg): `race.paid_on_site` (Inställningar → «Betalning på plats», av som förval) och
  `entry.paid_on_site_at`/`paid_on_site_by_account_id` (när och av vilket konto «Betald på plats» kryssades i; ur tömmer båda;
  kontot utan främmande nyckel, som journalernas `actor_account_id`). Krysset höjer varken deltagarens eller tävlingens version
  och följer aldrig med till avläsningspaketet, funktionärens ögonblicksbild, speakern, startlistan eller publika sidor. En
  auditpost per ändring (`ENTRY_PAID_ON_SITE_SET_BY_ADMIN`/`…_CLEARED_BY_ADMIN`). Följer med i säkerhetskopian (kontot blir ett
  okänt id i en återställd tävling); en kopierad tävling har inga deltagare och valet är av.
- Bara administratören (`requireRaceRole` ADMIN; funktionären får 403). Med valet av vägrar servern att kryssa i (409) men
  tillåter att kryssa ur; efteranmälans kryss räknas bara när valet är på.
- «Tillagda i O-Tid (för fakturering)» under Resultat → Efterarbete: deltagare utan externt id (Eventor eller inläst IOF-fil) och
  utanför inlästa lag. Hur och av vem läses ur journalerna som redan finns: efteranmälan (`entry_registration_request`),
  direktanmälan vid avläsningen (`readout_registration` CREATED, kontot som stationen var inloggad med, också köad utan nät), ny
  deltagare ur okänd bricka (`unknown_readout_resolution` NEW_ENTRY), egen anmälan (`self_registered_at`); annat är «Manuellt»
  utan konto. Struken och Ej start visas; CSV med `toCsv`. Efteranmälan i Sekretariatet och «Ny deltagare» under Deltagare går
  genom samma tjänst och skiljs inte åt. («Underlag» är förbjudet ord i arbetsytans texter, därav «för fakturering».)

Tillägg 2026-12-10 (avgifter till Eventor; fel efter Stockholm by Night 2026-12-09: alla klubbar fick 0 kr eftersom Eventor
fakturerar efter resultatfilens `AssignedFee` och O-Tid inte skrev några). Ersätter «O-Tid sparar inga avgifter» i tillägget
2026-12-01.
- Lagring (migration 0163, bara tillägg): `entry_fee` (källans avgifter per anmälan eller lag i källans ordning, belopp i ören,
  Eventors avgifts-id, tjänster som hyrbricka), `class_fee` (klassens belopp för anmälningar i O-Tid och klassens `Fee` ur en
  fil), `race_fee_setting` (påslag och avgift per hyrbricka). Alla följer med i säkerhetskopian.
- Källor: IOF EntryList (`AssignedFee`, `ServiceRequest`, `Class/Fee`; en lista utan avgifter ändrar inga avgifter) och Eventors
  API (`includeEntryFees=true` och `/api/entryfees/events/{id}`; formatet är en tolkning, inte provat mot riktiga Eventor; svarar
  Eventor inte på avgiftslistan hämtas anmälningarna ändå och projektionen säger `entryFeesUnavailable`).
- Anmälan i O-Tid: klassens belopp, annars förvalet (vanligaste ordinarie avgiften i klassen, klassens Fee, vanligaste i
  tävlingen) plus påslaget som egen efteranmälningsavgift. Källanmälan utan avgifter får förvalet utan påslag och markeras.
  Hyrbricka (`is_rental`) läggs till om källan inte redan har en. «Betald på plats» = PaidAmount lika med beloppet.
- Resultatfilen (bara arbetsytans, aldrig den publika): `AssignedFee`/`ServiceRequest` sist i `Result` och efter lagets
  `TeamMemberResult`, validerad mot IOF.xsd med xmllint. Strukna finns inte i filen och faktureras inte; Ej start finns och
  faktureras. Återbud (struken efter stoppet) finns inte i filen – öppen fråga till ägaren.
- Resultat → Efterarbete → «Avgifter till Eventor»: summor per klubb och totalt för dem i filen, per deltagare, och att hämta
  avgifterna i efterhand (sparade anmälningslistor och senaste Eventor-uppdateringen, direkt från Eventor, eller en ny fil där
  bara avgifterna läses). Inställningar → Anmälningsstopp och betalning → «Avgifter för anmälningar i O-Tid».

Tillägg 2026-12-05 (avanmälda före tävlingen; ägaren 2026-11-30: «den som avanmäler sig före ordinarie anmälningsstopp ska
strykas helt, inte visas som ej start; avgörs av när O-Tid ser avanmälan», 2026-12-05: «vill inte att de ska synas i
resultatlistor innan tävlingen är genomförd och inte sen heller», «stryka löpare per löpare som är avanmälda innan tävlingsdag»,
«de som avanmäler sig efter att den ordinarie tiden går ut ska ändå betala … markeras som återbud?» och «ordinarie
anmälningsstopp är en vecka innan om inte man fyller i något annat»).
- Anmälningsstoppet: «Ordinarie anmälningsstopp» under Inställningar → Anmälningsstopp och betalning (`race.entry_deadline`,
  migration 0158). Tomt = en vecka före tävlingsdagen kl 23.59 i tävlingens tidszon, räknat på väggklockan (en
  sommartidsövergång under veckan flyttar inte stoppet). Stoppet gäller hela sin minut. Ren funktion `effectiveEntryDeadline`
  och `withdrawalOutcome` i domain; Eventors stopp läses inte.
- En anmälan som försvunnit ur Eventor och som O-Tid ser (ögonblicksbildens `fetched_at`) före tävlingsdagen (00.00 i tävlingens
  tidszon): före stoppet **stryks** löparen, efter stoppet blir det **återbud**. Granskningen visar förvalet och ett val per rad
  (Stryk/Återbud, `withdrawalChoices` i godkännandet) och en mening med stoppet som avgjorde. Från tävlingsdagen blir det ej start
  som förut. En avläst löpare eller en med annat resultat än ej start stryks aldrig (konflikten står kvar). Lag (stafett) blir
  alltid ej start.
- Stryk och återbud är samma strykning som «Stryk» i arbetsytan (`strikeEntryRow`): `struck_at`, versionen, brickan släpps,
  dold i alla listor (startlista, resultat, live, speaker, avläsningspaketet, kartbuntar, kvar i skogen och exporterna, också
  IOF-resultatet till Eventor), den lottade tiden blir vakant och varianten räknas inte. Återbud har dessutom
  `entry.withdrawal_kind = 'LATE'` (struken före stoppet `'STRUCK'`), när O-Tid såg avanmälan och källan (Eventor eller ej start
  för hand). Ingen ny resultatstatus. «Återbud (ska betala)» under Resultat → Efterarbete listar dem med CSV och Betald på plats;
  avgiften faktureras i Eventor av arrangören. En auditpost per löpare (`ENTRY_STRUCK_BY_EVENTOR_SYNC`,
  `ENTRY_LATE_WITHDRAWAL_BY_EVENTOR_SYNC`).
- Anmäld igen: finns en struken eller återbud från Eventor i Eventors lista igen blir det en rad «Återställ» (förbockad):
  strykningen tas bort, brickan kopplas igen om ingen annan har den (annars utan bricka, sägs i raden), varianten behålls om
  klassens bana har den (annars den minst använda som för en efteranmäld), en lottad klass ger tid som för en efteranmäld, och ett
  ej start tas bort med samma beslut som «Ta bort ej start» (ny revision `MANUAL_DID_NOT_START_WITHDRAWAL`). Ej start från en
  tidigare uppdatering ger på samma sätt «Ta bort ej start». Struken för hand men anmäld i Eventor är bara ett besked (inget
  görs). Ingen dubblett skapas (matchning på Eventors id).
- Panelen «Avanmälda före tävlingen (N)» under Anmälda, och en rad under Resultat, kommer upp före tävlingsdagen när någon står
  som ej start (beslut från Eventor eller för hand, satt före tävlingsdagen, utan avläsning): Stryk, Återbud (förvalet efter när
  ej start sattes) och «Låt stå som ej start» (`entry.dns_kept_at`, visas inte igen), en löpare i taget med tvåstegsknapp. Ej
  start-revisionen står kvar. Bara administratören. Översiktens status visar inte panelen.

#### Tillägg 2026-12-06: direktanmälan bara så länge det finns kartor kvar (migration 0161)
Ägaren: «en inställning där så att man räknar ner till antalet kartor per bana … om vi skriver ut 16 extra av bana A som används
i två klasser så kan det max vara 16 direktanmälningar» och «de får en specifik karta och … en lista med vilka som är
direktanmälda så att sekretariatet kan skriva in namn på rätt karta i sista stund».
- Inställningar → Självregistrering: «Direktanmälan bara så länge det finns kartor kvar» (`race.self_registration_maps_only`, av
  som förval; inte för fest). Av = allt som förut.
- På: en självregistrering godtas bara när klassens bana har en karta kvar. Kvar per bana och variant = tryckta − löpare (ej
  strukna) med banan och varianten, oavsett klass och layout (domänens `mapStock`); två klasser på samma bana delar. Tryckta =
  tryckantalet i den senaste sparade utskriften i Kartor till starten, i första hand baksidorna (en sida per tryckt karta), annars
  kartbuntslistan, annars nuvarande plan. Med planen går räkningen inte ned förrän en utskrift är sparad (planens reserver följer
  anmälningarna); det står i listan. Skrivs en lista ut igen räknas dess nya tryckantal.
- Gafflad klass: den nya löparen får den första variant i efteranmälans ordning (`nextCourseVariants`, samma ordning som
  reserverna trycks i) som har en karta kvar, annars någon av banans varianter med en kvar. Räkningen görs under tävlingens
  skrivlås.
- Slut: `NO_MAPS_LEFT` (409), publikt «Inga kartor kvar till klassens bana – anmäl dig i sekretariatet»; klasslistan visar
  «N kartor kvar» och klasser utan kartor går inte att välja. Banans namn visas inte publikt (banorna kan vara hemliga).
- Efteranmälan i arbetsytan och direktanmälan vid avläsningen räknas men stoppas inte (sekretariatet ser kartorna kvar).
- Kartor till starten → «Direktanmälda»: de självregistrerade (ej strukna) per bana och variant med karta («A · AC»), startnummer,
  namn, klubb, klass, bricka, start och tid för anmälan, utskrivbar på A4, och kartor kvar per bana och variant.

### 5. Rogaining
Ny klasstyp med tidsgräns och poäng per kontroll. Löparen stämplar valfria
kontroller; resultat = summan av unika kontrollers poäng minus straffpoäng per
påbörjad minut över tidsgränsen. Sortering på poäng, sedan tid. Bedömningen
ligger i `packages/domain` bredvid den vanliga resultatmotorn.
Ändrat 2026-11-07 (städrundan C4): har tävlingen en banläggning sätts poängen där och följer med "Överför till tävlingen";
poängfälten under Kontroller & poäng är då skrivskyddade ("Poängen sätts i banläggningen") och servern vägrar ändrade poäng.
Utan banläggning ändras de som förut. Tidsgräns och straff ändras alltid på tävlingssidan.

## Konsekvenser

- Migration: tävlingstyp på tävlingen, poäng per kontroll, klasstyp för
  rogaining, Eventor-koppling per tävling.
- `PLAN.md` får steg 12–15.
