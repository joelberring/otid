# SPORTident i O-Tid

Avläsning sker med en avläsningsstation (BSM7/BSM8, SI-USB-läsare) i läget
**Readout** med **utökat protokoll** (extended protocol). Stationen kopplas in
via USB och läses i webbläsaren med Web Serial. Det fungerar i Chrome och Edge
på dator och i Chrome 148 eller senare på Android.

```text
Web Serial (device-transport) → ramar och protokoll (sportident) → bricka → normaliserad avläsning → resultatmotor (domain)
```

`packages/sportident` är ren TypeScript utan I/O:

- `FrameDecoder` tolkar bytes till ramar och klarar chunkgränser, skräp, fel
  CRC, saknad ETX och trunkering.
- `ReadoutSession` är en tillståndsmaskin. Värden skickar in mottagna bytes och
  tidsgränser och skriver ut de kommandon den returnerar. Den handskakar
  (direktläge, läsning av systemdata och stationens klocka med `GET_TIME`),
  upptäcker bricka, läser block, avkodar och kvitterar (pip). En bricka som
  sitter i stationen när handskakningen börjar läses så snart den är klar.
  Svarar stationen inte på `GET_TIME` fortsätter sessionen utan klocka.
- `decodeCard` och `normalizeCard` ger bricknummer, start, mål, check, clear
  och stämplingar med absoluta tider.
- `FakeSiStation` är en falsk station som pratar samma protokoll, för tester och
  för webbens utvecklingsläge.

Råa ramar från varje utläsning följer med händelsen `card-read` (`frames`) och
ska sparas oförändrade tillsammans med avläsningen.

## Snabb utläsning (steg 53)

SI6 och SI10/11/SIAC läses block för block: block 0 först, sedan bara blocken som har stämplingar (32 per block). SI10 och
SI11 läser block 0, 4, 5 …; SIAC läser block 0, 1, 4, 5 … (block 1 som MeOS, för SIAC i beacon-läge); SI6 block 0, 6, 7.
En bricka med 20 stämplingar ger alltså två svar (SIAC tre) i stället för fem eller åtta. SI5 och SI8/SI9/pCard läses som
förut. Underlag: `docs/research/sportident-protocol-source-gate.md`.

- **Reserv:** svarar stationen NAK, med fel block, inte alls (tidsgräns), med block 0 från en annan bricka eller med block
  som inte går ihop med block 0 (en stämpling inom antalet är tom), läses samma bricka direkt med "alla block" som före
  steg 53 (`fast-read-fallback`). Avläsningen sparar då bara detekteringen och "alla block"-svaren, så att omläsning från
  rådata ger samma bild. Togs brickan ur mitt i läsningen blir det en misslyckad avläsning som förut.
- **Samma resultat:** blocken som läses är byte för byte desamma som i "alla block", och minnesbilden är början av samma
  bild. Räknaren begränsas till brickans största antal (128, SI6 64) precis som avkodningen gör.
- **Inställning:** avläsningssidan, under felsökningsloggen: "Snabb utläsning av SI10/11/SIAC" (på som förval, sparas i
  webbläsaren; gäller även SI6). Av = "alla block" för alla brickor. Utan handskakning läses alltid som förut.
- **Felsökningsloggen** (`notes`) skriver stationens inställningar vid anslutning (blockinställningen på systemvärde
  `0x33`, handskakning, hastighet), och för varje bricka utläsningssätt, antal svar och millisekunder, samt varför den
  snabba utläsningen gav upp.

| Bricka, stämplingar | Före: svar | Före: byte | Efter: svar | Efter: byte | 38 400 baud före → efter | 4 800 baud före → efter |
|---|---|---|---|---|---|---|
| SIAC, 0 | 5 / 8 | 694 / 1 105 | 2 | 291 | 181 / 288 → 76 ms | 1,4 / 2,3 → 0,6 s |
| SIAC, 1–32 | 5 / 8 | 694 / 1 105 | 3 | 436 | 181 / 288 → 114 ms | 1,4 / 2,3 → 0,9 s |
| SIAC, 33–64 | 5 / 8 | 694 / 1 105 | 4 | 581 | 181 / 288 → 151 ms | 1,4 / 2,3 → 1,2 s |
| SIAC, 97–128 | 5 / 8 | 694 / 1 105 | 6 | 871 | 181 / 288 → 227 ms | 1,4 / 2,3 → 1,8 s |
| SI10/SI11, 1–32 | 5 / 8 | 694 / 1 105 | 2 | 291 | 181 / 288 → 76 ms | 1,4 / 2,3 → 0,6 s |
| SI10/SI11, 33–64 | 5 / 8 | 694 / 1 105 | 3 | 436 | 181 / 288 → 114 ms | 1,4 / 2,3 → 0,9 s |
| SI10/SI11, 97–128 | 5 / 8 | 694 / 1 105 | 5 | 726 | 181 / 288 → 189 ms | 1,4 / 2,3 → 1,5 s |
| SI6, 1–32 | 3 / 8 | 420 / 1 105 | 2 | 291 | 109 / 288 → 76 ms | 0,9 / 2,3 → 0,6 s |
| SI6, 33–64 | 3 / 8 | 420 / 1 105 | 3 | 436 | 109 / 288 → 114 ms | 0,9 / 2,3 → 0,9 s |
| SI8/SI9 (oförändrat) | 2 | 291 | 2 | 291 | 76 ms | 0,6 s |

