# O-Tid – plan till första riktiga användning

Beslutad 2026-10-03 av ägaren (Joel). Detta är den **enda backloggen**. Codex
arbetar steg för steg uppifrån och ned. Nya idéer skrivs under "Idéer" i
`STATUS.md` – de blir inte nya uppgifter förrän ägaren flyttar in dem här.

Bakgrund och beslut: [ADR-0168](docs/adr/ADR-0168-omstart-mot-klubbtraning.md) och
[ADR-0169](docs/adr/ADR-0169-enkel-yta-gafflingar-stafett.md) (steg 8–11) och
[ADR-0170](docs/adr/ADR-0170-tavlingstyper-utseende-eventor-rogaining.md) (steg 12–15).

## Målet

> **En klubb kan köra en träningskväll med O-Tid.**
>
> Arrangören skapar tävlingen på webben, lägger in banor och klasser (manuellt
> eller via IOF XML), löparna anmäls i förväg eller direkt vid avläsningen.
> I mål läses brickorna av med en SPORTident-station kopplad till en dator
> eller Androidplatta i Chrome. Löparen får sitt resultat direkt. Avläsningen
> fungerar även när nätet försvinner och synkar när det kommer tillbaka.
> Alla kan följa resultat och sträcktider på mobilen utan att logga in.
> Arrangören ser vilka som är kvar i skogen och kan rätta fel.

Det som **inte** behövs för målet är parkerat (se ADR-0168): GPS-följning,
deltagarkonton, Android-stationsappen, betalstatus, backup-replikering m.m. Kartor och rutter för
vägval i sträcktidsanalysen lyftes ur parkeringen i steg 16 (ADR-0171).

## Definition av klart för ett steg

Ett steg är klart när dess acceptanspunkter är gröna **och**
`pnpm lint && pnpm typecheck && pnpm test && pnpm build` går igenom, samt
berörda Playwright-flöden. Då: bocka av rutan, skriv högst tio rader i
`STATUS.md`, committa, och **gå direkt vidare till nästa steg**. Stanna bara
vid steg 7 (kräver ägaren) eller om något verkligen blockerar.

Hårdvara saknas just nu. Det får aldrig stoppa steg 0–6: använd syntetiska
frames, replay och den falska serieporten. Markera hårdvarustöd som `untested`.

---

## [x] Steg 0 – Städa och få en grön baslinje

1. `git init` och första commit **innan något annat ändras**, med meddelandet
   `Läge före omstart 2026-10-03`. Kontrollera att `.gitignore` utesluter
   `node_modules`, `.pnpm-store`, `.next*`, `dist`, `test-results`, `.env*`
   (utom `.env.example`) och `*.tsbuildinfo`.
2. Flytta historiken ur vägen (med `git mv`):
   - alla `TASK_*.md` → `docs/archive/tasks/`
   - `docs/status.md` → `docs/archive/status-2026-10-03.md`
   - `docs/product-goal-roadmap-2026-09-23.md`,
     `docs/project-review-and-plan-2026-09-19.md`,
     `docs/ui-workspace-design-2026-09-24.md`, `docs/meos-feature-matrix.md`,
     `docs/local-demo-*.md`, `docs/task-*-acceptance.md`, `RESEARCH_NOTES.md`
     → `docs/archive/`
   - Rätta eller ta bort länkar som pekar på flyttade filer, där det behövs
     för att lint/tester ska gå.
3. Lägg en rad överst i `docs/adr/ADR-0007*`: "Ersatt av ADR-0168 (2026-10-03)."
4. TASK301 (byta namn på manuell klass) var halvfärdigt vid omstarten.
   Gör klart det om det bara saknas lite, annars ta bort det som påbörjats.
5. Starta lokal databas (`docker compose up -d postgres`), kör
   `pnpm install`, `pnpm db:migrate` och sedan lint/typecheck/test/build.
   Laga det som är rött. Skriv i `STATUS.md` vad som var rött och vad du gjorde.
6. Godkänn Android SDK-licenserna om de skulle behövas för bygget
   (`sdkmanager --licenses`) – ägaren har godkänt dem. Android-apparna är
   annars parkerade och ska inte blockera bygget; ta bort dem ur
   workspace-bygget om de gör det.

**Acceptans:** git-repo med två commits (före/efter städning), grön baslinje
eller en kort lista i `STATUS.md` över exakt vilka tester som fortfarande är röda och varför.

## [x] Steg 1 – Två behörighetsnivåer: admin och alla andra

Se ADR-0168 beslut 4.

1. **Konton:** vem som helst kan registrera konto (e-post + lösenord, ingen
   e-postverifiering). Inloggning ger en httpOnly-sessionscookie
   (SameSite=Lax, 30 dagars livslängd). Lösenordsåterställning görs tills
   vidare med ett CLI-kommando – det finns redan.
2. **Admin för en tävling** = kontot har `OWNER` eller `ADMIN` på eventet
   (finns redan, ADR-0144/0145). Ägaren lägger till admin med e-postadress.
   **En** serverfunktion, t.ex. `requireRaceAdmin(raceId)`, skyddar *alla*
   skrivande och privata admin-routes. Den ger full rätt till allt i
   tävlingen: förberedelse, avläsning, start/mål, rättningar, export.
3. **Alla andra** – deltagare och publik – kan utan inloggning läsa allt som är
   publicerat: startlista, resultat, sträcktider, deltagardetalj och
   speakervyn.
4. **Ta bort** allt annat: de racebundna funktionscredentials (DID_NOT_START,
   RESULT_APPROVAL, … och deras `*:access:issue/revoke`-skript i
   `package.json` och `scripts/`), `CREATE_EVENT`-credential, separat
   `MANAGE_RACE`-inloggning, stationsparning och stationscredentials,
   speakercredential, checkin-recoverytoken, skrivstopp/"writer admission",
   claim-koder. Ta bort de fristående adminsidor som bara fanns för att
   ha en egen inloggning – funktionen ska finnas i `/admin/[raceId]/manage`.
   Ta bort tabeller som blir oanvända via en ny migration (det finns ingen
   produktionsdata, se ADR-0168).
5. Ta bort per-åtgärds-requestjournaler där de bara fanns för behörighetens
   skull. Behåll resultatrevisioner, rådata och en enkel auditlogg
   (vem, vad, när).

**Acceptans:** ett Playwright-flöde: registrera konto → skapa tävling →
lägg till bana, klass och deltagare → bjud in konto B som admin → B kan
ändra → utloggad besökare ser publikt resultat men får 401/omdirigering
på admin-API. `grep -r "access:issue" package.json scripts` ger inga träffar.
README beskriver inloggningen på fem rader.

## [x] Steg 2 – Dela upp adminarbetsytan

`apps/web/src/components/race-administrator-workspace.tsx` (4 300 rader,
179 `useState`) delas upp i en komponent per flik/område (t.ex. Förberedelse,
Deltagare, Tävlingsdag, Resultat, Inställningar). Gemensam hjälpfunktion för
API-anrop och felhantering i stället för kopierade varianter. Ta bort död kod
och CSS för sidor som försvann i steg 1. Ingen ny funktionalitet.

**Acceptans:** ingen fil i `apps/web/src` över ~800 rader (utom genererad
text/i18n); befintligt adminflöde i Playwright passerar; lint/typecheck/build gröna.

## [x] Steg 3 – SPORTident-protokollet

Nytt paket `packages/sportident` (ren TypeScript, ingen I/O) ovanpå befintliga
`packages/device-transport`. Se ADR-0168 beslut 3 för källor och licensregel.

1. Framing för SPORTidents utökade protokoll: STX/ETX, längd, kommando, CRC,
   godtyckliga chunkgränser, dubletter, trunkering, felaktig CRC.
2. Kommandon som behövs för avläsning från BSM7/BSM8/SI-USB-läsare
   i avläsningsläge: identifiera station, hantera "bricka insatt/borttagen",
   begära brickans block.
3. Avkodning till `NormalizedCardReadout` för SI-Card 5, 6, 8, 9, 10, 11 och
   SIAC: bricknummer, start, mål, check/clear, stämplingar (kod + tid).
4. Tidstolkning: brickorna lagrar 12-timmarstid. Välj den tolkning som ligger
   närmast före avläsningstidpunkten på tävlingsdagen; dokumentera regeln och
   testa passage över 12:00 och midnatt.
5. Råa bytes sparas alltid tillsammans med avläsningen (befintlig regel).

**Acceptans:** enhetstester per bricktyp och för alla felfall ovan, med
testvektorer byggda från dokumentationen. `docs/sportident.md` skrivs om
(högst en sida) med stödmatris – alla rader `untested` tills steg 7.

## [x] Steg 4 – Avläsning i webbläsaren, även offline

Ny sida `/admin/[raceId]/readout` (kräver admininloggning).

1. Knappen "Anslut station" använder Web Serial (`navigator.serial`) via
   befintliga `WebSerialTransport`. Fungerar i Chrome/Edge på dator och
   Chrome 148+ på Android. Visa begripligt fel i webbläsare utan Web Serial.
2. Avläsning → rådata sparas lokalt → avkodning (steg 3) → bedömning lokalt med
   `packages/domain` mot en lokalt sparad tävlingssnapshot → stort besked
   (OK / Felstämplad / Okänd bricka, med text och symbol, inte bara färg)
   + sträcktider.
3. Lokal kö i IndexedDB som synkar till den befintliga idempotenta
   ingest-routen (stabilt enhets-id per webbläsare + löpnummer). Servern är
   auktoritativ; skiljer sig serverns bedömning visas det.
4. Statusrad som alltid syns: station ansluten, internet, köns längd,
   snapshotversion.
5. Offline: sidan och snapshoten fungerar efter omladdning utan nät
   (service worker + IndexedDB). Återanvänd det som finns i `checkin`-koden
   och `apps/station/src` (station-sync, local-evaluation) i stället för att
   skriva nytt.
6. Okänd bricka: välj deltagare eller direktanmäl på plats (namn, klass,
   bricka) – samma avläsning kopplas, ingen ny läsning behövs.
7. Utvecklingsläge "falsk station" som spelar upp syntetiska frames genom
   *samma* parser. Den ersätter den gamla simulatorsidan.

**Acceptans:** Playwright med falsk station: läs bricka med nätet avslaget
(`context.setOffline(true)`) → resultat visas → ladda om sidan offline →
fortfarande fungerande → slå på nätet → kön töms → resultatet syns på den
publika resultatsidan. Okänd bricka → direktanmälan → resultat.

## [x] Steg 5 – Hela träningskvällen hänger ihop

1. Snabbstart för träning: skapa tävling → skapa banor genom att skriva
   kontrollkoder → klasser kopplade till banor → fri start (startstämpling)
   som standard. IOF XML-import ska fortsatt fungera som alternativ.
2. Kvar i skogen = anmälda/startade minus avlästa, i adminvyn.
3. Publik resultatsida uppdateras automatiskt (finns – kontrollera att den
   fungerar med avläsningar från steg 4).
4. Export av resultat som IOF XML (finns – kontrollera).
5. `pnpm demo` skapar en färdig träningstävling i en lokal databas så att
   ägaren kan prova allt på fem minuter. Ersätter den gamla demoprovisioneringen.

**Acceptans:** **ett** Playwright-test "träningskväll" med 10 syntetiska
löpare genom hela kedjan: skapa → banor/klasser → förhandsanmälan +
direktanmälan → avläsning (falsk station, en del offline) → kvar i skogen →
en rättning (t.ex. felstämplad → godkänd) → publikt resultat → IOF-export.

## [x] Steg 6 – Gå att köra på internet

1. `Dockerfile` för webben (Next standalone) och `docker-compose.prod.yml` med
   PostgreSQL, webb och Caddy (automatisk HTTPS).
2. Nattlig backup: `pg_dump` till fil med 14 dagars rotation + kort
   återställningsinstruktion som har provats lokalt en gång.
3. `docs/drift.md` (högst en sida): så här startar man på en vanlig VPS.
   MinIO tas bara med om någon kvarvarande funktion i målet kräver den.

**Acceptans:** `docker compose -f docker-compose.prod.yml up` fungerar lokalt
och hela "träningskväll"-testet kan köras mot den. Val av värd görs av ägaren.

## [ ] Steg 7 – Riktig hårdvara och pilot (ägaren + Codex)

1. Ägaren kopplar in station och brickor, öppnar avläsningssidan med
   "spara rålogg" påslagen och läser varje bricktyp han har.
2. Codex rättar avvikelser utifrån råloggen och lägger loggarna som testfixtures.
3. Stödmatrisen uppdateras till `field-verified` för provade kombinationer.
4. En riktig träning med 20–50 löpare, gärna med MeOS parallellt som facit.

## [x] Steg 8 – Enkel arbetsyta för det som finns

Se ADR-0169 beslut 1 och 4.

1. [x] **Resultat är aktuella per löpare.** Underlagshash per resultatrevision.
   "Äldre underlag" bara när löparens egen klass, bana, strukna kontroller,
   startsätt eller starttid ändrats (brickan ingår inte: löparen sprang med den
   bricka som lästes av). En direktanmälan gör inga andra resultat inaktuella.
   Automatisk omräkning efter sådana ändringar görs i punkt 2.
