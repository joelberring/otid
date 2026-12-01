# O-Tid som app (iOS och Android)

Beslutet står i [ADR-0227](adr/ADR-0227-o-tid-som-app.md). Appen i `apps/mobile` är ett Capacitor-skal (8.6.2) som
öppnar O-Tids webb i en webbvy och har en egen inbyggd modul, `OTidTracking`, för GPS med låst skärm och magnetometern,
plus Bluetooth-modulen `@capacitor-community/bluetooth-le` för Reader BT och kvittoskrivaren.

> **Läge 2026-12-01: obyggt och oprovat.** Kotlin- och Swift-koden har aldrig byggts i Android Studio eller Xcode: miljön
> där den skrevs saknar Android SDK, Googles Maven-arkiv och Xcode. Bara magnetdetekteringen i Kotlin är kompilerad (med
> `kotlinc`, utan Android) och jämförd prov för prov med webbens förlaga. Inget är provat på en telefon. Allt i appen är
> `untested` tills provlistan nedan är genomgången på riktiga telefoner.

> **Nästa bygge är 5** (iOS *Build* 5, Android `versionCode` 5; *Version*/`versionName` 1.0.0 kan stå kvar). Bygge 4 gick till
> TestFlight 2026-12-01; bygge 5 har rättningarna för flikraden vid svep och länkarna som öppnades i Safari (ADR-0227 tillägg
> 2026-12-01, «Länkar och svep i appen»). Projekten står fortfarande på 3; höj till 5 vid uppladdningen.

## Vad som finns

```text
apps/mobile/package.json          version 1.0.0; Capacitor 8.6.2 och @capacitor-community/bluetooth-le 8.4.0
apps/mobile/capacitor.config.ts   appId se.berring.otid, serveradressen (OTID_APP_SERVER_URL), Bluetooth-väljarens texter
apps/mobile/www/index.html        reservsida när servern inte nås
apps/mobile/scripts/sync.mjs      `pnpm sync`: reservsidans adress + `cap sync`
apps/mobile/android/              Android-projektet (versionCode 3, versionName 1.0.0; app/src/main/java/se/berring/otid/tracking)
apps/mobile/ios/                  Xcode-projektet (MARKETING_VERSION 1.0.0, bygge 3; App/App/OTidTracking)
```

- **Ikon och startbild:** O-Tids lila ring (som `apps/web/src/app/icon.svg`) på vitt: iOS 1024 px utan alfa, Androids
  adaptiva ikon (förgrund + vit bakgrund), runda och fyrkantiga ikoner och startbilderna.
- **Android:** förgrundstjänst av typen `location` med fast notis, GPS (`LocationManager`, cirka 1 s), tillstånden
  `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` (krävs för att Android 12+ ska visa valet), `FOREGROUND_SERVICE`,
  `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`, `VIBRATE`, `WAKE_LOCK` (magnetometern med låst skärm) och för
  Bluetooth `BLUETOOTH_SCAN` med `neverForLocation` och `BLUETOOTH_CONNECT` (Android 12+), `BLUETOOTH`/`BLUETOOTH_ADMIN`
  bara till Android 11. Inte `ACCESS_BACKGROUND_LOCATION`. Ingen automatisk säkerhetskopia (`allowBackup="false"` och
  `data_extraction_rules.xml`), journalerna i `noBackupFilesDir`.
- **iOS:** `CLLocationManager` med «När appen används», bakgrundsläget `location`, `allowsBackgroundLocationUpdates`,
  blå indikator, ingen automatisk paus, aktivitetstyp fitness. Inte «Alltid». Journalerna i Application Support med
  `isExcludedFromBackup` och skyddsklassen «fram till första upplåsningen» (skrivbar med låst skärm). Texterna i
  `Info.plist` (svenska): plats (`NSLocationWhenInUseUsageDescription`, exakt plats), Bluetooth
  (`NSBluetoothAlwaysUsageDescription`) och rörelse (`NSMotionUsageDescription`). Apple kräver inte rörelsetexten för
  magnetometern genom `CMMotionManager` (den ger ingen fråga), men rekommenderar den ifall kravet ändras; den står därför med.
  Inget bakgrundsläge `audio` (se Kända osäkerheter).