"5 / 8": stationen skickar datablocken respektive alla åtta. Byte = kommandon (8 byte) + svar (137 byte per block) +
kvittens, räknat i `packages/sportident/test/fast-read.test.ts`. Tiden är bara överföringen (10 bitar per byte). Till det
kommer stationens tid att läsa varje block ur brickan och fördröjningen per kommando, som inte går att mäta utan riktig
station; snabb utläsning har ett kommando per block i stället för ett för alla.

## Utläsning av enheter (ägaren 2026-11-08, untested)

Tävlingens arbetsyta → Avläsning → "Läs ut enheter" (`/admin/<lopp>/stations`): en kontroll, start eller mål läses utan
SPORTident Config+. Bara läsning; inget skrivs till enheten. `StationReadSession` (`station-read.ts`, ren som
`ReadoutSession`):

1. `SET_MASTER_SLAVE 0x53` (fjärr): huvudstationen pratar med enheten som ligger mot den. Valet "Läs huvudstationen själv"
   använder direktläget (`0x4D`).
2. `GET_SYSTEM_VALUE 0x00 0x80`: serienummer (0x00–0x03), programversion (0x05–0x07), modell (0x0B–0x0C), minnets storlek i
   kB (0x0D), batteribytet ÅÅMMDD (0x15–0x17), batterikapacitet (0x19–0x1A, rått värde), backuppekaren (0x1C, 0x1D, 0x21, 0x22),
   minnet har gått runt (0x3D), läge (0x71), kod (0x72 och bit 6–7 i 0x73), protokoll (0x74). 0x34–0x37 visas som hex.
3. `GET_TIME`: enhetens klocka mot datorns.
4. `GET_BACKUP 0x81` med tre byte adress och längd (högst 0x80): posterna om åtta byte från 0x100 till pekaren (de senaste
   4 000; har minnet gått runt läses också slutet av minnet). Bricka i byte 0–2, sekunder i halvdygnet i byte 5–6; byte 3, 4
   och 7 är inte avkodade och följer med som hex.
5. `SET_MASTER_SLAVE 0x4D`: huvudstationen tillbaka i direktläge.

Underlag: öppna beskrivningar av systemvärdena och backupposterna (bara fakta, ingen kod kopierad). Allt är `untested` tills
en riktig enhet är läst; sidan sparar en rålogg (all trafik) och en CSV med brickorna. Svar som redan kommit hoppas över, fel
adress, NAK eller tystnad ger ett fel efter att huvudstationen ställts tillbaka.

## Ställa in enheter och klubbens enhetsregister (ägaren 2026-11-08, untested)

På samma sida, "Ställ in enheten": klockan efter datorn, koden (1–511) och läget (kontroll, start, mål, nollställning,
check). `StationWriteSession` (`station-write.ts`): fjärrläge, systemdata före, `SET_TIME 0xF6` med samma sju byte som
GET_TIME-svaret, `SET_SYSTEM_VALUE 0x82` från adress 0x71 med läge, kodens låga byte och 0x73 där bara kodens två höga bitar
(bit 6–7) ändras, sedan systemdata och klockan igen och direktläge. Rapporten visar före och efter och om ändringen gick fram.
Inget annat skrivs; backupminnet rörs inte. Allt är `untested` tills det provats med en riktig enhet.

Klubbens enhetsregister (migration 0102, fliken Enheter i klubbarkivet): välj klubben på sidan, så sparas varje enhet som
läses ut eller ställs in (serienummer, modell, programversion, kod, läge, batteribyte, backupminnets antal, klockans fel).
Ledare och administratörer sparar och skriver anteckningar, administratörer tar bort, alla medlemmar ser listan.

## Kontrollera enheter i klubbytan (ägaren 2026-12-05, experimentell; captured 2026-12-06)

Klubbytan → fliken Enheter → «Kontrollera enheter (experimentell)» (`/organizer/clubs/<klubb>/enheter`): samma huvudstation,
`StationReadSession` och `StationWriteSession` som Läs ut enheter (`use-master-station.ts`, `lib/station-read-runner.ts`,
`lib/station-unit.ts`), utan tävling. Ledare och administratörer läser och ställer in; medlemmar ser bara registret (servern:
`requireClubRole`). Sidan säger överst att den är experimentell, provad med en BSF9 (2026-12-06), att AIR+ på kontroller är provat på
den enhetstypen men inte start och mål, att AIR+ ska provas en gång med en SIAC före en tävling, och vad som skrivs till enheten.

