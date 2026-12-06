# Domänregler

Gäller från steg 23. Äldre version med regler per TASK och de borttagna behörighetsnivåerna:
`docs/archive/domain-rules-2026-10-18.md`. Koden för reglerna finns i `packages/domain`.

## Modellgränser

- `Event` är arrangemanget; `Race` är en tävling (ett lopp) inom arrangemanget.
- `Class` hör till ett lopp och pekar på en bestämd `CourseVersion`.
- `Course` är den stabila identiteten. `CourseVersion` är append-only och äger en ordnad följd
  `CourseControl` som pekar på `Control`. En gafflad bana har varianter per version.
- `Entry` är deltagandet i ett lopp, inte personen. Stafettens sträcklöpare är en `Entry` per sträcka i ett lag.
- `CardAssignment` kopplar ett bricknummer till en `Entry` för loppet (`is_rental` markerar hyrbricka).
- `NormalizedCardReadout` är en tolkad representation av oföränderlig rådata (`raw_device_message`).
- `ResultRevision` är en append-only lagrad bedömning med orsak, motorversion och underlag.

Alla interna identiteter är UUID. Externa identiteter (Eventor, IOF) lagras med källsystem och används aldrig
som primärnyckel.

## Ordlista

Ett begrepp, ett ord (städrundan C4). Lagrade namn (databasens kolumner och CHECK-värden, nycklar i banläggningsdokumentet,
åtgärder i historiken, kontraktens trådformat) byts inte; de har en kommentar om vad de heter i UI. TypeScript, UI-text och
dokumentation använder orden nedan.

### Banläggningens utskrift (ADR-0217)

- **Model space** = fliken Banläggning (kartan och banorna, kartans mm). **Paper space** = fliken Layout (papperets mm).
- **Layout** = papper (storlek, riktning, marginal), skala, Mall för papperet och Kartor per ark (`event.layouts`).
  **Huvudlayouten** (`MAIN_LAYOUT`, lagrat `event.mainLayout`) är banans egna fält (banans skala, tryckyta och papper) och den
  enda som skrivs till .ppen. Klassernas val: `event.classLayouts`.
- **Ark** = bana × layout (`LayoutSheet`, lagrat `event.layoutSheets`): utsnitt, klippning, kartbyten (delar) och papperets
  element. **Justering** = ett nummer flyttat på ett ark eller ringavbrott per layout; det som inte är justerat följer
  banläggningen.
- **Tryckyta** = `printArea`, Purple Pens `print-area`: banans yta av kartan (huvudlayouten, skrivs till .ppen). I UI heter
  den Tryckyta under "Papper och kartram".
