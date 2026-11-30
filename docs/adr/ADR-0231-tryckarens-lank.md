# ADR-0231: Tryckarens länk (tryckläget, steg 1)

Status: beslutad 2026-11-30 (ägarens beslut samma dag; tilläggen om sparade tryckprofiler och steg 2b samma kväll). Bygger på ADR-0214
(kartritarens länk, förlagan), ADR-0183/0184 (utskriftsprofilen och PDF-kön) och ADR-0188 beslut 6 (inget avslöjar om något
finns). Migration 0153. AGENTS.md förbjuder nya koder och credentials utan beslut: det här är det beslutet.

**Bakgrund.** Den som trycker kartorna (förbundets kansli, som trycker Stockholm by Night 9 dec) ska utan konto, via en länk i
ett mejl och en kort kod, komma till en mycket pedagogisk vy där han bara kan ändra färgerna och sedan skapa PDF:erna själv.
Han får inte röra layout, skala, loggor eller banor. Ägaren vill inte skicka via Purple Pen. Färgtabellen ska kännas igen från
OCAD (Karta → Färger).

**Beslut.**
1. **Egen kopia.** «Skicka till tryck» (utskriftssidan, bara ägare och administratörer, inte en gäst) tar en ögonblicksbild av
   valda klara tryckjobb (förfrågan, dokument och version), kartans färger i OCAD:s ordning och arrangörens profil för jobben
   (räknad på servern, `printProfileFor`; jobb med olika profiler kan inte skickas tillsammans). Tryckaren ändrar bara en kopia
   av profilen. Arrangörens dokument och PDF:er påverkas inte; arrangören kan ta tryckarens färger till tävlingen («Använd
   tryckarens färger i tävlingen», sedan 2026-11-30 «Använd tryckarens ändringar i tävlingen» eftersom hela profilen följer med:
   färger, papper, symbolmått och banans linjebredd; som en importerad profil med `PUT_PRINT_PROFILE`) eller ladda ner dem som JSON.
2. **Nyckel och kod.** Nyckeln är 32 slumpade byte (base64url) och står i adressens fragment (`/tryck#<nyckel>`), som webbläsaren
   aldrig skickar till servern eller i Referer. Koden är sex siffror. Bara deras sha256 sparas (`course_setting_print_link`), och
   båda visas en gång. Koden skickas helst separat (texten säger det). Sidan skickar båda i huvudena `x-otid-print-link` och
   `x-otid-print-code`. Fel kod räknas på länken; efter tio fel är länken låst (arrangören skapar en ny).
3. **En länk per tävling** som inte är avstängd; en ny stänger den förra. Länken gäller till och med en dag i tävlingens
   tidszon (förval dagen före tävlingen). «Stäng av länken» gäller från nästa anrop.
4. **Bara färgerna.** Tryckaren skickar bara sina ändringar: CMYK (0–100, en decimal) och ljushet (−100…100) per kartfärg som
   finns i länkens tabell, och banans CMYK. Servern bygger profilen (`applyPrinterChanges`: en rad per färg först i `mapColors`)
   och prövar den med `printerChangesAllowed` (allt annat – dold, dekorfärg, lager, norm, processfärger, BL-tabell och beslut,
   regler och krav, id och namn – oförändrat) och `validatePrintProfile`. Prövningen görs igen när en PDF skapas.
5. **PDF:erna.** «Skapa PDF» lägger arrangörens förfrågan och dokument ur ögonblicksbilden med tryckarens profil i samma kö
   (`course_setting_print_job.print_link_id`). En åt gången och högst 30 per dygn per länk; de räknas inte mot arrangörens tre
   aktiva, syns inte i arrangörens lista (de syns i panelen) och rensas för sig (`keepPerRace` per tävling och slag). Tryckaren
   hämtar bara länkens egna PDF:er (med huvudena, som fil).
6. **Säkerhet.** Ogiltig, okänd, avstängd, utgången och låst länk ger samma svar (404 LINK_INVALID); fel kod 401 CODE_INVALID.
   Varje anrop räknas i spärren per IP-adress (600 i timmen) och per länk (1 200 i timmen). Skrivningar kräver exakt Origin,
   JSON och länkens huvud och avvisar `Sec-Fetch-Site: cross-site`. Svaren cachas inte; sidan indexeras inte och skickar ingen
   Referer. Journalen (aktören `COURSE_SETTING_PRINT_LINK`, länkens id) får skapad, avstängd, öppnad (högst en gång i timmen),
   låst, färger (före och efter per färg), PDF skapad och sparade profiler. Ingen IP-adress sparas med länken.