- **Journal:** en JSON-rad per punkt och lopp, synkad till disk (fsync) innan punkten skickas som händelsen `fix`.
  Överlever omstart av appen och telefonen. Magnetstämplingens utslag har en egen liten journal per lopp.
- **Maxtid** i modulen: 2,5 timmar (ägaren 2026-12-01). Webben sätter `stopAtMs` till start + 2,5 timmar
  (`TRACKING_RULES` i `packages/domain`), och modulen kortar själv `stopAtMs` till högst 2,5 timmar från `start`. Timer,
  kontroll vid varje punkt och (Android) ett larm som väcker telefonen. Inga punkter skrivs efter stoppet, och magnetometern
  stoppas samtidigt.
- **Bluetooth:** Reader BT och kvittoskrivaren går genom `@capacitor-community/bluetooth-le` (se nedan).
- **Magnetometern:** `OTidTracking` läser den medan ett lopp spåras (magnetstämpling, prov) eller på mätsidan `/magnetprov`.

## Så anropar webben bryggan

Capacitor lägger själv in `window.Capacitor.Plugins.OTidTracking` i sidan som laddas från `server.url`; webben behöver
inte `@capacitor/core`. Kontrollerat i Capacitor 8.6.2:s källkod:

- Android: `JSExport.getPluginJS` skapar `Capacitor.Plugins[namn]` med en funktion per `@PluginMethod` (som anropar
  `Capacitor.nativePromise`) och `addListener` (som anropar `Capacitor.addListener`). `Bridge.loadWebView` lägger in
  skriptet med `addDocumentStartJavaScript` för serverns ursprung, och `MessageHandler` öppnar `androidBridge` för
  samma ursprung (`Bridge.setAllowedOriginRules` tar med `server.url`).
- iOS: `JSExport.exportJS` gör samma sak som `WKUserScript` vid dokumentstart i huvudramen, för alla sidor i webbvyn;
  `registerPluginInstance` (anropas i `OTidBridgeViewController.capacitorDidLoad`) lägger in det.
- `native-bridge.js` (båda): `Capacitor.addListener(plugin, händelse, callback)` returnerar `{ remove }` direkt (inte ett
  löfte) och callbacken får `(data, fel)`. `await` på svaret fungerar ändå.

```js
const t = window.Capacitor?.Plugins?.OTidTracking;   // saknas i vanlig webbläsare
const { formatVersion } = await t.status();
t.addListener("fix", (fix) => { /* { seq, latitude, longitude, accuracyM, t, receivedAt } */ });
t.addListener("stopped", ({ sessionId, stoppedBy }) => {});
const { lastSeq } = await t.start({ sessionId, stopAtMs, title: "O-Tid spårar", text: "Bingo pågår" });
```

Detaljer som webben behöver veta:

- `start` avvisas om appen inte syns, om exakt plats saknas, om platstjänsten är avstängd (Android), om maxtiden redan
  passerat eller om ett annat lopp spåras. Samma `sessionId` igen fortsätter journalen.
- `title` och `text` visas i Android-notisen. iOS har ingen notis (den blå indikatorn), och `notifications` i
  `requestPermission` är där bara telefonens läge; spärra inget på det i iOS.
- Ungefärlig plats räknas som att appen inte spårar: `start` avvisas, och byter användaren under loppet stoppas
  spårningen med `stoppedBy: "system"`. Stängs platstjänsten av (Android) eller dras tillståndet in: också `"system"`.
- `read` utan `limit` ger högst 2000 punkter; större `limit` kortas till 2000.
- `post` tar en relativ (`/api/...`) eller full adress under serveradressen. Svar med felkod (t.ex. 409) ges som
  `{ status, body }`; bara nätfel och tidsgränsen (15 s) avvisas. Servern ser `Origin` = appens serveradress.