- **Utsnitt** = UI-ordet för arkets egen tryckyta i en layout (`LayoutSheet.printArea`, "Eget utsnitt", "Går utanför – välj
  utsnitt").
- **Kartram** = `SheetFrame`: ytan på papperet där kartan står (ett ark kan ha flera med Kartor per ark).
- **Mall för papperet** = `PaperTemplate` (ADR-0197), lagrat `event.paperTemplates`: papperets element, klippning och vita ytor
  som banorna ärver.
- **Kartor per ark** = `SheetLayout` (ADR-0183; förut `LayoutTemplate`, i äldre ADR:er "layoutmall"): flera kartor på ett ark
  eller en karta med remsa. Lagrat `event.layoutTemplates`, layoutens `layoutTemplate` och åtgärderna `PUT_LAYOUT_TEMPLATE` och
  `DELETE_LAYOUT_TEMPLATE`.

### Banläggningens samarbete

- **Notis** = `course_setting_note`: en text (med ritning och foto) på en punkt, kontroll, sträcka, bana eller ritning. Slaget
  (`kind`) är Banläggning (`COURSE_SETTING`) eller **Kartfel** (`MAP_ERROR`); ett kartfel är alltså en notis av slaget Kartfel.
- **Svar** = `course_setting_note_reply`: ett svar i notisens tråd (också kartritarens med länken).
- **Förslag** = `course_setting_suggestion`: ändringar som någon godkänner. **Kommentar** = texten som följer förslaget
  (`comment`) och beslutet (`decisionComment`), inte ett svar i en tråd.

### Roller

- Klubbens roller: **Medlem** (lagrat `READER`, förut "läsare"), **Ledare** (`LEADER`), **Administratör** (`ADMIN`) och
  **Ägare** (`OWNER`), i den ordningen (`CLUB_ROLE_RANK`). Träningsgruppens: Ledare (`LEADER`) och Medlem (`MEMBER`).
- Inbjudningarnas roller hör till sitt slag (`invitationRoleFits`): klubbens ovan, tävlingens (`ADMIN`, `FUNCTIONARY`,
  `COURSE_*`) och gruppens.

### Kartprojekt (ADR-0219)

- **Kartprojekt** = `map_project`: flera ritar på samma kartversion. Utgår från en **grundversion** (en kartversion i
  klubbarkivet, exakt dess sha256, `base_version_id`/`base_sha256`). Ordet "revidering" används bara i löptext; i koden heter det
  projekt (`MapProject*`). Paketet för ändringarna heter `map-revision` (logg per objekt).
- Projektets roller: **Ägare** (`OWNER`), **Ändra** (`EDIT`) och **Läsa** (`READ`). Klubbens administratörer och ägare har
  samma rätt som projektets ägare i klubbens projekt.
- **Ändring** = en `RevisionEdit` på ett objekt (nyckel `b:<plats>` för grundfilens objekt, `n:<uuid>` för nya). **Krock** = två
  ändringar av samma objekt där den senare inte byggde på den förra.
- **Ny kartversion** = filen som skrivaren lappar fram ur grundfilen och ändringarna (`map_project_output`). **Exportera
  ändringarna** = en liten Mapper-fil eller GeoJSON med bara de ändrade och nya objekten.

### Klubbarkivet

- **Årsmapp** = en mapp som bara är ett år eller ett år och ord ("2019", "2019 träningar"), inte ett datum ("2019 04-02
  Skogen"). Regeln finns på ett ställe: `yearOfYearFolder` i `packages/domain`.

## Resultatutvärdering

`evaluateCardReadout(readout, snapshot)` gör ingen I/O och läser inget globalt tillstånd. Den kräver bara
bricknummer, valfri start- och målstämpling och stämplingar.

1. Aktiv brickkoppling saknas: `UNKNOWN_CARD`; inget tävlingsresultat skapas. Den lagrade avläsningen kan
   sedan kopplas uttryckligen (direktanmälan eller befintlig deltagare); kopplingen lägger till en revision
   och ändrar aldrig råmeddelandet eller den första bedömningen. Har deltagaren redan ett resultat från en avläsning
   ersätter kopplingen det bara med `replaceExistingResult: true` i begäran, annars `RESULT_EXISTS` (användartestet
   2026-11-12); ett beslut utan avläsning står kvar (steg 45). Bricka före och efter och det ersatta resultatet sparas i
   auditposten `UNKNOWN_READOUT_LINK_DETAILS` och visas i deltagarkortets historik.
2. Starttid väljs från startstämpling när klassens startsätt är `PUNCH`, annars från deltagarens fasta
   starttid. Saknar en löpare med fast start lottad tid används startstämplingen (notis "starttid från
   startstämpling"). En startstämpling mer än `START_PUNCH_TOLERANCE_MS` (60 s) före eller efter den lottade
   tiden är en varning i avläsningen, deltagarkortet och arbetsytans resultatlista, aldrig publikt; den lottade
   tiden gäller (motor 0.4.0, PLAN.md steg 25).
3. Målstämpling krävs för en sluttid. Saknad start eller mål ger `MP` med stabil förklaringskod.
4. Kontroller matchas som en ordnad delsekvens. Extra stämplingar ignoreras för godkännandet men redovisas. Motor 0.6.0
   (steg 45): vid lika många matchade kontroller väljs stämplingar mellan start och mål (oröjd bricka med ett varv tidigare
   samma dag), så att sträcktiderna finns; antalet matchade avgör först, så ingen blir felstämplad av regeln. Ett godkänt
   utan sträcktider varnas i avläsningens besked.
5. Saknad obligatorisk kontroll ger `MP/MISSING_CONTROL`.
6. En obligatorisk kontroll som är stämplad men bara utanför sin plats i följden (före föregående matchade
   kontroll eller efter en senare obligatorisk kontroll) ger `MP/WRONG_ORDER`. En extra stämpling av en
   kontroll som också finns på rätt plats påverkar inte bedömningen (motor 0.3.0, PLAN.md steg 22).
7. Om banan kräver samma kod flera gånger måste lika många förekomster matchas i rätt ordning. Övriga
   förekomster (även dubbelstämplingar vid kontroller som återkommer i fjärilsslingor) redovisas som extra.
8. Ett godkänt resultat får status `OK`; löptid och sträcktider räknas i hela millisekunder från vald start
   till kontroller och mål.
9. Har klassen maxtid (`class.max_time_minutes`, inte rogaining) och ett annars godkänt resultat har längre
   löptid blir det `OVERTIME/MAX_TIME_EXCEEDED`: tid och sträcktider står kvar, ingen placering, ordnas direkt
   efter godkända och exporteras som IOF `OverTime`. Exakt maxtid är godkänt; felstämpling går före. En rättad
   start- eller måltid avgör maxtiden på nytt.

10. Okänd bricka (PLAN.md steg 29): `rankClassesByCourseFit` jämför stämplingarna mot varje klass bana med samma
   bästa-passning som gafflingar (godkänd först, sedan färst saknade kontroller; struken kontroll krävs inte; gafflad
   bana: bästa varianten) och vid lika den bana som förklarar flest stämplingar, sedan klassnamnet. Rogainingklasser och
   banor utan kontroller ingår inte. Det är bara ett förslag; ingen koppling eller anmälan görs utan arrangörens val.
   Gafflad bana (användartestet 2026-11-12): förslaget säger varianten, och bland anmälda står de vars tilldelade variant är
   just den först (`variantMatch`), sedan de utan variant och sist de med en annan variant, märkta, i avläsningsvyn (även
   utan nät) och kontrollvyn. Namnet ur löpardatabasen går före; i kontrollvyn går de som saknar avläsning före.
   «Ny bana från stämplingarna» (ägaren 2026-12-06, ADR-0170 tillägg): `courseCodesFromPunches` ger brickans koder i
   stämplingsordning (samma stämplingar som bedömningen, bara mellan start och mål, dubbelstämpling i rad blir en kontroll);
   banan och en ny klass med startstämpling skapas (bara admin), och nästa bricka hittar banan i bästa-passningen.

11. Rättningar för hela tävlingen (PLAN.md steg 31, motor 0.5.0) läggs på brickans tider på ett ställe,
   `prepareReadoutForEvaluation`, innan bedömningen: en tidsjustering per station (start, mål eller kontrollkod) ändrar
   stämplingstiderna från stationen; en kontroll ur funktion är frivillig på alla banor (även gafflade), ger ingen
   sträcktid, och sträckan räknas från kontrollen före. Den lagrade avläsningen ändras aldrig. Ändringen räknar om alla
   avlästa; en manuellt rättad tid räknas inte om. Steg 45: stationen ALL (alla enheter) gäller start, mål och alla
   kontroller och läggs ihop med en justering för en enskild enhet. Besluten (rättad starttid, manuell tid) utgår från
   tiderna efter justeringen (`preparedReadoutTimes`). Steg 51: "Flytta starttider" för en klass ändrar bara klassens
   underlag och räknar bara om klassens avlästa (inte hela tävlingen).
12. Oröjd bricka (steg 31): kontroll-, start- och målstämplingar mer än 12 timmar före avläsningen räknas inte, och
   kontrollstämplingar mer än 10 minuter före brickans clear- eller checkstämpling (från i kväll och inte efter
   startstämplingen) räknas inte. Bara den inledande följden av gamla kontrollstämplingar i brickans minnesordning tas
   bort, så en enstaka kontroll med fel klocka bland kvällens stämplingar räknas som förut. Antalet visas i avläsningens
   besked och deltagarkortet.

Motorn returnerar stabila koder. Svenska texter hör till `apps/web/src/i18n`. Avläsningsskalet kör samma
funktion lokalt; dess besked är preliminärt och serverns revision är auktoritativ.

## Gafflingar (steg 49, ADR-0175)

- En gafflad bana kan ha en struktur (`course_version.forking`): grundföljd med enkla gafflingar (2–4 alternativ) och
  fjärilar (2–4 slingor från en central kontroll, alla ordningar), i följd. Varianterna genereras ur strukturen, högst 100;
  koderna följer OCAD/Purple Pen (bokstäver i följd över gafflingspunkterna, fjärilens slingor i springordning utom sista).
- Bokstaven är alternativets identitet (tillägg 2026-11-12 b i ADR-0175): ett alternativ kan ha en sparad bokstav
  (`letters`) och banan använda bokstäver (`retiredLetters`). Utan sparade bokstäver delas de ut i följd som förut. Tas ett
  alternativ bort står de andra kvar med lucka (C, E); ett nytt alternativ får en bokstav som aldrig använts på banan. Tas en
  hel gafflingspunkt bort behåller de andra sina bokstäver och den borttagnas faller bort ur koden ("AC" blir "C").
- Banläggningen (tillägg 2026-11-12 c): grenens bokstav sparas när en banas grenar ändras och står kvar när en annan gren
  tas bort; utan sparade bokstäver gäller Purple Pens ordning. .ppen bär bokstäverna i O-Tids namnrymd; en fil från Purple
  Pen paras efter innehåll vid inläsning. "Överför till tävlingen" ger samma koder och kräver bekräftelse med namn när en
  tilldelad löpares kod får andra kontroller eller försvinner.
- När en struktur sparas (`forkingVariantCodeMap`) behåller löparen sina bokstäver i de punkter som finns kvar; en rättad
  kontrollkod ger samma kod med nya kontroller (avlästa räknas om). Försvinner löparens bokstav, eller tillkommer en
  gafflingspunkt, får löparen en ny variant genom fördelningen (avläst: den som stämplingarna passar). Samma regel för
  stafettsträckor, men en sträcka fördelas inte här utan blir utan variant och väljs i lagvyn. Beskedet och kvittot visar
  varje löpare som byter kod (namn, före, efter, ny karta), historiken får en post per löpare. Omräkning i samma
  transaktion som sparandet.
- Varianter utan struktur (banfil) får en härledd struktur för bilden; den kan sparas ("Gör om till struktur") när den
  klarar reglerna.
- Rättvisekontroll per gafflingssätt (`course.forking_mode`): Utjämnad varnar för varje sträcka som inte finns lika många
  gånger i alla varianter; Fulgaffling gör sträckor i enkla gafflingars alternativ till en upplysning. Kontrollen stoppar
  aldrig sparande, lottning eller avläsning.
- Sträcktidsanalysen för en gafflad klass jämför varje kontrollpar mellan alla som sprungit det (`buildLegSplitTable`);
  per variant (`splitTablesByVariant`) är ett val.

## Kartor till starten (steg 61)

- En plan (`planMapBundles`) ger tryckantalet, kartbuntslistan och baksidorna, så att ordningen och räkningen alltid är densamma.
  Grupp per bana och variant; tryckantal = löpare med varianten + lediga lottade tider + reserv (procent avrundat uppåt eller
  antal per variant). En ledig tid i en gafflad klass får den minst använda varianten (samma regel som efteranmälan), i
  tidsordning. Löpare utan giltig variant får ingen karta förrän de fått en variant. Stafett- och rogainingklasser ingår inte.
- Startnummer: löpande i startordning (tid, klass, namn; lediga tider får ett nummer; fri start sist per klass). Varianten
  påverkar inte numret. Baksidorna: en avdelare per variant och exakt tryckantalet sidor (löpare, lediga tider, reserv).
- Utskriften sparar läget; ändringar sedan dess (ny, borttagen, variant, klass, starttid, flyttade nummer och för baksidorna
  tryckantal) visas överst.
- Fel karta (`wrongMapVariants`): felstämplad mot den tilldelade varianten men utan fel mot en annan variant av samma bana
  (samma matchning, kontroller ur funktion och tidsrättningar som bedömningen). Bara ett besked; inget byts automatiskt.
- Okänd bricka kopplad till en löpare (kontrollvyn, avläsningsvyn med och utan nät, användartestet 2026-11-12): avläsningen
  bedöms mot varianten som stämplingarna passar och den sparas på löparen. Skiljer den sig från den tilldelade
  (`linkVariantChange`) visas bytet i beskedet, granskningen, deltagarkortet (`linkedVariant`), historikraden och som en liten
  markering i arbetsytans deltagarlista; publikt ändras inget. En avläsning av en känd bricka byter aldrig variant (fel karta).
- Kontrollen före tävlingen (`forkingReadiness`): varianter utan löpare (väntat när löparna är färre än varianterna), löpare utan
  variant, ojämn fördelning per gafflingspunkt (mer än en löpare i skillnad), högst 100 varianter och 26 bokstäver.
- Layouter (ADR-0217): en grupp per bana, variant *och* klassens layout i banläggningen (`event.classLayouts`, klassnamn →
  layout); reserven räknas per grupp, så reserverna följer klassens layout. Utan val gäller huvudlayouten och grupperna är som förut.

## Banhemlighet (steg 52, ADR-0176)

- Banorna (gafflingsbilden, kontrollernas lägen och kontrollkartan) är publika när arrangören valt "Visa banorna publikt
  nu", när resultaten är fastställda eller när det finns deltagare och alla ej strukna har ett resultat eller beslut (även
  ej start; ett borttaget beslut räknas inte). Utan deltagare är de hemliga. Läget räknas vid varje fråga (`courseSecrecy`).
- Innan dess visar inget publikt svar gafflingsbilden eller kontrollägen; variantkoden och sträcktiderna står kvar.
  Arrangören och funktionärerna ser allt. Valet sparas med en auditpost och går att ångra.
- Kontrollkartan (`layoutControlMap`): lägen i kartbildens pixlar (georefererad karta), annars i meter ur WGS 84, annars ur
  kartlägena (mm) med kartans skala. Belastning (`controlLoads`): banor, varianter, planerade löpare (utan variant bara
  kontroller som alla varianter har) och stämplingar (sträcktider). Löparens stämplingar (`runnerControlMarks`): sträcktid =
  stämplad, bland extra stämplingar = fel ordning, annars saknas; ur funktion = frivillig.

## Tävlingsdygnet och klockslag (steg 58, ADR-0178)

- Tävlingsdygnet är från 00:00 på tävlingsdagen till kl 12 dagen efter i tävlingens tidszon (`inRaceDay`,
  `RACE_DAY_END_HOUR_NEXT_DAY`). En tävling som börjar på kvällen och går över midnatt hör till tävlingsdagen; stämplingar
  efter 00:00 är tävlingens, och "annan dag" i stämplingslistan gäller bara utanför tävlingsdygnet. Radiopollern och
  övningsstationen räknar också med tävlingsdygnet.
- Ett klockslag som skrivs in (omstart, start, sista start, rättad tid) blir det av tävlingsdagen och dagen efter som ligger
  inom tolv timmar från en känd tid i tävlingen (masstart, första start, klassens tidigaste start, den avlästa tiden),
  annars tävlingsdagen (`parseRaceClockNear`). En omstart kl 00:30 efter en masstart kl 22:00 är alltså natten efter.
- Resultat, SPORTident-tider och stafettens starter räknas med ögonblick och påverkas inte av datumgränsen. Stämpling
  efter mål eller före start har ingen betydelse (ägarens beslut, oförändrat).

## Placering vid avläsningen (steg 57, ADR-0177 beslut 10)

- Avläsningens kvitto från servern har löparens preliminära placering när resultatet är godkänt: plats bland de hittills
  godkända i klassen, antal godkända och avståndet till ledaren (eller ledarens marginal till tvåan). Samma rangordning som
  resultatlistan (`readoutStanding` med `rankClassResults`): lika tid ger samma (delad) placering, en gafflad klass rankas
  ihop, rogaining rangordnas på poäng och sedan tid och avståndet anges i poäng när poängen skiljer. Ej godkända
  (felstämplad, maxtid, ej start …) får ingen placering.
- Stafett (`relayReadoutStanding`): lagets placering efter sträckan, räknad som om stafetten hade så många sträckor (summan
  av sträcktiderna, omstartslag efter de andra med förvalet), och löparens sträcktid mot de andra på sträckan. Flera löpare
  på sträckan och teamsprint följer ADR-0174 (växlar när, godkänt när). Ett lag med en underkänd sträcka får ingen
  lagplacering; sträcktiden placeras ändå när sträckan är godkänd.
- Placeringen räknas på servern ur den senast räknade resultatlistan med de nya avläsningarna inlagda, aldrig i
  webbläsaren. Utan nät står att den visas när nätet är tillbaka; den kommer när kön har skickats. Den sparas inte.

## Statusbeslut

- Arrangören kan sätta ej start, ej fullföljt, disk, utom tävlan, deltog utan tid, godkänt manuellt samt
  ändra start- eller sluttid. Alla beslut går genom ett flöde (`setEntryStatus`) och lägger till en ny
  revision med orsak och aktör (kontot).
- Ett återtagande är också en ny revision; den återställer det tidigare utfallet men räknar inte om.
- Steg 31: beslut ligger som en stapel ovanpå avläsningarna och följer med över ny avläsning och omräkning (disk,
  godkännande, brutit, utom tävlan, deltog utan tid, rättad mål- och starttid, manuell tid och godkända kontroller); ett
  återtagande tar bort det översta. Bara ej start ersätts av en senare avläsning. Nya beslut bygger på senaste tekniska
  bedömningen under besluten. Manuell tid (`MANUAL_TIME`) bedömer avläsningen med arrangörens start- och måltid (eller
  bara tiden utan avläsning) och arrangörens status; tas ett beslut utan avläsning bort blir det inget resultat
  (`MANUAL_RESULT_REMOVED`). Brutit går utan avläsning. Orsaken sparas i `result_revision.note`.
  Historiken för en löpare är dess revisioner; det finns inga separata besluts- eller återtagandetabeller.
- Ett beslut bär löparens senaste revisionsnummer (`expectedRevision`). Har en annan revision tillkommit sedan
  formuläret öppnades avvisas beslutet (konflikt), och arrangören får se det nya läget. Tävlingens version
  jämförs inte (steg 23).
- Steg 35: disk, utom tävlan (`OOC`) och "Deltog utan tid" (`NT`, tidigare "utan tidtagning") går med och utan avläsning,
  precis som brutit. Utom tävlan behåller avläsningens tid och sträcktider men placeras aldrig; utan avläsning har den
  ingen tid. Deltog utan tid har aldrig tid (steg 38: med avläsning sträcktiderna), visas som "Deltog" sist i klassen (efter
  ej start) och exporteras i IOF XML som `NotCompeting` utan `Time` (steg 38: med avläsningens sträcktider) (IOF 3.0 har ingen egen status;
  `Finished` betyder "inte kontrollerad ännu"). Ett gällande beslut utan avläsning räknas som i mål i kvar i skogen.
  Tas ett beslut utan avläsning bort blir det inget resultat (`MANUAL_RESULT_REMOVED`).
- Steg 38: brutit, disk, utom tävlan och deltog utan tid med avläsning behåller avläsningens start och sträcktider fram
  till sista stämplade kontrollen (utan målstämpling bedöms avläsningen med ett mål långt efter starten), men aldrig mål,
  löptid eller placering. IOF: DidNotFinish respektive NotCompeting med SplitTime (banans övriga kontroller "Missing"),
  utan Time. Utan avläsning är besluten bara status.
- Steg 38: "Bekräfta felstämplad" (`MANUAL_MISPUNCH_CONFIRMATION`, valfri orsak i `note`) är ett beslut ovanpå en
  felstämplad bedömning med samma utfall (MP med sträcktider); "Ta bort bekräftelsen" är återtagandet. Det ligger kvar
  över ny avläsning och omräkning som andra beslut. En bekräftad felstämpling (och manuell tid som felstämplad) räknas inte
  som "att titta på"; felstämplade stoppar aldrig "Resultaten är klara".
- Steg 45: disk och utom tävlan går även ovanpå en manuell eller rättad tid (att ta bort dem återställer den manuella tiden).
  Ett kvarliggande beslut som döljer en senare avläsning med annat utfall (`decisionHidingReadout`) visas som "Beslut att se
  över" i deltagarkortet, kopplingskvittot och Efterarbete; samma avläsning igen ger inget besked.
- Disk kan ha en valfri orsak (`result_revision.note`, bara på `MANUAL_DISQUALIFICATION`); den syns bara för
  arrangören. Publikt står "Disk." och orsaken exporteras inte.
- "Markera alla kvar i skogen som ej start" (Resultat) sätter ej start på alla utan avläsning och beslut, efter
  en förhandsvisning och en bekräftelse; den som stämplat vid radio eller prickats av vid starten listas för
  kontroll i stället. Samma begäran igen ändrar inget.
- "Resultaten är klara" (PLAN.md steg 27) fastställer i en transaktion varje klass med anmälda vars senaste fastställande
  inte stämmer och sedan hela loppet, och loppet pekar på det (`race.official_result_finalization_id`). Listorna är
  "Officiella resultat" så länge varje icke struken löpares senaste revision är den fastställda; annars preliminära tills
  arrangören trycker igen. "Gör resultaten preliminära igen" nollställer bara pekaren. Steg 38: varje avgjort resultat kan
  fastställas, även manuell tid, rättad tid och godkända kontroller; bara oklart stoppar (saknat resultat, inaktuellt
  underlag, okänd bricka, ogiltig revision), och hindret anges per löpare. Klassvis fastställande finns under
  Avancerat. Fastställda resultat fryses och senare revisioner ändrar inte en fastställd export.
- Ta bort och stryk (steg 27): en deltagare utan resultatrevision tas bort helt med det som bara hör till den (journaler,
  brickkoppling), och en lottad tid blir vakant igen. Med en revision (avläst, beslut) stryks deltagaren i stället:
  `entry.struck_at` döljer den i alla listor, avläsningspaketet, lottning, kvar i skogen, speaker, IOF-export och
  fastställande, och brickan släpps. Revisionerna och de råa avläsningarna står kvar. Eventors "struken" ger fortfarande
  ej start (ADR-0170 beslut 4). En klass utan anmälda och en bana som ingen klass använder och inget resultat bedömts mot
  kan tas bort.

## Stafett (ADR-0169 beslut 3, ADR-0174)

Koden finns i `packages/domain/src/relay.ts`, `relay-starts.ts`, `relay-forking.ts`, `relay-parallel.ts` och `team-sprint.ts`.

- En sträcka springer sin egen bana (`relay_leg.course_version_id`) eller klassens; `entryCourseVersionId` är regeln.
  Steg 56: formulären sparar varje sträckas bana uttryckligen och klassens bana är sträcka 1:s (den visas inte); NULL
  (= klassens) finns kvar för äldre klasser och IOF-import. Regeln i domänen är oförändrad.
  Underlagshashen använder sträckans bana.
- Startsätt per sträcka: masstart, växling, omstart (fast tid) och flygande omstart (ledarlagets växling till sträckan plus
  en gräns i minuter; ledaren är första laget som växlade, oavsett status). Sträcka 1 är masstart. Starterna räknas för
  hela klassen (`relayClassLegStarts`) och sparas som sträcklöparens fasta starttid; ändrad start räknar om sträckan.
  Saknad avläsning eller brutit utan mål på föregående sträcka ger omstartstiden.
- Lagets tid är summan av sträcktiderna. Ett lag är godkänt när alla sträckor är godkända. Lag som deltagit i omstart
  placeras efter lag med enbart vanliga växlingar (SOFT TR 5.8.2, förval) eller efter tid med övriga (klassinställning).
- Gaffling per klass: utjämnad (rättvisa kombinationer, varning per lag som inte springer samma kontrollsträckor som de
  flesta) eller fulgaffling (jämn spridning, bara upplysning). Fördelningen är deterministisk med klassens frö.
- Ändrad stafettklass eller variant: ändringen görs och avlästa sträckor med ändrat underlag räknas om i samma
  transaktion; byter någon status visas först ett besked. En sträcka med resultat tas inte bort. Ett lag utan resultat tas
  bort helt; med resultat stryks det (`team.struck_at`, sträcklöparnas `entry.struck_at`).
- Upp till 30 sträckor.
- Flera löpare per sträcka (2–4, `relay_leg.runners`; löparens ordning `entry.relay_leg_order`, NULL = 1): sträckan växlar
  när första i mål (förval) eller sista i mål (när alla har ett resultat, senaste måltiden) och är godkänd när alla är
  godkända (förval) eller minst en. Sträckans tid är från sträckans start till växlingen.
- Teamsprint (`class.relay_readout_mode`, NULL = ingen): en bricka per löpare (sitter på löparens första sträcka; övriga
  sträckor pekar på den med `entry.relay_card_entry_id`).
- Teamsprint med utläsning efter varje sträcka (`EACH_LEG`, förval, som MeOS): varje utläsning går till löparens första
  sträcka utan resultat och bedöms mot stämplingarna efter föregående utläsnings mål och brickans mål; sträckans start är
  föregående sträckas växling. Samma måltid igen är en omläsning; en tidigare måltid eller en utläsning när alla sträckor
  har resultat blir en okänd utläsning med besked. Glömd utläsning: delas vid växlingskontrollen om klassen har en, annars
  efter banorna i tur och ordning – då får bara sista sträckan resultat och de tidigare visas som "Utläsning efter
  sträcka X saknas" tills manuell tid. Vilken utläsning varje sträcka bygger på står i sträckans resultatrevision.
- En stafettsträcka som saknar start för att föregående sträcka saknar växling (`MISSING_START`) räknas som ute i
  lagresultatet, inte som felstämplad.
- Teamsprint med utläsning efter sista sträckan (`LAST_LEG`, steg 48): avläsningen delas vid klassens växlingskontroll (`class.relay_changeover_code`, dubbel
  stämpling inom 60 s räknas en gång); del j bedöms mot löparens j:e sträcka från sträckans start och slutar vid den j:e
  växlingsstämplingen, lagets sista sträcka vid målet. Saknad växlingsstämpling: delen får inget mål (felstämplad) och
  beskedet "Växlingsstämpling saknas".
- Klassynken upprepas tills inga starter ändras: en omräknad sträcka kan få ett mål och ge nästa sträcka en start.

## Lottning

Koden finns i `packages/domain/src/start-draw.ts` (ordningen inom en klass i `start-draw-order.ts`). Samma underlag och
samma frö ger alltid samma tider.

- Minutstart: löparna blandas med fröet (en egen ström per klass), klubbsepareras och får tider med klassens intervall.
  Vakanser sprids jämnt. Masstart: alla i klassen får samma tid.
- Startgrupp: klasser vars banor börjar med samma 1–3 kontroller ("Startgrupp avgörs av de första N kontrollerna",
  standard 1) startar aldrig samma minut. En gafflad bana har en följd per variant; klasser hör till samma grupp om
  **någon** variant delar början (den säkra regeln), och grupperna slås ihop i kedja.
- Startfålla: klasser vars banor (någon variant) har samma första kontroll. Tak per minut gäller totalt och per fålla;
  varje minutstart och vakant tid räknas, en masstart som en start. Med en kontroll som avgör är fållan och gruppen samma.
- Klasser som inte lottas behåller sina tider (löpare och vakanta tider) och de nya tiderna läggs runt dem. Klasser med
  senare start (klockslag eller minuter efter första start) placeras först, på sin tid eller första tillåtna minut efter
  (varning); övriga fyller runt dem i egen ordning eller automatiskt (masstart först, sedan största klassen).
- Seedade löpare (`entry.seed_rank`, 1 = bäst) lottas sist i klassen med bäst sist, eller jämnt utspridda med bäst sist;
  övriga lottas fritt före. Ranking kan läsas från en CSV-fil (bricka, annars namn och klubb).
- Regelbrott som inte går att undvika (sista start räcker inte, senare start flyttad, befintliga tider över taket eller i
  samma grupp samma minut) är varningar i förhandsvisningen, aldrig fel. Inställningarna sparas med lottningen
  (`race.start_draw_settings`).
- Efteranmäld i lottad klass: första lediga vakanta tid, annars första minut efter klassens sista start som ingen annan
  klass med samma första kontroll använder.
- Ny löpare i en lottad klass med masstart (`massStartForNewEntry`, användartestet 2026-11-12): masstartens tid, var
  löparen än läggs till (arbetsytan, avläsningsvyn med eller utan nät, kontrollvyn). Direktanmäld vid minutstart får ingen
  tid; startstämplingen gäller. Avläsningspaketet bär masstarterna (`massStarts`).

## Revisionsregler

- En ny avläsning skapar en ny revision när brickan är känd. Steg 31: har brickans deltagare redan ett resultat från en
  annan avläsning av brickan och brickan använts i ett nytt lopp efter den avläsningens mål, blir den nya avläsningen
  okänd ("redan avläst för X – lånad bricka?") och den förstes resultat står kvar. Kopplas den till någon annan flyttas
  brickan; omräkning utgår från deltagarens egen avläsning (resultatet följer avläsningen, inte brickan), utom när
  deltagaren fått en annan bricka sedan dess. Steg 45: brickans senaste avläsning används bara om ingen annan deltagares
  resultat bygger på den; annars NO_READOUT.
- Ändrad bana, redigerad klass, ny lottning och ändrad starttid räknar om berörda löpares avlästa resultat
  med en ny revision (`EXPLICIT_RECALCULATION`) och en auditpost; tidigare revisioner skrivs aldrig om.
- Revisionen lagrar motorversion, avläsningspaketets version (`snapshot_version`), banversion, orsak och
  underlagshash. Paketversionen höjs bara när avläsningspaketets innehåll ändras; underlagshashen per löpare
  (ADR-0169) avgör om ett resultat är aktuellt.
- Placering och tid efter lagras inte; de härleds från de senaste publicerade revisionerna i klassen.
- Samtidig mottagning och omräkning serialiserar nästa revisionsnummer per deltagare (deltagarraden låses).

## Import

- IOF `EntryList` innehåller anmälan men ingen starttid, och `CourseData` klass–bana men inget startsätt.
  Nya klass–ban-kopplingar börjar därför som `PUNCH`.
- En individuell `StartList` får sätta klassen till `FIXED` och varje täckt deltagares starttid (med
  UTC-offset). Namn används aldrig som identitet.
- Dubbla klass- eller bannamn i samma tävling avvisas.

## Immutabilitet

Applikationslagret erbjuder ingen ändring eller borttagning av råmeddelanden, banversioner,
resultatrevisioner, importfiler eller journaler. Databasen avvisar `UPDATE` och `DELETE` på dessa tabeller
med triggers. Undantagen körs med purge-flaggan (`otid.purge`) i samma transaktion: superadminens borttagning av en
hel tävling eller ett konto, och (steg 27) borttagning av en deltagare, klass eller bana, där resultatrevisioner,
avläsningar, råa meddelanden och fastställanden är skyddade och stoppar borttagningen.

## Publik resultatidentitet

`Entry.publicResultId` är en slumpmässig, stabil visningsidentitet för en publik resultatlänk. Den är inte
Entryns interna UUID, bricka eller behörighet. Publika svar väljer uttryckliga fält; interna id:n, rådata och
audit ingår aldrig.
