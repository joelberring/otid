# ADR-0227: O-Tid som app – GPS med låst skärm

- Status: Accepterad (ägaren 2026-11-16, tillägg 2026-12-01). A1 är under bygge; inget i den inbyggda delen är provat på en telefon.
- Datum: 2026-11-16
- Underlag: projektets dokument `claude/plan-app-och-livebevakning-2026-11-16.md` och
  `claude/plan-app-beslut-2026-11-16.md`.
- Förhållande till äldre beslut: häver parkeringen av deltagarappen i ADR-0168 beslut 2 för det här syftet och ersätter
  ADR-0151:s upplägg (separat Androidapp med konto). Principerna därifrån som behålls står under beslut 3.

## Kontext

Bingo, Sänka skepp och virtuella kontroller (ADR-0225, ADR-0226) körs i webbläsaren. Webbläsaren ger inga positioner när
skärmen är låst, så telefonen måste hållas tänd i handen. Ägaren vill ha en riktig app för iPhone och Android som följer
positionen med låst skärm, och senare livebevakning för ledare (steg A2–A4).

## Beslut

### 1. Ett skal runt den befintliga webben (mellanläget)

- En app, `apps/mobile`, byggd med Capacitor för iOS och Android. Den öppnar O-Tids publika adress i en webbvy; sidorna
  ligger kvar i `apps/web` och uppdateras med servern, utan ny granskning i butikerna.
- Appen är deltagarens: man går med i ett arrangemang med QR-kod eller kort kod och namn, som i dag. Inga konton i appen.
- Deltagarvyn ska gå att köra utan nät efter att deltagaren gått med. Loppet och arrangemangets data sparas redan i
  telefonen (ADR-0225); sidan själv sparas i telefonen i ett senare delsteg av A1 (se «Återstår»).
- Webbversionen i webbläsaren finns kvar oförändrad som reserv, med tänd skärm.

### 2. En inbyggd spårningsmodul med ett litet kontrakt

Modulen heter `OTidTracking` och nås i webbvyn som `window.Capacitor.Plugins.OTidTracking`. `apps/web` får inget
Capacitor-beroende; den läser bryggan om den finns och använder annars webbläsarens `navigator.geolocation`.

| Metod | Innehåll |
|---|---|
| `requestPermission()` | Ber om platstillstånd. Svar `{ location: "granted" \| "denied" \| "prompt", precise: boolean, notifications: "granted" \| "denied" \| "prompt" }`. |
| `start({ sessionId, stopAtMs, title, text })` | Startar spårningen för ett lopp. `sessionId` är loppets `runnerId`. Kräver att appen syns. Svar `{ lastSeq }`. Samma `sessionId` igen fortsätter journalen. |
| `stop({ sessionId })` | Stoppar spårningen. Journalen ligger kvar. |
| `status()` | `{ tracking, sessionId, lastSeq, stopAtMs, stoppedBy }` där `stoppedBy` är `null`, `"user"`, `"deadline"` eller `"system"`. |
| `read({ sessionId, afterSeq, limit })` | Punkter ur journalen efter `afterSeq`, högst `limit` (högst 2000). Svar `{ fixes, lastSeq }`. |
| `post({ url, body })` | Skickar `body` (JSON-text) med POST från den inbyggda sidan, med `Origin` satt till appens serveradress. Svar `{ status, body }`. Bara adresser under appens serveradress. |
| `signal({ kind })` | `"ok"`: kort vibration och ljud, även med låst skärm. |
| `purge({ sessionId })` | Tar bort journalen. Anropas av webben först när servern har kvitterat loppets sista version. |
| händelsen `fix` | En punkt, direkt när den kommer. |
| händelsen `stopped` | `{ sessionId, stoppedBy }`. |

En punkt: `{ seq, latitude, longitude, accuracyM, t, receivedAt }`. `seq` börjar på 1 och ökar med ett per punkt inom
loppet. `t` är positionens egen tid (GPS-tiden) i millisekunder, `receivedAt` telefonens klocka.

Kontraktet har `formatVersion: 1` i `status()`. Webben måste klara en äldre app, och appen en nyare webb: okända fält
ignoreras, och saknas bryggan eller en metod faller webben tillbaka på webbläsarens väg.