2. [x] **Redigera bana:** ett ställe för att ändra kontrollföljd, stryka en
   kontroll och flytta valda löpare till kortare bana, även när resultat finns.
   Före sparande: besked i klartext ("12 har läst ut; 2 blir godkända, 10
   påverkas inte"). Versioner och omräkning sköts av appen: berörda resultat
   räknas om automatiskt i samma transaktion (ny revision, historik kvar).
3. [x] **Banor och klasser som tabeller** med redigering i raden: bana (kontroller,
   klasser, löpare) och klass (bana, startsätt, anmälda, status).
4. [x] **Deltagarkort:** bricka, klass, starttid, resultat med sträcktider och
   historik. Resultatbesluten (ej start, brutit, disk, utom tävlan, utan
   tidtagning, godkänn) som en meny "Ändra status".
5. [x] **Checklista** som navigation (Banor → Klasser → Anmälda → Start →
   Avläsning → Resultat) med status per steg, och **tävlingsdagens kontrollvy**
   (kvar i skogen, okända brickor, felstämplade, senaste avläsningar).
6. [x] **Språk och flöde:** inga id, hashar, versionsnummer, slumpfrö eller
   UTC-offset i vyerna. Spara direkt när inget resultat ändras. Automatiska
   omförsök i stället för "svaret saknas"-texter.

**Acceptans:** träningskvällstestet går igenom med färre steg (ingen manuell
omräkning före godkännande). Nytt Playwright-flöde: bana ändras efter att
löpare läst ut → besked → resultaten räknas om → publikt resultat stämmer.
Ingen vy visar uuid, hash eller "tävlingsversion".

## [x] Steg 9 – Lottning på riktigt

1. Startsätt per klass: fri start, lottad minutstart, masstart. (Jaktstart flyttad till "Efter målet".)
2. Lotta flera klasser på en gång: första start som klockslag, intervall i
   minuter, startfållor/startled så att klasser med samma första kontroll inte
   startar samma minut, klubbseparering, vakanser.
3. Efteranmälda placeras på vakanta tider. Förhandsvisning ser ut som startlistan.

**Acceptans:** domäntester för lottningsreglerna (klubbseparering,
vakanser, startfållor, deterministiskt med frö). Playwright: lotta tre klasser
→ startlista publiceras → efteranmäld får vakant tid.

## [x] Steg 10 – Gafflingar i individuella klasser

Se ADR-0169 beslut 2.

1. Banvarianter i modellen och resultatmotorn; variant per deltagare.
2. IOF XML CourseData med varianter och CourseAssignment importeras
   (fixtures från OCAD/Purple Pen). Varianter lottas annars jämnt i klassen.
3. Avläsning, startlista och resultat visar variant. Kontroll som varnar om
   varianterna inte täcker samma sträckor.

**Acceptans:** domäntester för bedömning per variant; integrationstest för
import; Playwright: gafflad klass läses av med rätt variant.

## [x] Steg 11 – Stafett

Se ADR-0169 beslut 3.

1. Stafettklass med sträckor och startsätt per sträcka; lag med sträcklöpare,
   bricka och variant (gafflingar från steg 10).
2. Avläsning per sträcka; lagresultat, växlingstider och omstart i domänen.
3. Lagvy: anmäl lag, byt sträcklöpare, lag ute per sträcka. Publik
   resultatlista per sträcka och lag. IOF XML-export för stafett.

**Acceptans:** domäntester för lagresultat (felstämplad sträcka, omstart);
Playwright: klubbstafett med 6 lag × 3 sträckor, en sträcka byts, avläsning,
publikt lagresultat.

## [x] Steg 12 – Tävlingstyp, nytt utseende och egen speakersida

Se ADR-0170 beslut 1–2.

1. **Tävlingstyp** väljs när tävlingen skapas (Träning, Liten tävling,
   Tävling, Tävling med gafflade banor, Stafett, Rogaining) och kan ändras
   under Inställningar. Typen styr vilka delar som syns och förvalen.
2. **Skal och navigering:** sidopanel som alltid syns (mobil: remsa överst),
   ritad som en bana med tävlingens delar som kontroller och status per del;
   fast toppbalk med tävlingen och läget. Inga delar som typen inte behöver.
3. **Formspråk:** återhållsamt (gråskala, färg bara för status, åtgärd och
   markerat val) och typsnitt enligt ADR-0170, gemensamma komponenter
   (knappar, fält, tabeller, verktygsrad, besked, tomma lägen) i en liten
   komponentmapp; alla adminvyer, avläsningssidan och de publika sidorna
   använder dem. Tätare tabeller, tydligare hierarki.
4. **Speaker** som egen sida som uppdateras av sig själv: senast i mål,
   ledare per klass, kvar i skogen per klass, stafett per sträcka.

**Acceptans:** Playwright: skapa en tävling av varje typ och kontrollera att
rätt delar syns; navigeringen syns efter att man rullat. Skärmbilder 1280 och
390 px av varje huvudvy granskade. Befintliga flöden gröna.

## [x] Steg 13 – Start- och resultatlistor

Se ADR-0170 beslut 3.

1. Start: startlista per klass, per starttid (för startfunktionärer, minut för
   minut och per startfålla) och per klubb.
2. Resultat: per klass, med sträcktider, per klubb; publicera, fastställ.
3. Verktygsrad med vy, sök/filter, utskrift (egen utskriftslayout) och export
   (IOF XML och CSV) på samma ställe i båda.

**Acceptans:** Playwright: varje vy visas, utskriftsläget ger en ren sida,
export laddas ner. Skärmbilder granskade.

## [x] Steg 14 – Eventor och banfiler, med uppdateringar

Se ADR-0170 beslut 4.

1. Koppla tävlingen till Eventor (klubbens API-nyckel, krypterad) och välj
   tävling i Eventor; hämta klasser och anmälningar med bricka.
2. Läs in banfil (IOF XML) med banor, varianter och klasskopplingar.
3. Båda kan läsas in igen: skillnader visas (nya, ändrade, strukna) och
   godkänns; resultatpåverkan går genom besked och omräkning.

**Acceptans:** integrationstester mot inspelade Eventor-svar; Playwright:
första import, ändrad anmälan och struken löpare vid omläsning, ändrad bana i
ny banfil.

## [x] Steg 15 – Rogaining

Se ADR-0170 beslut 5.

1. Klasstyp rogaining: tidsgräns, poäng per kontroll (förval efter
   kontrollkodens tiotal, kan ändras), straff per påbörjad minut.
2. Bedömning i domänen; avläsningen visar poäng, straff och summa.
3. Resultatlista sorterad på poäng och tid; IOF-export med poäng.

**Acceptans:** domäntester (dubbelstämpling räknas en gång, straff, lika
poäng); Playwright: rogaining-tävling, två löpare, en för sen, rätt ordning.

## [x] Steg 16 – Sträcktidsanalys och vägval (görs sist)

Ägarens önskemål 2026-10-05: en separat lista i stil med WinSplits som man kan
trycka på och komma vidare till vägval på kartan när sådana finns.

1. Publik sträcktidsanalys per klass: sträcktider och placering per sträcka,
   bästa sträcka markerad, tidsförlust mot bästa, sortering per sträcka.
2. Från en sträcka eller löpare: länk till vägval på kartan när karta och
   rutter finns (bygger på den parkerade kart- och ruttkoden, som lyfts ur
   parkeringen i det här steget).
3. Resultatlistorna i steg 13 länkar hit men visar inte själva vägvalen.

**Acceptans:** Playwright: öppna sträcktidsanalysen från resultatlistan, sortera
på en sträcka, öppna vägval för en löpare med uppladdad rutt.

Se ADR-0171 (karta och rutter i PostgreSQL, bara admin laddar upp, den gamla kartkoden borttagen).

## [x] Steg 17 – Konton och superadmin

Se ADR-0172 beslut 1–2.

1. Inloggning och registrering med e-post. Öppen registrering med spärr mot
   upprepade försök.
2. Glömt lösenord via e-post när SMTP är inställt; annars återställningslänk
   från superadmin. Det gamla kodflödet i fil tas bort.
3. Superadmin (sätts med kommando på servern): lista konton och tävlingar,
   dölja/ta bort tävling, spärra/ta bort konto, skapa återställningslänk.
   Åtgärderna loggas.
4. Ägaren kan ta bort sin tävling; användaren kan ta bort sitt konto. Kort text
   om vilka personuppgifter som sparas.

**Acceptans:** integrationstester för registrering, återställning, spärr och
borttagning; Playwright: registrera med e-post, glömt lösenord (med fångad
e-post i test), superadmin tar bort en skräptävling och spärrar kontot.

## [x] Steg 18 – Funktionärer och städning av gamla behörigheter

Se ADR-0172 beslut 3.

1. Rollen Funktionär på tävlingen, kopplad via e-post under Inställningar.
2. Funktionären når avläsning, direktanmälan av okänd bricka, kvar i skogen,
   start och speaker, men inget annat. Samma kontroll på servern överallt.
3. Ta bort funktionärskoder, stationsparning och stationscredentials, separata
   inloggningar för kvar i skogen och incheckning, gamla `api/events`-flödet med
   credential, `/me` och deltagarkoderna.

**Acceptans:** integrationstester för vad Funktionär får och inte får;
Playwright: admin lägger till funktionär, funktionären läser av och ser kvar i
skogen men når inte banor eller resultatändring; två enheter på samma konto.

## [x] Steg 19 – Publik startsida och tävlingssida

Se ADR-0172 beslut 4.

1. Tävlingen är dold tills den publiceras; steget syns i checklistan.
2. Startsidan: Pågår nu, Kommande, Senaste och sök. Inga adminlänkar för besökare.
3. Publik tävlingssida med kort adress och utskrivbar QR-kod: startlista,
   resultat, sträcktidsanalys.
- [x] Ägaren 2026-11-24: bildspel ur programmet (nio bilder, `pnpm bildspel`) i stället för målningen för den som inte är inloggad.

**Acceptans:** Playwright: opublicerad tävling syns inte för besökare;
publicerad syns under rätt rubrik; QR-sidan skrivs ut rent; 390 px.

## [x] Steg 20 – Radiokontroller via ROC

Se ADR-0172 beslut 5.

1. Koppla tävlingen till ROC eller OResults (enhetens id) och välj
   radiokontroller.
2. Servern hämtar stämplingar med `lastId`, sparar dem oföränderligt och
   idempotent, och visar fel och senaste hämtning i klartext.
3. Mellantider live i resultatlistan och sträcktidsanalysen; speakern visar
   "passerat radiokontroll" och ledare vid radiokontrollen.

**Acceptans:** adaptertester mot inspelade ROC-svar (dubbletter, okända
brickor, trasiga rader); integrationstest för hämtning med `lastId`;
Playwright mot falsk ROC: radiostämpling syns som mellantid och hos speakern
innan löparen läst av.

## [x] Steg 21 – Kopiera tävling och kvitto vid avläsning

1. "Ny tävling som …": kopierar banor, klasser, inställningar och funktionärer
   men inga deltagare eller resultat. Gör återkommande träningar snabba.
2. Efter avläsning: sträcktidskvitto att skriva ut (smal layout för
   kvittoskrivare) och QR-kod till löparens resultat.

**Acceptans:** Playwright: kopiera förra veckans träning och läs av en löpare
i kopian; kvittot visar sträcktider och skrivs ut rent.

---

## [x] Steg 22 – Rätta buggarna från granskningen 2026-10-18

Granskningen (ägaren 2026-10-18) hittade fel som ska bort före hårdvarutestet.

1. Resultatmotorn: matcha banan mot stämplingarna som ordnad delföljd, så att
   extra- och dubbelstämplingar (även vid kontroller som återkommer i
   fjärilsslingor) ger godkänd, inte "fel ordning". Höj motorversionen.
2. Tid: stationens klocka som referens vid tidsupplösning (GET_TIME), större
   tolerans och varning vid klockskillnad i stället för tyst förskjutning.
3. Övningsstationen simulerar relativt löparens starttid, så att en riktig
   avläsning på en kommande tävling blir godkänd; bricka som sitter i före
   handskakningen läses; avsluta pågående falsk bricka vid ny insättning.
4. Dubbla klass- och bannamn avvisas. "Kvar i skogen" räknar inte anmälda
   före tävlingsdagen. "Ej start" visas inte som målgång hos speakern.
   "Karta och rutter kunde inte hämtas" på Resultat-steget. IOF-import
   validerar bricknummer.

**Acceptans:** domäntester för fallen ovan; Playwright: övningsstation på
kommande tävling ger godkänd; dubbelt klassnamn ger fel.

## [x] Steg 23 – Storstädning av koden

Se ADR-0173.

1. Ta bort död kod: `packages/infrastructure`, PM-kedjan, moduler och kontrakt
   som inget anropar, cookie-filer per funktion, `apps/participant`,
   `apps/worker`, Android-transporten, oanvända tabeller, döda i18n-nycklar,
   gamla importsidan `/imports`.
2. Ett statusflöde: `setEntryStatus` som lägger till en resultatrevision
   ersätter de tolv besluts- och återtagandetjänsterna med tabeller, kontrakt
   och rutter. Återta = ny revision. Historik = revisionerna.
3. Ta bort tävlingsversionsgrinden (`expectedSnapshotVersion`) ur
   adminåtgärder; underlagshash per löpare gäller (ADR-0169).
4. En sessionsnivå: kontosession + rollkontroll per tävling. `pairing_admin_*`
   och delegationer bort. Ingen "Öppna med mitt konto".
5. En `appendResultRevision` och en `evaluateAndStore` som alla skrivställen
   använder. En säkerhetspolicy. Ett suffix (`AsAdmin`).
6. Slå ihop migrationerna till en baslinje. Dela `task-001.test.ts` efter
   beteende och ta bort tester för borttagen kod. Uppdatera referensdokumenten
   eller arkivera dem.

**Acceptans:** alla flöden i Playwright passerar oförändrade; `pnpm test`,
`test:integration` och `build` gröna; radantal och tabellantal i `STATUS.md`.

## [x] Steg 24 – Enklare arbetsyta

1. Primära knappar i tomlägen ("Ny bana", "Ny klass", "Ny deltagare");
   banfil och hopfällda formulär sekundära.
2. Ny deltagare i ett steg; starttid frivillig när klassen lottas.
3. Ett ordval för startsätt överallt. Sidopanel och rubriker säger samma sak.
   Publicera på ett ställe. Start i ordningen lottning → lista → publicera.
4. Ingen låsning av hela arbetsytan vid sparning. Direkt in i arbetsytan
   efter "Skapa tävling".
5. Svenska fältfel i stället för webbläsarens. Jargongen bort (lista i
   granskningen). Filterraden på Anmälda minskad.

**Acceptans:** Playwright: tre deltagare på under tio klick; skärmbilder
granskade på 1280 och 390 px.

## [x] Steg 25 – Saknade tävlingsfunktioner

1. Startstämpling som reserv vid lottad start, med varning vid sen start.
2. Direktanmälan av okänd bricka på avläsningssidan, även offline.
3. Maxtid per klass (OverTime) och "markera alla kvar som ej start".
4. Banlängd och stigning lagras; IOF-resultat med person-/klubb-id, bricka
   och bana. Livelistan märkt preliminär. Disk med orsak. Hyrbricksvarning
   vid avläsning.

**Acceptans:** domän- och integrationstester per punkt; Playwright för 1–2.

## [x] Steg 26 – Avancerad lottning

Ägarens önskemål 2026-10-19. Enkla läget i Lottning blir kvar som i dag; resten
ligger under knappen "Avancerat".

1. Lotta alla klasser eller bara de ikryssade. Redan lottade klasser rörs inte;
   nya tider läggs bland de befintliga utan krock (efteranmälda klasser kan
   lottas senare).
2. Gemensamma kontroller i början: välj hur många av banans första kontroller
   (1–3) som avgör startgrupp. Samma startgrupp startar aldrig samma minut.
3. Max antal startande per minut, totalt och per startfålla. Varning om det
   inte går inom startfönstret.
4. Senare start per klass: eget första klockslag eller förskjutning från
   tävlingens första start (t.ex. för speakerns bevakning). Startordning
   mellan klasser kan styras.
5. Seedning: seedade löpare (manuellt eller från ranking i importerad fil)
   lottas sist i klassen eller med jämna mellanrum; övriga lottas fritt före.
6. Förhandsvisningen visar regelbrott och var de nya tiderna hamnar innan
   något sparas.

**Acceptans:** domäntester per regel (krock i startgrupp, tak per minut,
senare klass, seedning, delvis lottning bevarar befintliga tider);
Playwright: lotta en klass, efteranmäl en klass och lotta bara den, en klass
med senare start och seedad löpare sist.

## [x] Steg 27 – Rättelser efter första piloten (2026-10-19)

Ägaren provade riktig station (BSM, SI9) och riktiga Eventor ikväll.

1. Deltagarkortet och avläsningen visar alla brickans stämplingar, även från
   annan dag eller annan bana, med förklaring ("från ons 14 okt", "ingen
   startstämpling").
2. "Ny klass" listar alla banor, även de som saknar klass.
3. "Ta bort deltagare" utan avläsning; "Stryk" (dold i listor, historik kvar)
   med avläsning. "Ta bort bana" och "Ta bort klass" när inget hänger på dem
   (klass utan anmälda; bana utan klass); annars ett besked om vad som måste
   flyttas först.
4. Mina tävlingar: idag och kommande först (närmast först), sedan gångna.
5. Fastställande blir en knapp "Resultaten är klara" (fryser listan, märker
   "Officiella resultat", ger IOF-fil för Eventor, kan ångras); klassvis
   fastställande under Avancerat; dold för träning och liten tävling.
6. "Exportera tävlingen" till en fil med allt (banor, klasser, anmälda,
   starttider, råa avläsningar, resultat, historik).
7. Småsaker: varning vid gamla Eventor-variabelnamn i `.env`; "inga
   tävlingar" i stället för "Eventor svarar inte"; jargong ("publicerat
   resultat") bort; drivrutin för Mac i instruktionen för stationen; radiohämtningen
   väntar längre vid databasfel.

**Acceptans:** Playwright för 1–5; integrationstest för export.

## [x] Steg 28 – Vanlig PostgreSQL i stället för PostGIS

PostGIS-tillägget skapas i baslinjen men används inte längre (kartor och rutter
ligger som bytea, ADR-0171). Byt till den officiella `postgres:17`-bilden i
`docker-compose.yml`, `docker-compose.prod.yml` och CI, ta bort
`CREATE EXTENSION postgis` och `platform: linux/amd64`. Då fungerar O-Tid på
ARM (Apple-datorer utan Rosetta, Oracle Cloud gratis, Hetzner CAX) och drar
mindre minne.

**Acceptans:** alla tester och CI-jobbet `production` gröna med `postgres:17`;
`docs/drift.md` nämner billiga och gratis serveralternativ.

## [x] Steg 29 – Löpardatabas från Eventor

1. Hämta klubbens (och vid behov hela landets) löpare med bricka och Sveriges
   klubbar från Eventor (`/api/export/cachedcompetitors`, `/api/organisations`,
   IOF 3.0 CompetitorList); uppdateras med en knapp; ligger med i
   avläsningspaketet för offline.
2. Okänd bricka: namn och klubb fylls i ur databasen. Namnfält föreslår löpare,
   klubbfält föreslår klubbar (med Eventor-id), i avläsningen och i "Ny
   deltagare".
3. Personuppgifter: bara admin och funktionärer, aldrig publikt; kan raderas;
   står i integritetstexten.
4. Okänd bricka: stämplingarna jämförs mot alla banor (samma bästa-passning som
   gafflingar); klassen vars bana passar förväljs ("Passar H21 (Lång), alla
   kontroller"). Anmälda i de klasserna utan bricka eller utan avläsning
   föreslås överst ("Koppla brickan till Anna Ek?"). Arrangören väljer alltid
   själv; fungerar offline.
5. [x] Ny bana från stämplingarna (ägaren 2026-12-06, som i MeOS: små tävlingar
   utan banor i förväg; grenen `bana-fran-bricka`, ut efter Stockholm by Night):
   admin ser knappen bredvid direktanmälan; brickans koder blir en ny bana
   («Bana N») i en ny klass («Öppen»/«Öppen 2»), löparen anmäls och får resultat
   mot banan, nästa bricka med samma stämplingar hittar banan, även utan nät.
   Felstämplingar rättas genom att redigera banan (avlästa räknas om).
   Funktionären nekas på servern. ADR-0170 tillägg 2026-12-06.

**Acceptans:** adaptertester mot inspelad struktur; Playwright: okänd bricka
fylls i från databasen offline. Punkt 5: domäntester (förslaget, bästa-passning),
integrationstest (skapa, idempotens, funktionär nekas, omräkning efter
banredigering) och kötester (ordning, idempotens, bricka före synk).

## [x] Steg 30 – Live för publiken

Ägarens önskemål 2026-10-19: följa tävlingen i mobilen utan inloggning.

1. "Live" på den publika tävlingssidan: senast i mål (namn, klass, tid,
   placering), ledare per klass med markering vid ny ledare, radiopassager när
   radiokontroller används. Uppdateras av sig själv (samma ström som
   resultatlistan).
2. Följ löpare eller klubb: stjärnmärkta hamnar överst; valet sparas bara i
   mobilen, inget konto.
3. Inga bricknummer eller interna uppgifter; fungerar på 390 px.

**Acceptans:** Playwright: avläsning syns i Live inom några sekunder hos en
anonym besökare; följd klubb hamnar överst efter omladdning.

## [x] Steg 31 – Tävlingsdagens nödlägen

Ägarens önskemål 2026-10-20 inför natt-KM: justera och stänga av kontroller för alla eller för en deltagare och
godkänna löpare ändå. Allt med förhandsvisning, ångra och auditpost; råa avläsningar ändras aldrig.

Del A – kontroller och tider för hela tävlingen (Avläsning → Rättningar för hela tävlingen):

- [x] A1. Justera tid för en station (start, mål eller kontrollkod, ± min och s, orsak), före bedömningen; "Ta bort"
  räknar om tillbaka; deltagarkortet visar att tiden är justerad.
- [x] A2. Kontroll ur funktion för hela tävlingen (alla banor, även gafflade); ersätter strykningen per klass.
- [x] A3. Flytta starttider för en klass (Start → Startlistan → Flytta starttider).
- [x] A4. Bortse från gamla stämplingar på oröjd bricka (> 12 h före avläsningen eller > 10 min före clear/check).
- [x] A5. Räkna om hela tävlingen (Resultat → Efterarbete).

Del B – enskilda löpare, brickor och avläsningens robusthet:

- [x] B1. "Ange tid manuellt" i deltagarkortet: måltid, starttid eller löptid, status (Godkänd/Felstämplad) och orsak,
  med avläsning (saknad målstämpling, mål före start, start saknas, fel klocka) och utan (tappad eller trasig bricka).
  Markeras "Manuell tid"; "Ta bort manuell tid" ger bedömningen från avläsningen. Brutit även utan avläsning.
- [x] B2. Manuella beslut (även rättad mål- och starttid) ligger kvar över ny avläsning av samma bricka och omräkning.
- [x] B3. "Godkänn saknade kontroller" (kryssrutor och orsak); "Godkänn manuellt" kräver orsak och visas bara när tiden finns.
- [x] B4. Samma bricka hos två löpare: en avläsning av ett nytt lopp med en bricka vars deltagare redan har resultat
  skriver inte över det utan blir okänd ("redan avläst för X – lånad bricka?") i kontrollvyn och på avläsningssidan, med
  koppla/direktanmäl/"Det är samma löpare – använd den nya avläsningen". Kopplingen flyttar brickan; omräkning utgår
  från deltagarens egen avläsning.
- [x] B5. Robusthet: "Räkna om från avläsningen" även utan resultat; bricktid som inte går att tolka prövas med datorns
  klocka och försvinner aldrig (listas tills den tagits bort); en avläsning som ger serverfel hålls åt sidan och resten av
  kön skickas ("Försök igen"); Övningsstation varnar på tävlingsdagen.

## [x] Steg 32 – Avläsning på läsplatta (Android)

- [x] CP210x-drivrutin över WebUSB och "Anslut via USB (läsplatta)" på avläsningssidan. Provas på riktig platta.

## [x] Steg 33 – Tävlingsinfo och bricka i startlistan

Ägarens önskemål 2026-10-20: bricknummer i startlistan även för de som inte är inloggade, kort info om tävlingen och när
första start är (infopunkt, inte tävlingsklocka), synligt för alla.

- [x] Inställningar: "Visa bricknummer i den publika startlistan" (på som standard), "Kort info om tävlingen" och "Första start".
- [x] Publicerad startlista med kolumnen Bricka när inställningen är på; avstängd döljer den direkt. Inga brickor i Live, resultat eller speaker.
- [x] Infon överst på tävlingssidan och i arbetsytans Start-steg.
- [x] "Uppdatera startlistan löpande" (Start → Publicera startlistan, av som standard): ändringar syns publikt utan ny publicering.

## [x] Steg 34 – SIAC från station som skickar alla åtta block

- [x] Blocken placeras efter blocknumret; "alla block" läses till block 7; ofullständig bild vägras. Rättat efter natt-KM 2026-10-20.

## [x] Steg 35 – Fler statusval, avläsaren ansluter själv och ljud

Ägarens önskemål efter en skarp klubbtävling 2026-10-20: fler val än brutit och ej start (några sprang utan tid eller
bricka, disk ska finnas), avläsaren ska komma ihåg stationen när man byter sida, och ett kort glatt ljud vid godkänt och
ett kort moll-ljud vid fel.

- [x] Statusval: Ej start, Brutit, Diskvalificera (valfri orsak), Utom tävlan och Deltog utan tid överallt där brutit
  finns, med och utan avläsning; "Öppna" i kontrollvyns Kvar i skogen. Deltog utan tid visas sist i klassen och
  exporteras som IOF NotCompeting utan tid; ett beslut räknas som i mål i kvar i skogen.
- [x] Avläsaren ansluter själv till en redan godkänd station (WebUSB och Web Serial) när sidan öppnas och när
  stationen sätts i; "Sluta ansluta automatiskt"; länkarna öppnas i en ny flik.
- [x] Ljud vid avläsning (dur vid godkänt, moll vid fel), på som standard och sparat per webbläsare.

## [x] Steg 36 – Läs om avläsningar från rådata

Efter natt-KM 2026-10-20 (steg 34): avläsningar som sparats med fel stämplingar ska kunna rättas från de sparade råramarna.

- [x] Avläsning → "Läs om avläsningar från rådata" (admin): förhandsvisning av avläsningar som blir annorlunda (bricka, deltagare, före → efter)
  och de som inte går att läsa om; "Spara och räkna om" för valda. Ny avläsning och revision (READOUT_REREAD), originalet ändras aldrig.
- [x] Manuella beslut ligger kvar och visas i förhandsbeskedet; deltagarkortet erbjuder "Läs om" när avläsningen blir annorlunda.
- [x] Brådskande: nio till tolv råramar tas emot; lokalt avvisade avläsningar (LOCAL_INVALID) prövas igen och skickas.

## [x] Steg 37 – Om O-Tid, kontakt och hjälp

Ägarens önskemål 2026-10-21: en adress för frågor (otid@berring.se), info om programmet i öppet och inloggat läge (hur det är
gjort, tekniska funktioner, öppet att använda i beta) och en hjälpknapp i programmet där man kan läsa och söka hur funktionerna fungerar.

- [x] Publik sida "Om O-Tid" (`/om`): vad O-Tid är, beta och gratis, hur det är gjort, tekniska funktioner, kontakt och "skapa konto".
- [x] Diskret sidfot "O-Tid · beta · Frågor: otid@berring.se · Om O-Tid" på publika sidor och i arbetsytan, dold vid utskrift;
  adressen på ett ställe (`apps/web/src/lib/contact.ts`, även förval för `OTID_CONTACT_EMAIL`).
- [x] "Hjälp" i arbetsytans toppbalk, på Mina tävlingar och på avläsningssidan: panel med stegets artiklar först, lokal sökning
  (versaler och å/ä/ö spelar ingen roll), Esc stänger. Artiklarna i `i18n/help-sv.ts`; ett test slår upp varje citerad knapp i UI-texterna.

## [x] Steg 38 – Avsluta tävlingen: avgjorda resultat, bekräfta felstämplad, sträcktider vid brutit

Ägarens rapport efter en skarp tävling: "Resultaten är klara" stoppades med "H12: Minst ett resultat eller en bana kan inte
kontrolleras" fast alla hade resultat, tre bekräftade felstämplingar låg kvar som varningar, och brutit tömde mellantiderna.

- [x] Varje avgjort resultat kan fastställas: avläsning, omläsning, manuell tid, rättad tid och godkända kontroller samt MP,
  DNF, DSQ, DNS, utom tävlan, deltog utan tid och maxtid. Bara oklart stoppar (inaktuellt underlag, okända brickor, kvar i
  skogen); beskedet säger vem det gäller och vad man gör, med "Öppna" till deltagarkortet.
- [x] "Bekräfta felstämplad" (valfri orsak) i deltagarkortet, ångras med "Ta bort bekräftelsen". Bekräftade räknas inte
  som att titta på; obekräftade stoppar inte "Resultaten är klara" utan visas som information.
- [x] Brutit, disk, utom tävlan och deltog utan tid med avläsning behåller sträcktiderna fram till sista stämplade kontrollen
  (resultatlista, sträcktidsanalys, deltagarkort, publikt och IOF), utan tid och placering.

## [x] Steg 39 – Lokalt stoppade avläsningar avkodas på nytt

- [x] Avläsningar som stoppades i webbläsaren för att de avkodats fel avkodas från råramarna när sidan laddas och skickas.

## [x] Steg 40 – Fest-läge med bardisk

Ägarens önskemål 2026-10-24 (Centrum OK:s 20-årsfest): gästerna betalar drinkar med sina SI-brickor utan radio, två
avläsningsstationer och en Android-platta.

- [x] Tävlingstypen Fest: varor som kontrollenheter (kod, namn, pris), festens start, köpen räknade ur brickornas stämplingar
  (dubbelstämpling inom 5 s ett köp), in- och utcheckning (startenhet, målenhet eller bardisken), ångra med orsak, CSV-export.
- [x] Bardisken i ett fönster i automatiskt läge med lokal kö, namnruta vid okänd bricka och personalens lägen.
- [x] Publik fest-sida med statistik, namn bara via JavaScript och skydd mot indexering; utseende och logga per fest.

## [x] Steg 41 – Självregistrering på tävlingsdagen

Ägarens önskemål 2026-10-24: "Kan man göra så att alla kan registrera ny deltagare i ej inloggat läge (men bara under
tävlingsdagen). Genom att skriva in pinn-nummer och koppla namn?" och "välja smeknamn som står i resultatlistan, typ Oskar K
men att fullt namn spara för fakturering".

- [x] "Tillåt självregistrering på tävlingsdagen" (av som standard, auditpost): i fest-arbetsytan och under Inställningar (inte stafett).
- [x] "Registrera din pinne" på `/fest/{kod}` och `/t/{kod}` utan inloggning, bara när valet är på, tävlingen är publicerad och det är
  tävlingsdagen i tävlingens tidszon (fest: till kl 06 dagen efter); servern kontrollerar samma sak.
- [x] Upptagen bricka avvisas; fest: gästen namnges (bardisken känner igen brickan), andra typer: ny deltagare i vald klass, okänd
  avläsning bedöms. Spärr per IP (hashad) och tävling, fälla mot robotar, normaliserade namn, "Självregistrerad" i listorna.
- [x] Fest: visningsnamn (smeknamn, förval "Oskar K") är det enda som visas publikt och i kiosken; fullt namn i arbetsytan och CSV.

## [x] Steg 42 – Fest: Eventor-nyckel och kvällens sträcktider

Ägarens önskemål 2026-10-24: "sträcktiderna ska visa deltagarnas köp och typ av köp under kvällen. med smeknamnen".

- [x] Fest-typen kan spara Eventor-nyckeln och hämta löpardatabasen.
- [x] "Kvällens sträcktider" på den publika fest-sidan: en rad per gäst med köp, in, varje köp med vara och sträcktid, mål och
  totalt; bara visningsnamnet, "Gäst N" när namn inte visas; aldrig bricka, fullt namn eller belopp.
- [x] Raden under rubriken: "Registrera din pinne" utfällbar, länk till sträcktiderna och hur man betalar.
- [x] QR-skylt `/fest/{kod}/qr` (A4) i festens utseende, nåbar från arbetsytan, samma skydd som fest-sidan.

## [x] Steg 44 – Rättelser efter genomlysningen: stopp och fest

Genomlysningen 2026-10-25 (motor, drift, säkerhet) efter två tävlingar och en klubbfest.

- [x] Speakern svarar även när en struken löpare har resultat bland de senaste (strukna filtreras före urvalet).
- [x] Migratorn bokför per migration (tagg, för äldre rader `when` eller hash): varje journalrad som saknas körs, i journalordning,
  även med lägre `when`. Journalen har unika taggar och `when`, och `idx` 0..n.
- [x] Manuella beslut (manuell och rättad tid, godkänd, godkända kontroller, bekräftad felstämpling, brutit, disk, utom tävlan, utan
  tid) följer med när resultatet räknas om efter banredigering, flyttad starttid eller ny lottning; förhandsvisningen av banändringen
  säger hur många som berörs.
- [x] Övningsstationens avläsningar märks (`card_readout.simulated`, migration 0019) och räknas inte som festens köp; bardisken
  varnar.
- [x] Personalens lägen gäller en utläsning; "Ta bort incheckning" och "Ta bort utcheckning" per gäst (även via start och mål);
  samma målstämpling checkar inte ut igen.
- [x] Dubbelstämpling jämförs med senast räknade köpet.
- [x] En festpinne som redan har köp namnges i bardisken, inte via det publika formuläret.
- [x] Namnrutan stänger efter 20 s när andra utläsningar väntar.

## [x] Steg 45 – Rättelser efter genomlysningen: avläsning, regler och drift

Genomlysningen 2026-10-25 (motor, avläsning och drift). Ägarens beslut: stämpling efter mål eller före start har ingen betydelse.

- [x] Avläsningskön: 400, 404 och 409 håller bara den avläsningen åt sidan ("N avläsningar kunde inte skickas", "Försök igen"); 429 väntar.
- [x] Avläsningar vars tider inte gick att tolka skickas till servern (råmeddelande `sportident-uninterpreted`, ingen avläsning),
  "Ladda ner listan" på avläsningssidan, Avläsning → "Otolkade avläsningar" läser om med datorns klocka eller angiven tid.
- [x] Stationens klocka mer än 6 h fel: datorns klocka gäller (clockSource device) med tydligt besked.
- [x] Rättad starttid och manuell tid utgår från tiderna efter tidsjusteringen.
- [x] Omräkning tar aldrig någon annans avläsning (bara egen, eller brickans senaste som ingen annan har); annars NO_READOUT.
- [x] Beslut som döljer en senare avläsning: varning med "Ta bort beslutet" i deltagarkortet, i kopplingskvittot och
  "Beslut att se över" under Resultat → Efterarbete.
- [x] Tidsjustering för "Alla enheter (start, mål och kontroller)" (migration 0020).
- [x] Backup varje timme kl. 08–23, 48 timdumpar och dagsbackup, "dump nu", scp, återställning, misslyckad migrering, swap, loggstorlek.
- [x] Disk och utom tävlan ovanpå manuell tid, utom tävlan på rogaining; index på card_readout(race_id, read_at).
- [x] Motor 0.6.0: stämplingar mellan start och mål väljs vid lika matchning (oröjd bricka); varning när ett godkänt saknar sträcktider.

## [x] Steg 46 – Rättelser efter genomlysningen: säkerhet och integritet

Genomlysningen 2026-10-25 (säkerhet #1, #3–#10).

- [x] Säkerhetshuvuden: nosniff, Referrer-Policy och X-Frame-Options DENY på alla svar; strikt CSP med nonce
  (`script-src 'nonce-…' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`) på Next-sidorna;
  avläsningen och bardisken får Web Serial och WebUSB på rätt adress. Playwright kontrollerar de riktiga svarshuvudena.
- [x] Fest: "Visa namn på den publika sidan" av för nya fester; formuläret och fest-sidan säger när köpen visas med visningsnamnet.
- [x] /integritet och /om stämmer med appen: fest, självregistrering och IP-hash, bricknummer i startlistan, live och
  sträcktider, fest-sidan stängd för sökmotorer, lagringstider och radering.
- [x] Självregistrerade märks "självreg." i den publika startlistan; 100 per tävling och dygn; "Stryk alla självregistrerade
  som inte läst ut" med förhandsvisning under Anmälda.
- [x] Spärrarnas nycklar är HMAC med serverns hemlighet (`OTID_THROTTLE_SECRET`, reserv `DATABASE_URL`) och gamla rader
  rensas; inloggningen spärras också per IP (30 fel på 15 minuter), och spärrarna är tidsbegränsade.
- [x] Bardiskens namn och klubb normaliseras; hjälpen säger att funktionären ser fullt namn och kan ladda ner CSV.

## [x] Steg 47 – Stafett: bana per sträcka, ändra klass och lag, rättvis gaffling, omstart, synlighet

ADR-0174 beslut 1–5. Migration 0021.

- [x] Bana per sträcka (bedömning, omräkning, avläsning, startlista, resultat, IOF-export och -import med `AllowedOnLeg`,
  `TeamCourseAssignment` mot sträckans bana, banredigering).
- [x] Ändra stafettklass (namn, sträckor sist, startsätt, tider, bana och variant per sträcka) med besked och omräkning;
  lag: ändra, ta bort, stryk, hela laget ej start; byt variant per sträcka.
- [x] Omstart: flyttad tid, flera omstarter, flygande omstart (ledarens växling + gräns), placering efter SOFT TR 5.8.2
  (alternativ: efter tid), funktionärsvy per omstart.
- [x] Rättvis gaffling (utjämnad eller fulgaffling), kontroll per lag.
- [x] Variant och omstart i resultatlistan, lagkortet och speakern; radio, Live och vägval för sträcklöpare. 30 sträckor.

## [x] Steg 48 – Stafett: flera löpare per sträcka och teamsprint

ADR-0174 beslut 6–8. Migration 0022.

- [x] Parallella sträckor: 2–4 löpare per sträcka, växlar när första eller sista är i mål, godkänt när alla eller minst
  en är godkända; IOF EntryList `TeamEntryPerson` med `Leg` och `LegOrder`, `LegOrder` i resultatlistan.
- [x] Teamsprint: växlingskontroll, brickan delas per sträcka, felstämplad del, tydligt besked vid saknad växling; mallen
  "Teamsprint (2 löpare × 4 sträckor)".
- [x] Lagformuläret och lagkortet visar flera löpare och teamsprintens sträckor; resultatlistan löparna i ordning och vem
  som växlade. Klassynken upprepas tills starterna är stabila.
- [ ] Eventors lagformat (`TeamSequence`); längd per variant (steg 49).
## [x] Steg 49 – Gafflingar: se, bygga och redigera visuellt

ADR-0175. Gafflingsstruktur (enkel gaffling, fjäril, i följd) med varianter i OCAD/Purple Pen-stil, härledning ur banfilens
varianter och rättvisekontroll per gafflingssätt (Utjämnad/Fulgaffling). Bilden i banlistan, redigering i bilden (även ny
gafflad bana), "Visa gafflingar" i resultatlistan och på deltagarsidan, sträcktidsanalys per sträcka, kontrollernas lägen
ur IOF XML, längd per variant och banan på vägvalskartan.

## [x] Steg 51 – Lasttest: hur stor tävling klarar en liten server

`docs/lasttest.md`, skript i `scripts/lasttest/` (`pnpm lasttest:seed`, `pnpm lasttest:load`). Produktionsbygget och
PostgreSQL 17 med 2 kärnor och 4 GB (CX23): 3 000 löpare/40 klasser (gafflade, lottade), stafett 300 × 3 och 300 × 25,
målrusning från tre avläsningsdatorer (toppar 3/s), 100–500 besökare med resultatströmmen, speakern och funktionärsåtgärder.
Före: 100 besökare mättade servern. Rättat: de publika listorna räknas en gång per tävlingsversion (gzip, ETag), stora
listor skickas inte med sidan, resultatströmmen samlar och sprider väckningarna, stafettsynk per lag, starttidsflytt per
klass, omförsök vid läskonflikter och två webbinstanser i drift. Efter: 3 000 löpare och 300 besökare med p95 under 1 s
för publiken och uppdatering inom 5 s; serverns kvitto p95 1,3–1,7 s; 25-manna klarar ungefär en utläsning per sekund.
## [x] Steg 50 – Teamsprint: utläsning efter varje sträcka

ADR-0174 beslut 9. Migration 0024.

- [x] Förval "Utläsning efter varje sträcka" (som MeOS): utläsningen går till löparens första sträcka utan resultat och
  bedöms mot stämplingarna efter föregående utläsnings mål; ingen växlingskontroll behövs. Mallen ger förvalet.
- [x] Dubblett är omläsning; tidigare måltid eller alla sträckor utlästa ger besked och en okänd utläsning.
- [x] Glömd utläsning: delas vid växlingskontrollen om den finns, annars efter banorna med beskedet "Utläsning efter
  sträcka X saknas – läs ut efter varje sträcka"; ingen felstämpling av den.
- [x] "Utläsning efter sista sträckan (växlingskontroll)" finns kvar som val per klass.
- [x] Beskedet säger vilken sträcka utläsningen gällde; lagkortet visar varje sträckas utläsning.
- [x] Teamsprint vid okända utläsningar och omläsning från rådata; löpare, växlingskontroll och utläsningssätt kan ändras
  när lag finns.

## [x] Steg 52 – Kontrollkartan och banhemlighet

ADR-0176. Migration 0026.

- [x] Banhemlighet: publikt ingen gafflingsbild, ingen bana med kontrollägen på vägvalskartan och inga kontrollägen i
  API:erna förrän ingen deltagare är kvar, resultaten är fastställda eller arrangören valt "Visa banorna publikt nu"
  (auditpost, går att ångra). Arbetsytan visar läget under Publicera. Arrangören och funktionärerna ser allt.
- [x] Kontrollkartan i arbetsytan (Banor → Kontrollkarta, egen dialog): kontroller, start och mål i rätt läge och skala med
  skalstock, georefererad kartbild under; kartlägen (MapPosition, mm, med kartans skala) när lägena saknas.
- [x] Växla bana och variant; vald bana med linjer och nummer, övriga nedtonade; gafflingsbilden för en gafflad bana.
- [x] Belastning per kontroll (banor, varianter, planerade löpare, stämplingar) med färg, storlek och tabell; kontroll ur
  funktion markerad.
- [x] Deltagarkortet "Visa på kartan": stämplade, saknade ("Kontroll 35 saknas, mellan 34 och 36") och fel ordning;
  stafettsträckan och teamsprintlöparens alla sträckor.
- [x] Publikt på deltagarsidan bakom "Visa på kartan" när banorna är publika; bara löparens bana, ingen belastning.
- [x] Utan koordinater: gafflingsbilden, kontrollerna i ordning och tabellen, inget fel.

## [x] Steg 53 – Snabbare utläsning av nyare brickor

Ägaren: "Det tar ganska lång tid att läsa in nyare pinnar jämfört med äldre." Underlag (MeOS, sportident.js, sireader) i
`docs/research/sportident-protocol-source-gate.md`, beskrivning och siffror i `docs/sportident.md`.

- [x] SI10/SI11: block 0, sedan bara stämplingsblocken 4, 5 … (32 per block). SIAC: block 0, 1 och stämplingsblocken.
  SI6: block 0, sedan 6/7 efter antal. SI5 och SI8/SI9/pCard som förut. 20 stämplingar: 2 svar (SIAC 3) i stället för 5/8.
- [x] Reserv: NAK, fel block, tidsgräns, fel bricka i block 0 eller block som inte går ihop med block 0 ger "alla block" för
  samma bricka direkt, med post i felsökningsloggen. Bricka uttagen mitt i: misslyckad avläsning som förut.
- [x] Inställning "Snabb utläsning av SI10/11/SIAC" (på som förval) under felsökningsloggen på avläsningssidan.
- [x] Felsökningsloggen: stationens inställningar (blockinställning `0x33`), utläsningssätt, antal svar och ms per bricka.
- [x] Tester: plan för 0–128+ stämplingar, reservvägen, bit för bit samma block och bild som "alla block", natt-KM:s SIAC.
- [ ] Ägaren provar SIAC, SI10, SI8 och SI5 på riktig station (steg 7).

## [x] Steg 54 – Tävlingen först: avläsning och arbetsyta före publiken

ADR-0177, `docs/lasttest.md`, `docs/drift.md`. Ingen ny migration. Ingen uppskalning (CX23 kvar).

- [x] Två slags instanser: `web` (arbetsytan, avläsningen, funktionärerna, inloggningen, admin-API:t) och `web-public` +
  `web-public2` (publika sidor och API:er, Live, resultatströmmen). Caddy delar per sökväg; inloggade går alltid till
  `web`. En instans klarar ändå allt (`OTID_INSTANCE_ROLE` saknas, lokalt och med `pnpm dev`).
- [x] `cpu_shares` (1024 databasen och `web`, 256 per publik instans) och minnestak per tjänst som ryms i 4 GB.
- [x] Separata pooler: tävlingens utan tidsgränser, publikens med `statement_timeout` 5 s, `lock_timeout` 2 s och
  `idle_in_transaction_session_timeout` 10 s; publiken kan inte ta tävlingens anslutningar.
- [x] Lastavlastning: senast färdiga listan längre vid tryck, glesare uppdatering och väckning, tak för strömmar, kö och
  sist 503 med Retry-After; sidorna försöker igen tyst.
- [x] Avläsningen läser bara löparens eller lagets del; stafettklasser utan flygande omstart låses per lag.
- [x] Lasttest före/efter: 1 000 besökare och målrusning gav kvitto p95 6,8 → 0,68 s och arbetsytan p95 4,0 → 0,69 s;
  25-manna 300 lag kvitto p50 26,6 → 2,0 s (p95 91 → 11 s).
- [x] "Hur stora tävlingar klarar O-Tid?" på `/om` med de uppmätta siffrorna.
## [x] Steg 55 – Bana utan klass

Ägaren: "varför måste man välja klass när man skapar banor?"

- [x] "Ny bana": klassnamnet är valfritt ("Klassnamn (valfritt)"). Utan klassnamn sparas bara banan med kontrollföljden
  ("Spara bana", "Banan är sparad."); med klassnamn som förut ("Spara bana och klass"). Startsätt och rogainingens
  tidsgräns och straff visas bara när ett klassnamn finns. Journal (`class_id` NULL, migration 0027), auditpost för banan,
  idempotens och dubblettnamn som förut.
- [x] Fälten på samma rad börjar på samma höjd, även med ett fel under ett av dem (även "Ny klass").
- [x] Banan utan klass syns i Banor, kan ändras och gafflas, väljas under Klasser ("Ny klass", nu även en gafflad bana),
  som sträckans bana i stafett och i kontrollkartan.
## [x] Steg 56 – Stafettformuläret: fel vid fälten och mallar

ADR-0174 beslut 10. Ingen migration.

- [x] Fel vid fälten i "Ny stafettklass", "Ändra stafettklass" och "Nytt lag" (klassnamn, bana, masstart- och omstartstid,
  minuter för flygande omstart, växlingskontroll, lagnamn, löparnas namn och brickor), sammanfattade överst, fokus på det första.
- [x] Bana per sträcka ("Bana sträcka N", krävs) och snabbvalet "Samma bana på alla sträckor"; klassens bana är sträcka 1:s.
- [x] Mallar som en rad med val: vanlig stafett, teamsprint, ungdomsstafett och linjestafett, med besked och markering.
- [x] "Fler inställningar": lag i omstart (vid omstart), gaffling (vid gafflad bana), teamsprint och växlingskontroll.
- [x] Tider som 18:30, 18.30 och 1830. Playwright `stafett-steg56.spec.ts`.

## [x] Steg 58 – Tävlingar över midnatt

ADR-0178.

- [x] Tävlingsdygnet till kl 12 dagen efter: stämplingar efter 00:00 hör till tävlingen; "annan dag" bara utanför det.
- [x] Klockslag efter midnatt (omstarter, starter, sista start, rättad tid) blir natten efter när de ligger nära
  masstarten eller första start.
- [x] Radiokontrollerna fortsätter efter midnatt; övningsstationen flyttar inte "nu" ett dygn bakåt.
- [x] Avläsningsskalet räknar avläsningen i kön innan beskedet visas.
- [x] Övningsbrickan dras ur efter stationens senaste svar, så att en hackande webbläsare inte ger "lästes inte färdigt".
- [x] E2E-testerna oberoende av klockslaget (tävlingsdagen är startens datum, kvitto per avläsning); domän- och
  integrationstest över midnatt (individuell klass, stafett med omstart 00:30); listor och stafett-steg47 körda med
  simulerad klocka (21:59, 23:30, 00:10, 13:00, TZ=UTC).
- [ ] Orsaken till felen i CI är inte bevisad (gick inte att få fram lokalt); live, radio, sträckanalys, tävlingsdag-
  rättningar och tävlingsfunktioner flyttar fortfarande tävlingen till en annan tidszon nära midnatt.

## [x] Steg 57 – Placering vid avläsningen

ADR-0177 beslut 10. Ingen migration. Ägaren: "det borde stå placering av de som är i mål här och hur långt man är efter".

- [x] Godkänd löpare: "2:a av 12 i mål · +2:14 efter Ada Ek" / "Leder · 1:05 före tvåan" i avläsningsrutan, märkt
  preliminärt; lika tid ger delad placering, en gafflad klass rankas ihop, rogaining på poäng. Ej godkända: ingen placering.
- [x] Från serverns kvitto, ur den cachade listan för tävlingsversionen med de nyare avläsningarna inlagda (ingen ny
  uträkning per avläsning). Lasttestet: kvitto p95 0,51 → 0,59 s under målrusning med 1 000 besökare, 150 av 150 med placering.
- [x] Utan nät: "Placering visas när nätet är tillbaka"; placeringen kommer när kön har skickats. Aldrig en gammal siffra.
- [x] Stafett: lagets placering efter sträckan och sträcktiden mot bästa på sträckan; flera löpare per sträcka och teamsprint
  enligt ADR-0174.
- [x] Papperskvittot (80/58 mm) har samma rad ("Preliminärt: …"); utan placering hänvisar det till resultatlistan.
  Automatisk utskrift väntar högst 2 s på placeringen när nätet finns.
- [x] Tester: domän `readout-placement`, webb `placement-text`, `readout-placement`, cachens `latest`, integration
  `steg-57-placering` (placering, lika tid, felstämplad, stafett), Playwright `placering.spec.ts` (övningsstation, utan nät,
  papperskvitto).

## [x] Steg 59 – Kartfilen: OCAD och Mapper med banorna på

ADR-0179 (beslut 1–6). Migration 0028.

- [x] **Läsare** i ett nytt rent paket `packages/map-file` (ingen I/O):
  - Mapper `.omap`/`.xmap` (XML): färger, symboler med nummer, objekt, georeferens.
  - OCAD 12, 2018 och senare (binärt): färgtabell (även dekorfärgsdefinitioner, behålls för steg 4), symboler,
    objekt med kurvor, inställning 1039 (skala, referenspunkt, vridning, koordinatsystem).
  - Okända symbol- eller objekttyper hoppas över och räknas i en sammanfattning. Inga undantag ut till användaren.
  - Tester med godtyckliga fel: trunkerad fil, fel version, tomma lager. Läsaren får aldrig hänga på en trasig fil.
- [x] **Georeferens ur filen:** Gauss–Krüger (transversal Mercator på GRS 80) för SWEREF 99 TM, de tolv lokala
  SWEREF 99-zonerna (t.ex. 18 00 för Stockholm) och RT 90 2,5 gon V med Lantmäteriets direkta parametrar. Egen
  funktion på ett par hundra rader, testad mot Lantmäteriets kontrollpunkter. Okänt koordinatsystem eller ingen
  georeferens i filen ger de tre punkterna för hand som i dag.
- [x] **Ritning för skärm** (inte för tryck): ytor med färg och de vanligaste mönstren (raster, streck), linjer med
  bredd, streckning och dubbellinjer, punktsymboler och text, allt i filens färgordning. Görs på `OffscreenCanvas` i en
  Worker till en PNG, med upplösning efter skala: cirka 8 px/mm för 1:10 000 och 1:15 000, 12 px/mm för sprint, och
  högst 30 MB som i dag. Förenklingar listas för arrangören ("Mönstret för 412 ritas som tonad yta").
- [x] **Lagring:** ny tabell `race_map_source` med originalfilen (`bytea`, högst 60 MB), format och version, SHA-256,
  kartans yta i mm, skala och georeferens. Den genererade bilden går till `race_map` som förut. En ny kartfil ersätter
  bild och georeferens. Tas med i den nattliga `pg_dump`.
- [x] **Kontroller på kartfilen utan omräkning:** banfiler från OCAD och Purple Pen har `MapPosition` i samma
  mm-system som kartfilen. Kontrollkartan placerar då kontrollerna direkt via kartfilens mm, i stället för via WGS 84.
  Kontroll: ligger kartlägena utanför kartan, eller skiljer sig `Position` och `MapPosition` mer än 10 m, visas
  "Banfilen verkar inte vara gjord på den här kartan" och O-Tid faller tillbaka till dagens ordning.
- [x] **Arbetsytan:** Resultat → Karta och vägval får "Ladda upp kartfil (OCAD eller Mapper)" (Kontrollkartan utan karta hänvisar dit)
  bredvid "Ladda upp kartbild". Efter uppladdningen visas en rad med format, skala, koordinatsystem, antal objekt,
  eventuella förenklingar och "Georefererad ur filen".
- [x] **Publikt:** oförändrat. Bilden visas när den är georefererad, och banorna först när banhemligheten tillåter det.
  Originalfilen lämnas aldrig ut publikt, bara till admin.
- [x] **Tester:** paketet (läsare, georeferens, ritkommandon), domän `control-map` med kartfilens ram, integration
  `steg-59-kartfil` (uppladdning, ersättning, behörighet, `pg_dump`), Playwright `kartfil.spec.ts` (ladda upp .omap och
  .ocd, kontrollkartan med banan på).

**Behövs från ägaren:** en OCAD-fil och en Mapper-fil (gärna en skog och en sprint) plus banfilen i IOF XML exporterad
ur Purple Pen och ur OCAD för samma karta. Testerna i repot använder små utklipp eller syntetiska filer, inte hela
klubbkartor.

## [x] Steg 61 – Gafflingar till start och karta (före steg 60)

Ägaren 2026-10-31: Stockholm by Night 9 december har många fulgafflingar och därmed många gafflingsnycklar. Det som går
fel är överlämningen mellan O-Tids fördelning, de tryckta kartbuntarna och utdelningen vid starten. Kartorna trycks
fortfarande i Purple Pen/macpurplepen (tryck i O-Tid är ett senare steg).

- [x] **Tryckantal per variant:** per bana och variant antal löpare med den varianten, plus reserv (procent eller antal,
  inställbart), att skriva ut kartor efter. Även vakanter och lediga starttider räknas, så att efteranmälda får en karta.
- [x] **Variantkod i startlistan** (skärm, utskrift, CSV och IOF StartList) för gafflade klasser. Kontrollera att
  IOF-exporten skriver varianten och rätta STATUS.md:s idérad om den.
- [x] **Kartbuntslista för starten:** per starttid (individuell start) eller per klass och variant (masstart), i den ordning
  kartorna ska ligga, med startnummer, namn, klass och variantkod; utskrift A4 och CSV. Ändras fördelningen eller kommer
  en efteranmälan efter utskriften syns det överst ("3 ändringar sedan listan skrevs ut 18:02") med vad som ändrats.
- [x] **Baksidor och framsidor per löpare** (ägaren: "skriva ut framsidor/baksidor så att kartorna går till rätt person"):
  utskrift med en sida per löpare – startnummer, namn, klubb, klass, starttid och variantkod i stort – i samma ordning
  som kartbunten för varianten (sorterad på starttid inom varianten), plus reservsidor ("Reserv · variant BD") så att
  antalet sidor per variant är exakt tryckantalet. Den redan tryckta kartbunten körs igenom skrivaren igen för baksidan,
  eller sidan används som framsida/omslag. Pappersformat (A4/A3, stående/liggande), var på sidan texten hamnar och
  spegling för baksida går att ställa in, med en provsida. Varje variant börjar med en avdelare ("Variant BD · 23 kartor ·
  lägg kartbunt BD här"). Webbläsarens utskrift räcker (bara svart text).
- [x] **Fel karta vid avläsningen:** en löpare som är felstämplad mot sin tilldelade variant men vars stämplingar passar en
  annan variant av samma bana utan fel får beskedet "Felstämplad mot AC, men stämplingarna passar BD. Fick löparen fel
  karta?" i avläsningen, deltagarkortet och arbetsytans lista. "Godkänn på BD" byter variant med den befintliga vägen
  (`changeEntryVariantAsAdmin`, ny revision, auditpost med orsaken "fel karta vid starten"). Inget byts automatiskt.
- [x] **Kontroll före tävlingen:** varje variant i banfilen har löpare (eller är medvetet oanvänd), fördelningen är jämn per
  gafflingspunkt inom klassen, ingen löpare saknar variant, och antal varianter ryms (högst 100 per bana, 26 bokstäver).
  Visas som en rad per bana under Banor, i klartext.
- [x] **Tester:** domän (tryckantal, fel karta-matchning, kontrollen), integration `steg-61-gafflingar-start`, Playwright
  (kartbuntslista, fel karta → godkänn på annan variant).

## [x] Steg 60 – Vägvalsanalys

ADR-0179 (beslut 7–13). Migration 0030. Kontraktet: `packages/route-choice/src/types.ts`.

- [x] **Löpbarhet per symbol** i ett nytt rent paket `packages/route-choice`. Standardtabellen utgår från ISOM 2017-2:s
  riktvärden och ISSprOM 2019-2. Värdena nedan är startvärden att kalibrera:

  | Klass | Exempel (ISOM) | Fart mot normal skog |
  |---|---|---|
  | Snabb | 501–506 vägar och stigar, 401 öppen mark | 1,2–1,4 |
  | Normal | 405 skog | 1,0 |
  | Långsam | 406, 403 | 0,6–0,8 |
  | Mycket långsam | 408 | 0,2–0,6 |
  | Nästan stopp | 410 | 0–0,2 |
  | Ej passerbar | 201 stup, 301 sjö, 515, 521.1, 520 förbjudet område, sprintens byggnader | spärr |

  Symboler som saknas i tabellen listas ("räknas som vanlig skog") och kan ges en klass per tävling. Banpåtryckets
  förbjudna område är 708/709 (spärr); 707 markerad sträcka och 711 förbjuden väg räknas som vanlig mark. Genomgångar
  (519) och passager (710) öppnar staket, murar och byggnader där de står.
- [x] **Rutnät per sträcka:** sträckans ruta plus marginal (minst 300 m), 2 m celler i skog och 0,5 m i sprint
  (smala passager mellan hus). Varje cell får den långsammaste symbolen som täcker den. Linjer som stigar, staket och
  murar läggs in med sin bredd, och ej passerbara linjer spärrar alltid.
- [x] **Bästa väg:** sökning med 16 grannar (mindre sicksack än 8) från båda ändar. Summan av de två fälten ger alla
  vägar som högst är 5 % sämre än den bästa. Det visas som ett tonat stråk, och det är den tydligaste bilden av om en
  sträcka har vägval. Upp till tre tydligt skilda vägval (högst 15 % sämre och mindre än hälften gemensamt) tas fram
  ur de två fälten: celler prövas i ordning efter vägen genom dem, och en väg godtas bara om den inte är en onödig krok.
  (Att straffa bästa vägen och söka igen gav krokar ut i öppen skog.)
- [x] **Höjd ur kartan, inget annat.** Analysen använder bara det de tävlande ser på kartan (ägaren 2026-10-31).
  Orienteringskartor har höjdkurvor men inga höjdvärden (kontrollerat på Djurgården 2025 i både OCAD och Mapper).
  Stigningen räknas som antalet passerade höjdkurvor (101, 102) gånger ekvidistansen, plus hjälpkurvor (103) som halv
  ekvidistans. Standard 5 m eller enligt arrangören, och 1 m stigning räknas som 8 m plan väg (inställbart). Uppför och
  nedför skiljs inte åt. (Ändrat 2026-11-01: upp och ned i väntevärde, lutningsfaktor och passerbara branter, ADR-0179.) Branter (201, 202) och annan terräng räknas via sina symboler. Ingen höjdmodell och ingen
  rekonstruktion av höjder ur kurvorna.
- [x] **Osäkerheten syns:** farterna är riktvärden (ISOM:s spann för vegetation, egna tumregler för stigar och
  stigning). Varje sträcka räknas också med alla farter 15 % högre och 15 % lägre; byter bästa vägvalet plats märks
  sträckan "Vägvalen är ungefär lika bra", annars är beskedet robust.
- [x] **Kalibrering mot GPS-rutter:** "Justera farterna efter de här rutterna" skattar fart per symbolklass ur löparnas
  uppladdade rutter och sträcktider (ADR-0171) och sparar dem som tävlingens inställning. Tabellen visar före och efter.
- [x] **Allt i webbläsaren:** beräkningen körs i en Worker när arrangören öppnar analysen. Resultatet sparas inte i
  databasen (det går snabbt att räkna om), bara inställningarna: klass per symbol, farter, ekvidistans och
  stigningsfaktor (`race_route_choice.settings`, jsonb, migration 0030), och de bästa vägarna som arrangören publicerar (nedan).
- [x] **Arbetsytan:** Kontrollkartan får läget "Vägval". Där väljs bana eller variant, och en tabell per sträcka visar
  fågelväg, bästa väg i meter, stigning, uppskattad tid relativt och antal vägval, med en markering "Vägvalssträcka"
  eller "Inget vägval". Kartan visar bästa vägen, stråket och alternativen för vald sträcka. Totalt per bana: bästa
  vägens längd mot fågelvägen.
- [x] **Varningar till banläggaren:** bästa vägen går genom en annan kontrolls ring, en kontroll ligger i ej passerbar
  mark, eller en sträcka saknar väg (spärrad).
- [x] **Banhemlighet:** analysen finns bara för admin tills banorna är publika. Därefter får den publika
  sträcktidsanalysen en linje "Bästa vägval enligt kartan" bredvid löparnas GPS-rutter, med samma regler som i dag
  (ADR-0171 beslut 5, ADR-0176). Kartfilen lämnas aldrig ut publikt, så arrangörens webbläsare sparar de bästa vägarna
  per sträcka ("Visa bästa vägval publikt", små linjer i jsonb) och det publika läser bara dem.
- [x] **Prestanda mätt:** en sträcka på 1,5 km i skog (cirka 1 miljon celler) ska ta under 1 s på en vanlig laptop. En
  hel bana räknas sträcka för sträcka med svar efter hand. Mätningen skrivs i STATUS.md.
- [x] **Tester:** `route-choice` (kostnadstabell, rastrering, sökning mot kända svar på små syntetiska kartor, stråk,
  alternativ, stigning), webb (tabellen, varningar), Playwright `vagval-analys.spec.ts` (bana med en känd vägvalssträcka,
  banhemlighet publikt).

## [x] Steg 62 – Banläggning: .ppen och editorn

ADR-0180. Migration 0031. Kontraktet: `packages/course-setting/src/types.ts` och `src/index.ts`.

- [x] **Paketet `course-setting`:** läsa och skriva .ppen utan att något tappas (alla Purple Pens testfiler och ägarens
  SBN26_1.ppen går fram och tillbaka), ändringar (`applyEdit`), varianter med Purple Pens koder, längder, nästa lediga
  kod, kontrollerna (ADR-0180 beslut 9) och banpåtrycket som figurer enligt ISOM 2017-2 och ISSprOM 2019-2.
- [x] **Lagring:** `course_setting` (dokument, version, ändrad av, när) och `course_setting_revision` (tidigare
  versioner). Spara med versionskontroll (två flikar skriver inte över varandra). Bara admin, banhemlighet som banorna.
- [x] **Import och export:** ladda upp .ppen (ersätter eller blir första dokumentet), ladda ned .ppen.
- [x] **Editorn** (`/admin/[raceId]/course-setting`): kartfilen (steg 59) med banpåtrycket, banlista och "Alla
  kontroller". Lägga till, flytta och ta bort kontroller, start och mål; bygga banan genom att klicka; lägga in och ta
  bort kontroller på banan; gafflingar och slingor; flytta nummer; brytpunkter på sträckor; ångra och gör om.
  Kontrollerna listas och visas på kartan. Vald sträcka får vägvalsanalysens besked och linje (steg 60).
- [x] **Överför till tävlingen:** dokumentet blir tävlingens banor, kontroller och varianter via samma jämförelse som en
  banfil (`course-file-diff`), med ändringarna visade före.
- [x] **Tester:** paketet (läsa/skriva, ändringar, varianter, kontroller, storlekar), integration (spara, version,
  överföring), Playwright `banlaggning.spec.ts` (importera .ppen, flytta en kontroll, lägg till en bana, för över).

## [x] Steg 63 – Kontrollbeskrivningar

ADR-0180. Kontraktet: `packages/course-setting/src/description-types.ts` och stubbarna i `src/index.ts`.

- [x] **Symbolerna** ur Purple Pens `symbols.xml` (BSD) som data i paketet: ritningar för IOF 2004 och 2018, namn och
  texter på svenska och engelska (fler språk om storleken tillåter). `descriptionSymbols`, `symbolsForBox`.
- [x] **Utläggning** (`layoutDescription`): huvud (tävling, bana, längd, stigning), rad per kontroll med nummer och kod,
  start, passager, kartbyte, textrader före/efter, målraden (14.x), gafflade banor som Purple Pen; symboler, text eller
  båda. Figurer i mm (y nedåt) för skärm, SVG och senare PDF.
- [x] **Textbeskrivning** (`describeControl`) som Purple Pens, på svenska och engelska.
- [x] **Ändringar:** `SET_DESCRIPTION`, `SET_DESCRIPTION_TEXT_LINE`; skrivs till .ppen som Purple Pen.
- [x] **Editorn:** beskrivningen för vald bana bredvid kartan; klick på en ruta öppnar väljaren (sök på namn, senast
  använda), fri text i F (G har bara symboler, som Purple Pen); kontrollens textbeskrivning syns vid kontrollen; vald
  standard (i dokumentet) och språk per tävling (språket och visningssättet sparas i webbläsaren, se STATUS).
- [x] **Utskrift:** per bana eller alla banor, symboler/text/båda, flera per A4 att klippa (rutstorlek inställbar),
  som SVG i webbläsarens utskrift; nedladdning som SVG.
- [x] **Tester:** paketet (alla symboler ritas, utläggning mot Purple Pens testfiler och ägarens SBN26_2.ppen, texter).
- [x] **Tester i webben:** väljaren, utskriftssidan och SVG-ritningen (enhetstester), Playwright `kontrollbeskrivning.spec.ts`.

## [x] Steg 66 – Samarbete i banläggningen (före steg 64)

ADR-0181 beslut 1–5. Görs efter steg 63.

- [x] **Behörighet för banläggning** per person och tävling: *ändra*, *föreslå*, *läsa och kommentera*, utan tillgång till
  resten av tävlingen. Inbjudan som för andra roller. Banhemligheten gäller.
- [x] **Notiser** (`course_setting_note`): på punkt, kontroll, sträcka eller bana; trådar, öppen/klar, foto; visas som
  markeringar som går att dölja; aldrig i tryck, beskrivning, .ppen eller överföring (test som visar det).
- [x] **Arbetssätt per tävling:** "Huvudbanläggare" eller "Gemensamt".
- [x] **Förslag:** ändringar mot en version med kommentar, streckade ovanpå banan, godkänn helt/delvis eller avböj,
  uppspelning på aktuell version med det som inte går längre markerat.
- [x] **Samtidigt arbete:** åtgärder i stället för hela dokument, egna osparade åtgärder spelas upp på andras nya version,
  andras ändringar syns inom någon sekund (SSE som de publika resultaten).
- [x] **Arbetsytan** (ägarens önskemål): kartan fyller fönstret, smal rad överst (banväljare, sparstatus, ångra/gör om,
  Fil-menyn, helskärm), verktygsrad med ikoner och tangenter, låda med flikar (fäll ihop, bredd, egen skroll), blad
  nerifrån under 900 px med fältläget; sidan skrollar aldrig.
- [x] **Tester:** integration (behörighet, notiser aldrig i utdata, förslag, uppspelning), Playwright med två användare.

## [x] Steg 67 – Fältläge i mobilen (före steg 64)

ADR-0181 beslut 6–7. Görs efter steg 66.

- [x] **Mobilvyn** av editorn: stora knappar, en hand, kartan i helskärm, vald kontroll i en ruta nertill.
- [x] **Egen position** ur telefonens GPS på georefererad karta, noggrannheten som cirkel; "Flytta hit" med medelvärde
  och pilar i steg om 1 m.
- [x] **Snabbinmatning** av F (mått, t.ex. höjd) och G (läge: väderstreck, fot, topp …), notis med foto, "kollad".
- [x] **Utan täckning:** sidan och kartfilen sparas i telefonen, ändringar och notiser köas och skickas sedan.
- [x] **Tester:** Playwright med mobilvy och fejkad position, kö utan nät; ägaren provar i terrängen.

## [x] Steg 68 – Träningsgrupper (före steg 64)

ADR-0182. Görs efter steg 67. Migration 0035.

- [x] **Grupp** med namn och ledare; tävlingar kan höra till en grupp; ledarna är ADMIN på gruppens tävlingar.
- [x] **Gruppsidan:** kommande tillfällen, senaste resultat, arkiv; fast länk och QR-kod.
- [x] **Mallar och upprepning:** ny träning ur mall eller förra tillfället; upprepning en termin i förväg.
- [x] **Kartbibliotek:** gruppens kartfiler och banläggningar används igen. Per karta: klubbens egen eller extern, ägare,
  avtal (fri text), giltighetstid, kontakt och villkor (bara träning, avgift per utskrift, inte publik visning); varning
  när avtalet gått ut eller inte tillåter det kartan ska användas till.
- [x] **Deltagare** känns igen mellan tillfällena; självanmälan för gruppen.
- [x] **Säsongen:** närvaro per deltagare, valfri poängserie.
- [x] **Inställningar för synlighet** (ADR-0182 beslut 7) med försiktiga standardvärden; aldrig indexerad.
- [x] **Tester:** integration (behörighet via gruppen, synlighetsinställningarna, upprepning), Playwright gruppsidan.

## [x] Steg 69 – Terminsplanering i klubbytan (gjord före steg 64; stegen står i den ordning de byggdes)

ADR-0221 (ägaren 2026-11-09). Migration 0109.

- [x] **Terminer** i fliken Planering: veckorna med träningarna per dag, tomma veckor synliga, "Varje vecka till terminens slut".
- [x] **Planerad träning:** datum, tid, rubrik, plats, karta, grupp, ansvarig och anteckning; "Skapa träningen" gör en riktig träning.
- [x] **Uppgifter** till klubbens medlemmar eller en e-postadress; "Mina uppgifter" visar bara de egna, med läsrätt i banläggningen.
- [x] **Tester:** domän (veckorna), integration (behörigheten för ledare, medlemmar och den med uppgift), rollmatrisen, Playwright hela flödet.
- [x] **Moment och nivåer** (ADR-0222, migration 0110): i planen och i klubbarkivet, förslag på nivå ur banornas namn, sökning på flera.
- [x] Planens karta står först under "Välj karta från klubbarkivet" i banläggningen för träningen som skapades ur planen.
- [x] "Skriv ut terminen": bara planen, utan knappar och formulär.
- [ ] Kvar för ägaren: prova en riktig termin.
- [x] Klubbytan → Enheter → «Kontrollera enheter (experimentell)» (ägaren 2026-12-05, migration 0157): enheterna i serie, klocka/kod/läge/AIR+/aktiv tid, status, filter och CSV; kvar för ägaren: prova med riktiga enheter mot Config+.

## [x] Steg 64 – Banpåtryck och utskriftslayout

ADR-0180 beslut 11. Kontraktet: `SpecialObject`, `PrintArea`, `OverprintPrimitive` i `types.ts` och `page-layout.ts`.

- [x] Specialobjekten (förbjudet område och väg, passage, vit bakgrund, text, bild, gräns, linje, rektangel, ellips, första
  hjälpen, vatten, konstruktion, passmärke, beskrivningen på kartan) tolkade bredvid `raw` och ritade; ändringar för dem.
- [x] Tryckyta och sida per bana (`layoutCoursePage`), utskrift i annan skala än kartans, varianter.
- [x] Editorn: flikarna Objekt och Utskrift, ramen på kartan, förhandsvisningen `/admin/[raceId]/course-setting/print`.
- [x] Tester: paketet (specialobjekt, .ppen, sidor, SBN26_2), webbens lib, Playwright `banlaggning-utskrift`.
- [x] Banläggningsstödet ser specialobjekten (ägarens krav): `routeBarriers` (förbjudet och farligt område, konstruktion,
  gräns, förbjuden väg som spärrar, valfri passage som öppning) till vägvalsmotorn (`LegInput.barriers`) i editorn och
  kontrollkartan, och varningen när en sträcka går genom ett förbjudet område eller över en spärr.
- [x] Utskriftsprofil per tävling (ADR-0183): kartans färger per OCAD-färg (dölj, ljusare/mörkare, ny CMYK, dekorfärg med
  övertryck) utan att kartfilen ändras, banans CMYK, dekorfärg och övertryck, förhandskontroll; färdiga profiler
  "Tryckeri (som i filen)" och "Kontorsskrivare (ljusare grönt)".
- [x] Layoutmall som paperspace: papper, kartramar, texter med platshållare, logotyp, beskrivning, remsa och skärmarker;
  flera kartor per A4/A3 (fyll sidan eller samma bana i alla ramar), sparad per tävling och kopierbar.
- [x] En karta per löpare ur kartbuntarna (steg 61): bunt- eller startordning, baksida dubbelsidigt eller remsa
  enkelsidigt, lediga och reserver, kontroll av varianter och antal före utskrift.

## [x] Steg 65 – Tryck med dekorfärger och övertryck

ADR-0184. Migration 0036.

- [x] PDF på servern (låg prioritet): kartan som vektorer med sina färger, banpåtrycket i egen dekorfärg med övertryck,
  provtryck hos tryckeriet innan det används skarpt (står i förhandsvisningen och ADR-0184).
- [x] Arken ur steg 64 (`Sheet`, ADR-0183) som PDF (`@o-tid/print-pdf`, pdf-lib): utskriftsprofilens kartfärger, kartans
  dekorfärger som `/Separation`/`/DeviceN` med filens övertryck, banan som dekorfärg, kontorsskrivarens CMYK; baksidorna per
  löpare upprätt i samma format med vändning på långsidan. PDF/X och ICC stöds inte (inte verifierade).
- [x] Kö (`course_setting_print_job`) och utskriftsarbetaren (`print-worker`, nice 19, egen pool), bara admin, storleksgräns
  och rensning; förhandskontrollen före "Skapa PDF för tryck"; jobblista och nedladdning i förhandsvisningen.
- [x] Tester: paketet (struktur, färger, övertryck, DeviceN, typsnitt, baksidor, Ghostscripts separationer när gs finns),
  integration `steg-65-tryck` (kö, behörighet, rensning, avläsning under ett pågående jobb), Playwright `banlaggning-pdf`.

## [x] Steg K0 – Kartprojekt och säker tillbakaskrivning

ADR-0219. Migration 0089. Ägaren startade kartritningen 2026-11-07; planen i projektdokumentet `claude/plan-kartritning.md`.
Bygger om det användbara från de pausade grenarna `kartfil-skrivning` och `kartrevidering` på main.

- [x] **Kartfilen:** läsarna anger varifrån varje objekt kom (`sources`); kontraktet för ändringssatser; `applyMapRevision`
  lappar Mapper-filer (byte för byte lika vid en tom sats, kontroll efter skrivningen), vägrar OCAD tills K7.
- [x] **T2:** OCAD 8:s strukturmönster läses rätt (översynen 2026-11-07).
- [x] **Paketet `map-revision`** på main: ändringar per objekt, krockar, ångra, kö i klienten, export av ändringarna, med
  objektens riktiga platser i grundfilen.
- [x] **Kartprojekt** (migration 0089): projekt från en kartversion i klubbarkivet, egna medlemmar (Ägare, Ändra, Läsa),
  inbjudan med e-post (slaget `MAP_PROJECT`), synk av ändringar, ny kartversion ur ändringarna, export när grundfilen ändrats.
  En enkel projektsida (grundversion, medlemmar, filer, ny version) och "Starta kartprojekt" i klubbarkivets Kartor; ritningen
  kommer i K1.
- [x] **Tester:** paketen (skrivaren, egenskapstest, riktiga fixturer), integration (behörighet, synk, krock, dubblett, ny
  version, inbjudan), schemadrift och `lint:dead`.
- [x] **Rättat 2026-11-07 (migration 0090, ADR-0219 tillägg):** projektet ägs av sina medlemmar och klubben är valfri; eget
  projekt från en kartfil för alla inloggade; versioner sparas i projektet och läggs i klubbarkivet bara på begäran.

## [x] Steg K1 – Rita på datorn och flera samtidigt

Migration 0091 och 0092, ADR-0219 tilläggen 2026-11-07 (natt) och 2026-11-08.

- [x] Kartprojektets sida: kartan som vektorer (ritkoden från steg 59), lager och symbolgrupper, andras ändringar (var femte sekund).
- [x] Ritverktyg: punkt, linje och yta med bezier, flytta brytpunkter, byta symbol, ta bort, ångra/gör om, kortkommandon som
  i Mapper; bara symboler som finns i filen.
- [x] Arbetssätt Huvudkartritare/Gemensamt och förslag (`SUGGEST`), delområden som delas ut till personer.
- [x] Nya kartor: tom .omap med O-Tids ISOM 2017-2 eller ISSprOM 2019-2, område som polygon (GeoJSON eller mittpunkt), export
  som vilken grundfil som helst. Symbolsetet ska kontrolleras mot normen av ägaren.

## [x] Steg K2 – Claude ser och läser kartan (MCP)

Migration 0093, ADR-0219 tillägget 2026-11-08 (AI-kopplingen).

- [x] OAuth med O-Tid-kontot, verktygen `render_view`, `render_compare`, `list_objects`, `norm_check`, rendering på servern;
  bara förslag, aldrig direkt i kartan (ADR-0219 beslut 8). Dessutom `list_map_projects`, `map_overview` och
  `propose_changes`; rendering i utskriftsarbetaren; Mitt konto → AI-kopplingar.

## [x] Steg K3 – Fältet: rekningsstatus ur GPS-spår, mobilen utan nät och snabbare redigering

Migration 0094, ADR-0219 tillägget 2026-11-08 (rekningen).

- [x] Rekningens status (ej rekat, passerat, kollat) och täckningen ur spåren, siktavstånd per symbolgrupp och tät vegetation;
  delområdenas framsteg och "Godkänn passerade"; "Markera kollad"; inställningarna (ägarna).
- [x] Spår från fältläget (i telefonen tills servern kvitterat) och GPX-filer; bara medlemmar ser dem, var och en tar bort sina.
- [x] Mobilen: position (visa, följ), punkt här, gå en linje med GPS, menyerna på en rad; kartan, projektet och köerna utan nät.
- [x] Redigeringen (ägaren 2026-11-08): böja en sträcka, punkter på kurvor, ta bort med dubbelklick, styrpunkterna, Flytta hela.
- [x] Tester: map-revision (`recon`, `curve-edit`), GPX och förenkling, integration `adr-0219-rekning`, E2E `kartprojekt-rekning`
  (390 px, fejkad position, utan nät) och `kartprojekt-rita` (kurvorna).
- [x] Notiser med foto (migration 0095): vid positionen, med verktyget Notis eller knuten till ett objekt; i telefonen tills servern
  kvitterat; klar och ta bort (den som skrev eller ägarna). Omladdningen utan nät provad mot driftbygget (lokalt och i CI).
- [ ] Kvar för ägaren: prova i terrängen (spår, GPX från klockan, notiser och kartan utan nät).

## [x] Steg K3b – Frivilliga topplistor och statistik

Migration 0096, ADR-0219 tillägget 2026-11-08 (spelifieringen).

- [x] Den egna statistiken per projekt och totalt (projektsidan och listan över kartprojekten), per säsong, med märken.
- [x] Topplistan i projektet: ägarna slår på och väljer namnen, var och en väljer att synas; bara för medlemmarna.
- [x] Räknas ur ändringarna, förslagen, spåren, bekräftelserna, notiserna och delområdena; Claudes förslag räknas inte.
- [x] Tester: map-revision (`stats`), integration `adr-0219-rekning` (statistiken), E2E `kartprojekt-rekning` (topplistan).
- [ ] Senare: klubbens och hela O-Tids topplistor (kräver ett beslut om vilka namn som får synas utanför projektet).

## [ ] Steg K4 – Underlag och geo-arbetaren

K4a: migration 0097, ADR-0219 tillägget 2026-11-08 (underlagen).

- [x] K4a egna underlag (ägaren 2026-11-08: "de som inte har tillgång till kartunderlag via svenskt API ska kunna ladda upp
  material manuellt"): GeoTIFF eller PNG/JPEG med världsfil, görs klar i webbläsaren (nedskalning, läget och koordinatsystemet ur
  filen, annars angivet); SWEREF 99, RT 90, UTM och WGS 84; visa/dölj, genomskinlighet, ta bort; bilderna sparas för offline.
- [x] Tester: läget på kartan och GeoTIFF:s georeferens, integration `adr-0219-underlag`, E2E `kartprojekt-underlag` (PNG med
  världsfil och GeoTIFF).
- [x] Utan nät: listan och bilderna finns kvar i webbläsaren (omladdningen provad mot driftbygget).
- [x] Ordningen mellan underlagen (ägarna, upp och ned i panelen).
- [x] K4b vektorer som kandidater (ingen migration): GeoJSON och DXF läses i webbläsaren, symbol per lager (förslag ur namnen),
  städning (utanför kartan, dubbletter, korta stumpar, brutna linjer slås ihop, slutna linjer blir ytor), kandidaterna syns på
  kartan och lämnas som förslag med källan IMPORT (räknas inte i statistiken). Tester: map-revision `vector-import`, integration
  `adr-0219-rekning` (IMPORT), E2E `kartprojekt-underlag` (DXF).
- [x] Shapefile (.shp med .dbf, .prj och .cpg, eller en .zip med fflate, MIT) och klippning mot kartans kant.
- [x] K4b del 2 (K6b, 2026-11-09): DWG via LibreDWG i geo-arbetaren (migration 0106), sparade lagermappningsprofiler och
  Stockholms lagernamn (migration 0105). (Bockad i översynen 2026-11-10 G4.)
- [x] Mappen med äldre underlag (ägaren 2026-11-10): sorteras i webbläsaren, vektorer blir skisslager och bilder underlag, resten
  laddas aldrig upp.
- [ ] K4b kvar: GeoPackage.
- [x] K4c Huvudkälla (ägaren 2026-11-23: «gör så», migration 0143). En inläst vektorfil (DXF/DWG/Shape/GeoJSON) kan vara Huvudkälla inom sitt
  område (förval på för Stockholms baskarta). Då hoppar grundkartan över OpenStreetMap där för det filen täcker: hus, vägar och
  asfalt, järnväg, broar, vatten, murar och staket (OSM:s stigar, lasern och vegetationen kvar). Läses filen in efter att grundkartan
  redan ligger i kartan föreslår O-Tid att ta bort OSM:s objekt av de slagen inom filens område – bara objekt som kom från OSM och
  som ingen ändrat, aldrig egenritat.
- [x] Etapper (ägaren 2026-11-08, migration 0098): revideringsdatum per delområde (klart utan datum ger dagens; ägarna och den som
  fått området), lagret Etapper färgar efter åldern och syns bara på skärmen. E2E `kartprojekt-underlag` (etapper).
- [x] K4c del 1: OpenStreetMap via servern (Overpass) för kartan eller en etapp, som kandidater (ingen migration). Tester:
  map-revision `osm`, E2E `kartprojekt-underlag` (falsk Overpass).
- [x] K4c del 2 (migration 0100, provas): kontots egna uppgifter till Lantmäteriet (krypterade), ortofoton ur `stac-bild` som
  underlag för kartan eller en etapp; bilden läses i delar genom servern. Tester: integration `adr-0219-hamtning`, E2E
  `kartprojekt-underlag` (falsk STAC och GeoTIFF), `organizer-roles`.
- [ ] K4c kvar: prov mot riktiga Lantmäteriet med ägarens konto; NVDB; geo-arbetaren för tunga processer (K5).

Normkontrollen (del av K6, gjord före K5 eftersom den inte behöver geo-arbetaren; ägaren 2026-11-08):

- [x] ISOM 2017-2:s minimimått i ett läge som slås på och av: kurvor för nära varandra (0,15 mm mellan konturerna), korta
  fristående linjer, små och mycket smala ytor, små kullar; ×1,5 på 1:10 000. Ställena på kartan och i panelen (Visa).
  Tester: map-revision `norm-check`, E2E `kartprojekt-underlag` (normkontroll).
- [x] ISSprOM 2019-2:s symbolmått för sprint, passager (0,40 mm) och öppningar i murar och staket (1,00 mm).
- [ ] Kvar: minsta bredd exakt, avstånd mellan andra olika symboler.

Senare enligt planen: K5 Karttapullautin och fuktighet, K6
generalisering och resten av normkontrollen, K6b aktualisering och rättning av hela kartor (ny laser eller flygbild, handritade äldre
kartor; försök som jämförs, förslag med motivering), K7 begränsad revidering av OCAD. Idé (STATUS): inomhusorientering.

Underlag för frihandsritning (ägaren 2026-11-16, efter mejl från Högdalens kartritare; projektdokumentet
`claude/plan-underlag-frihandsritning-2026-11-16.md`). Panelen «Underlag för frihandsritning» under Laserdata, allt i webbläsaren
ur laserjobbets filer:

- [x] U3 valda lager som en DXF (R12) med ISOM-numret i lagrens namn, i SWEREF 99 TM.
- [x] U1 täta kurvor (0,25–5 m) ur `hojd.png`, lätt utjämning, klasser för hela och femte metrar.
- [x] U2 GeoTIFF: terrängskuggning från fyra håll, vegetationens höjd (`lasveg.png`), markens småformer.
- [x] Släntkanter (vägkanter, banvallar, dikeskanter) ur markhöjden; provat på Högdalen A, inte mätt mot kartan.
- [x] U4 fältutskrift: PDF i blad med överlapp och rutnät, 1:4 000–1:10 000, A4/A3.
- [ ] Kvar: prova i webbläsaren och i OCAD med kartritaren; mäta släntkanterna och dikena mot Högdalen; visa underlagen i kartan.

## [ ] Steg K5b – otidgeo: rena kurvor med detaljerna där det händer (ägaren 2026-11-30)

Ägaren: «Detaljerad och Normal är för kantig och Generaliserad för utsmetad … måste klara av att göra rena kurvor men få med
viktiga detaljer där det händer saker (sänkor, näsor, detaljerad terräng). Tänk på riktiga kartritare och vad orienterare kan
se i skogen i fart.» Analys, mätning och plan i projektdokumenten `claude/otidgeo-analys-2026-11-30.md`,
`claude/otidgeo-hogdalen-matning-2026-11-30.md` och `claude/plan-otidgeo-lasbara-kurvor-2026-11-30.md`. ADR-0219 tillägg 2026-11-30.

- [x] Spärr på servern: `OTID_GEO_OTIDGEO=off` kör alla laserjobb med Karttapullautin (förval i `docker-compose.prod.yml`).
- [x] Kurvytan (`tools/otidgeo/src/forms.rs`): ren grundyta (σ 6 m) och formyta (σ 1,5 m); en form räknas efter relativ höjd mot
  omgivningen och yta, slutna sänkor för sig; mjuk blandning, förstärkning (1,0–1,3) och kartritarens ring för tydliga små kullar
  vars topp slutar strax under en nivå (lyft högst 0,8 m, runda former). Ersätter «crisp»-ytan, DoG och den flacka utjämningen.
- [x] Linjen: utjämning längs kurvan i meter i stället för Taubin; rå och utjämnad linje har lika många punkter (vakten mot korsningar).
- [x] Hjälpkurvor bara i formernas kärna (formvikt ≥ 0,95).
- [x] Kartritarens frihet (2026-12-01): tydliga kullar och näsor mellan två nivåer lyfts så att en kurva böjer sig in eller en ring
  bildas (0,5–1,0 m efter profil); svackor sänks inte.
- [x] Profilerna styr formtrösklarna, inte utjämningen; `settings.profile` 0–4 och `form_rise` ersätter `smooth_m`, `taubin` och
  otidgeos `curviness`; äldre jobb får profilen ur `smooth_m`. Geo-arbetare 48.
- [x] Mätt på Högdalen, Tyresta, Gömmaren, Lida och Djurgården (Neons bänk, kartritarens kurvor som facit): Detaljerad träffar som
  förut eller bättre, med 40–55 % lägre krokighet.
- [x] Övriga objekt (2026-12-01): kärr, branter, berg, diken, spår, grönt och laserns kullar kommer ur samma steg för båda motorerna.
  Skillnaderna rättade: grönt och gult följer inte längre kurvprofilen och räknas med samma lutning som `otidgeo veg`; otidgeos
  avlånga knollar ersätts av laserns kullar som Karttapullautins knollar redan gjorde.
- [x] Färre punkthöjder och gropar (2026-12-01): laserns kullar från 1,1 m, gropsymbol från 0,7 m med 25 m emellan, otidgeos egna gropar prövas mot höjdrastret.
- [x] Öppnad igen (2026-12-01) som «O-Tid, experimentell»; Karttapullautin är förval i panelen, guiden och AI-kopplingen.
- [ ] Kvar: ägaren uppdaterar servern, kör om Utö norra med O-Tid och tittar; formmasken
  som underlag i kartan; prov på en riktig laserkörning (bänken bygger på `hojd.png`, inte punkterna); sprintkartorna.

## [ ] Steg K8 – Ritlägets gränssnitt (ägaren 2026-11-10)

Kartan ska få platsen, och det ska gå fort att rita. Hela förslaget står i projektdokumenten `claude/plan-ritlage-granssnitt.md`
och `claude/plan-ritlage-hjul-och-mobil.md`.

- [x] R1 Uppställningen: verktygsspalt med ikoner till vänster (rad överst i telefonen), en smal rad överst, panelen till höger
  med flikarna Symboler, Lager, Granska och Bearbeta, statusrad under kartan med det markerade objektets knappar, "Bara kartan"
  (§). Symbolerna som ett tätt rutnät efter normens grupper med de senaste överst; symbolbilderna fyller rutan. Hjälp i ritläget.
- [x] R2a Tangenterna under vänster hand (Q Redigera, W Rita, A/S lägg till och ta bort punkt, Skift för varianten) med egna val
  i dialogen Tangenter (sparas i webbläsaren); verktygen Lägg till punkt och Ta bort punkt, Cmd/Ctrl+klick i Redigera, Backsteg
  vid ritning.
- [ ] R2b Uppsättningar sparade på kontot och delade i projektet; Delete på flera punkter; hjulet med fasta fält och
  tryck–dra–släpp.
- [ ] R3 En lagerlogik: öga och lås som ikoner per symbol och grupp, flera rader på en gång, siffrorna 1–6 för normens grupper
  (ägaren 2026-11-10: lagren utgår från standarden; de senaste symbolerna nås då i panelen, hjulet och med mellanslag), sparade vyer.
- [x] R3b Markera flera objekt med en ruta dragen direkt på tom karta (ägaren 2026-11-10, som i Illustrator) och med Skift+klick;
  dra inne i markeringen flyttar allt, dra strax utanför ett hörn vrider allt (markören visar det), Delete tar bort allt, och
  varje sådan ändring ångras i ett steg. Kartan flyttas med mellanslag+dra eller två fingrar.
- [ ] R3c För flera markerade: byt symbol (klart 2026-11-10: C eller knappen, alla med samma form) och markera kollad; skala;
  vrid med fasta steg (Skift).
- [x] Verktygsspalten (ägaren 2026-11-10): en förklaring vid pekaren (namn, tangent, vad verktyget gör och varför det är grått),
  och en symbol för varje snabbkommando (byt symbol, slå ihop, gör mjuk, förenkla, kollad, ta bort, hjulet, bara kartan).
- [x] Slå ihop linjer (ägaren 2026-11-10; första delen av R4): markerade linjer med samma symbol vars ändar möts blir en, vända
  åt rätt håll; två markerade binds alltid ihop. F, knappen i spalten, raden under kartan och hjulet.
- [x] Klipp isär (sax, X), vänd riktning (V, också för flera) och pipett (D, ta symbolen från det markerade), 2026-11-10.
  Verktygsspalten har två kolumner i datorn, så att alla verktyg syns utan att rulla.
- [ ] Verktygsspalten, resten efter jämförelsen med Mapper, OCAD och Illustrator (ägaren 2026-11-10): ~~rektangel~~ (klart
  2026-11-11: Skift+W, tre klick, räta vinklar i valfri riktning), ~~duplicera~~ (klart: Skift+D), ~~fyll yta och gör kant~~ (Skift+F), ~~parallell linje~~ (Skift+V, 1 mm till höger), ~~mät~~ (längd
  och yta för det markerade under kartan), parallell linje, skala och vrid med tal, mät sträcka och yta, text; saxen också på ytors kanter.
- [ ] Kartans färgtabell (ägaren 2026-11-10: «ställa in färger/färgprofil i kartan», «japp färgtabell»):
  - [x] F1 «Kartans färger» under Lager: färgtabellen i ritordning, CMYK i procent, kartan ritas om medan man ändrar; ägarna
    sparar ändringarna i projektet (`map_project.colors`, 0112) och de skrivs i nästa kartversion (Mapper) som ett eget
    kontrollerat steg (`applyMapColors`). Grundfilen ändras aldrig. Dekorfärger visas men ändras inte.
  - [x] F1b Färg per symbol (ägaren 2026-11-13: «justera färgen» på byggnader): färgknapp och markering i symbollistan under Lager,
    «symbolens färg X ritas med kartans färg Y» sparat i projektet (`map_project.symbol_colors`, 0120) och skrivet i nya kartversioner
    och banläggningens karta (`applyMapSymbolColors`, Mapper).
  - [ ] F2 Färgerna också i OCAD-filer, i servern där kartan ritas (MCP-bilderna, jobben) och i banläggningen på en projektkarta.
  - [ ] F3 Färdiga uppsättningar (normens färger, tryckeriets tabell) att välja, byta ordning och lägga till färger.
- [ ] Grundkartan ur laser (ägaren 2026-11-10: «körningen ska göras inom kartområdet och resultatet ska bli ungefär som en
  halvfärdig karta»; planen i projektdokumentet `plan-grundkarta-ur-laser.md`, med Kungshatt som förebild):
  - [x] G1 Laserrutorna klipps till kartans område eller etappen med 50 m marginal innan Karttapullautin körs (`tools/lasclip`,
    `clip` i jobbet). Vattnet tas ur laserns klasser (`scripts/geo-water.ts`): sjön blir varken blöt eller öppen mark, och
    blir en egen yta (301). Karttapullautins lager får rätt symbol (hjälpkurvorna hoppas över, cliff4 och punktgropar
    känns igen). Riktig laserdata (300 × 300 m av Kungshatt) och Karttapullautins riktiga resultat ligger i `fixtures/laser`
    med ett test per lagertyp; inställningarna har förval och riktning ur pullauta.default.ini.
  - [x] G2 En knapp «Läs in grundkartan» på ett klart jobb: kurvor, stödkurvor, branter, knollar, vatten, våtmarker och
    vegetation läses in tillsammans som kandidater med sina föreslagna symboler.
  - [x] G4 Branterna som linjer (`scripts/geo-cliffs.ts`): Karttapullautins korta streck rastreras, tunnas till en mittlinje
    och blir linjer riktade med nedför till höger (taggarnas sida); opasserbara 201 och passerbara 202 (`brantlinjer.dxf`).
  - [x] G2b Kandidaterna ritas på kartan med sina symboler (av kartans Worker, ovanpå kartan; «Dölj på kartan» för att
    jämföra) och läggs in i ett svep med «Lägg in N objekt i kartan» (`commitMany`: en grupp, Ångra tar bort alla igen;
    synkas i delar som ryms hos servern). Förslagsvägen finns kvar. Inte prövat med tiotusentals objekt.
  - [x] G8 Källorna utöver lasern (ägaren 2026-11-10: «jag har ingen grundkartefil över Kungshatt … underlaget kommer från
    öppna data från Lantmäteriet, OpenStreetMap, Karttapullautin och flygbildstolkning»; kedjan står i Kungshatt-mappens
    `LASMIG.md`, källorna i projektdokumentet `kallor-grundkarta.md`). Första försöket av alla fem är byggt:
    (a) Lantmäteriets Marktäcke (zip med GeoPackage per kommun, sökt i `stac-vektor`, hämtat av geo-arbetaren genom servern
    med kontots uppgifter, läst med `node:sqlite`): vatten (bara det lasern inte har), öppen mark, åker, fruktodling och
    sankmark som kandidater. (b) OpenStreetMap för jobbets ruta följer med i «Läs in grundkartan» (inte vatten, sankmark,
    branter och markslag, som redan finns). (c) Flygbildstolkning i webbläsaren av ett ortofoto-underlag: berg i dagen (214)
    och öppen mark (401), bara breda ytor. (d) Branternas fall mäts i ett markraster (1 m, ur samma laser som Lantmäteriets
    markhöjdmodell): 201 vid ≥ 2,4 m över ±3 m, ≥ 3 m över ±6 m och ≥ 10 m längd, annars 202, under 1,3 m ingen brant.
    (e) Lantmäteriets Byggnad läses på samma sätt när kontot har behörighet, annars husen ur OpenStreetMap.
    Terrängskuggning ur markrastret blir ett underlag att tona.
  - [x] G8f Fyll ytor ur flygbilden (ägaren 2026-11-23: «flygbildanalys … vilka ytor som är vägar/hårdgjord mark?»): rutorna som
    Fyll över ger (linjer och hårda ytor, glapp 2 m) klassas ur ortofotot och IR-bilden (hårdgjord, gräs, träd, vatten, osäker;
    skugga räknas inte, över 2 ha alltid osäker), utkast på kartan med kryssrutor och symbol per klass, «Lägg in» klipper
    markytorna under (Grundkarta › steg 3); AI-kopplingens `classify_cells` visar osäkra rutor som bild och tar svaren som förslag.
  - [ ] G8 kvar: prövas mot riktiga Lantmäteriet (`stac-vektor` är byggd efter samma mönster som de andra, oprövad) och mot
    riktiga flygbilder (bara konstruerade bilder hittills; IR saknas); hus ur lasern; brantlinjens läge flyttat till
    brantaste punkten; hällar under glesa tallar (laserklassificeraren i Kungshatt-kedjan).
  - [x] Efter ägarens prov 2026-11-11 (gammal geo-avbildning på servern, «underlaget skars inte», «inga kärr», «tomter kommer
    inte med», «det ska alltid vara minst två taggar på taggbranter», «itereringar … innan de genererade lagren flyttar till de
    riktiga lagren»): geo-arbetaren har en version och en gammal arbetare får inga jobb utan dess server byts automatiskt;
    enkla val (branter, kurvor, knollar, grönt, undervegetation: färre/normal/fler) och «Kör om med andra inställningar» med
    samma rutor och område; grönt blockeras i branta sluttningar och får en skala; osäkra knollar och gropar (UGLY) föreslås
    inte; fuktigheten följer med också med marktäcket; för korta opasserbara branter blir branter; tomter (`tomtmark`, 520) ur
    husen; en kandidatrad under kartan med lagren att välja bort och Lägg in; ortofoton som Lantmäteriet nekar säger det.
  - [x] Lager efter källa (ägaren 2026-11-10: «all information som skapas, hamnar det i skisslager som går att släcka/tända/
    tona ner?»): i dag blir det inlästa vanliga kartobjekt som släcks och tonas per symbol, normgrupp eller arbetslager, och
    bilderna (Karttapullautin, fuktighet, skuggning, ortofoto) är underlag. Bygg: det inlästa märkt med sin källa
    (laser, marktäcke, OpenStreetMap, flygbild) så att varje källa går att släcka, tona och ta bort för sig.
  - [x] G3 första delen (2026-11-11): DXF:ens höjd läses (`elevation`) och kurvorna och formlinjerna fogas över laserrutornas
    skarvar per lager och höjd (inom 0,5 m), en kedja som möter sig själv blir sluten (`joinSeams`).
  - [x] G3 små slutna kurvor (ägaren 2026-11-11: «många små höjder borde ritats som punkthöjder i stället för att minska på
    antal täta kurvor», «kolla på standarden»): ISOM 2017-2:s minsta mått med 20 % marginal för generalisering. Höjdkurvans
    kulle 0,9 × 0,6 mm och grop 1,1 × 0,7 mm, annars liten kulle (109) eller liten grop (111) efter omgivningens höjd, utan
    dubblett där Karttapullautins knoll ligger; formlinjering under 1,1 mm tas bort; liten stödkurvering blir vanlig kurva.
    Kungshatt-provet 1:10 000: 6 nya små kullar, 108 linjer blev 102.
  - [x] G3 negativ kurvbild (ägaren 2026-11-15, Grövelsjön: «mycket negativ kurvbild och den verkar inte alls klara detta»):
    (1) Karttapullautins små gropar (bågar i `small_depression`) blir gropsymboler (111) i stället för bitar av höjdkurva;
    (2) lutningsstrecken sätts efter markens höjd (`hojd.png`) på varje sluten kurva och hjälpkurva där marken innanför
    ligger lägre, inte efter lagrets namn, och en sluten hjälpkurva runt en sänka klipps inte av «Tydligare kurvbild»;
    (3) egen sökning efter sänkor ur höjdrastret (`pit-search.ts`): små blir gropsymboler, större en ring av hjälpkurva
    efter formen med streck, med reglaget «Gropar och sänkor» (förvalet ställt mot kartan över Grövelsjön). I webben när
    grundkartan läses in och i apply_base_map (höjdbilder upp till 16 miljoner celler).
  - [x] G3 små höjder som ring (ägaren 2026-11-15: «färre punkthöjder och fler små höjder»): varje höjd med egen topp söks
    ur markens höjd (`hill-search.ts`, också de mellan nivåerna och på sidan av en större höjd). En höjd på minst 1 m vars
    ring på halva höjden rymmer normens minsta höjd (95 m² i terrängen) får en ring efter formen: höjdkurva när nästa nivå
    ligger högst 1,25 m över toppen, annars hjälpkurva. Punkthöjder i ringen tas bort. Reglaget «Små höjder som ring».
    Högdalen: ringarnas F1 mot kartritaren 0,30 → 0,37 och 0,29 → 0,34. Hjälpkurvornas läge prövat med 0,5 m- och
    1 m-kurvor utan vinst (`claude/hjalpkurvor-och-sma-hojder-2026-11-15.md` i projektet): inget byggt där.
  - [x] Hjälpkurvor i ordning efter formen (ägaren 2026-11-15: «gör så»): reglaget «Färre hjälpkurvor» tar över förvalet bort
    bitarna efter markens form mellan höjdkurvorna (`formBetweenContours`): flack fot först, sedan jämn lutning, och
    höjdformerna (avsatser och toppar) står kvar längst, också i en svacka i stort. Förvalet (5) är oförändrat. Mätt mot
    tre kartritare (`claude/hjalpkurvor-fler-kartor-2026-11-15.md`).
  - [x] Tomter, fukt och diken (ägaren 2026-11-11: «använd de grå lagren för bebyggd yta från OSM», «dra i
    markfuktighetslagren», «terrängformstolkning … för diken»): tomtmark ur OpenStreetMaps bostadsområden (`tomtmark_osm`),
    marktäckets låga bebyggelse (`tomtmark_marktacke`) och rektanglar kring hus utanför dem, klippta mot väg och strand (`tomtmark_hus`), alla 520 i var sitt
    lager. Fuktdjupet (höjd över fuktstråk) blir ett underlag och panelen «Fukt med reglage» drar gränserna för blött och
    fuktigt i webbläsaren. Diken ur markrastret (`scripts/geo-ditches.ts`): smala sänkor med högre mark på båda sidor, raka →
    `dike` (305), krokiga och fuktiga → `fuktstrak_terrang` (306); reliefen blir ett underlag. Geo-arbetaren version 5.
  - [x] Ur markrastret (2026-11-11): stenar (204/205, toppar med branta sidor och liten fot) och berg i dagen (214, ojämn öppen
    mark som ligger högt eller lutar) i `berg.dxf` (`scripts/geo-rock.ts`); branternas linje flyttad till överkanten
    (`toTopEdge`). Kandidaterna ur lasern generaliseras efter normen före Lägg in (val i kandidatraden). Provruta 250 × 250 m
    («Kör om», mitten eller en etapp, bara rutorna som når den). Grönt med reglage ur vegetationsklasserna. Geo-arbetaren 7.
  - [x] Hyggen ur Skogsstyrelsen (ägaren 2026-11-11): utförda avverkningar (öppen ArcGIS-tjänst, `sources/avverkningar`,
    `OTID_SKS_AVVERKNING_URL`) i grundkartan, efter ålder i dag: färskt (< 3 år, 403), sly (3–8 år, 407), ungskog (8–15 år,
    406), kanten som 416. Laserns skanningsdatum sparas med rutorna (`scannedAt`); laserns vegetation i ett hygge som är
    nyare än skanningen tas bort.
  - [x] Reglage (ägaren 2026-11-11: «tända/släcka bakgrundsinfo från Skogsstyrelsen», «få/några/många beståndsgränser»):
    panelen «Skogsstyrelsen (underlag)» hämtar utförda avverkningar, anmälningar, nyckelbiotoper och trädhöjd som underlag
    (`sources/skogsstyrelsen`, ArcGIS export); «Hyggen med reglage» drar åldrarna för färskt, sly och ungskog; «Grönt med
    reglage» ger beståndsgränser ur lasern (inga, få, några, många).
  - [ ] Beståndsgränser utöver hyggena: ur Skogliga grunddata (medelhöjd, 12,5 m) eller laserns trädhöjd; åldersgränserna
    som inställning (tillväxten skiljer mellan norr och söder).
  - [ ] Stigar ur lasern: skjuts upp; markrastret (1 m) och klassbilderna (2 m) visar dem inte tillförlitligt.
  - [x] Berg i dagen med reglage (2026-11-13): `berg.png` från geo-arbetaren 31 och mängd 1–10 i webbläsaren (se STATUS.md); prövas mot Järflotta.
  - [ ] Stenar och berg i dagen prövas mot Kungshatt v3 (provrutan gav inga stenar med förvalen).
  - [ ] Diken: prövas mot riktiga diken (Kungshatt-rutan har inga raka); inställningarna (djup 0,2 m, längd 15 m) som reglage.
  - Lager efter källa: ägaren 2026-11-11 valde att valet före Lägg in (kandidatraden) räcker; inget mer byggs. G5 Vegetationen generaliserad. G6 Provruta och jämförelse av
    inställningar. G7 Resten ur Kungshatt-kedjan. Brantlinjerna mjukare (i dag kantiga efter rastret).
- [x] Telefonen (ägaren 2026-11-10): verktygsraden tätare och mindre så att allt ryms utan att rulla; Ångra och Gör om ligger kvar
  vid högra kanten.
- [x] Telefonen: skydd mot att råka dra i en markerad linje med fingret: med fingret följer något markerat med först efter ett
  håll på 250 ms; ett snabbt drag flyttar kartan (2026-11-11).
- [ ] R4 Verktyg i ordning: koppla ihop och klipp isär, byt symbol på alla av samma sort och pipett, rektangel och räta
  vinklar, fyll, duplicera och parallell kopia, följ kant.
- [ ] R5 Nya symboler (duplicera, hämta ur en annan kartfil) och resten av verktygen efter vad piloten behöver.

### K8b – Knappar, hjul, fäst och magisk fyll (ägaren 2026-11-21: «topp, kör på detta»)

Underlag: projektdokumentet `claude/plan-verktyg-fast-magisk-fyll-2026-11-21.md` och skissen «O-Tid ritläge – knappar och hjul»
(artifact ae28b9a3-…, sex artboards: skrivbordet, hjulet, mobilen, processen, mus/tangenter, kontextraden). Principer: verktyget
stannar kvar; siffror byter symbol, bokstäver verktyg; tryck byter, håll lånar; högerklick är alltid hjulet, Esc alltid avbryt.

- [x] V1 Spalten bara verktyg i fyra grupper (Rita, Fyll, Forma, Granska); kontextraden vid det markerade (bara det som går,
  först «Byt till» vald symbol); Senaste-raden överst med 1–8 (byter symbol, inte verktyg); statusradens brytare Fäst/Vinkel/Glapp;
  nya förval F fyll, G koppla ihop, E rektangel, T fäst, ⇧␣ gör igen, håll Q = tillfälligt Markera, Alt+1–6 normens grupper
  (sparade egna tangenter behålls); hjulet med fasta platser (N Markera, NO Rita, O Rektangel, SO Fyll, S Gör igen, SV Klipp,
  V Punkt, NV Notis), snärt med högerknappen, symbolerna i listan bredvid.
- [x] V2 Magisk fyll steg 2: hörn som inte möts (förlängningarnas skärning), längre rak förlängning och brygga mellan ändar upp
  till Glapp (förval 4 m, [ ] 2/4/8/15 m), bryggorna högst ~20 % av omkretsen, orange streckade i förhandsvisningen, Alt+klick exakt.
- [x] V3 Fäst: punkt/linje/skärning med ihåliga markörer, ~10 px mus/22 px finger, synliga objekt (också låsta), T och håll Alt,
  förval på för sprintnormen; i Rita, Rektangel, Cirkel, Lägg till punkt och när punkter flyttas.
- [x] V4 Dra över flera rutor (och ⇧+klick) blir en yta; reserven för röriga ställen (bild med slutna glapp, tillbaka till linjer
  med punkterna fästa på grannlinjerna), i Workern med tidsgräns; mobilen: första trycket visar, andra fyller.
- [x] V5 Följ kant (håll ⇧ i Rita), vinkellås (håll ⌘/Ctrl, 0/45/90° mot förra sträckan eller kanten), «Visa ofyllda rutor» (⇧§).
  Mätning: kvarter på Älvsjö–Solberga i Mapper och O-Tid – **ej gjord** (byggt 2026-11-21, inte sett i webbläsare).
- [x] V6 Text (ägaren 2026-11-22: «låter topp»). Som Mapper/OCAD: storlek, färg och typsnitt hör till textsymbolen, objektet
  har text, plats och vinkel. Textverktyget (B) i Rita-gruppen: klick, skriv i ett fält på kartan, Enter/Esc, vald textsymbol
  (1–8 fungerar). Dubbelklick på text i Markera redigerar; kontextraden: Redigera text, Byt textsymbol, Vrid. «Ändra
  textsymbol» (högerklick i symbolpanelen): typsnitt, storlek i mm, färg ur kartans färger, fet/kursiv, justering, vit kontur;
  gäller alla texter med symbolen; «Duplicera som ny symbol». Skrivs tillbaka till .xmap och syns rätt i Mapper; saknat
  typsnitt ersätts i webbläsaren.
- [x] V7 Fyll över (ägaren 2026-11-23, Liljeholmen och Gröndal): brytaren «Fyll över ytor» (⇧G, förval på för sprint) räknar
  rutan bara av linjer och hårda ytor (hus, vatten, oframkomligt) och klipper den nya ytan ur markytorna under (borttagna när
  helt täckta, restbitar under normens minsta yta bort), i samma ångringsbara grupp; röd skraffering och «Fyller över 3 ytor».

- [x] V8 Symbolerna efter sprintnormen (ägaren 2026-11-23: «husen blev helt svarta … trappa är fel liksom många andra symboler»,
  «hela symboluppsättningen från sprintnormen i valen»; migration 0144). Granska › «Symbolerna mot ISSprOM 2019-2»: kartans
  symboldefinitioner mot normens tabell ur O-Map Wiki (`symbol-norm.ts`, `issprom-symbols.ts` med alla normens nummer och källa)
  och saknade normsymboler; ägaren rättar (per symbol, alla, lägg till saknade; skrivs i nya kartversioner, bara Mapper).
  «Lägg kant runt husen» (Granska, kontextraden, efter Fyll och vid import/grundkarta när 521 saknar egen kant och 521.1 finns):
  kant runt sammanhängande hus utan gemensamma väggar. O-Tids sprintmall med alla normens symboler (521 svart 50 %, 214 35 %,
  501.1 0,18 mm). Sprintkartor: 520 bara på småhustomter, inga vägar som linjer. Panelen «Rätta efter sprintnormen» rättar en
  befintlig karta utan ny inläsning: symbolerna, kant runt husen, Förenkla trappor och 520 kring flerbostadshus, med antal per steg.
- [x] V9 Sprintkartor utan kärr i bebyggt och stigar i vägar (ägaren 2026-11-23: «kärr och bäckar inte skapas i områden som verkar
  bebyggda … stigar mitt i vägar?», «trapporna har ingen avgränsning på sidorna och har inte färg?»): kandidatradens kryssruta och
  reglage (förval på, 25 m), stegen 5–7 i «Rätta efter sprintnormen» (kärr och bäckar i bebyggt, stigar i vägar, små kantringar),
  trappan och de andra måtten som wikin inte anger som i Mappers ISSprOM 2019-2.
- [x] V10 Lugnare ritläge (ägaren 2026-11-23: «stressande att denna meny kommer upp varje gång», «förenkla mer … går att göra en gång»):
  raden vid det markerade bara med inställningen «Visa åtgärdsraden vid det markerade» (tangentdialogen, av som förval; i telefonen
  alltid, smal nederst), annars högerklick/hjulet, tangenterna och «Åtgärder ▾» i statusraden, de vanligaste först (Byt till,
  Duplicera, Ta bort); Förenkla/Förenkla mer stegvis (×1,6 per tryck från förra, tak 0,8 mm), kurvor behålls, ytor korsar inte
  sig själva och krymper inte under normens minsta yta; glesare och mindre punkthandtag när de är täta.
- [x] V11 Trappan över ytorna, dubbletter och stora ytor (ägaren 2026-11-23: «brunt 30 i trappa ska ligga över andra ytor»,
  «mörkgröna ytor ligger trippelt», «ytorna inte sitter ihop i superstora delar … ganska stora ok», «typ hav får gärna vara
  större»): trappans band i en egen brun 30 % ovanför alla ytfärger, grundkartans kapslade grönt utan kopior, «Ta bort dubbletter»
  och «Dela stora ytor» (steg 8–9 i Granska), och en gräns per norm och symbol för ytor som O-Tid skapar (vatten delas aldrig).

## [ ] Steg L – Lagring: gränser, städning och arkiv (ägaren 2026-11-13)

Underlag: `claude/plan-lagring-och-backup-2026-11-13.md` och ADR-0224. Delas i leveranser i den här ordningen.

- [x] L1 Egna gränser per konto (kartlagring och laserrutor) och superadmins lista över konton nära gränsen (migration 0118).
- [x] L2 Vad som tar plats: kontosidan visar använt utrymme per kartprojekt och slag (grundfil, laserkörningar, underlag),
  störst först; superadmin ser samma uppdelning för ett konto.
- [x] L3 Rensning: "Ta bort äldre körningar" per projekt (den senaste klara behålls); resultatfiler från misslyckade och
  avbrutna körningar tas bort automatiskt; en körning som föll på serverns fel (minne, lagring) räknas inte mot laserkvoten.
- [x] L4 Senaste öppning sparas per kartprojekt (förutsättning för "orört" i ADR-0224; migration 0119).
- [ ] L5 Arkivet, första delen: laserkörningars äldre resultatfiler till objektlagring, först bara loggat, sedan påslaget;
  återhämtning när projektet öppnas (ADR-0224 beslut 5–7 och 9). **Byggt 2026-11-15** (migration 0123, `OTID_ARCHIVE_*`,
  skarpare regler och utrymmesregel enligt ADR-0224 tillägget). Kvar hos ägaren: bucket och nycklar, köra `log` några dagar,
  sedan `on`; därefter bockas steget av.
- [ ] L6 Arkivet, resten: underlag, hela vilande projekt, klubbarkivet och gamla tävlingars kartfiler; "Arkivera nu" och
  "Håll aktivt"; kvoten för arkiverat innehåll efter ägarens besked.

Backupen utanför servern (Storage Box med restic) är drift, inte kod: stegen står i docs/drift.md och i underlaget.

## [ ] Steg B – Bingoorientering och Sänka skepp (ägaren 2026-11-15)

Ungdomarnas vinterträning tisdag 2026-11-17. ADR-0225.

- [x] B1 Rutnät per grupp i banläggningens träning (område, rutstorlek, eget område) och utskrift med rutornas namn.
- [x] B2 Telefonen per tävling (Bingo eller Sänka skepp), synlig på startsidan bara den dagen, anmälan på plats utan konto.
- [x] B3 Bingo med GPS: rutor, sträcka, glapp, pling, fickläge, kö mot servern, topplista och ledarens tabell och spår.
- [x] B4 Sänka skepp: egna skepp per löpare, skott med en position, poäng, topplista och ledarens skott på kartan.
- [x] B4b Sänka skepp som lagspel: gemensamma och egna skepp per grupp, prickar för andras skott (tillägg i ADR-0225).
- [x] B6 Virtuella kontroller (ADR-0226): vanlig bana, poängbana och duell eller lag; stämpling automatiskt eller med knapp.
- [ ] B5 Provat i skogen med Android och iPhone (ägaren, tisdag 2026-11-17).

## [ ] Steg A – O-Tid som app: GPS med låst skärm och livebevakning (ägaren 2026-11-16)

Plan: projektets dokument `claude/plan-app-och-livebevakning-2026-11-16.md`. Appram runt befintliga sidor med bakgrunds-GPS.
Deltagaren ser som förval varken karta eller egen position, men tid ute och "kontakta ledaren". Arrangören väljer per
aktivitet om andra deltagare syns, med eller utan karta. Barns positioner syns bara för ledare och arrangör, med
vårdnadshavarens samtycke och automatisk radering. Kräver en ADR före A1.

- [ ] A1 Appen och bakgrunds-GPS (Bingo, Sänka skepp och virtuella kontroller med låst skärm; lokal kö med kvittens).
  ADR-0227 och ägarens beslut i `claude/plan-app-beslut-2026-11-16.md`. Skrivet 2026-11-16: `apps/mobile` (Capacitor, modulen
  `OTidTracking` för Android och iOS) och webbens väg genom appen i Bingo och virtuella kontroller. Kvar: deltagarvyn sparad i
  telefonen (start utan nät). Förberett 2026-12-01 (obyggt och oprovat, provlistan i `docs/app.md`):
  - [ ] A1a Appen ut i TestFlight och Googles stängda test: version 1.0.0, ikon och startbild, svenska behörighetstexter,
    steg för steg i `docs/app.md`. Kvar: bygga i Xcode och Android Studio på ägarens dator, ladda upp, 12 testare i 14 dagar.
  - [ ] A1b Godkännande av spårningen varje pass och maxtid 2,5 timmar (ägaren 2026-12-01, ersätter «sluttid + 60 minuter»):
    inget sparat «ja», GPS och magnetometer startar först efter Godkänn; maxtiden på ett ställe (`TRACKING_RULES`) i
    webbläsaren, appen och servern; stopp när arrangemanget avslutas; spåret bort efter 7 dagar (pass från 2 december).
    Byggt och testat i webben och på servern; appens del oprovad.
  - [ ] A1c Bluetooth-avläsning i appen: Reader BT och kvittoskrivaren genom `@capacitor-community/bluetooth-le` bakom
    samma gränssnitt som Web Bluetooth, så att «Anslut Reader BT» finns på iPhone utan Bluefy. `untested` i stödmatrisen.
    USB-stationer går inte på iPhone (Apple släpper bara fram MFi-certifierade tillbehör); på Android går USB redan i Chrome.
  - [ ] A1d Magnetstämpling (prov): magnet vid kontrollen mot telefonen i fickan, räknas bara inom kontrollens GPS-område.
    Detekteringen i `packages/domain`, magnetometern i `OTidTracking`, ledarens val «Med magnet» med tröskel, mätsidan
    `/magnetprov`. Kvar: prova magneter och telefoner, pipet med låst skärm på iPhone (kanske bakgrundsläget `audio`, ett beslut).
- [ ] A2 Ledarens karta, kvar i skogen med senaste position, larm, "kontakta ledaren" och "jag behöver hjälp"; samtycke och radering.
  Livebevakning för ledare, tränare och åskådare enligt inställningen (deltagaren väljer delning: delar inte, bara ledare,
  alla inloggade, alla åskådare; lägsta nivån av arrangörens tak, vårdnadshavarens samtycke och deltagarens val; larmen
  till träningens ansvariga ledare). Inte byggt.
- [ ] A3 Arrangörens val för deltagarvyn (karta, egen position, andra deltagare med eller utan karta). Barn ser som förval
  ingen karta och ingen egen position.
- [ ] A3b Spåranalys efteråt: vägvalen på träningens karta för deltagaren och ledaren. **Ägarens beslut 2026-12-01:**
  ledaren kan spara ett pass för analys. Deltagaren väljer i sina kontoinställningar om hans eller hennes spår får sparas
  och delas (ett stående val som går att ändra); bara spår från den som tillåter det kan sparas av ledaren, övriga raderas
  efter 7 dagar som i dag. Själva spårningen godkänns ändå varje gång (beslutet 2026-12-01 ovan). Öppet: hur valet görs
  för barn (målsman). Inte byggt.
- [ ] A4 Live på tävling med fördröjning för publik och speaker, per klass.
- [ ] A5 (senare) Garmin Connect IQ och Apple Watch.

## [x] Steg G – Gafflingarna i banläggningen: arbetsflödet och nycklarna (ägaren 2026-11-21)

Översyn och beslut: projektets dokument `claude/gafflingar-oversyn-2026-11-21.md`. Före Stockholm by Night 9 december.
Ägarens beslut 2026-11-21: «Ordna nycklarna» får köras också efter tryck, med bekräftelse och lista; en publicerad startlista
låser nycklarna; tas en gren bort ur en gaffling med två grenar försvinner gafflingen, med fler försvinner sista bokstaven
(nycklarna packas i utkast). Tillägg i ADR-0175 (2026-11-21).

- [x] G1 Editorn: Klar fortsätter efter mötespunkten, efter Ta bort står man kvar i grenen, befintliga kontroller på banan går
  att lägga in (varning för samma kontroll två gånger i rad), Ta bort gafflingen behåller gren A, Delete på gaffelkontrollen
  frågar, sträckor i flera grenar, inre gaffling som möts med den yttre, varning för tomma grenar och lika varianter,
  MCP-översiktens sträckor per variant.
- [x] G2 Nycklarna: utkast och lås per bana (lås av tryck med variantkod, tilldelade varianter eller publicerad startlista,
  eller för hand), packade bokstäver i utkast, «Ordna nycklarna» med förhandsvisning, översättningen och bortvalen följer
  med vid Överför till tävlingen, E2E-test för hela flödet.

## [ ] Steg M – Förrådet: kartinnehåll i objektlagringen, servern som mellanlager (ägaren 2026-11-21)

Servern låg nära 80 % disk fast bara ägaren arbetade, och fler ska bjudas in. ADR-0229: objektlagringen (samma S3 som
arkivet) blir förrådet för allt kartinnehåll och serverns disk ett mellanlager med tak som superadmin ändrar.

- [x] M1 Förrådet och mellanlagret: `OTID_STORE_MODE` (off som förval), nytt innehåll uppladdat och kontrollerat innan det
  räknas som sparat, `stored_in`/`last_used_at`/`regenerable` (migration 0133), mellanlagret med tak och utträngning,
  backupen hoppar över förrådet, gränserna på superadminsidan (kontots återskapbart, mellanlagrets tak, totalgränsen),
  kontots förval 5120 MB. Kvar hos ägaren: slå på enligt docs/drift.md "Förrådet och mellanlagret".
- [x] M2 Tävlingars och träningars kartor spikas fast i mellanlagret från dagen före till dagen efter (markeringar i
  `/cache/.pinned`, hämtning var 5:e minut, spikat direkt vid uppladdning, egen gräns 3 072 MB som bara varnar, läget på
  superadminsidan). Ingen migration.
- [x] M3 Befintligt innehåll flyttas ur PostgreSQL i omgångar nattetid (kl. 01–06, 2 048 MB per varv, aldrig på tävlingsdygnet,
  delarna kvar 24 h, arkivet L5 avstängt med förrådet i bruk), `map-store migrate-now` och «Flytta nu», bort med
  `backups/map-content` för det som flyttats, timdumparna 12, VACUUM FULL efteråt enligt docs/drift.md. Ingen migration.
- [x] M4 Recept för återskapbart underlag; gräns per konto för återskapbart (äldst använt bort först, skydd för projekt
  öppnade de senaste 3 dygnen och projektets senaste klara laserkörning); borttagning ur förrådet efter 90 dagar orört.
  Migration 0139 (`recipe`, `evicted_at`, `stored_in = 'GONE'`), borttagning direkt efter sparandet och var 5:e minut, aldrig på
  tävlingsdygnet, «Återskapa» i projektet (laser utan laserkvot, bilder hämtas om), kontosidan och superadmins inställning för orört.
- [x] M5 Larm via mejl till superadmin (också förrådet och geo-servern, högst ett per 6 timmar, med "löst"), flera superadmin
  (`superadmin.mjs list`, dokumenterat), docker-städning som ett steg i `deploy/update.sh`, hälsokontrollens varningar skilda från fel.
  Migration 0142 (check-villkoren för larmsorterna).
- [x] M6 Rå laserdata (ägaren 2026-11-22): LAZ sparas aldrig efter körningen. Rutan «Spara även rå laserdata åt mig» före
  körningen lägger en zip i förrådet med en hämtningslänk (försignerad, direkt från förrådet) som gäller 7 dygn, visas i
  körningen och i ett mejl, tas bort automatiskt och räknas inte mot någon kvot. En rad om Lantmäteriets villkor vid rutan.
  Byggt (migration 0140, geo-arbetarens version 41); kvar hos ägaren: ny geo-avbildning och gärna livscykelregeln i docs/drift.md.
- [x] M7 Klubbarkivet räknas mot klubben (ägaren 2026-11-22): egen kvot per klubb (förval 2 GB eget material), allt i
  klubbarkivet (också automatisk arkivering av klara träningar) räknas mot klubben, kopior räknas inte dubbelt (sha256),
  ändringar i en kopia mot det egna kontot. Ledare och administratörer ser klubbens lagring på klubbsidan och får besked vid
  80 %; superadmin höjer per klubb. Befintligt klubbarkiv byter till klubbens kvot (bara registret). Byggt 2026-11-22
  (migration 0141, tillägg i ADR-0229).
- [ ] M8 (senare, efter mätning) Direktuppladdning från webbläsaren till förrådet och raster som COG som läses direkt ur
  förrådet med intervallanrop. Underlag: projektets dokument `claude/plan-tungt-direkt-till-arkivet-2026-11-22.md`.

## [x] Steg F – Form och layout: Kartbladet (ägaren 2026-11-28)

Översyn och skisser: projektets dokument `claude/oversyn-layout-och-form-2026-11-28.md` och
`claude/oversyn-layout-del2-risker-2026-11-28.md` (designduken «O-Tid – form och layout, skisser 2026-11-28»). Tillägg i
ADR-0170 beslut 2 (2026-11-28). Ägarens beslut 2026-11-28: riktningen gäller; bilden behöver inte vara en karta och egna
bilder får synas för alla; en bild över hela kartan visas först efter tävlingen; telefonen ska vara tät och förbereda appen
(steg A); allt byggs nu, också tävlingsdagens delar, så att hela sidan har samma känsla. Kart- och banläget ändras inte i
uppbyggnad.

- [x] F0 Klubbytans flikar i telefonen: orden hamnade på varandra på pekskärm (flikarna krympte till 44 px).
- [x] F1 Skalen som egna layouter: publikt, inloggat och arbetsläge. Datorn: vänstermeny med ikoner (Hem, Kartor, Banor,
  Träningar, Klubb), ikonremsa i mellanbredd, hjälp, språk och konto nederst. Telefonen: sidhuvud med bakåtplats, «+» och
  kontobild, samma flikrad, hänsyn till skärmens kanter i skalet. Inne i ett arrangemang ersätter stegen menyn.
- [x] F2 Den täta raden, datumbrickan och bildrutan: Mina kartprojekt och klubbarkivet (Mitt O-Tid tas i F4). Inga knappar
  per rad. Datum som «ons 9 dec». Långa namn bryts och kapas till två rader.
Överenskommet läge 2026-11-28 (ägaren efter nya skisser: «toppen, bygg detta … bygg tills det är helt klart»): riktlinjerna
står i `docs/form.md`. Ordbilden är loggan och «o-tid» i Poppins Bold; menyn och flikraden markerar aktiv sida med linje,
ringen finns bara i loggan och i banans steg. Delstegen nedan ersätter den första uppdelningen (F3–F7).

- [x] F3 Grunden: färger, typskala och knappar enligt `docs/form.md` (vitt innehåll, linjeknapp som förval, lila
  huvudknapp uttryckligen), ordbilden, linje i menyn och flikraden, och de gemensamma byggdelarna (definitionsruta,
  avsnittsrubrik, flikar, avsnittsmeny, märken och status, tabell). Genomgång av alla knappar utan angiven sort.
- [x] F4 Inloggade sidor enligt skisserna: Mitt O-Tid (i dag, Fortsätt där du var, Kommande, senaste kartorna, klubbarna;
  tomt konto med Kom igång), Träningar och tävlingar som egen sida, att skapa som handling, Kartor som bildrutor,
  kartprojektets sida och Mitt konto med avsnittsmeny, träningens sida i arkivet, klubbsidans huvud.
- [x] F5 Bilder: valfri bild på klubb, arrangemang och kartprojekt (uppladdning med beskärning, samma gränser som
  nyhetsbilderna, ADR-0230), miniatyr för kartprojekt, regeln om hela kartan först efter tävlingen.
- [x] F6 Publika sidor enligt skisserna: startsidan, tävlingssidan (definitionsruta och rutnät, före och efter),
  resultat, sträcktider, startlista, live, kartbanken, inloggning och textsidorna.
- [x] F7 Arrangemanget och tävlingsdagen enligt skisserna: arbetsytans steg med ringarnas tre lägen, stegens sidor,
  tävlingsdagens kontrollvy, avläsningen (också det fristående skalet), speaker, sekretariat och start, i dator och telefon.
- [x] F8 Arbetslägena och slutgenomgång: banläggningen och kartredigeraren får knapparnas, fältens och typens form;
  genomgång av alla sidor mot `docs/form.md` i de bredder som står nedan; hela testsviten.
- [x] F9 – Förstasidan: två block, nytt, de tre delarna (ägaren 2026-11-29, variant A «Två block», skisserna E01/E02 ersätter
  D01/D02; ADR-0170 tillägg 2026-11-29). Överst det lila blocket «Banor, kartor och tid» med Skapa konto/Logga in (inloggad: Till
  Mitt O-Tid) och det som händer (gult «Pågår nu»/«I dag», annars ljust «Nästa» och «Senaste resultat»), Nytt med «Alla nyheter»
  (`/nytt`), de tre delarna med skärmbilder (`pnpm startbilder`), Kommande och Genomförda. Sök som litet fält i sidhuvudet, till
  tävlingslistan (`/?q=`, `/?visa=alla`). Bildspelet borttaget.

Prov i varje delsteg: 390 × 844 och 360 × 640 px, 700, 900, 1100 och 1280 px, 130 % textstorlek och engelska.

## [ ] Steg T – Tryckläget: tryckarens länk (ägaren 2026-11-30, ADR-0231)

Den som trycker kartorna får en länk och en kod utan konto och en pedagogisk vy som känns igen från OCAD. Han ändrar bara det
som hör till trycket (färgerna och kartsymbolernas mått) och skapar PDF:erna själv; layout, skala, loggor och banor rörs inte.

- [x] T1 – Färgerna (2026-11-30): «Skicka till tryck» på utskriftssidan (ögonblicksbild av klara tryckjobb, länk och kod en gång,
  «Öppna e-post», läget, tryckarens PDF:er, «Använd tryckarens färger i tävlingen», stäng av). Tryckarens sida `/tryck#<nyckel>`:
  koden, färgtabellen som i OCAD (Nr, före, efter, namn, C M Y K, ljushet; banans violett först), förhandsvisning före/efter,
  sparas automatiskt, «Skapa PDF» och «Ladda ner». Sparade tryckprofiler (klubbens eller kontots): «Öppna profil…», «Spara»,
  «Spara som…»; arrangörens lista med «Använd i tävlingen» och «Ta bort». Migration 0153.
- [x] T2a – Symbolernas mått (2026-11-30): fliken «2 Symboler» (motorn ur grenen `symbolmatt`, `print-symbols.ts`): lista som
  OCAD:s symbolfönster, redigeringsruta per typ, förhandsvisning och PDF med måtten, i de sparade profilerna. Benämningarna och
  rastrets avstånd (mitt till mitt) ska bekräftas mot förbundets OCAD.
- [x] T2b – Punktsymboler, streck och dubbellinjer m.m. (2026-11-30, ADR-0231 beslut 11): punktsymbolernas element (linjebredd,
  diameter) och «Förstora/förminska»; linjens strecklängd, mellanrum, ändlängd och gruppens mellanrum, dubbellinjen, ramen,
  avståndet mellan symbolerna längs linjen och deras element; en rad om varför en symbol inte kan ändras; «Banan» (linjebredd för
  banans linjer och ringar, `courseLineScale`, bara ritningen); «Papper» i färgfliken (`paper`); PDF med bara fram- eller baksidor.
- [ ] T2c – Det som återstår: provbit av symbolen i listan och hopp till ett ställe i kartan där symbolen finns; linjens hörn-,
  start- och slutsymboler; text; e-post från servern.

## [x] Steg R – Tävlingskvällen: rättningar efter översynen inför Stockholm by Night (ägaren 2026-12-01)

Översyn och fynd: projektets dokument `claude/oversyn-infor-sbn-2026-12-01.md`. Före Stockholm by Night 9 december.

- [x] Reservkartor per klass i gafflade klasser, i de varianter nästa efteranmälda får; kvittot visar varianten (ADR-0213 tillägg).
- [x] «Flytta starttider» flyttar klassens lottning (masstart, platser, vakanser).
- [x] Utskriften jämför variantens kontroller med tävlingens (`VARIANT_DIFFERS`); publicerad startlista låser nycklarna på servern (ADR-0175 tillägg).
- [x] Avläsningen: kort session förnyas medan stationen används (ADR-0205 tillägg), tidsgränser, inloggning i ny flik, skärmen tänd.
- [x] Servern: tävlingsspärr för laserkörningar (ADR-0219 tillägg), inloggade åskådare till publikens instanser (ADR-0177 tillägg), minnestak och OOM-ordning, 503 vid full disk, hälsokontroll varje minut, «Tävlingskväll» i docs/drift.md.
- [x] «Betald på plats» (valfritt per tävling, Inställningar → Betalning på plats) och «Tillagda i O-Tid (för fakturering)» under Resultat → Efterarbete med CSV (ADR-0170 tillägg, migration 0156).
- [x] Avanmälda före tävlingen: före anmälningsstoppet stryks, efter blir återbud (ska betala), val per löpare i Eventor-granskningen, panelen «Avanmälda före tävlingen» under Anmälda, «Återbud (ska betala)» under Resultat, anmäld igen kan återställas (ADR-0170 tillägg 2026-12-05, migration 0158).
- [ ] Provas av ägaren: i webbläsare och på telefon (avläsning, ny flik, skärmlås), provtryck av SBN-kartorna, Caddy och minnestaken på servern.
- [ ] Kvar: eget reservantal per klass; nyckellås också vid hel dokumentsparning, .ppen-import och återställd version; tävlingens «Första start» följer inte «Flytta starttider».

## [ ] Steg S – Slå ihop sprintkartor till ISSprOM 2019-2 (ägaren 2026-12-03)

Kartorna kring Älvsjö, Långbro och Fruängen ska bli en karta i ny norm. Förberett (sammanslagningen görs inte nu); plan i
projektdokumentet `claude/plan-sla-ihop-sprintkartor-2026-12-03.md`, beslut i ADR-0219 tillägg 2026-12-03.

- [x] Kartfiler (.ocd, .omap, .xmap) som källa i «Läs in vektorfil» (`mapFileSource`): klipps till en etapp, ingen sprintrensning eller husmask, trappor som de är ritade.
- [x] Symbolöversättning ISSOM/äldre ISSprOM → ISSprOM 2019-2 (`symbol-crosswalk.ts`); höjdlagren av som förval (kurvorna ur lasern).
- [x] Skarvfogning mellan etapper (`seamPlan`, `useMapProjectSeams`): linjer, ytor och dubbla punkter, ett ångrasteg.
- [x] Guiden «Slå ihop kartor» (8 steg) under Grundkarta, revideringsdatum per etapp ur kartans år.
- [ ] Provas av ägaren med de riktiga kartorna; kvar: förhandsvisning av skarvarna i kartan, översättningstabell som går att ändra i O-Tid.

## Efter målet (inte nu)

Ordningen bestäms av ägaren efter piloten. Kandidater: inloggning med Google
eller Eventor, självanmälan till träningar, resultat tillbaka till Eventor,
flerdagarstävlingar, deltagarkonton med egna resultat, avgifter och betalning,
engelska, GPS-följning (V2 i CODEX_BRIEF).

- Jaktstart (flyttad från steg 9): kräver resultat från flera etapper (etapptävling), som modellen inte har ännu.