- **Serieläget** (`lib/unit-batch.ts`): huvudstationen ansluts en gång. Sessionen är kommando–svar i fjärrläge och kan inte
  upptäcka en ny enhet utan att fråga, så operatören trycker «Läs nästa enhet» (eller mellanslag/Enter); ingen avfrågning. Varje
  enhet läses (systemdata och klocka; backupminnets antal ur pekaren sedan 2026-12-06), sparas i registret och sidan säger «Klar – lägg nästa enhet» med ljud
  (`readout/sound.ts`). Samma enhet två gånger uppdaterar sin rad; ett läsfel ger «Försök igen» eller «Hoppa över».
- **Seriens ändringar (2026-12-06):** «Ställ klockan efter datorn», AIR+ (på/av/ändra inte, bara kontroller) och «Sätt aktiv tid» väljs och bekräftas en gång («Ja, skriv
  till varje enhet»); raden «Serie: …» visas hela tiden och «Ändra» kräver en ny bekräftelse. Val som inte bekräftats står som «Inte
  bekräftat – inget skrivs» och «Läs nästa enhet» är avstängd tills de bekräftats eller tagits bort. Varje enhet: läs (utan
  backupminnet) → skriv klocka, AIR+ och aktiv tid i en `StationWriteSession` → läs tillbaka → stort grönt «Klar – ändrat: aktiv tid 4 h,
  klockan ställd (+0,0 s)» eller rött «INTE KLAR – …». AIR+ och aktiv tid som redan är rätt skrivs inte. Klockan är rätt när felet
  efteråt är högst 0,2 s. Kod och läge ändras bara per enhet («Ändra kod, läge, aktiv tid eller klocka», också klockan).
- **Läs automatiskt när en enhet läggs på (ägaren 2026-12-06, experimentell, `untested` på hårdvara):** valet sparas i webbläsaren (av
  som förval); knappen fungerar som förut. Huvudstationen ställs i fjärrläge en gång och står kvar där; ungefär en gång i sekunden frågas
  serienumret med `GET_SYSTEM_VALUE 0x00 0x04` (`StationPollSession`). NAK eller tystnad (400 ms) = ingen enhet, inget fel; frågorna
  skrivs inte i råloggen, bara antalet (`polls` i filen). Samma serienummer i två frågor i rad = lagd: samma flöde som knappen
  (`AutoSeries` i `lib/auto-series.ts`). Sedan «Ta bort enheten» tills en fråga varit utan enhet; ett annat serienummer utan frånvaro
  emellan behandlas (serienummerskyddet gäller). Pausat (och huvudstationen i direktläge) när en bekräftelse eller enhetens formulär är
  öppet, när fliken är dold och när serien stoppas; efter ett läsfel väntar serien tills enheten tagits bort. Porten används av en sak i
  taget. Om den riktiga huvudstationen svarar på den korta frågan i fjärrläge med NAK när ingen enhet ligger där (som på första
  läsningen i fjärde loggen) är inte provat. «Redan rätt – ingen ändring»: AIR+, aktiv tid och klockan (inom 0,2 s) som redan är rätt
  skrivs inte, i båda lägena. Sammanställningen «N klara, M redan rätt, K fel (kod …)» och «Ladda ner CSV» (fel överst).
- **Skrivningar:** per enhet efter en bekräftelse med före → efter. Båda skickar `expectSerial`: är det en annan
  enhet än den som lästes skrivs ingenting (`wrong-unit`). Efteråt läses systemdata och klockan; klocka över 2 s fel eller kod/läge
  som inte blev som valt visas som ett stort fel. Backupminnet rörs aldrig. Klockan ställs efter datorns klocka; sidan varnar
  när den skiljer mer än 30 s från serverns.
- **Registret** (migration 0157): status I bruk/Reserv/Trasig eller ska bytas, «Inte kontrollerade sedan», «Bara de som behöver
  åtgärd» («Byt batteriet» efter andel kvar och ålder, klocka mer än 2 s fel, trasig, okänt läge), märket «I dag» och «Ladda ner CSV».
- Web Serial finns bara i Chrome och Edge på dator och Chrome på Android; i andra webbläsare visas registret och ett besked.
- **AIR+ och aktiv tid** (ägaren 2026-12-05: «stänga på och av air och ställa in hur länge pinnen ska vara på»): AIR+ på/av i serien
  och per enhet, sedan 2026-12-06 bara för kontroll och med 0x70 som Config+ (se «Första provet med en riktig enhet»); start, mål och
  andra lägen hoppas över med en synlig rad. Aktiv tid skrivs som de två byten 0x7E–0x7F (minuter, högsta byten först, 2
  min–95 h) i ett eget `SET_SYSTEM_VALUE`; inget annat. Båda läses tillbaka (`modeOk`, `activeOk`). Registret sparar aktiv tid
  (migration 0157, `active_minutes`); AIR+ syns i läget. `FakeSiUnitStation` (`unit-simulator.ts`) är en falsk huvudstation med en
  enhet för testerna; `FakeSiStation` (avläsningen) är orörd.