### 3. Journalen är källan; webben räknar

- Varje punkt skrivs till en journal på telefonens disk innan den lämnas till webbvyn. Journalen överlever att appen
  stängs av systemet och att telefonen startas om.
- Spelets regler ligger kvar i `packages/domain` (`bingoStep`, `judgePunches`). Webben spelar upp journalen: efter ett
  avbrott läser den punkterna efter den senaste hon räknat och räknar ikapp. Samma punkter ger samma lopp.
- Loppets läge skickas som i dag, hela läget tills servern kvitterat (ADR-0225). I appen går anropet genom `post`, eftersom
  Android stryper webbvyns egna nätanrop efter några minuter i bakgrunden.
- Journalen tas bort först när servern har kvitterat (AGENTS.md). Den ingår inte i telefonens automatiska säkerhetskopia.
- Från ADR-0151 behålls: start bara efter uttrycklig handling i synlig app, synlig notis under spårningen, inget generellt
  bakgrundstillstånd, ingen tyst omstart av platsinsamling, och avslag eller avstängd plats visas som att appen inte spårar.

### 4. Tillstånd per plattform

- iOS: «När appen används» med bakgrundsläget `location`. Inte «Alltid».
- Android: förgrundstjänst av typen `location` med fast notis. Inte `ACCESS_BACKGROUND_LOCATION`. Android 13+ ber om
  notistillstånd; utan det går spårningen men notisen syns inte i listan.

### 5. Maxtid

Spårningen stängs av sig själv vid `stopAtMs`. ~~Webben sätter den till arrangemangets sluttid plus 60 minuter (ägaren
2026-11-16), och utan sluttid till fyra timmar efter start.~~ Ersatt 2026-12-01: högst 2,5 timmar från passets start, och
stopp när arrangemanget avslutas (se tillägget 2026-12-01). Gränsen ligger i den inbyggda modulen så att den gäller utan
nät och även om webbvyn inte kör.

### 6. Delning och bevakning (A2–A4, inte byggt i A1)

Beslutat av ägaren 2026-11-16, byggs i A2 och A3:

- Deltagaren väljer delning: delar inte, bara ledare, alla inloggade, alla åskådare. Lägsta nivån av arrangörens tak,
  vårdnadshavarens samtycke och deltagarens val gäller. Förval «Bara ledare» på ungdomsträning, annars «Delar inte».
- Vilka ledare som ser livekartan ställs in per arrangemang (förval: ansvariga ledare och övriga ledare på arrangemanget).
  Varje öppning loggas. Larmen går bara till de ansvariga ledarna.
- «Jag behöver hjälp» skickar positionen även för den som inte delar. Inget sms.
- Spår raderas efter 7 dagar som förval, även i säkerhetskopian och arkivet.
- Före första användning med barn: konsekvensbedömning, biträdesavtal med klubben, samtycke från vårdnadshavare.

A1 ändrar inte vad servern lagrar: loppets läge och spår sparas som i ADR-0225. A1 provas med vuxna.

### 7. Utgivning

Personligt utvecklarkonto hos Apple och Google, knutet till ägaren. Googles stängda test (12 testare i 14 dagar) gäller.

## Konsekvenser

- Två nya byggkedjor (Xcode och Android Studio) som inte körs i CI. `apps/mobile` är med i arbetsytan för lint och
  typkontroll av sin TypeScript, men Kotlin och Swift byggs bara på ägarens dator.
- Ändringar i `OTidTracking` kräver en ny appversion; allt annat följer servern.
- Webben har två vägar för position. Webbläsarens väg ska bete sig exakt som före A1.

## Tillägg 2026-11-16 – första bygget

- `apps/mobile` finns med Capacitor 8.6.2 och modulen i Kotlin och Swift. Koden är **obyggd och oprovad**: varken Android-
  eller iOS-bygget går att köra utanför ägarens dator. Bygge och provlista står i `docs/app.md`.
- Arrangemang har ingen sluttid i O-Tid (bara datum och första start). Maxtiden är därför fyra timmar efter loppets start
  tills ett fält för sluttid finns; då gäller sluttid plus 60 minuter. (Ersatt 2026-12-01: högst 2,5 timmar.)
