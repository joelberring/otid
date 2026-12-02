# ADR-0215: Förenklade färger för tryck – kartans egna färger som förval, Tryck hos BL med de tveksamma, resten under Avancerat

Status: beslutad 2026-11-07 (städrundan, grenen `b2-tryckfarger`; ägarens beslut i projektet, detaljerna nedan beslutade
utan honom eftersom han var bortrest). Ingen migration. Ändrar ADR-0211 beslut 6 (färgerna i ett flöde) och förvalet i
ADR-0183 (profilen "Tryckeri (som i filen)" när tävlingen inte valt någon). Ingen funktion tas bort.

**Bakgrund.** Ägaren: "Jag funderar på om färginställningarna är onödigt komplicerade då man ställer in inställningar per
lager istället för per färg? … orolig att folk ska göra fel". Före ändringen var förvalet "Tryckeri (som i filen)" med banan
överst (Purple Pens sätt), och normens färgordning (ADR-0211 beslut 3, 11 och 12) fick man kryssa i själv under "Redigera
färger". BL-läget visade hela förslaget med alla kartfärger, jämförelsen, lagren och tabellen för hand på en gång.

**Beslut.**

1. **Förvalet "Kartans egna färger".** En ny färdig profil `map-own` ("Kartans egna färger", först i
   `BUILT_IN_PRINT_PROFILES`, `MAP_OWN_PRINT_PROFILE_ID`): kartfilens färger och dekorfärger som i filen, banan i Purple Pens
   lila 20/100/0/0 med övertryck och `courseLayer: "REFERENCE"`, alltså normens ordning med filens relativa ordning bevarad på
   varje sida (normen ur kartan, numren i undre lila i skog). Den gäller när tävlingen inte har `printProfileId`. Att välja den
   sparar `printProfileId: "map-own"`; servern hittar den bland de färdiga profilerna som de andra.
   *Befintliga val ändras inte:* en tävling som har valt en profil (också "Tryckeri (som i filen)" med banan överst) behåller
   den och dess PDF är densamma. En tävling som *aldrig* valt något får normens ordning i nästa PDF; det är ägarens beslut 1
   ("används utan att användaren gör något"). Redan skrivna PDF:er skrivs inte om.
2. **Statusraden.** Överst i "Färger för tryck" en rad: "Färger: kartans egna, i normens ordning (32 färger, 3 över banan)"
   (färgerna som används i kartan; alla tills användningen är känd), "Färger: tryck hos BL (skog), 2 färger kvar att
   godkänna" / "alla godkända", eller "Färger: Egna inställningar (Avancerat) – <profilens namn>". "Visa" fäller ut normen och
   dess regel, banans färg och kartans färger över och under banan (samma lager som förhandsvisningen, `pressLayersFor`).
3. **Två lägen** som radioknappar: "Kartans egna färger" och "Tryck hos BL". BL väljer den senaste BL-tabellen för kartans
   norm (skog eller sprint, `blProfileIdFor`), eller tävlingens godkända kopia av den om den finns (som förut).
4. **Tryck hos BL visar bara de tveksamma färgerna** (`doubtfulRows`): färger utan säker rad i tabellen ("Bekräfta" eller
   "Tvetydig": ingen rad, en rad utan CMYK, andel som skiljer, flera rader, en utgången rad, eller tabellens sida mot kartans
   ordning) och, med normens ordning, färger där förslagets eller den valda BL-raden ligger på andra sidan banan än normen
   lägger färgen (raden får "BL:s tabell lägger färgen på andra sidan banan än normen; O-Tid följer normen"). En beslutad
   tveksam rad står kvar med sin status så att den kan ångras. De säkra godkänns med "Godta alla säkra (n)" i samma ruta.
   Oanvända färger behöver inget beslut (som förut). Jämförelsen före/efter och lagerbilden finns i hela listan (beslut 5).
5. **Avancerat.** Allt från ADR-0211 beslut 6 ligger under "Avancerat" (stängt som förval, också för egna inställningar och
   BL; innehållet ritas först när det öppnas): "Färgprofil" med alla profiler, statusmärket, "Ny profil", banans färg,
   färgordningen (norm, "Kontrollnummer och texter överst"), BL:s hela lista med jämförelse och lager, "Justera färger för
   hand", förhandskontrollen och "Mer" (JSON). Öppnas Avancerat i BL-läget ersätter hela listan de tveksamma.