- `purge` avvisas medan loppet spåras.
- `signal({ kind: "ok" })` följer telefonens ljudläge: i tyst läge blir det bara vibration.

### Magnetometern (prov, valfria metoder)

Finns bara i appversion 1.0.0 och senare; webben frågar efter metoderna (`magnetBridge()` i `apps/web/src/lib/otid-tracking.ts`)
och har annars ingen magnetstämpling.

```js
await t.magnetStart({ sessionId, thresholdUt: 200, areas: [{ latitude, longitude, radiusM }], samples: false }); // { sensor }
t.addListener("magnetHit", (hit) => { /* { seq, t, magnitudeUt, baselineUt, signalled, sessionId } */ });
const { hits, lastSeq } = await t.magnetRead({ sessionId, afterSeq });
await t.magnetAreas({ areas });   // nya områden för pipet
await t.magnetStop();
t.addListener("magnetSamples", ({ samples, baselineUt }) => {});   // bara med samples: true (mätsidan): [t, x, y, z] i µT
```

- Med `sessionId` startar magnetometern bara medan just det loppet spåras, och den stoppas när spårningen stoppas (av
  användaren, vid maxtiden eller av systemet). Utan `sessionId` (mätsidan) bara när appen syns; då skrivs ingen journal.
- `thresholdUt` 50–2000. Detekteringen är densamma som `magnetStep` i `packages/domain/src/magnet-punch.ts` (förlagan):
  `MagnetDetector.kt` och `MagnetDetector.swift`. Rå värden: Android `TYPE_MAGNETIC_FIELD_UNCALIBRATED` (annars
  `TYPE_MAGNETIC_FIELD`) cirka 50 Hz, iOS `CMMotionManager.startMagnetometerUpdates` 50 Hz.
- Utslaget skrivs till lopp-journalen innan det skickas. `signalled` är sant när appen pep: senaste positionen (högst 15 s
  gammal, noggrannhet ≤ 20 m) låg inom något av `areas`. Webben bedömer sedan stämplingen med de virtuella kontrollernas
  regler och pingar själv om appen inte pep.
- `purge` tar också bort magnetjournalen.

### Bluetooth (Reader BT och kvittoskrivaren)

`window.Capacitor.Plugins.BluetoothLe` ur `@capacitor-community/bluetooth-le` 8.4.0 (MIT, Capacitor 8, uppdaterad
november 2026). `apps/web/src/readout/bluetooth-api.ts` gör om den till samma gränssnitt som Web Bluetooth
(`requestDevice` → `gatt.connect` → tjänst → egenskap med `startNotifications`, `writeValueWithResponse` och händelsen
`characteristicvaluechanged`), så att `ReaderBtController`, `BluetoothPrinter` och tolkningen i `packages/sportident` är
desamma. Webben tar bryggan när den finns (webbvyn i appen har ingen Web Bluetooth) och annars `navigator.bluetooth`.

- `initialize({ androidNeverForLocation: true })` en gång, sedan `requestDevice` med Web Bluetooths filter: ett filter
  (Reader BT: namnet `Reader BT`) följer med; två (kvittoskrivaren: tjänsten 18f0 eller namnet `SI Printer`) går inte att
  ge som «eller», så väljaren visar då alla enheter i närheten. Avbruten väljare blir `NotFoundError` som i webbläsaren.
- Bytes går som hex-text genom bryggan och blir samma `Uint8Array`; råramarna sparas oförändrade som förut.
- Väljaren är appens egen (lista över enheter); texterna står på svenska i `capacitor.config.ts`.

## Första gången på Macen

Kräver aktuell Xcode (se Capacitors krav för version 8 på capacitorjs.com), Android Studio (med JDK 21 som följer
med), Node.js 22 och pnpm, och Apple-kontot inloggat i Xcode (*Xcode → Settings → Accounts*).