- Androids säkerhetskopia är avstängd för hela appen, inte bara journalen, eftersom webbvyns lagring också har positioner.
- `start` avvisas vid ungefärlig plats. På iOS används inte `title` och `text` (ingen notis; systemets blå markering visas).
- `server.url` får bara vara schema och värd; med en sökväg kopplas bryggan inte in på Android.
- Öppet: om plinget hörs med låst skärm på iOS (kan kräva bakgrundsläget `audio`, som i så fall är ett nytt beslut), och om
  webbvyns JavaScript stryps med släckt skärm på Android så att plinget kommer sent. Journalen är hel i båda fallen.

## Tillägg 2026-11-18 – flikrad för inloggade i telefonbredd (förslag B)

Ägaren godkände 2026-11-18 «förslag B»: inloggade O-Tid på telefon ska kännas som en app och ge en väg tillbaka till
huvuddelarna från alla vanliga inloggade sidor, också i appskalet (översynens D3). Ingen ny funktion och ingen ändrad datamodell.

- **Flikraden** (`components/app-tabs/`, `lib/app-tabs.ts`): Hem (`/organizer`), Kartor (`/organizer/map-projects`), Banor
  (`/organizer#lagg-banor`, öppnar panelen Lägg banor), Träningar (`/organizer#dina-tavlingar`, listan Dina tävlingar), Klubb
  (`/organizer#mina-klubbar`, där man också går med i en klubb). Det finns inga egna listsidor för banor, träningar och klubbar;
  inga nya sidor byggdes. Aktiv flik har `aria-current="page"`, accentfärg och fetare text: Hem i navet, Kartor i kartprojekten,
  Klubb i klubbytor och grupper, Träningar i arbetsytan (`/admin/…`), ingen på Mitt konto och superadmin.
- **Var:** de inloggade delarnas layouter (`/organizer`, `/admin`, `/konto`, `/superadmin`) ritar `SignedInTabBar`, som visar raden
  bara för ett inloggat konto (samma sessionskontroll som startsidan). Publika sidor (`/t`, `/g`, `/fest`, listor, startsidan,
  löparlägena) har den aldrig. Inte heller kartredigeraren, banläggningen med undersidor, speakern, stationerna, avläsningen
  eller klubbens utskrift av terminsplaneringen (`appTabsHidden`). Bara under 640 px (sidornas brytpunkt) och inte i utskrift;
  datorvyn är oförändrad (jämförd pixel för pixel i 1280 px).
- **Skärmens kant:** raden har `padding-bottom: env(safe-area-inset-bottom)` (eller Capacitors `--safe-area-inset-bottom`) och
  sidan lika mycket luft nertill. `viewport-fit=cover` läggs inte till: iOS-skalet håller redan webbvyn ovanför hemstrecket
  (`OTidRootViewController`), och i Safari utan `cover` slutar sidan ovanför det. Med `cover` hade alla sidor hamnat under kameran
  i liggande läge. Provas i TestFlight och på Android (kanter, D5).
- **Mitt O-Tid i telefonbredd:** egen låg överrad (loggan som länk till startsidan, sidnamnet, språket, hjälpen, kontot; layoutens
  sidhuvud döljs där), de fyra valen som 2 × 2 med ikon och kort rad, Mina klubbar/grupper/kartprojekt som täta rader med pil,
  «Ny klubbyta»/«Ny grupp» som textknapp i rubrikraden och «Ny här?» längst ned. Superadmin står i kontomenyn i telefonbredd.
  «Till Skapa träning eller tävling» och raden «O-Tid · Arrangör» visas inte i telefonbredd (valet Skapa träning eller tävling
  leder till samma ställe; loggan står i stället).
- Webbändring: kräver serveruppdatering, ingen ny appversion.

## Tillägg 2026-11-18 – tävlingsrad inne i ett arrangemang i telefonbredd

Ägaren godkände 2026-11-18 att flikraden (Hem, Kartor …) under 640 px byts mot arrangemangets egen rad inne i
`/admin/{id}/…`, så att man växlar mellan tävlingens funktioner utan att hamna på Mitt O-Tid. Ingen ny funktion, ingen
schemaändring och ingen ny lagring på servern; datorvyn och bredder över 640 px är oförändrade.