- **SIAC-specialläget** (0x01) visas som «SIAC-special (ON, OFF, test, batteritest eller radioavläsning)»: vilken av funktionerna
  enheten står i finns inte i någon öppen beskrivning vi hittat, så den visas inte och skrivs aldrig. Även utskrift (0x0B), start
  och mål med extern utlösning (0x0C, 0x0D) och beacon-avläsning (0x15) visas med namn men skrivs inte.
- **«Pinnen»:** hur länge en SIAC är påslagen (cirka 20 timmar, varje stämpling börjar om) är brickans egen tid enligt SPORTident;
  någon inställning på stationen för den har vi inte hittat i öppna källor, så den är inte byggd.

### Första provet med en riktig enhet (ägaren 2026-12-06)

En BSF9 (serie 577769, modell-id 0x819E, programversion 656, tillverkad/batteri 2023-12-11, 128 kB) lästes och ställdes i fjärrläge
genom en BSM. Tre råloggar; ramarna för systemdata (0x83), skrivningar (0x82), klockan (0xF7) och lägesbytet (0xF0) finns som test i
`packages/sportident/test/real-unit-577769.test.ts`. Backupminnets svar (0x81) har bricknummer på riktiga löpare och finns inte i
repot. Ägaren jämförde med SPORTident Config+ samma dag.

- **Systemdata stämde** med Config+: serienummer, modell (Config+ «BSF 9»; 0x819E är nu `BSF9` i `STATION_MODELS`), programversion,
  kod 31, läge, aktiv tid 0x00F0 = 240 min (Config+ «Operating time 04:00:00»), batteridatum. Backuppekaren 0x8A0 gav 244 poster, lika
  många som lästes; därför läser Kontrollera enheter inte längre backupminnet (`StationReadSession({ backup: false })`,
  `backupRecordCount`) – snabbare (0,3 s i stället för 4–5 s) och inga bricknummer i råloggen. Läs ut enheter (tävlingen) läser som förut.
- **Batteriet, verifierat mot Config+ på en BSF9 2026-12-06:** kapaciteten i mAh = 0x19–0x1A × 256 / 3600 (0x36EE = 14 062 → 1 000 mAh;
  Config+ «1 000 mAh»), 0x34–0x37 (högsta byten först) är förbrukad laddning i mAs och växer med användningen, och andelen kvar =
  1 − förbrukat / (0x19–0x1A × 256). Räknaren 0x0012875A = 1 214 298 ger 66,3 %; Config+ visade 66,2 %. `batteryEstimate` i
  `station-read.ts`. Spänningen (Config+ 3,43 V) har vi inte hittat i systemdata och den visas inte. Registret sparar räknaren
  (migration 0159, `battery_used_raw`). Beskedet: det sämsta av andelen kvar (Byt batteriet under 20 %, Planera byte under 40 %) och
  åldern (BSF8 3 och 5 år, BSF7 4 och 7 år; andra och okända modeller som BSF8).
- **Läget och AIR+ (observerat på BSF9 programversion 656, 2026-12-06, verifierat mot Config+ och en beröringsfri SIAC-stämpling):**
  Config+ «CN – Control» är 0x70 = 0x38, 0x71 = 0x02; «BC CN – Beacon Control» är 0x70 = 0x30, 0x71 = 0x32. Bit 0x08 i 0x70 är nollad i
  AIR+-läget och satt annars, och AIR+-läget är grundläget | 0x30. O-Tids första skrivning (bara 0x71–0x73 med 0x12) gav det
  ofullständiga läget 0x70 = 0x38 / 0x71 = 0x32, som aldrig provats för beröringsfri stämpling; det visas nu som «AIR+ (ofullständigt
  inställt – ställ om)» och markeras. O-Tid skriver AIR+ **bara för kontroll**, som Config+: ett `SET_SYSTEM_VALUE` från 0x70 med fyra
  byte [0x70 utan/med bit 0x08, 0x32/0x02, kodens låga byte, 0x73]; övriga bitar i 0x70 och 0x73 behålls. Kod- och lägesändringar
  skrivs från 0x70 på samma sätt när enheten är eller blir AIR+; annars som förut från 0x71 (Läs ut enheter oförändrad för vanliga
  lägen). Återläsningen ska ha samma 0x71 och bit 0x08 som avsett. 0x33/0x34 (AIR+ start och mål) avkodas i analogi men är **ej
  verifierade** och skrivs inte («AIR+ på start och mål ställs i Config+ tills det är provat»); inte heller 0x12–0x15. Lägen utan namn
  visas som «Okänt läge (0x..) – ställ in enheten i Config+» och markeras.