```bash
cd ~/…/otid                                  # repot
git pull
pnpm install
pnpm --filter @o-tid/mobile sync             # skriver adressen och kopierar www och modulerna in i båda projekten
```

`sync` måste köras efter varje `pnpm install` och varje ändring av serveradressen. Den skapar filer som inte checkas in
(`capacitor.config.json`, `public/`, `capacitor-cordova-*-plugins`) och kan skriva om sökvägarna i
`android/capacitor.settings.gradle` och `ios/App/CapApp-SPM/Package.swift` till pnpm-lagrets sökvägar; checka inte in den
ändringen.

## Serveradress för test

Förvalet är `https://otid.berring.se`. En annan adress (bara schema, värd och port) sätts när `sync` körs och byggs in i
appen:

```bash
OTID_APP_SERVER_URL=https://test.example.se pnpm --filter @o-tid/mobile sync
```

Mot den lokala utvecklingsservern på Macen: telefonen och Macen på samma nät, servern lyssnar på alla gränssnitt och
`O_TID_PUBLIC_ORIGIN` i `.env` är samma adress som appen använder (annars stoppar serverns Origin-kontroll `post`):

```bash
pnpm --filter @o-tid/web dev --hostname 0.0.0.0      # dev.mjs skickar extra flaggor vidare till next dev
OTID_APP_SERVER_URL=http://192.168.1.20:3000 pnpm --filter @o-tid/mobile sync
```

Med `http://` tillåts okrypterat automatiskt (Android `cleartext`, iOS `NSAllowsLocalNetworking`). En `http`-sida på
nätet är ingen säker kontext, så webbläsarens egen GPS och service worker fungerar inte där; bryggan gör det. Kör
`sync` utan variabeln före en version till testarna.

## Till TestFlight (iOS), steg för steg

1. **App Store Connect** (appstoreconnect.apple.com) → *Appar* → **+** → *Ny app*: plattform iOS, namn «O-Tid», språk
   svenska, paket-id `se.berring.otid` (skapa det under *Certificates, Identifiers & Profiles → Identifiers* om det inte
   finns i listan), SKU t.ex. `otid`. Gör en gång.
2. `pnpm --filter @o-tid/mobile open:ios`. Xcode hämtar Capacitor och Bluetooth-modulen som Swift-paket första gången
   (*File → Packages → Resolve Package Versions* om den inte gör det själv).
3. Målet **App** → *Signing & Capabilities*: *Automatically manage signing* på, *Team* = ditt konto. Kontrollera att
   *Background Modes → Location updates* finns (den står i `Info.plist`).
4. Bygg mot en ansluten iPhone (⌘R) och rätta kompileringsfel: Swift-koden har aldrig byggts. På telefonen första gången:
   *Inställningar → Integritet och säkerhet → Utvecklarläge*. Gå igenom provlistan så långt det går med kabeln i.
5. Höj byggnumret för varje uppladdning: målet **App** → *General* → *Build* (står på 3 i repot; bygge 4 är uppladdat, nästa 5). *Version* 1.0.0 kan stå
   kvar för fler byggen.
6. Välj *Any iOS Device (arm64)* som mål, *Product → Archive*. När arkivet är klart öppnas *Organizer*: *Distribute App →
   App Store Connect → Upload*, låt Xcode sköta signeringen.
7. Efter 5–30 minuter syns bygget i App Store Connect under *TestFlight*. Svara på exportfrågan (appen använder bara
   vanlig HTTPS; `ITSAppUsesNonExemptEncryption` är redan `false`).
8. *TestFlight → Interna testare*: lägg till dig själv (och andra med roll i kontot). Installera appen **TestFlight** på
   iPhonen och tryck *Installera*. Externa testare kräver Apples granskning av betaversionen: fyll då i *Testinformation*
   (vad som ska provas, kontaktuppgifter) och skicka in.
9. Under *App-integritet* i App Store Connect (krävs före externa testare): exakt plats (kopplad till användaren? nej;
   används för appens funktion), namn som löparen skriver (appens funktion). Inga kontakter, ingen spårning för reklam.