- **Två lägen** (`lib/race-tabs.ts`, ren funktion med tester): Förbereda – Banor, Klasser, Anmälda, Start, Mer. Tävlingsdag –
  Avläsning (`/admin/{id}/readout`), Sekretariat (arbetsytans del Avläsning: kontrollvyn med kvar i skogen, okända brickor med
  direktanmälan och felstämplade), Resultat, Speaker (bara typer med speaker), Mer. «Sekretariat» och «Röd utgång» är samma
  befintliga del, så det finns ingen växel mellan dem. Flikarna tas i ordning bland det typen och rollen har, högst fyra plus Mer:
  Träning och Rogaining får Banor, Deltagare, Publicera respektive Avläsning, Sekretariat, Resultat; Stafett Banor, Klasser, Lag,
  Start; Fest Fest, Publicera respektive Bardisk, Fest. Övningen i mobilen (bingo, Sänka skepp, virtuella kontroller) är en flik på
  tävlingsdagen när den är på (ledarens sida), annars under Mer. Mer har allt övrigt: arbetsytans övriga delar, Avläsning, Speaker,
  Övning i mobilen, Banläggning (eller Kartfel), Personer, Inställningar och «Uppdatera översikten».
- **Behörighet:** raden följer arbetsytans `profileForRole` (funktionären: Start, Sekretariat, Fest) plus avläsningen, speakern och
  banläggningen med banläggningens egen nivå. Övningen kräver administratör. Har rollen ingen flik i Förbereda visas tävlingsdagens.
  Servern prövar som förut varje anrop; inga nya rolltyper.
- **Läget** väljs automatiskt: Tävlingsdag under tävlingsdygnet (ADR-0178, `inRaceDay`), annars Förbereda. Växeln Förbereda |
  Tävlingsdag överst byter, och valet sparas per arrangemang i fliken (`sessionStorage`, nyckeln `otid.raceMode.{id}`).
- **Var:** arrangemangets layout (`app/admin/[raceId]/layout.tsx`) läser rollen med `requireRaceRole` och arrangemangets uppgifter
  (`loadRaceNavigationContext`); utan roll gäller den vanliga flikraden. Arbetsytan anmäler delen som visas och byter del själv
  (osparat stoppar som i sidopanelen). I arbetsytans toppbalk är «‹ Mitt O-Tid» vägen ut; de egna sidorna (kartor till starten,
  import, bingo, etiketter) får överraden «‹ Mitt O-Tid» med namnet och växeln. Banläggningen och stationerna har ingen rad.
- **Avläsningen och speakern:** bara en smal rad nertill med funktionens namn och «Byt funktion» (samma val, lägets flikar först,
  och Mitt O-Tid). Avläsningens skal hämtar rollen och typen från `administrator/navigation` (funktionär eller administratör); utan
  svar visar listan bara Mitt O-Tid. Med ansluten station öppnas valen i en ny flik (steg 35). Beskedet och statusraden är orörda.
- **Ersatt i telefonbredd:** sidopanelens remsa och Meny döljs när raden finns. Mellan 641 och 760 px är remsan och Meny kvar.
- Webbändring: kräver serveruppdatering, ingen ny appversion.

## Tillägg 2026-12-01 – godkännande per pass och maxtid 2,5 timmar (ägaren)

Ägarens beslut 2026-12-01, för att följa regelverket (dataminimering) och inte samla onödig data. Gäller före beslut 5
(«sluttid plus 60 minuter») och tillägget 2026-11-16 (fyra timmar).

- **Godkännande varje gång:** deltagaren godkänner spårningen aktivt för varje pass; inget sparat «ja» gäller nästa gång.
  Före starten visar sidan kort vad som spåras (positionen under passet, i appen också med låst skärm; med magnetstämpling
  också att magnetometern läses och att bara utslagen sparas), vem som ser det (enligt arrangemangets delning: i dag ledarna,
  det vill säga arrangörens administratörer; topplistan har inga positioner) och hur länge spåret sparas. GPS och
  magnetometer startar först efter «Godkänn och starta» (`components/bingo/tracking-consent.tsx`). Sänka skepp: positionen
  tas bara vid skotten, och rutan säger det.