- **Config+ tömde backupminnet** när läget ändrades till beacon-kontroll (pekaren 0x8A0 → 0x100).
- **0x75–0x7A** är senast ändrad (år, månad, dag, AM/PM-byte, sekunder i halvdygnet): `1a 0c 06 01 17 be` = 2026-12-06 13.41.18, som
  Config+ «Last modification». Visas som «Senast ändrad i enheten».
- **NAK:** en skrivning av 0x71 = 02 fick en ensam 0x15, och i fjärde loggen fick första `GET_SYSTEM_VALUE` det; samma kommando gick
  fram nästa gång. En ensam NAK på `GET_SYSTEM_VALUE`, `SET_TIME` eller `SET_SYSTEM_VALUE` ger nu ett nytt försök efter 300 ms
  (`NAK_RETRY_MS`, `delayMs` i sessionens utdata, också i Läs ut enheter); en andra NAK ger felet «Enheten svarade nej – försök igen»
  och huvudstationen ställs tillbaka i direktläge.
- **Klockan:** ingen `SET_TIME` finns i loggarna. Valet «Ställ klockan efter datorn» var ikryssat men aldrig bekräftat, och
  utläsningarna kördes utan valen (se seriens ändringar ovan). Enhetens klocka gick +10,6 s (Config+ «+0:10.594»). Att ställa klockan
  är därför fortfarande `untested`.
- **Klockan exakt (ägaren 2026-12-06):** GET_TIME-svaret har en byte med 1/256 s (`1a 0c 06 01 19 c0 e9` = 2026-12-06, em., 0x19C0 s
  och 233/256 s), som redan avkodas och skrivs. Felet räknas nu mot datorns klocka mitt i frågan (halva svarstiden, ur råloggens
  tider) och visas med en decimal. `SET_TIME` räknas i ögonblicket den skickas (`timeNow` i planen) med halva svarstiden för den
  senaste GET_TIME som försprång; efteråt läses klockan och den är ställd när felet är högst 0,2 s (Config+ nådde 0,05 s). Datorns
  klocka mäts mot O-Tids server (`/api/time`, fyra frågor, kortaste svarstiden) och sidan varnar över 0,5 s med hur den synkas.
- **Rubriken** visade «Modell 577769» (serienumret efter ordet Modell när modellen var okänd); nu modellens namn eller «okänd modell 0x…».

### Källor för batteriet (2026-12-06)