## Till Googles slutna test (Android), steg för steg

1. **Play Console** (play.google.com/console) → *Skapa app*: namn «O-Tid», standardspråk svenska, app, gratis. Gör en gång.
2. `pnpm --filter @o-tid/mobile open:android`. Låt Gradle synka (Android Gradle Plugin 8.13 och Kotlin 2.2.21; föreslår
   Studio nyare versioner går det bra att ta dem). Bygg (*Build → Make Project*) och rätta kompileringsfel: Kotlin-koden har
   aldrig byggts. Kör på en telefon med USB-felsökning och gå igenom provlistan så långt det går.
3. Höj `versionCode` i `android/app/build.gradle` för varje uppladdning (står på 3 i repot; nästa 5). `versionName` 1.0.0 kan stå kvar.
4. *Build → Generate Signed App Bundle or APK → Android App Bundle*. Första gången: *Create new…* uppladdningsnyckel. Spara
   nyckelfilen och lösenorden **utanför repot** (t.ex. i lösenordshanteraren); utan dem går appen inte att uppdatera. Välj
   *release*. Filen hamnar i `android/app/release/app-release.aab` (ignoreras av git).
5. Play Console → appen → *Testa och släpp → Testning → Stängd testning* → skapa ett spår (t.ex. «Klubben») → *Skapa
   version*: låt Google hantera appsigneringen (Play App Signing), ladda upp `.aab`, skriv versionsanteckningar, spara och
   skicka för granskning.
6. Testare: en e-postlista med Google-konton (personligt utvecklarkonto: **minst 12 testare som är med i 14 dagar i
   följd** innan appen får gå till produktion, ADR-0227 beslut 7). Dela länken till testet (*Hur testare går med*).
7. Innan granskningen godkänns behöver Play: *Datasäkerhet* (exakt plats och namn, för appens funktion, inte delat, kan
   raderas), *Appinnehåll → Behörigheter för förgrundstjänst*: typen plats, med en kort film som visar att spårningen
   startas av användaren och syns som notis, och *Målgrupp* (inte riktad till barn under 13 som förval; barn är ett eget
   beslut, ADR-0227 beslut 6). Bakgrundsplats behöver ingen deklaration (appen ber inte om den). Bluetooth används inte för
   plats (`neverForLocation`).

Internt test (*Testning → Intern testning*, upp till 100 testare, utan granskningskö) går att använda för egna prov före
det slutna testet.

## Provlista

Gör listan på en iPhone och minst två Android-märken (t.ex. Samsung och Pixel), med en vuxen testare. Notera telefon,
systemversion och appversion (1.0.0, bygge …) vid varje punkt. Allt är `untested` tills det är gjort.

**Appen och spårningen (A1)**

- [ ] **Godkännandet:** på en träning med virtuella kontroller eller bingo: rutan «Godkänn spårningen för det här passet»
      visar vad, vem och hur länge. Ingen GPS-markering (blå pil/notis) syns förrän «Godkänn och starta» är tryckt. Nästa
      pass frågar igen.
- [ ] **En timme med låst skärm:** starta ett lopp, lås telefonen, gå eller spring en timme. Journalen ska ha punkter
      utan luckor över cirka 10 s (`status().lastSeq` ungefär lika med antalet sekunder). Notisen (Android) eller den
      blå indikatorn (iOS) syns hela tiden.
- [ ] **Pling efter 15 minuter låst:** lås telefonen, vänta 15 minuter, gå till en kontroll. Vibration och ljud kommer
      med låst skärm (ljud bara om telefonen inte är i tyst läge).
- [ ] **10 minuter i flygplansläge:** under loppet, slå på flygplansläge (med plats påslagen) i 10 minuter. Punkterna
      fortsätter i journalen; efter flygplansläget kvitterar servern loppets läge via `post`.