- **Maxtid 2,5 timmar per spårning** från passets start, på ett ställe: `TRACKING_RULES.maxMs` i
  `packages/domain/src/tracking-rules.ts` (med enhetstest). Den gäller i webbläsaren (GPS:en stängs), i appen (`stopAtMs`;
  modulen kortar dessutom själv till högst 2,5 timmar, `TrackingRules.MAX_MS` i Kotlin och `maxTrackingMs` i Swift, samma
  tal) och på servern: punkter, stämplingar och skott efter 2,5 timmar sparas inte (`trimToTrackingWindow` i
  `receiveBingoProgress`). Spårningen stoppas också när arrangemanget avslutas: svarar servern 404 (övningen avstängd) eller
  403 (dagen slut) slutar telefonen spåra.
- **Spåret tas bort efter 7 dagar** (beslut 6, byggt nu): underhållet tömmer `bingo_runner.track` när passet inte ändrats på
  7 dagar (`sweepBingoTracks`). Resultatet (rutor, stämplingar, skott, sträcka, tid) ligger kvar och följer tävlingens
  gallring. Gäller pass som startat från 2 december 2026; äldre spår ligger kvar tills ägaren bestämmer annat.
- `/integritet` har en punkt om övningarna i mobilen med samma uppgifter.
- Ingen schemaändring. Webbändring och serverändring (serveruppdatering), och ny appversion för maxtiden i modulen.

## Tillägg 2026-12-01 – appen till TestFlight och Googles test, Bluetooth och magnetstämpling (prov)

Ägaren 2026-12-01: förbered steg A så att appen kan byggas och provas på riktiga telefoner. Inget är provat; allt är
`untested` tills provlistan i `docs/app.md` är gjord.

- **Utgivning:** version 1.0.0 (bygge/versionCode 3), ikon och startbild med O-Tids lila ring, svenska behörighetstexter
  (plats, Bluetooth, rörelse) och steg-för-steg i `docs/app.md`.
- **Bluetooth i appen:** `@capacitor-community/bluetooth-le` 8.4.0 (MIT, stöder Capacitor 8, underhållen). Valt framför en
  egen modul: GATT med anslutning, notifieringar, skrivning med svar, enhetsväljare och Android 12:s behörigheter är mycket
  kod i två språk, och biblioteket är det väletablerade valet för Capacitor. Webben väljer Web Bluetooth i webbläsaren och
  bryggan i appen bakom samma gränssnitt (`readout/bluetooth-api.ts`); `packages/sportident` och råramarna är orörda.
  Kvittoskrivaren går samma väg. Android 12+: `BLUETOOTH_SCAN` med `neverForLocation`. Ingen bakgrunds-Bluetooth.
- **Magnetstämpling (prov):** en ny väg att stämpla på virtuella kontroller: `punch: "MAGNET"` i träningens inställningar
  (samma jsonb som förut, ingen migration) med tröskeln `magnetThresholdUt` (50–2000 µT, förval 200). Detekteringen är en
  ren funktion i `packages/domain/src/magnet-punch.ts` (|B| mot en baslinje som följer långsamma ändringar, utslag när
  avvikelsen är minst tröskeln och kom snabbt, spärrtid 3 s, ett fast nytt fält blir ny baslinje efter 5 s). Samma regler
  finns i `OTidTracking` för att kunna pipa med låst skärm (Kotlin jämförd prov för prov med TypeScript; Swift okompilerad).
  Appen journalför utslagen och piper om senaste positionen är inom någon kontrolls radie; webben bedömer stämplingen med
  de virtuella kontrollernas regler (`magnetFix` + `nextVirtualPunch`), så stämplingen räknas bara inom kontrollens område.
  Kontraktet får valfria metoder (`magnetStart`, `magnetAreas`, `magnetStop`, `magnetRead`, händelserna `magnetHit` och
  `magnetSamples`); `formatVersion` är kvar 1 eftersom äldre appar bara saknar dem. I webbläsaren stämplar löparen med
  knappen. Mätsidan `/magnetprov` (bara i appen) visar fältet, båda baslinjerna och båda räknarna.
- **Öppet:** pipet med låst skärm på iPhone (kan kräva bakgrundsläget `audio`, ett nytt beslut), Core Motion i bakgrunden,
  och batteriet med magnetometern igång.

## Återstår i A1