7. **Drift.** `/tryck` och `/api/print-link/*` står inte bland Caddys publika sökvägar och går till tävlingens instans; Caddy
   ändras inte. Utskriftsarbetarens roll läser `course_setting_print_job` som förut (den nya kolumnen kräver inget).
8. **Kopia, säkerhetskopia och anonymisering.** Länken följer inte med (ögonblicksbilden kan ha löparnas namn). Anonymiseringen tar
   bort en länk som nämner deltagaren, med dess PDF:er.
9. **Sparade tryckprofiler (tillägg samma kväll).** Tryckaren sparar sina ändringar under ett namn («Spara», «Spara som…») och
   öppnar dem igen («Öppna profil…»), som i OCAD:s färgdialog. Färgerna tas ur länken, inte ur anropet. Ägaren är arrangemangets
   klubb (arrangörsklubben i `race_organiser` kopplad till en klubb via `club_setting`) om det finns en, annars kontot som skapade
   länken (`print_link_profile`, exakt en ägare, unikt namn per ägare). Nya länkar från samma ägare ser profilerna. Att öppna en
   profil matchar färgerna på nummer och namn, annars namn; färger som saknas hoppas över och redovisas. Servern gör matchningen
   och prövar resultatet som i beslut 4. Arrangören (ADMIN) ser profilerna under «Sparade tryckprofiler» med «Använd i tävlingen»
   och «Ta bort».
10. **Symbolernas mått (samma kväll, grenen `symbolmatt`, kontraktet i `print-symbols.ts`).** Tryckaren ändrar också kartsymbolernas
    mått vid utskrift (profilens `symbols`: linjebredd, rastrets linjebredd och avstånd, mönstrets bredd, höjd och linjebredd,
    kantlinjens bredd; mm på kartan som i OCAD:s symbolredigerare). Arrangörens webbläsare skickar kartans symboler med måtten i
    filen när länken skapas (`course_setting_print_link.symbols`, Workerns `printableSymbols`). Servern prövar att symbolen finns
    med samma namn, att bara dess ändringsbara mått ändras, att rastrets avstånd är större än linjebredden också mot kartans värde,
    och `printSymbolOverridesAllowed` (gränserna 0,01–5 och 0,01–20 mm, tre decimaler). Fliken «2 Symboler» i tryckarens vy har
    listan som OCAD:s symbolfönster och en redigeringsruta per typ; förhandsvisningen och PDF:en ritar måtten, banans utläggning
    räknas alltid på originalkartan. Sparade profiler tar med måtten och matchar dem på nummer och namn. Mönstrets höjd vid förskjutna
    rader är radavståndet (OCAD «Height») också i en Mapper-fil, där samma mönster är två mönster med dubbla radavståndet
    (`shiftedRows`, granskningen 2026-11-30), så att ett sparat mått betyder samma sak i båda formaten. En osäkerhet tills den
    jämförts med förbundets OCAD: de svenska benämningarna är förslag. Rastrets avstånd (granskningen 2026-11-30): OCAD 9 och senare
    sparar «Distance» mitt till mitt och OCAD 8 mellanrummet (Mappers OcdFileImport: `line_spacing = hatch_dist`, för version ≤ 8
    `+= line_width`); O-Tid läser nu så och ritar mitt till mitt. Punktsymboler, text, streck och mellanrum och dubbellinjer ändrades inte i första versionen (se 11).