- [ ] **Omstart av appen under lopp:** stäng appen från applistan och öppna igen. Android: tjänsten och notisen ska
      leva vidare och `status().tracking` vara sant. iOS: spårningen stoppas när appen stängs; `status()` ska visa
      `stoppedBy: "system"`, journalen finnas kvar och `start` med samma `sessionId` fortsätta på nästa `seq`.
- [ ] **Maxtid 2,5 timmar:** lättast med en testserver där konstanten tillfälligt är kortare, annars ett riktigt pass på
      2,5 timmar med låst skärm. Spårningen stannar av sig själv, notisen försvinner, `status().stoppedBy` är `"deadline"`,
      sidan visar «Spårningen stoppades efter 2,5 timmar», och inga punkter efter stoppet syns hos ledaren. Även i
      flygplansläge.
- [ ] **Avslutad träning:** ledaren stänger av övningen mitt i ett pass. Nästa sändning får 404, och telefonen slutar
      spåra («Träningen är avslutad»).
- [ ] **Batteri:** notera batteriprocent före och efter timmen med låst skärm, med och utan magnetstämpling.
- [ ] Avslag: neka plats, välj ungefärlig plats, neka notiser (Android 13+). Webben ska visa att appen inte spårar.
- [ ] Ikonen och startbilden ser rätt ut (Android: rund, fyrkantig och med tema; iOS hemskärm och TestFlight).
- [ ] **Flikraden står still vid svep (bygge 5):** på Mitt O-Tid, Kartor och en tävlings sida (tävlingsraden), svep uppåt och
      nedåt snabbt, också förbi sidans slut och början, och efter att tangentbordet varit uppe (t.ex. efter inloggningen). Raden
      nertill ska stå still och sidan inte studsa. Kartor, listor och kartredigeraren (nyp för att zooma) rullar som förut.
- [ ] **Länkar stannar i appen (bygge 5):** «Öppna avläsning» (Tävlingsdagen), avläsningen och speakern i arbetsytans spalt,
      Resultat och «‹» i avläsningen, «Om O-Tid» i hjälpen och Publicera → Öppna sidan öppnas i appen, inte i Safari/Chrome.
      Tillbaka med «Byt funktion», «‹ Mitt O-Tid» eller flikraden. Med ansluten Reader BT: «Byt funktion» säger att stationen
      kopplas från, och appen frågar innan avläsningen lämnas (Avbryt = stationen är kvar). Länken till OpenStreetMap och
      e-postlänkar öppnas fortfarande utanför appen.

**Bluetooth i appen (Reader BT och kvittoskrivaren)**

- [ ] iPhone: avläsningssidan (`/admin/<lopp>/readout`) visar «Anslut Reader BT (Bluetooth)». Första trycket ger Apples
      fråga om Bluetooth med O-Tids text; sedan appens lista med Reader BT. Välj den: statusen blir ansluten.
- [ ] Läs SI9, SI11 och (om möjligt) SIAC, SI10, SI8 och pCard. Bricknummer, stämplingar och tider stämmer med brickan;
      «Ladda ner rålogg» har trafiken. Jämför med samma brickor i Opera/Chrome på dator.
- [ ] Bryt förbindelsen (stäng av Reader BT en stund): appen ansluter igen inom cirka 30 s.
- [ ] Android: samma som ovan. Android 12+ ska bara fråga om «Enheter i närheten», inte om plats, för Bluetooth.
- [ ] Kvittoskrivaren SI Printer 2: väljaren visar alla enheter i närheten; välj skrivaren och skriv ut efter en avläsning.
- [ ] Mastermind-spelet (`/mastermind`) med Reader BT i appen.

**Magnetstämpling (prov)**

- [ ] Mätsidan `/magnetprov` i appen: fältet ligger kring 25–65 µT utan magnet. För olika magneter (storlek, avstånd,
      genom jackfickan) förbi telefonen och notera högsta värdet och om det blir utslag med förvalet 200 µT. «Utslag
      (webben)» och «Utslag (appen)» ska vara lika; skiljer de sig, notera hur.