6. **Egna inställningar** (`colorModeOf` = CUSTOM): allt som inte är `map-own` eller en BL-tabell utan egna rader per färg –
   "Tryckeri (som i filen)", "Kontorsskrivare", den äldre BL-versionen (regler utan tabell), en egen eller importerad profil,
   en ändrad kopia av `map-own` och en BL-kopia med rader för hand (`mapColors`). Den gäller tills man väljer ett av lägena;
   den ligger kvar i tävlingens profiler och kan väljas igen under Avancerat. Ingen radioknapp är vald.
7. **En skallista.** Fliken Utskrift ("Alla kontroller") hade en egen lista utan 1:3 000; den använder nu
   `COURSE_PRINT_SCALES` som banans egenskaper.

**Följder.** Den som aldrig ändrat färgerna får normens ordning (lila under svart, brunt 100 % och blått 100 % för linjer och
punkter, med övertryck) i stället för banan överst; "Tryckeri (som i filen)" finns kvar under Avancerat. E2E-specarna väljer
BL med radioknappen och använder "bl-doubtful" eller öppnar Avancerat för hela listan. Hjälpartikeln "Färger för tryck"
beskriver lägena.

## Tillägg 2026-11-30: tabellen som tryckarens, «Fyll i från» och statusraden

Ägaren förstod inte radlistan (Godta / Behåll filens / Välj BL-rad, Säker/Bekräfta/Tvetydig) eller profilväljaren under Avancerat,
men gillar tryckarens OCAD-lika tabell (ADR-0231). Beslut (ändrar beslut 2–6 ovan; ingen schemaändring, ingen migration):

1. **Samma tabell som tryckaren** (`PrinterColorTable`, med en extra kolumn): Nr, Före (kartfilens färg), Efter (det som trycks,
   `mapColorAdjust` med ljushet och papper som PDF:en), Namn, C, M, Y, K, Ljusare %, banans rad överst. En ändring skriver
   `{ match: { ocadIds: [id] }, cmyk, lighten }` först i tävlingens profils `mapColors` (samma form som tryckarens); blir värdet lika
   med det «Fyll i från» gav tas raden bort (`course-setting-color-table.ts`). Dold och dekorfärg från en äldre egen rad följer med.
2. **«Fyll i från»**: Kartfilen (den färdiga `map-own`), BL skog, BL sprint (den som passar kartans norm först) och egna profiler
   sparade i tävlingen. BL fyller i direkt: säker matchning ger BL:s rad, övriga `row: null` (filens värde), lagrat i
   `colorDecisions` som förut, så att äldre godkända beslut visas som de är. Kolumnen «BL-rad» visar raden eller «ingen – filens
   värde» och byter rad (färgens värden för hand tas då bort). Ingen Godta-knapp; äldre färger utan val får «Fyll i dem från BL».
   Färgordning, norm, nummer överst, papper, linjebredd och symbolmått följer med när man fyller i på nytt.
3. **Statusraden** överst säger alltid vad som gäller («Färger: BL skog · 3 ändrade för hand»), hur många klara PDF:er som gjordes
   med andra färger (jobbets profil, `printProfileFor` på jobbets sparade dokument, jämförd med `printProfileColorKey`; ny valfri
   `profileKey` i jobblistan, ingen ny lagring) och att tryckarens länk följer färgerna här.
4. **Kontrollnummer och texter överst är förval i skog** (`numbersOnTopOf`: saknas = på, bara `false` stänger av), i förhandsvisningen,
   PDF:en, nyckeln och kryssrutan. Tävlingar som inte valt något får numren i övre lila i nästa PDF; redan skrivna PDF:er ändras inte.
5. Borttaget: radlistan med kartbitar och lagerbild, läget «Tryck hos BL», Avancerat med profilväljare, Ny/Ta bort profil, dekorfärg
   och övertryck för hand och förhandskontrollen i rutan (den står vid PDF:en). Kvar: före/efter-jämförelsen (hopfälld) och JSON under «Mer».

**Tillägg 2026-12-01 (passagen över vägen).** Ägaren: «vägpassagen hamnar under vägen». I skog (ISOM) ligger passagens bågar
(708, kontrollslaget CROSSING_POINT) nu i övre lila, så att vägens svarta kanter (svart 100 %, över banan enligt normen) inte skär
dem (`lowerPurple`). Sprint (ISSprOM) har dem kvar i undre lila enligt sin lista. Specialobjektet «valfri passage» är oförändrat.