- Bygga och prova på riktiga telefoner (iPhone och minst två Android-märken) enligt provlistan i `docs/app.md`: en timme med
  låst skärm, pling efter 15 minuter, 10 minuter utan nät, maxtiden, batteri, Bluetooth och magnetstämplingen. Stödet anges
  som `untested` tills det är gjort.
- Deltagarvyn sparad i telefonen så att appen startar utan nät.
- Sänka skepp med låst skärm behöver inget (positionen tas när telefonen tas fram).

## Tillägg 2026-12-01: sparade spår och deltagarens val (ägaren)

- Ledaren kan spara ett pass för spåranalys efteråt (PLAN A3b).
- Deltagaren väljer i sina kontoinställningar om spåren får sparas och delas. Valet står kvar tills deltagaren ändrar det.
  Bara spår från den som tillåter det kan sparas; övriga raderas efter 7 dagar.
- Spårningen godkänns ändå aktivt inför varje pass, med högst 2,5 timmar (tillägget ovan). Inställningen ersätter aldrig
  godkännandet.
- Öppet: hur valet görs för barn (målsman).

## Tillägg 2026-12-01 – länkar och svep i appen (TestFlight bygge 4)

Ägaren provade 1.0.0 (bygge 4) i TestFlight på iPhone och såg två fel.

- **Flikraden nertill «hoppade upp» vid svep uppåt.** Capacitor sätter redan `scrollView.bounces = false` på iOS, så vanlig
  studs är inte hela förklaringen; iOS 26:s WebKit har ett känt fel där `position: fixed` flyttar sig när svepets riktning
  ändras (WebKit bugg 297779, också i WKWebView, särskilt efter att tangentbordet varit uppe). Orsaken är inte bekräftad på
  telefon. Rättat på tre sätt: (1) i appen har `html` och `body` `overscroll-behavior: none` (WebKit och Chrome stänger då själva
  av studsen och sträckningen för sidan; inre rullbara ytor och nyp i kartredigeraren påverkas inte); (2) i iPhone-appen räknar
  flikraden, tävlingsraden och sidans bottenmarginal inte med `env(safe-area-inset-bottom)`, eftersom webbvyn redan slutar ovanför
  hemstrecket (`OTidRootViewController`) – inget värde som kan ändras under svepet; (3) inbyggt: iOS `alwaysBounceVertical`/
  `Horizontal = false` utöver Capacitors `bounces = false`, Android `OVER_SCROLL_NEVER` (Android 12+ sträcker annars hela webbvyn).
- **Länkar till O-Tid öppnades i Safari.** Länkar med `target="_blank"` och `window.open` (Öppna avläsning, avläsningen och
  speakern i arbetsytan, avläsningens «‹» och Resultat, Byt funktion med ansluten station, hjälpens Om O-Tid m.fl.) går i Capacitors
  `createWebViewWith` till `UIApplication.open`. Nu öppnas adresser med samma schema, värd och port som appens server i appen
  själv; andra domäner, `mailto:` och `tel:` som förut utanför. Gemensamt, inte per länk: webben (`lib/app-links.ts`, rotlayouten
  och tävlingsradens smala rad för de statiska skalen) fångar sådana länkar och `window.open` bara i appen och byter sida i samma
  vy; iOS-delen (`OTidLinkDelegate`) gör samma sak för det som ändå når `createWebViewWith`. Android laddade redan samma värd i
  webbvyn (Capacitor slår inte på flera fönster).
- **Ingen ny flik i appen:** en sida som har något igång säger det med `beforeunload` som i webbläsaren (kartredigeraren och
  banläggningen med osparat; nu också avläsningen med ansluten station, bara i appen). Appen frågar då innan sidan lämnas;
  arbetsytans länkar som förut öppnades i ny flik går genom arbetsytans vanliga «osparat»-prov. Tillbaka med «Byt funktion»,
  «‹ Mitt O-Tid» eller flikraden. Webbvyns svep bakåt slås inte på (kartredigeraren och banläggningen har egna svep vid kanten).
- Inte omfattat: PDF:er som öppnas som `blob:` (kartprojektets utskrift) öppnas inte i appen; det är som förut.
- Webbändringen kräver serveruppdatering och hjälper redan bygge 4 (avläsningens och Masterminds skal byggs om med servern). Den
  inbyggda delen kräver ny appversion (bygge 5).