| Uppgift | Källa |
|---|---|
| Kapacitet (0x19–0x1A × 256 / 3600 mAh), förbrukat (0x34–0x37, mAs) och andel kvar | Ägarens jämförelse med SPORTident Config+ på BSF9 577769, 2026-12-06 (1 000 mAh, 66,2 % kvar); ingen öppen källa hittad |
| Batteriets livslängd i en BSF8/BSF9 «5–6 år» i genomsnitt | [SPORTident: How often do SI stations need a new battery](https://sportident.com/company/news/2014/2024-04-01/how-often-do-si-stations-need-a-new-battery) |
| Byt efter spänning (under 3,10 V, AIR+-beacon 3,15 V); Config+ «Battery % Remaining» bör enligt SPORTident UK inte ensam styra | [SPORTident UK: When to replace battery](https://www.sportident.co.uk/support/documents/SPORTidentStations-WhenToReplaceBattery.pdf) |

Gränserna 20 % och 40 % är O-Tids egna, satta med marginal eftersom spänningen inte syns.

### Källor för AIR+ och vaken tid (2026-12-06)

| Uppgift | Källa |
|---|---|
| Beröringsfria stämplingar startar inte om enhetens vakna tid, bara en direktstämpling; en beacon-enhet väcks med en direktstämpling när den sätts ut | [SPORTident UK: Managing an Orienteering Event with Mixed Punching](https://www.sportident.co.uk/support/documents/ManagingOrienteeringEventWithMixedPunching.pdf) |
| 12 timmars aktiv tid föreslås för beacon-läget | SPORTident *Config+* (docs.sportident.com/user-guide/en/config.html), se också tabellen nedan |

Sidan förväljer därför 12 h när AIR+ på väljs, och visar en rad när en lägre aktiv tid väljs med AIR+.

### Källor för AIR+ och aktiv tid (2026-12-05)

Bara fakta, ingen kod kopierad. SPORTidents *PC Programmer's Guide* lämnas bara ut på begäran och är inte läst.

| Uppgift | Källa |
|---|---|
| Lägena 0x01 (SIAC-special), 0x0B, 0x0C, 0x0D, 0x12–0x15 (beacon/AIR+) på 0x71 | sireader2.py i per-magnusson/sportident-python (GPL-3, läst för fakta); 0x12–0x14 fanns redan i `station-read.ts`. Lägenas namn (BCN, BST, BFN, AC ON/OFF/BT/RDO) i SPORTidents *LCD display information* och *Contactless punching system AIR+* (docs.sportident.com) |
| Aktiv tid på 0x7E–0x7F, minuter | sportident.js 2.0.3 (MIT), `BaseSiStation.ts`: `workingMinutes` på 0x7E–0x7F med 0x7F som lägsta byte; sireader2.py: «active time» på 0x7E, två byte, minuter, högst 5759 |
| 2 minuter till 95 timmar, förval 4 h (AIR+ 12 h; beacon under huvudstation i utökat läge minst 12 h) | SPORTident *Config+* (docs.sportident.com/user-guide/en/config.html) och *Contactless punching system AIR+* |
| SIAC på i cirka 20 timmar, varje stämpling börjar om | SPORTident *Contactless punching system AIR+* |

## Avläsning i webbläsaren

Admin öppnar `/admin/<lopp>/readout` (länk "Öppna avläsning" i arbetsytan).
Adressen leder till ett statiskt appskal, `/readout/index.html#<lopp>`, som en
service worker cachar så att sidan startar även utan nät. Varje avläsning sparas
först i webbläsarens IndexedDB med råramarna, bedöms lokalt med samma
resultatmotor mot senast hämtade tävlingsunderlag och skickas sedan till
`POST /api/admin/races/<lopp>/administrator/readouts`. Kön raderas aldrig;
en post ändrar bara status när servern kvitterat den. Utgången adminsession
förnyas med kontoinloggningen. Knappen "Starta övningsstation" kör
`FakeSiStation` genom samma protokollkod, för övning och tester.

**Rålogg:** knappen "Ladda ner rålogg" på avläsningssidan ger en JSON-fil med
all trafik till och från stationen sedan sidan öppnades (tid, riktning, hex)
och råramarna för loppets avläsningar. Filen innehåller bricknummer men inga
namn. Den används i steg 7 för att rätta avvikelser och blir testfixtures.

## Reader BT över Bluetooth (PR #1, 2026-11-18)

SPORTidents **Reader BT** (Bluetooth Low Energy) kan användas som avläsningsstation i stället för stationen över USB:
avläsningssidan har knappen "Anslut Reader BT (Bluetooth)" där webbläsaren har Web Bluetooth (Chrome, Edge och Opera på
dator och Android, Bluefy på iPhone/iPad; inte Firefox eller Safari). Avläsningsskalets `Permissions-Policy` har
`bluetooth=(self)`; övriga sidor har det inte.

- Protokollet är **inte** stationens seriella (STX … ETX) utan läsarens eget, uttytt ur en Bluetooth-logg från SPORTident
  Config (iOS). Vi skickar bara det appen skickar: avläsningsläget `0f 01 01 00 01` och kvittensen `10 11 01 00 01` efter
  varje bricka. `packages/sportident/src/reader-bt.ts` sätter ihop bitarna (`01 a1`) och avkodar `03 11` till samma
  `SiCardData`; tiderna är millisekunder sedan söndag 00:00. Okänd flagga, posttyp, två mål, avkortad bit, bit i fel ordning
  eller mer än en bricka i råramarna ger `CardDecodeError`, aldrig en gissning.
- Protokollet har **ingen kontrollsumma** (BLE-länken har sin egen). Trasiga meddelanden fångas av längderna och
  strukturen. Testerna täcker godtyckliga delningar av råramarna, dubbletter, avkortning och fel längd.
- Notifieringarna sparas oförändrade som råramar (delade i högst 300 byte för kontraktet) och läses om med
  `decodeRecordedFrames`. De innehåller brickans ägaruppgifter (som block 0 över USB); felsökningsloggen skriver bara
  bricknummer och de första tolv byten vid fel.
- Stationen ger inte sin klocka: tiderna räknas mot datorns klocka. Ingen automatisk anslutning; webbläsaren frågar efter
  stationen varje gång. Bruten förbindelse försöker ansluta igen i ungefär 30 s.
- SI5 och SI6 stöds inte över Bluetooth än (ger "bricktypen stöds inte").
- **SIAC (2026-12-06):** varje post har en flagga skild från 0 (0x07 check, 0x1a nollställning, 0x34 mål, 0x32 stämpling).
  Tiderna stämmer med stämplingsordningen, så flaggan används inte för SIAC; för andra brickor stoppar en flagga fortfarande.
- **I O-Tids app (2026-12-01, untested):** webbvyn i appen har ingen Web Bluetooth. Där går samma `ReaderBtController` och
  kvittoskrivare genom appens Bluetooth-modul (`@capacitor-community/bluetooth-le`) bakom samma gränssnitt
  (`apps/web/src/readout/bluetooth-api.ts`); protokollet och råramarna är desamma. Knappen "Anslut Reader BT" finns då också
  på iPhone utan Bluefy. Bygge och provlista: `docs/app.md`.
- **USB:** en station över USB går inte att använda på iPhone eller iPad, varken i webbläsaren eller i appen (Apple släpper
  bara fram MFi-certifierade tillbehör). På Android går USB i Chrome (WebUSB, steg 32).

**Kvittoskrivare över Bluetooth:** valet "Skrivare" i avläsningens kvittoinställningar (webbläsarens utskrift eller
kvittoskrivare). Kvittot skrivs som ESC/POS (`apps/web/src/readout/escpos.ts`, Windows-1252, 32/48 tecken på 58/80 mm) till
tjänsten 18f0/egenskapen 2af1 (`bluetooth-printer.ts`). Provat på SPORTidents SI Printer 2.

## Mac: drivrutin för stationen

En SPORTident-station med USB (BSM7/BSM8-USB) har en USB-seriell krets från Silicon Labs (CP210x). macOS visar den
som *SPORTident USB to UART Bridge Controller* (USB-id `0x10c4:0x800a`) men skapar ingen serieport utan drivrutin.

1. Hämta *CP210x VCP Mac OSX Driver* från Silicon Labs (silabs.com → Developers → USB to UART Bridge VCP Drivers) och
   installera den.
2. Tillåt drivrutinen: *Systeminställningar → Allmänt → Inloggningsobjekt och tillägg → Drivrutinstillägg* (slå på
   Silicon Labs). På äldre macOS: *Systeminställningar → Integritet och säkerhet*, "Tillåt" vid meddelandet om blockerad
   systemprogramvara från Silicon Laboratories. Starta om datorn om porten inte syns.
3. Kontrollera porten i Terminal: `ls /dev/cu.*` ska visa `cu.SLAB_USBtoUART` eller `cu.usbserial-…` när stationen sitter i.
   `cu.Bluetooth-Incoming-Port` och `cu.debug-console` finns på alla Mac och är **inte** stationen.
4. I Chrome eller Edge: "Anslut station" och välj porten med Silicon Labs/CP210x i namnet.

Windows hämtar drivrutinen själv i regel; Linux har den i kärnan (`/dev/ttyUSB0`, användaren behöver gruppen `dialout`).

## Inställning av stationen

Ställ in med SPORTident Config+: läge *Readout*, *Extended protocol* på,
*Handshake* på (rekommenderat) och 38 400 baud. Äldre stationer kan bara
4 800 baud. Om stationen inte svarar på 38 400 ska värden försöka med 4 800.
Fel läge eller protokoll rapporteras som `station-misconfigured`.

## Tider

Brickorna lagrar 12-timmarstid. SI6 och nyare har dessutom AM/PM och veckodag.
`resolveSiTime` väljer den tolkning som ligger närmast före referensen, med
två timmars tolerans för att en kontrollenhets klocka kan gå före. Referensen
är avläsningsstationens klocka (`GET_TIME` vid handskakningen, framräknad med
datorns gång sedan dess), i andra hand datorns klocka; avläsningen bär
`clockSource` och `clockOffsetMs` (stationens klocka minus datorns) och
avläsningsvyn varnar vid mer än fem minuters skillnad. Den följer AM/PM och
veckodag när de finns, och tävlingens tidszon (sommar- och vintertid). Ett lopp
kan därmed vara högst 12 timmar med SI5 och en vecka med nyare brickor.
Motsägelsefull tid ger `SiTimeError`, aldrig en gissad tid (PLAN.md steg 22).

SI5 sparar stämpling 31–36 utan tid. De redovisas i `untimedPunchCodes` och
ingår inte i resultatbedömningen.

## Källor och licens

Implementationen är egen (ADR-0168). Underlaget är SPORTidents publika
dokumentation och öppna beskrivningar av protokollet. CRC:n är verifierad mot
publicerade ramar. Brickornas minneslayout är jämförd mot en oberoende öppen
avkodare, som bara användes vid utvecklingen och inte är kopierad in i
projektet. SPORTidents *PC Programmer's Guide* är begärd. När den kommer ska
implementationen stämmas av mot den.

## Stödmatris

Status: `untested` → `captured` (rådata från riktig station sparad) →
`decoded` (avkodning stämmer med fysisk bricka) → `field-verified` (provad
på tävling/träning).

| Bricka | Bricknummer | Läsning | Status |
|---|---|---|---|
| SI-Card 5 | 1–499 999 | `0xB1`, 1 block | untested |
| SI-Card 6 / 6* | 500 000–999 999, 16 711 680– | `0xE1` block 0, sedan 6/7 efter antal (reserv `0xE1 0x08`) | untested |
| SI-Card 8 | 2 000 000–2 999 999 | `0xEF` block 0, 1 | untested |
| SI-Card 9 | 1 000 000–1 999 999 | `0xEF` block 0, 1 | field-verified¹ |
| pCard | 4 000 000–4 999 999 | `0xEF` block 0, 1 | untested |
| SI-Card 10 | 7 000 000–7 999 999 | `0xEF` block 0, sedan 4–7 efter antal (reserv `0xEF 0x08`) | untested |
| SIAC | 8 000 000–8 999 999 | `0xEF` block 0, 1, sedan 4–7 efter antal (reserv `0xEF 0x08`) | untested² |
| SI-Card 11 | 9 000 000–9 999 999 | `0xEF` block 0, sedan 4–7 efter antal (reserv `0xEF 0x08`) | untested |
| tCard, fCard | – | stöds inte | – |

| Station | Status |
|---|---|
| BSM7-USB | untested |
| BSM8-USB | untested |
| BSM-USB, modell ej noterad (CP210x, macOS, Chrome) | field-verified¹ för SI9-avläsning |
| SI-USB-läsare | untested |
| Reader BT (Bluetooth), SI9 och SI11 | decoded³ |
| Reader BT (Bluetooth), SIAC | decoded⁵ |
| Reader BT (Bluetooth), andra brickor (SI8, SI10, pCard) | untested; SI5/SI6 stöds inte |
| Reader BT i O-Tids app (iOS och Android, `@capacitor-community/bluetooth-le`) | untested |
| Kvittoskrivare SI Printer 2 i O-Tids app | untested |
| Kvittoskrivare SI Printer 2 (Bluetooth, ESC/POS) | provutskrift³ |
| Utläsning av kontroll, start eller mål (fjärr via BSM): systemdata, klocka, backuppekaren | captured⁴ (BSF9) |
| Utläsning av backupminnet (0x81) | captured⁴ (BSF9; bricknumren inte jämförda) |
| Batteriets kapacitet och andel kvar (0x19–0x1A, 0x34–0x37) | decoded⁴ (BSF9, mot Config+) |
| Skriva läget (0x71) med SET_SYSTEM_VALUE, NAK och nytt försök | captured⁴ (BSF9) |
| AIR+ på kontroll skrivet av O-Tid (0x70/0x71 som Config+) | untested (bytena som Config+ skrev är decoded⁴; O-Tids egen skrivning inte provad än) |
| Ställa klockan (SET_TIME 0xF6) | untested |
| Kod (0x72–0x73) och aktiv tid (0x7E–0x7F) skrivna | untested (aktiv tid läst: decoded⁴) |
| AIR+ läst: 0x32 = beacon-kontroll | decoded⁴ (BSF9, Config+ och SIAC-stämpling); 0x33/0x34 ej verifierat |
| AIR+ på start och mål skrivet av O-Tid | skrivs inte |
| Kontrollera enheter i serie i klubbytan (fjärr via BSM) | captured⁴ (BSF9) |
| Läs automatiskt när en enhet läggs på (kort fråga i fjärrläge, NAK = ingen enhet) | untested |

¹ 2026-10-19, ägarens pilot: två SI9-brickor lästa med en BSM-station på macOS i Chrome. Bricknummer, antal stämplingar
och stämplingarnas tider avkodades rätt (jämfört med brickorna). Stationens modell och firmware är inte noterade.
Inget annat är provat på riktig hårdvara: start-, mål- och checkstämplingens tider, andra bricktyper, 4 800 baud,
Windows och Linux är fortfarande `untested`.

² SIAC lästes med "alla block" på natt-KM 2026-10-20 (steg 34, stationen skickade alla åtta block). Snabb utläsning
(steg 53) är bara provad med den falska stationen och den brickans inspelade block.

³ 2026-11-17/18, PR #1 (gatchell): en Reader BT (serienummer 1000298) med SI9 och SI11 i Opera på Mac och Bluefy på iPhone;
notifieringarna är sparade som testfall och avkodningen stämmer med brickorna. Provutskrift och automatisk utskrift efter
avläsning på SI Printer 2 från en demosida. Inte provat: den riktiga avläsningssidan med ett lopp, Chrome/Edge på Android
och Windows, och en tävling eller träning (alltså inte `field-verified`).

⁴ 2026-12-06, ägaren: en BSF9 (serie 577769, programversion 656) genom en BSM i Kontrollera enheter, jämförd med SPORTident Config+
(se «Första provet med en riktig enhet»). Inte provat på träning eller tävling.

⁵ 2026-12-06, ägarens SIAC i Reader BT 1000298 (Chrome på Mac): avläsningen stoppade på flaggan 0x07; meddelandet finns som
testfall (bricknummer och ägaruppgifter utbytta). Tiderna stämmer med stämplingsordningen. Inte provat: AIR+ utan kontakt.