11. **Steg 2b (tillägg 2026-11-30, `PLAN.md` T2b).** Tryckaren ändrar också, sparat i samma profil och giltigt i förhandsvisningen
    och PDF:en, utan att kartfilen eller banans utläggning ändras (utläggningen räknas alltid på originalkartan):
    (a) *punktsymboler* element för element som i OCAD (linjebredd för linjer och cirklar, diameter för cirklar och punkter;
    `elements: [{ index, lineWidth?, diameter? }]`) och «Förstora/förminska» för hela symbolen (`scale`, 25–400 %, en decimal;
    ett element som tryckaren skrivit gäller som det står efter förstoringen); (b) *linjesymboler* som OCAD:s flikar: huvudlinjens
    streck (`dashLength`, `dashGap`, `dashEndLength`, `dashSecondaryGap`; mellanrum får vara 0), dubbellinjen (`doubleWidth`,
    `doubleLeftWidth`, `doubleRightWidth`), ramen (`framingWidth`), avståndet mellan symbolerna längs linjen (`symbolSpacing`,
    inte när huvudlinjen är streckad – då följer symbolerna strecken, som i OCAD) och elementen i symbolen längs linjen; (c) *banans
    linjebredd* (`courseLineScale`, faktor 0,5–2, visas i mm på papperet utifrån banläggningens mått): bara banans linjer och ringar
    (COURSE och COURSE_LOWER) när de ritas, i PDF:en (`figureOps`) och arrangörens förhandsvisning (`pageNodes`); ringarnas
    diameter, siffrorna och utläggningen räknas med banläggningens mått; (d) *papperet* (`paper`, procentenheter −30…30 per kanal,
    en decimal) som läggs sist på alla kartfärger (`mapColorAdjust` → `adjustedColor`) och banan (`coursePaint`) i CMYK, klippt till
    0–100, bara på kanaler som redan trycks i färgen (> 0 %; se tillägget nedan); dekorfärgernas plåtar ändras inte (PDF:en säger det i en notis); förhandskontrollen och färgordningen räknar utan papperet;
    (e) *bara framsidor eller bara baksidor* (`sides` i jobbets förfrågan, filtrerat på arkets `back` i `printJobSheets`), bara för en
    utskrift med baksidor; filnamnet och jobbets namn säger vilket. Servern prövar allt (`printerChangesAllowed`,
    `validatePrintProfile`, `fitPrintSymbolOverride` mot symbolen i länken: bara dess ändringsbara mått och element som finns),
    journalen får före och efter per mått («308.1 element 1 lineWidth», `paper`, `courseLineScale`), sparade profiler bär fälten och
    matchar symbolerna på nummer och namn och elementen på plats i symbolen. En profil utan de nya fälten ger samma PDF byte för
    byte. Text ändras inte (teckenhöjden visas). Länkar skapade före tillägget saknar elementen och de nya måtten i sin ögonblicksbild
    av kartans symboler: skapa en ny länk.

12. **Papperet bara på kanaler som trycks (tillägg 2026-11-30, ägarens ombud).** Papperets procentenheter läggs bara på de kanaler
    som har ett värde över 0 i färgen (efter ljusheten): minskningar klipps vid 0, ökningar vid 100. En kanal på 0 % får aldrig
    färg, så en ökning av cyan gör inte K100-svart till två plåtar, och vitt (0/0/0/0, kartans vita täckfärger) förblir vitt.
    Samma regel i `adjustedColor` (kartans färger i Workerns förhandsvisning och i PDF:en) och `withPaper` (banan, tabellens
    Efter-rutor). Tidigare version (granskningen samma dag) undantog bara helt vita färger.
13. **Levande bas (tillägg 2026-11-30, ägarens beslut).** Länken följer tävlingen: FÖRE är arrangörens profil i tävlingens
    banläggning nu (`printProfileFor` med det aktuella dokumentet och det första jobbets förfrågan, som när länken skapas), inte
    ögonblicksbilden. Arrangören behöver inte skicka en ny länk när färgerna ändras. Tryckarens ändringar (kartfärger, banans färg,
    papper, symbolmått, banans linjebredd) sparas som ändringar i `course_setting_print_link.changes` (migration 0154) och läggs
    ovanpå basen; hans rader vinner, övriga följer arrangören. Gäller vyn, sparandet, «Öppna profil…», PDF:en och «Använd
    tryckarens ändringar». Jobbens dokument (layout, banor, skala) är fortfarande ögonblicksbilden. Länkar utan `changes` härleder
    ändringarna ur `profile` mot `base_profile`; går basen inte att räkna fram (banläggningen eller profilen borta) gäller
    `base_profile`. `profile` skrivs fortfarande (profilen på basen vid sparandet) men är inte sanningen. Ändringar som inte går
    att lägga på den nya basen ger ingen PDF («invalid-request») tills tryckaren sparar om.

**Hot och skydd.** Länken i ett vidarebefordrat mejl: koden krävs också och skickas separat; länken kan stängas av och går ut.
Gissning av koden: tio fel låser länken, spärren per IP. En annan sajt som försöker skriva: huvudena kräver en förfrågan som
webbläsaren frågar om först, och Origin prövas. Försök att ändra annat än färgerna: servern läser bara färgändringarna och prövar
profilen. Läsning av annat än länkens PDF:er och kartfil: allt slås upp via länkens id; kartfilen lämnas inte ut om den är
nedladdningsspärrad (då visas bara färgrutorna).

**Konsekvenser.** Migration 0153 bara med tillägg: tabellerna `course_setting_print_link` och `print_link_profile`, kolumnen
`course_setting_print_job.print_link_id` (får vara tom) och aktören i `audit_actor_kind`. Spärrens nya scope står i koden.