**Tillägg 2026-12-01 (vit kant runt kontrollnumren).** Ägaren: «Kontrollnumren skulle behöva se ut som sprint med en vit kant runt
texten» (skogskartan; Condes «White outline on control numbers»). Utskriftsprofilen får valfritt `numberOutlineMm` (kantens bredd på
papperet, 0,05–1 mm, två decimaler; saknas eller 0 = av; `numberOutlineOf`). `withNumberOutlines` lägger före varje nummer (role
NUMBER i banans färg, inte tonade) samma text i vitt med `outlineMm`; den ritas bara med linje av 2 × kanten och rund fog och ligger i
numrets lager (`lowerPurple`), så att den följer «Kontrollnummer och texter överst». PDF:en skriver den med textläge `1 Tr` i vitt med
knockout (aldrig övertryck), förhandsvisningen som SVG-text med linje. Kryssruta och bredd (förval 0,2 mm) under Färgordning; tryckaren
får ändra kanten i länken (`PrinterChanges.numberOutlineMm`, prövas av `printerChangesAllowed`). Nyckeln (`printProfileColorKey`) är
oförändrad utan kant. Purple Pens `course-appearance number-outline-width` följer med i .ppen orörd men tolkas inte: inställningen
hör till O-Tids utskriftsprofil. Serverns banbilder (`course-render.ts`, MCP) ritar utan profil och har ingen kant.

**Tillägg 2026-12-02 (valfri passage).** Stockholm by Nights passager är ritade som specialobjektet «valfri passage» (710.1),
inte som kontrollslaget passage, så gårdagens rättning nådde dem inte. Passagens bågar märks nu `passage` och ligger i skog i övre
lila oavsett om de är kontroll eller specialobjekt. Ingen vit kant runt dem (ägaren); den vita kanten gäller bara kontrollnumren.

**Tillägg 2026-12-02 (banans sida per färg och «Passager överst»).** Stockholm by Nights tryck (Högdalen, svensk ISOM 2017-mall)
visade sträcklinjerna under vägfyllningen: snittpunkten i `pressOrder` (allt från den lägsta använda svarta/bruna/blåa 100 % och
uppåt ligger över banan) tar med «Brun 50% – Vägfyllning», vitt för järnväg och gröna punkter. Beslut:

1. **Över/under per färg.** Utskriftsprofilen har `courseSides` (OCAD-id → `OVER`/`UNDER`, validerat, högst 500). `pressOrder(colors,
   norm, sides)` ger både förvalet (`defaultSide`) och det som gäller (`side`). Färgerna över banan är då inte längre ett sammanhängande
   block i filens ordning; PDF:en (`onlyColors`) och förhandsvisningen (`overColorBands`) ritar fortfarande i exakt `rank`-ordning inom
   «över» och inom «under», så kartfilens inbördes ordning bevaras på var sida. Kolumnen «Banan» i färgtabellen (arrangörens och
   tryckarens, `PrinterColorTable`) visar «Över (förval)»/«Under»; ett val lika med förvalet tas bort. Kolumnen finns bara med normens
   färgordning. Tryckaren får välja om (`PrinterChanges.courseSides`, hans val gäller före arrangörens, arrangörens nycklar finns kvar);
   länkens färger bär normens förval (`side`) från när länken skapades (äldre länkar visar «Förval»). Valen följer «Fyll i från», sparade
   tryckprofiler (nummer och namn) och journalen («<id> side»). Nyckeln (`printProfileColorKey`) är oförändrad utan val.
2. **Förvalet för raster ändras inte.** Att lägga `SCREEN`-färger över snittpunkten under banan prövades i tanken: för OCAD:s dubbellinjer
   är det ofarligt inom symbolen (kanterna ligger utanför fyllningen, `offset = (DblWidth + kant)/2`), men en bred svart linje med smalare
   fyllning ovanpå blir en svart väg, och framför allt bygger kartfilens ordning på att fyllningen täcker *andra objekt*: korsande vägars
   kanter och stigändar som går in i vägen. Det syns i varje korsning och går inte att se på färgerna eller symbolerna, bara på objekten.
   Bilagans egen lösning är en separat färg för vägkanter under fyllningen, vilket SBN-filen inte har («Svart 100% – Vägar» bär också
   stigar). Därför behålls snittpunkten som förval, golden-testerna är orörda, och valet i punkt 1 är vägen (för SBN: vägfyllningen Under).
3. **«Passager överst».** Gårdagens rättning (passagens bågar och «valfri passage» i övre lila i skog) är ett val i profilen,
   `passagesOnTop` (saknas = på), med kryssrutan «Passager överst» bredvid «Kontrollnummer och texter överst» (bara skog, inaktiv utan
   normens ordning). Av = undre lila som i bilagan. Ingen vit kant runt passagerna. Tryckaren kan inte ändra den.