- [ ] Mätsidan med MagSafe-skal eller magnetiskt fodral: baslinjen ligger högre, men magneten ska fortfarande ge ett utslag
      och skalet ensamt inget.
- [ ] Gå och spring med telefonen i fickan i fem minuter utan magnet: inga utslag (annars höj tröskeln och notera värdet).
- [ ] Träning med virtuella kontroller, stämpling «Med magnet», telefonen låst i fickan: magneten vid kontrollen ger pip
      och stämpling; samma magnet en bit från kontrollen (utanför radien) ger inget pip och ingen stämpling.
- [ ] **iPhone med låst skärm:** hörs pipet och känns vibrationen när skärmen varit släckt i 15 minuter? Notera också
      om tyst läge påverkar. Om inget hörs: prova med bakgrundsläget `audio` påslaget i Xcode (*Background Modes → Audio*)
      i ett eget testbygge, och notera skillnaden (kräver ägarens beslut innan det skickas till Apple).
- [ ] **Android med låst skärm:** samma som ovan, också efter 15 minuter med släckt skärm (Doze). Samsung och Xiaomi
      kan behöva «Ingen batterioptimering» för O-Tid; notera det.
- [ ] Stämplingen syns hos ledaren med rätt tid, och stämplingen räknas också om sidan varit i bakgrunden en stund
      (appens journal läses ikapp när sidan syns).

## Kända osäkerheter

- Koden är okompilerad (utom magnetdetekteringen i Kotlin); räkna med småfel i Kotlin och Swift första gången.
- Android: om webbvyns JavaScript stryps med släckt skärm kommer `fix`-händelserna sent och plinget dröjer, fast
  journalen är hel. Vissa märken (Samsung, Xiaomi) stänger förgrundstjänster med egna batterispärrar; då blir det
  `stoppedBy: "system"`. Magnetometern läses med ett partiellt wake lock under passet; det kostar batteri.
- iOS, ljud med låst skärm: Apples svar i utvecklarforumen är att eget ljud (`AVAudioPlayer`) stoppas i bakgrunden om inte
  bakgrundsläget `audio` är på och ljudsessionen aktiverades medan appen syntes. Appen aktiverar sessionen (uppspelning,
  blandas med annat ljud) när magnetometern startar, men har **inte** `audio` påslaget: det är ett nytt beslut, och Apples
  granskning kan ifrågasätta det för en app som inte spelar ljud hela tiden. Går ljudet inte att starta används systemljudet
  och vibrationen. Om Core Motion levererar magnetometern med låst skärm när appen körs i bakgrunden för platsen är inte
  heller provat.
- iOS: vibrationen (`kSystemSoundID_Vibrate`) i bakgrunden är inte provad.
- Magnetstämplingen bedöms i webben. Har webbvyn varit stoppad länge räknas utslagen ikapp när sidan syns; ett utslag
  utan position inom 15 s (t.ex. efter att sidan laddats om mitt i passet) blir ingen stämpling. Pipet i appen gäller
  «vid någon kontroll»; på en bana i ordning kan appen pipa vid fel kontroll, och då räknas det inte.
- Bluetooth: modulens väljare tar ett filter; för kvittoskrivaren visas alla enheter. Reader BT i appen är inte provad.
- Android: reservsidan visas också när servern svarar med ett HTTP-fel på själva sidan (Capacitor gör så).
- Webbvyns egen lagring (där loppets läge ligger enligt ADR-0225) kan på iOS följa med i iCloud-säkerhetskopian; det är
  inte undersökt. På Android är all säkerhetskopia avstängd.
- Capacitor markerar `server.url` som tänkt för utveckling. Apple kan granska en app som mest visar en webbsida hårdare
  (riktlinje 4.2); den inbyggda spårningen, Bluetooth-avläsningen och magnetstämplingen är appens eget innehåll.
- USB-stationer går inte att använda på iPhone (Apple släpper bara fram MFi-certifierade tillbehör till appar). På Android
  fungerar USB redan i Chrome (WebUSB, steg 32); appens webbvy har inte provats med USB.
