# ADR-0219: Kartritning – kartprojekt, ändringar per objekt och säker tillbakaskrivning

Status: beslutad 2026-11-07 (ägaren startade kartritningen samma kväll). Planen finns i projektdokumentet
`claude/plan-kartritning.md`; stegen K0–K7 står i `PLAN.md`. Ändrar ADR-0179 beslut 1 och 2. Ersätter utkasten ADR-0207
(ändringssatser) och ADR-0208 (kartrevidering) på de pausade grenarna `kartfil-skrivning` och `kartrevidering`, som aldrig
kom in i main; numren 0207 och 0208 lämnas tomma.

**Bakgrund.** Ägaren ritar i Mapper och det fungerar i fält. Det krångliga är att flytta filer för hand och att flera
ritar på samma karta. Värdet ligger i en gemensam version med synk utan nät, och på sikt i hela kedjan från laserdata till
färdig karta med AI som stöd (planen). Grenarna från 2026-11-03/04 hade kontraktet för ändringssatser, läsarnas källor och
paketet `map-revision`, men revideringen var knuten till klubbarkivet med en ny klubbroll. Ägaren valde 2026-11-07
kartprojekt med egna medlemmar i stället.

**Beslut.**
1. **Kartprojektet är det enda begreppet** (`map_project`). En revidering är ett kartprojekt som utgår från en kartversion
   i klubbarkivet (exakt dess sha256). Nya kartor (Mapper med ISOM 2017-2 eller ISSprOM 2019-2), område, delområden och
   underlag läggs på samma projekt i senare steg (K1, K4). Ingen ny klubbroll.
2. **Egna medlemmar per projekt** (`map_project_member`): Ägare (`OWNER`), Ändra (`EDIT`) och Läsa (`READ`). Förslag
   (`SUGGEST`) och arbetssätten Huvudkartritare/Gemensamt kommer i K1 och kräver ingen migration: rollerna bestäms i
   koden och databasen kräver bara formen (som spärrtyperna i 0087). Medlemmar bjuds in med e-post genom inbjudningarna
   (ADR-0206, nytt slag `MAP_PROJECT`); behörigheten kommer när kontot med adressen loggar in, som för klubbar och tävlingar.
   Projekten är aldrig publika och aldrig indexerade.
3. **Vem som startar:** klubbens Administratör eller Ägare startar ett projekt från en kartversion i arkivet och blir
   projektets Ägare. Den som bjuds in får kartfilen; det är det projektet är till för. En ny kartversion i arkivet skapas
   bara av en projektägare som fortfarande är Administratör eller Ägare i klubben.
4. **Ändringar per objekt** (paketet `map-revision`): varje objekt har en nyckel (`b:` + objektets plats i grundfilen,
   `n:` + uuid för nya). En ändring bär id:t för den ändring den bygger på; servern gör den om den bygger på objektets
   senaste ändring, annars är det en krock som en person löser. Två personer krockar bara när de ändrat samma objekt.
   Samma ändring två gånger görs en gång. Klientens kö raderas först när servern kvitterat (AGENTS.md).
5. **Tillbakaskrivning lappar filen** (`applyMapRevision` i `@o-tid/map-file`). Originalet skrivs aldrig över; resultatet
   blir en ny kartversion bredvid. Bara ändrade objekt skrivs om, allt annat finns byte för byte kvar. En tom ändringssats
   ger exakt samma bytes. Efter skrivningen läses filen om och kontrolleras objekt för objekt; hittar kontrollen något
   lämnas ingen fil ut. Mapper först. OCAD vägras tills K7 är prövat i riktiga OCAD (bakom en flagga).
6. **Har grundfilen ändrats på annat håll** skrivs ingenting automatiskt. Ändringarna kan exporteras som en liten egen fil
   (Mapper-fil med bara ändrade och nya objekt, eller GeoJSON) som kartritaren lägger in själv.
7. **Tävlingen först (ADR-0177).** Synken är små anrop på webbinstansen utan tunga beräkningar. Tillbakaskrivningen körs
   bara på begäran av en ägare. Tunga jobb (laser, fuktighet, rendering åt AI) körs i en egen geo-arbetare (K4), aldrig i
   webbinstansen och aldrig på tävlingsdag. Det ändrar ADR-0179 beslut 2 för de jobben.
8. **Principer för senare steg:** AI (Claude via MCP med personens eget konto) lämnar bara förslag som en människa godkänner.
   GPL-program som Karttapullautin körs som separata, oförändrade program och ingen kod kopieras in (som ADR-0168).

**Konsekvenser.** ADR-0179 beslut 1 ("inget skrivs tillbaka") gäller inte längre för kartprojekt; tävlingens kartfil
(`race_map_source`) är fortfarande orörd. Läsarna kan ange varifrån varje objekt kom (`readMapFile(…, { sources: true })`),
vilket kostar en hash per objekt och bara används av kartprojekten. `MAP_READER_VERSION` räknas upp när läsarna ändras; ett
projekt minns versionen den startade med, så att objektens platser kan jämföras.

## Tillägg 2026-11-07 (kväll): projektet ägs av sina medlemmar, klubben är valfri (migration 0090)

Granskningen mot planen visade att beslut 1 och 3 var för snäva: ett projekt måste utgå från en kartversion i klubbarkivet och
bara klubbens administratörer kunde starta det. Det fungerar inte för en ny karta (piloten Kungshatt har ingen grundfil) och
inte med ägarens beslut att inloggningen ska fungera som i resten av O-Tid. Ägaren valde 2026-11-07 "konto, klubb valfri".

1. **Beslut 1 ändras:** ett kartprojekt ägs av sina medlemmar. Grundfilen är en kartversion i klubbarkivet (`ARCHIVE`), en egen
   uppladdad kartfil (`UPLOAD`) eller en ny tom karta (`NEW`, K1). `club_id` och `base_version_id` är nullbara;
   `base_file_name` och `base_source` beskriver grundfilen när den inte kommer från arkivet.
2. **Beslut 3 ändras:** alla inloggade kan starta ett eget projekt från en fil. Från klubbarkivet kan alla som får läsa arkivet
   starta (också Eventor-bekräftade medlemmar); projektet hör då till klubben och klubbens administratörer räknas som ägare.
3. **Nya versioner sparas alltid i projektet** (`map_project_output` med eget innehåll och filnamn) och kan laddas ner av alla
   medlemmar. Projektets ägare skapar dem. När projektet hör till en klubb och den som skriver är administratör där kan versionen
   också läggas i klubbarkivet som en ny version av samma karta (`archive` i begäran).
4. **Ett eget projekt blir aldrig utan ägare:** den sista ägaren kan inte lämna, och kan inte ta bort sitt konto medan andra är
   med (`soleOwnerships`, slaget `MAP_PROJECT`). Är ägaren ensam medlem tas projektet bort med kontot. Ett eget projekt har ingen
   klubbjournal; ändringsloggen och medlemslistan finns kvar.
5. Underhållet tar inte innehåll som ett resultat i ett projekt använder (`sweepMapContent`).


## Tillägg 2026-11-07 (natt): arbetssätt, förslag och delområden (steg K1, migration 0091)

Ägarens beslut, som samarbetet i banläggningen (steg 66): ett kartprojekt har två arbetssätt och personer kan få delområden.

1. **Arbetssätt** (`map_project.mode`, null = Gemensamt): *Gemensamt* (`SHARED`) – alla med Ändra ritar direkt; *Huvudkartritare*
   (`LEAD`) – ägarna ritar direkt, andras ändringar blir förslag. Ägarna byter arbetssätt (`PUT` på projektet med `mode`).
2. **Rollen Föreslå** (`SUGGEST`, rangordning Läsa < Föreslå < Ändra < Ägare): ritar, men allt blir förslag. Ingen migration
   (rollerna bestäms i koden, beslut 2). Inbjudningar med Föreslå fungerar som de andra.
3. **Delområden** (`map_project_area`): polygon i kartans mm med y uppåt (1–20 ringar, 3–2000 punkter), status underlag, grundritat,
   rekat, klart. Ägarna skapar, ändrar och tar bort; den som fått området ändrar dess status. I det egna området ritar man direkt,
   i någon annans blir ändringen ett förslag. Den som fått området har ingen främmande nyckel och nollställs i koden när personen
   tas bort ur projektet eller kontot tas bort (som avsändarna i 0088).
4. **Direkt eller förslag avgörs bara på servern** med `editRoute` i map-revision: ägare alltid direkt, Föreslå aldrig, Ändra i
   Gemensamt direkt utom i någon annans område, Ändra i Huvudkartritare direkt bara i ett eget område. Platsen är objektets punkter
   i det nya läget och i serverns nuvarande läge (en punkt i ett område räcker); för en borttagning av ett objekt som servern bara
   har i grundfilen används ändringens valfria `point` (fältet `at` var redan tiden). En klient kan ljuga om `point` när den tar
   bort ett grundfilsobjekt. Det godtas: ingenting når originalet utan att en ägare skriver en ny version (beslut 5), och loggen
   visar vem som gjorde vad.
5. **Förslag** (`map_project_proposal` och `map_project_proposal_edit`): en grupp ändringar med en kort anteckning, källa `PERSON`
   eller `AI` (K2; AI lämnar bara förslag, beslut 8). Synken samlar ändringarna som inte får göras direkt i ett förslag per anrop
   (utfallet `PROPOSED` med `proposalId`; samma ändring igen ger samma förslag) och svarar med kontots öppna förslag
   (`openProposals`), så att klienten kan ta bort avgjorda ur sin lista. Förslag kan också skapas uttryckligen. Ägarna godkänner
   (ändringarna görs genom samma väg som synken, var och en gjord eller krock) eller avvisar; den som föreslog kan dra tillbaka.
   Loggen har den som föreslog som författare och den som godkände i `map_project_edit.accepted_by` (med `proposal_id`).
   Förslag från en person som tagits bort står kvar.


## Tillägg 2026-11-08: nya kartor (steg K1, migration 0092)

1. **O-Tids egna symbolset** (`packages/map-file/src/template`): ISOM 2017-2 (1:15 000, 1:10 000 förstorat 1,5 gånger) och
   ISSprOM 2019-2 (1:4 000 och 1:3 000 med samma mått), skrivna ur normerna som data i O-Tid. Mappers symbolfiler (GPL) används inte.
   Förenklingar: kantlinjer på ytor är egna linjesymboler (301.1, 501.1, 521.1), några mönster är ungefärliga. Symbolsetet ska
   kontrolleras mot normen innan en karta trycks skarpt; normkontrollen kommer i K6.
2. **En ny karta** (`newMapFile`) är en tom Mapper-fil (XML v9) med symbolsetet, skalan och georeferensen i SWEREF 99 TM.
   Referenspunkten är mitten av områdets omslutande rektangel, kartans 0,0. Kartan vrids mot magnetisk nord: grivationen är
   missvisningen (som personen anger) minus meridiankonvergensen i referenspunkten.
3. **Projektet** (`POST /api/organizer/map-projects/new`, alla inloggade, ingen klubb, `base_source = NEW`) får kartfilen som
   grundfil och området som `map_project.area` (kartans mm, y uppåt, som delområdena). Området kommer som polygon i WGS 84 eller
   SWEREF 99 TM, högst 15 km per sida. I webben: en GeoJSON-fil (t.ex. strandlinjen från QGIS) eller en mittpunkt med bredd och
   höjd. Att välja området på en bakgrundskarta kommer med underlagen i K4.


## Tillägg 2026-11-08: AI-kopplingen, att se och läsa kartan (steg K2, migration 0093)

Beslut 8 och planen (avsnitt 8a): Claude kopplas till O-Tid med personens eget Claude-konto. O-Tid har ingen AI-nyckel.

1. **O-Tid är inloggningsserver (OAuth 2.1) och MCP-server.**
   - Metadata: `/.well-known/oauth-protected-resource` (RFC 9728) och `/.well-known/oauth-authorization-server` (RFC 8414).
   - Dynamisk registrering (RFC 7591) för publika klienter: PKCE med S256 krävs, och omdirigeringen ska vara https eller
     `localhost`/`127.0.0.1`.
   - Godkännandet görs på sidan `/oauth/authorize` av den som är inloggad i O-Tid (samma inloggning som annars). Sidan visar
     klientens namn och vart svaret skickas.
   - Behörigheten `kartprojekt`: se de kartprojekt kontot är medlem i och lämna förslag. Inget annat i O-Tid nås med en AI-nyckel.
   - Åtkomstnyckeln gäller en timme. Förnyelsenyckeln gäller 30 dagar och byts vid varje förnyelse. En gammal förnyelsenyckel
     som används igen återkallar kopplingen.
   - Koder och nycklar sparas bara som sha256. Kopplingarna syns och återkallas under Konto → AI-kopplingar och tas bort med
     kontot.
2. **MCP på `/api/mcp`** (Streamable HTTP, utan sessioner, svar som JSON och ingen ström). Utan giltig nyckel blir svaret 401
   med `WWW-Authenticate` som pekar på metadata.
3. **Verktygen:**
   - `list_map_projects` och `map_overview`,
   - `render_view` (en bild av ett område, med kartans egna färger, rutnät och markeringar),
   - `render_compare` (grundfilen och kartan med ändringarna sida vid sida; ortofoto kommer med underlagen i K4),
   - `list_objects`,
   - `norm_check` (en grundläggande kontroll: minsta storlek och längd, öppna ytor, dubbletter; den fullständiga kommer i K6),
   - `propose_changes`.
4. **AI lämnar bara förslag** (beslut 8). `propose_changes` gör alltid ett förslag med källan `AI`, också när kontot är ägare.
   Förslaget är märkt med personen ("föreslagen av Claude åt …"). Ett förslag har högst 200 objekt och ryms inom 500 × 500 m.
   Läsa-rollen kan inte föreslå.
5. **Det tunga görs i utskriftsarbetaren, inte i webben** (beslut 7):
   - Webben lägger ett kartjobb (`map_project_job`) och väntar högst 25 s på svaret.
   - Utskriftsarbetaren (lägsta prioritet, barnprocess per jobb med tidsgräns och minnestak) läser grundfilen och projektets
     ändrade objekt, ritar med samma ritkod som webbläsaren (`drawMap` med `@napi-rs/canvas`) och skriver resultatet.
   - Resultaten rensas efter en timme.
   - Rollen `otid_print` får läsa `map_project` och `map_project_object` och sköta kartjobbskön (migration 0093 och
     `deploy/db-roles.sh`).
   - Jobben tar sekunder och körs också på tävlingsdagar, som PDF:erna. Regeln att stoppa på tävlingsdagen gäller
     geo-arbetarens långa jobb (K4).
6. **Gränser:**
   - en bild är högst 1 600 px per sida,
   - högst 30 kartjobb per minut och konto, och ett åt gången per konto,
   - registreringen och token-anropen räknas som inloggningsförsök (samma spärr som inloggningen).

## Tillägg 2026-11-08: rekningen, fältet och snabbare redigering (steg K3, migration 0094)

Ägaren vill se vad som är rekat så att flera kan dela på arbetet (planens avsnitt 7b), rita i mobilen utan nät och kunna göra
"väldigt många justeringar i minuten" med små menyer i mobilen.

1. **Rekningens status räknas, den sparas inte** (`recon.ts` i map-revision, i kartans Worker):
   - `UNSEEN` ej rekat, `PASSED` passerat (ett GPS-spår har varit inom siktavståndet), `CHECKED` kollat (en person har
     bekräftat objektet och det har inte ändrats sedan).
   - Siktavstånd per symbolgrupp (förval 25 m terrängformer, berg och anläggningar, 15 m stenar, 20 m vatten och vegetation),
     krympt i tät vegetation (406/407 0,75, 408/409 0,5, 410/411 0,35); halva GPS-noggrannheten (högst 5 m) läggs till.
   - En linje är passerad när 80 % av den, en yta när 50 % av den, varit inom siktavståndet. En lucka över 150 m i spåret är
     tappad signal. Förenklingen (1,5 m) lämnar ingen sträcka längre än 50 m.
   - Täckningen är ett rutnät (5 m) runt spåren; delområdena visar täckt andel och andelen sedda och kollade objekt.
   - Inställningarna ändras av ägarna (`map_project.recon`).
2. **Spåren är personuppgifter.** De syns bara för projektets medlemmar, aldrig publikt eller via delade länkar. Var och en döper
   om och tar bort sina egna; de tas bort med kontot. Den som får föreslå lägger till spår. Punkterna sparas i WGS 84 i delar om
   högst 2 000 (samma del två gånger görs en gång). I telefonen ligger spåret tills servern kvitterat allt; utloggningen räknar
   och tar bort spår som inte skickats.
3. **Bekräftelser** gäller objektets dåvarande senaste ändring (`basis_edit_id`) och räknas bort när objektet ändrats sedan.
   "Godkänn passerade" bekräftar alla passerade i ett delområde.
4. **Fältet:** positionen (visa, följ), spela in spår (skärmen hålls tänd), GPX-filer, punkt här, gå en linje med GPS och
   notiser med foto (migration 0095; id:t från telefonen, klar och ta bort av den som skrev eller ägarna).
   Kartsidan får använda positionen (Permissions-Policy). Sidan, projektet, kartfilen, ändringarna och spåren finns i
   telefonen: sidskalet via `/map-project-sw.js` (samma källa som banläggningens, egen cache och scope bara projektets karta).
5. **Redigeringen** (`curve-edit.ts`): dra i en sträcka böjer den, dubbelklick lägger till en punkt (också på kurvor) eller tar
   bort den, styrpunkterna dras och en mjuk punkt håller kurvan jämn. "Flytta hela" (eller en yta inifrån) flyttar objektet.
   Ett klick på den markerade linjens kant byter inte objekt; Alt-klick tar objektet under.

## Tillägg 2026-11-08: frivilliga topplistor och statistik (steg K3b, migration 0096)

Planens avsnitt 7c. Av från början; inget nytt spelas in.

1. **Två val krävs:** projektets ägare slår på topplistan och väljer hur namnen visas (förnamn, hela namnet eller utan namn;
   `map_project.leaderboard`), och var och en väljer själv "Visa mig i topplistorna" (`map_stats_opt_in`, tas bort med kontot).
   Topplistan syns bara för projektets medlemmar och aldrig publikt. Den egna statistiken ser var och en alltid.
2. **Räknas ur det som finns** (`map-project-stats.ts`): gjorda ändringar per författare (nya, ändrade, borttagna), godkända
   förslag från personer, spåren (antal, km, timmar, rekad yta i 10 m-rutor inom 20 m, nattrunda), bekräftelserna, notiserna
   (skrivna och åtgärdade) och klara delområden. Ändringar från ett förslag som Claude lämnade räknas inte som personens.
3. **Belöna rätt saker:** topplistan sorteras på rekad yta från början; märkena gäller rekad yta, km, natt, kollade objekt,
   åtgärdade notiser, klara delområden och borttagna objekt (generalisering), inte mängden nya objekt.
4. **Säsong** är ett kalenderår. Klubbens och hela O-Tids topplistor väntar (namnen skulle då synas utanför projektet).

## Tillägg 2026-11-08: egna underlag (steg K4a, migration 0097)

Ägaren: den som inte har kartunderlag via ett svenskt API ska kunna lägga upp eget material.

1. **Underlaget är en bild med georeferens** (`map_project_layer`): PNG eller JPEG, världsfilens sex tal (pixelns mitt → systemets
   enheter) och EPSG-koden. Bilden sparas en gång per sha256 i `map_content` på kontots kvot, högst 40 MB och 50 underlag per
   projekt. Föreslå eller mer lägger till; den som lade till och ägarna ändrar och tar bort. Genomskinligheten är projektets; vilka
   underlag som syns väljer var och en.
2. **Webbläsaren gör bilden klar:** en GeoTIFF läses med geotiff (MIT, laddas först när den behövs), läget och koordinatsystemet ur
   filen, skalas ned till högst 8 192 pixlar per sida och blir en JPEG; en PNG eller JPEG behöver en världsfil. Servern tar emot
   bara den färdiga bilden. Inget skickas till Claude.
3. **På kartan** räknas bildens pixlar om till kartans mm ur tre hörn via kartfilens georeferens (samma system direkt, annars via
   WGS 84). UTM (WGS 84 och ETRS 89) stöds nu i `map-file` vid sidan av SWEREF 99 och RT 90.
4. **Rättat:** `otid_map_content_release` kände inte till kartprojekten; innehåll som både var klubbarkivets och ett projekts
   grundfil kunde inte tas bort. Funktionen räknar nu också projektens grundfiler, versioner och underlag.

## Tillägg 2026-11-08: vektorer som kandidater (steg K4b, ingen migration)

Planens avsnitt om baskartor (plandokumentet om aktualisering och baskartor, avsnitt 4).

1. **Läses i webbläsaren** (`map-revision`: `vector-parse.ts`, `vector-import.ts`): GeoJSON (lagret ur `layer`, `objekttyp`,
   `obkod` med flera, koordinatsystemet ur den gamla `crs`-medlemmen, annars WGS 84) och DXF i textform (POINT, INSERT, CIRCLE,
   LINE, LWPOLYLINE, POLYLINE, SPLINE). Koordinatsystemet ur filen, annars ur koordinaternas storlek, annars kartans.
2. **Lagermappning:** ett val per lager, förslag ur ord i namnet (HUS → 521, STAKET → 516, STIG → 505, SJÖ → 301 …) bland
   kartans egna symboler. Profiler per källa och DWG väntar på geo-arbetaren (K4c).
3. **Städning:** objekt utanför kartan, dubbletter och korta stumpar tas bort, brutna linjer med samma symbol slås ihop, slutna
   linjer kan bli ytor. Klippning mot kartgränsen väntar.
4. **Kandidater, inte karta:** resultatet lämnas som förslag (högst 200 ändringar och 3 MB per förslag) med den nya källan
   `IMPORT` (texten matchar redan kontrollen, ingen migration). Ägaren godkänner som andra förslag; AI-kopplingen kan inte välja
   `IMPORT`, och importerade ändringar räknas inte som personens i statistiken.

## Tillägg 2026-11-08: etapper (migration 0098)

Ägaren: kartor görs ofta i etapper. Etappen är ett delområde (K1) med ett revideringsdatum (`map_project_area.revised_on`,
nullbar). Ägarna och den som fått området sätter och tar bort datumet; ett område som blir Klart utan datum får dagens.
Lagret Etapper (av från början, bara på skärmen och aldrig i utskrift eller export) färgar delområdena efter åldern: inom ett
år, 1–3, 3–6, äldre och inte reviderad. MCP-verktyget som visar projektet tar med datumet. Att hämta och köra nytt underlag
bara för en etapp kommer med geo-arbetaren (K4c, K5).

## Tillägg 2026-11-08: normkontrollen (del av K6, ingen migration)

Ägaren: kartritningen ska följa normerna, och kartan ska kunna kontrolleras mot dem i ett läge som slås på och av.

1. **Ren logik** (`map-revision/norm-check.ts`) körs i kartans Worker på kartan med ändringarna, när läget är påslaget och efter
   ändringar. Måtten är ISOM 2017-2:s (avsnitt 2.11.3 och symbolernas parametrar) i grundskalan 1:15 000, ×1,5 på en förstorad
   karta. Linjebredden tas ur kartfilens symbol.
2. **Regler nu:** kurvor (101–103) med mindre än 0,15 mm mellan konturerna, fristående linjer under symbolens minsta längd,
   ytor under minsta yta, mycket smala ytor (2·yta/omkrets under halva minsta bredden, så att bara tydliga fall tas med), slutna
   kurvor under kullens minsta mått.
3. **Sprint** (skala till och med 1:5 000, tillägg samma kväll): ISSprOM 2019-2:s tabell över minimimått (längder för
   murar, staket, branter; ytor och bredder för öppen mark, vegetation, hus, tak, område som inte får beträdas), passagen mellan
   två oframkomliga objekt (201, 301, 307, 411, 515, 518, 520, 521, 529) minst 0,40 mm kant till kant och öppningen mellan murar
   och staket minst 1,00 mm. Objekt som rör varandra stänger med avsikt och räknas inte; en kort mur som når ett oframkomligt
   objekt räknas inte som fristående. Rutnätet jämför nu också grannrutorna, så att ett par över en rutgräns inte missas.
4. Kontrollen visar ställen att se över (romber på kartan, listan i panelen); den ändrar inget och skickar inget.

## Tillägg 2026-11-08: hämtningen från öppna källor (K4c, del 1, ingen migration)

Ägaren: underlag ska kunna hämtas från Lantmäteriet (användarens eget konto), OpenStreetMap och NVDB, för hela kartan eller
en etapp.

1. **Ingen egen container än.** Hämtningarna är korta och går via webbens server: den frågar källan åt webbläsaren (inga
   nycklar eller CORS i webbläsaren, en gräns per konto: 20 hämtningar i timmen) och svarar utan att spara något. Tunga
   processer (laser, Karttapullautin i K5) får geo-arbetaren; beslutet om dess container i drift väntar på ägaren.
2. **OpenStreetMap** (Overpass, `OTID_OVERPASS_URL`, förval overpass-api.de): byggnader, vägar, stigar, staket, murar,
   järnväg, kraftledningar, vatten, markanvändning och träd för en ruta på högst omkring 40 km². Svaret blir samma lager och
   objekt som en vektorfil (K4b) med svenska lagernamn som ger symbolförslag; kandidaterna lämnas som förslag (IMPORT) med
   källan och ODbL i anteckningen.
3. **Etapp:** rutan kring ett delområde i stället för kartans; kandidaterna klipps mot etappens ruta.
4. **Lantmäteriet (del 2, migration 0100, provas):** varje konto sparar sina egna uppgifter under Mitt konto: Geotorgets
   användarnamn och lösenord (Basic, privatperson) eller API-portalens nyckel och hemlighet (OAuth2, organisation). De
   krypteras med driftens masternyckel (AES-256-GCM, kontot och källan autentiseras), visas aldrig igen (bara fyra tecken) och
   tas bort med kontot. Sökningen i `stac-bild` görs av servern; bilden (COG) läses av webbläsaren i delar genom serverns
   `asset`-anrop (Range krävs, högst 32 MB per del, bara Lantmäteriets adresser, omdirigeringar bara dit) och blir ett underlag
   (K4a) klippt till kartan eller etappen, en per bildruta. Adresserna följer Lantmäteriets guider men är inte provade mot den
   riktiga tjänsten (`OTID_LM_STAC_BILD_URL`, `OTID_LM_TOKEN_URL`).
5. **Kvar:** NVDB; laserdata och höjdmodell (`stac-hojd`) med geo-arbetaren (K5).

## Tillägg 2026-11-08: AI-banläggningsassistenten (behörigheten `banlaggning`, ingen migration)

Ägaren: Claude ska kunna granska banorna mot nivån, som en banläggningsassistent, och bara lämna förslag.

1. **Ny behörighet i AI-kopplingen:** `banlaggning` utöver `kartprojekt`. En klient som inte anger scope får båda; godkännandet
   listar vad varje behörighet ger. Kopplingar från före tillägget har bara `kartprojekt` och måste kopplas om.
2. **Verktygen** (MCP, bara med `banlaggning`): `list_course_settings` (tävlingarna där kontot har behörighet i banläggningen),
   `course_overview` (banorna med målnivå eller förslag ur klassnamnen, klasser, längd, stigning, kontrollerna med kod,
   beskrivning i text och läge, sträckorna med fågelväg och riktning, O-Tids varningar) och `add_course_note` (en notis på en
   bana, kontroll, sträcka eller punkt, märkt "AI-granskning:").
3. **Behörigheten** prövas som på sidan (`requireCourseSettingForAccount`, samma regler som sessionen); Kommentera räcker.
   Inget verktyg ändrar en bana, tävlingen, deltagare eller resultat.
4. **Bilden** (`render_course`, migration 0101): ett kartjobb i utskriftsarbetaren ritar banan på tävlingens karta (samma
   `drawMap` och `layoutOverprint` som annars) med rutnät i kartans mm; dokumentet följer med jobbet. Ett kartjobb gäller nu ett
   kartprojekt eller en tävling (precis en av dem; jobbet tas bort med tävlingen).
5. **Nivåstödets mätningar** (`course_level`): samma beräkning som banläggningens sida (ADR-0212: vägval med "följ
   ledstänger", sträckornas och kontrollernas drag, bedömningen mot målnivån) körs som kartjobb `COURSE_LEVEL` med tävlingens
   vägvalsinställningar. Jobbet får minst fem minuter och 512 MB; anropet väntar 90 s och svarar annars att mätningen pågår.
   Samma bana, karta och inställningar (hash i jobbet) hämtar ett jobb som redan räknas eller är klart. Sprintkartor,
   poängbanor och banor med fler än 60 sträckor bedöms inte.

## Tillägg 2026-11-08: geo-arbetaren och Karttapullautin (K5, del 1, migration 0103)

Ägaren: geo-arbetaren körs på en egen geo-server som O-Tid startar vid behov hos Hetzner (förstahand CX23, andrahand CAX11,
båda 4 GB) och raderar efter tomgång, så att användarna inte installerar något och tävlingsservern inte belastas. Det
ändrar svaret 2026-11-07 (samma server under testerna).

1. **Kön:** `map_project_geo_job` och resultatfilerna `map_project_geo_output` (i kartinnehållet, tas bort med jobbet).
   Jobbet gäller laserrutor från Lantmäteriets `stac-hojd` och några av Karttapullautins inställningar (en lista med gränser).
   Två jobb per konto åt gången, högst 16 rutor per jobb och en kvot rutor per månad.
2. **Geo-arbetaren** talar bara HTTPS med O-Tid med sin nyckel (`/api/geo-worker/…`): hämtar jobbet, livstecken med
   förloppet (svaret säger om jobbet avbrutits), laserfilen, resultatfilerna och klart eller fel. Laserfilen hämtas av servern
   med jobbkontots egna uppgifter, som aldrig lämnar servern. Ett jobb utan livstecken i tio minuter läggs tillbaka i kön och
   misslyckas efter två försök.
3. **Karttapullautin** (GPL-3) byggs oförändrat ur källkoden vid en låst tagg och körs som ett eget program i avbildningen
   `otid-geo`; ingen kod kopieras in. En ruta i taget (`processes=1`), rutorna slås ihop (`pngmerge`, `dxfmerge`).
4. **Resultatet:** bilden blir ett underlag (K4a) i rutornas koordinatsystem; kurvor, formlinjer, branter, stup och knollar
   ligger som DXF och läses in som kandidater (K4b) med symbolförslag ur Karttapullautins lagernamn (101–104, 109, 201, 202).
5. **Kvar:** egen beräkning av fuktighet (TWI, DTW) och mark och vegetation ur lasern (K5c, del 2).

## Tillägg 2026-11-08: geo-servern startas och raderas automatiskt (K5b, migration 0104)

1. **Webben** (tävlingens instans) tittar varje minut efter väntande geo-jobb när `OTID_HETZNER_TOKEN` är satt. Finns ingen
   geo-server skapas en med Hetzners API: typerna och platserna i tur och ordning (förval cx23 och cax11 i fsn1, nbg1, hel1),
   Ubuntu med Docker och `otid-geo` via cloud-init, etiketten `otid-geo=<domänen>`.
2. **Nyckeln** skapas per server och följer med i uppstarten; bara dess sha256 sparas (`geo_server`). Den gäller tills servern
   raderas. Driftens fasta nyckel (`OTID_GEO_WORKER_TOKEN`) fungerar som förut för en egen server.
3. **Raderas** efter tomgång (förval 20 minuter utan jobb), om den inte hört av sig inom 15 minuter, efter högst
   `OTID_GEO_MAX_HOURS` (förval 8) och om den har O-Tids etikett men är okänd. Högst tre starter i timmen.
4. **Kostnaden** räknas per påbörjad timme ur `geo_server` mot månadens budget (förval 10 €); räcker den inte startas inget.
5. **Mejl** till superadmin högst en gång per sort och dygn: ingen typ gick att skapa (med förslag på andra typer), en
   reservtyp användes, budgeten är slut, en server startade inte. Användarna ser läget i kartprojektet (igång, startar, startar
   när ett jobb väntar, kan inte startas, budgeten slut).

## Tillägg 2026-11-08: markfuktighet som underlag (K5c, del 1, ingen migration)

1. **SLU:s markfuktighetskarta** (2 m, Skogsstyrelsens öppna WMS) hämtas av servern för kartan eller en etapp i SWEREF 99 TM
   (WMS 1.1.1, så att axlarna är östlig, nordlig) och blir ett underlag med världsfil (K4a). Högst 4000 pixel åt något håll;
   större områden får grövre upplösning. Lagret läses ur tjänstens GetCapabilities (eller `OTID_SLU_MOISTURE_LAYER`).
2. **Webbläsartestet** kör geo-arbetaren (`scripts/geo-worker.ts`) mot webben med en falsk Karttapullautin och falska
   Lantmäteriet och SLU, så att hela kedjan (jobb, laser genom servern, resultat, underlag, kandidater) prövas i CI.
3. **Ortofoto från valfri WMS** (2026-11-13, ingen migration; Lantmäteriets ortofoto är inte igång för ägarens konto): webbpanelen
   «Ortofoto från WMS» under «1. Hämta underlag» läser lagren ur en WMS-adress som användaren anger (`map-project-wms.ts`,
   GetCapabilities 1.3.0 med fallback 1.1.1) och hämtar kartans ruta eller en etapp i SWEREF 99 TM (0,25–2 m per pixel, förval
   0,5; GetMap i 1.1.1, annars 1.3.0 med axlarna nord, öst), högst 4 000 pixel per ruta och 16 rutor; varje ruta blir ett underlag
   med världsfil och kan tolkas med «Tolka flygbild». Förval: Göteborgs Stads öppna ortofoto (CC0). Tillskrivningen står i
   underlagets namn. Servern hämtar en adress som användaren anger, så `public-fetch.ts` släpper bara publika https-adresser
   (port 443, inga användaruppgifter, ingen omdirigering, alla uppslagna adresser publika, kontrollen i anslutningens egen
   `lookup`). Samma kvot som markfuktigheten (`MAP_SOURCE_ACCOUNT`, 20 i timmen) och rollen «propose».

## Tillägg 2026-11-09: generaliseringen som förslag (K6, del 1, ingen migration)

1. **Två säkra steg** räknas i webbläsarens Worker för kartan med ändringarna (hela kartan eller en etapp): förenkla linjer
   och ytor med raka sträckor (Douglas–Peucker, toleransen 0,05–0,2 mm i kartans mm; kurvor lämnas) och ta bort det som
   normkontrollen säger är mindre än normen (små ytor, korta linjer, små slutna kurvor).
2. **Inget ändras direkt:** ändringarna lämnas som förslag med källan `GENERALIZE` (högst 200 ändringar och 3 MB per förslag),
   byggda på serverns senaste läge för varje objekt. Objekt med egna ändringar som inte skickats eller en krock hoppas över.
3. **Kvar (K6, del 2):** kurvavstånd, tunna ytor, delade kanter (topologi), att slå ihop små ytor med grannen och samma steg
   som MCP-verktyg med `refine_to`; de kräver bilder på riktiga kartor innan de läggs ut.

## Tillägg 2026-11-09: baskartornas lager (K6b, del 1, migration 0105)

1. **Stockholms baskarta och parkkarta** känns igen på lagernamnens grammatik (grupp + objekttyp + geometri + karta +
   status) och får symbolförslag enligt utkastet i planen (521, 522, 532, 513, 516, 509, 511, 305, 306, 301, 401, 405, 408,
   501); överskottet (fastighetsgränser, text, höjdkurvor, slänter, snöröjning, parkmöbler, skymt) hoppas över. Byggnadernas
   linjer bredvid ytorna hoppas över. Utkastet ska prövas på riktiga sprintkartor.
2. **Lagermappningsprofiler** (`map_layer_profile`): lager → symbolnummer sparas per konto och kan delas med projektets
   klubb. En fil vars lager till minst hälften finns i en profil får profilens val före förslagen ur namnen.
3. **Kvar (K6b):** DWG via LibreDWG i geo-arbetaren, regler per kodkolumn, städningen (ytor av slutna kanter, trappor),
   försök och passpunkter för att räta upp en karta.

## Tillägg 2026-11-09: fuktighet ur laserns markmodell (K5c, del 2, ingen migration)

1. **I samma geo-jobb** (valfritt): Karttapullautin sparar varje rutas höjdraster (`xyz2.hmap`, 2 m, med
   `savetempfolders=1`); geo-arbetaren (`scripts/geo-moisture.ts`, bara Nodes egna moduler) slår ihop dem, fyller sänkorna
   (priority flood med en liten lutning), räknar flödet (D8) och varje cells höjd över närmaste fuktstråk (HAND, nära DTW).
2. **Inställningar:** kanaltröskeln (tillrinning 0,5–4 ha) och höjden över stråket för blött (0,3–1 m); fuktigt är det
   dubbla, minst 1 m.
3. **Resultatet:** ett eget underlag (blött, fuktigt och fuktstråken i blått) och en DXF med lagren `blott`, `fuktigt` och
   `fuktstrak` som läses in som kandidater med förslagen 308, 310 och 306. Små ytor (under 400 m²) tas bort och hål fylls,
   så att ytorna blir hela ringar.
4. **Prestanda:** fyra rutor (2500 × 2500 celler) tar omkring fem sekunder och 0,5 GB, så CX23 och CAX11 räcker.
5. **Kvar:** vegetation och mark ur laserns returer (K5c, del 3), SLU:s karta som vikt, och tröskelvärden prövade mot
   riktiga våtmarker (Kungshatt).

## Tillägg 2026-11-09: vegetation ur laserns returer (K5c, del 3, ingen migration)

1. **I samma geo-jobb** (valfritt): Karttapullautin körs med `vege_bitmode=1` och skriver klassbilder per ruta
   (`<ruta>_vege_bit.png`: 1 gult, 2 + n grönt i nyans n; `<ruta>_undergrowth_bit.png`: 1 löphindrande, 2 svårlöpt; 1 m med
   världsfil). Geo-arbetaren (`scripts/geo-vegetation.ts`, bara Nodes egna moduler) slår ihop dem i 2 m-celler (flest röster;
   undervegetationens glesa streck räknas inom 5 × 5 celler).
2. **Resultatet:** en DXF med kapslade ytor som kandidater: `oppen_mark` (401), `gron_lattlopt` (406, nyans 2+),
   `gron_svarlopt` (408, nyans 4+), `gron_mycket_svarlopt` (410, nyans 5+) och undervegetationen (407, 409). Minsta yta väljs
   (100–1000 m², förval 300). Gränserna gäller grundinställningens `greenshades` och ska prövas mot riktiga kartor.
3. **Inte gjort:** SLU:s karta som vikt. Laserns returer är skarpare än SLU:s 10 m-raster; en vikt prövas först om
   klasserna visar sig fel i riktig skog.

## Tillägg 2026-11-09: kontrollnumren står still mellan varianterna (ingen migration)

Ägaren såg att numren hoppade mellan banläggningen (hela den gafflade banan) och utskriften (en variant). En variant eller en
del får nu de automatiska numren där hela banan har dem; flyttade nummer (`numberAt`) gäller som förut. Storleken är normens
(siffrorna 4,0 mm i ISOM 2017-2 och ISSprOM 2019-2, skalade med banans storlek och utskriftsskalan). Valet "Placera numren
för varje variant för sig" under Utseende (händelsens `numbersPerVariant`, bara O-Tid) ger det tidigare beteendet.

## Tillägg 2026-11-09: snabbare verktyg i kartredigeraren (ingen migration)

Ägaren: "det måste finnas ett snabbare sätt att växla mellan lager och ritfunktioner än olika menyer … högerklick, något form
av funktionshjul och symbolrutor som Mapper", och "funktioner som förenklar punkter i linjer, gör om till mjuka former och
runda former".

1. **Verktygshjulet:** högerklick, ett långt tryck med fingret eller mellanslag med musen över kartan öppnar ett hjul där man
   är: verktygen (Redigera, Rita, Cirkel, Notis) och de senaste symbolerna (siffrorna 1–9 väljer dem också). Ett objekt under
   pekaren markeras först, och hjulet visar dess åtgärder. Högerklick medan man ritar avslutar linjen (som i Mapper).
2. **Formen** (`map-revision/shape-edit.ts`, rena funktioner): förenkla (Douglas–Peucker 0,05 eller 0,15 mm på kartan, även
   kurvor som plattas ut först), gör mjuk (Catmull–Rom genom samma punkter, hörnpunkter förblir hörn), gör rak, och cirklar
   (fyra kurvor) som linje eller yta med verktyget Cirkel (O): dra från mitten, eller klicka i mitten och på kanten.
3. **Symbolrutorna:** symbolerna kan visas som rutor med bild och nummer (valet sparas i webbläsaren).
4. Verktygsraden och tipsraden har en fast höjd, så att kartan inte flyttar sig när knapparna eller beskedet byts.

## Tillägg 2026-11-09: generaliseringen del 2 och AI-kopplingens verktyg (K6, del 2, ingen migration)

1. **Foga ihop linjer** (`generalize-topology.ts`): linjer med samma symbol vars ändar möts (inom 0,05 mm) blir en linje,
   och en linje vars ändar möts blir sluten (t.ex. kurvor som Karttapullautin delat vid rutornas kanter). Förslaget håller
   ihop den nya linjen och linjerna som gick upp i den (allt eller inget, högst 100 delar per linje).
2. **Ytor inuti en likadan yta** (samma symbol, helt inne i en minst dubbelt så stor yta och inte i dess hål) tas bort.
3. **AI-kopplingen (MCP):** `norm_check` ger också normkontrollen efter ISOM 2017-2/ISSprOM 2019-2 (samma regler som
   editorn), och det nya verktyget `generalize` räknar fram generaliseringen i ett område och kan lämna den som förslag
   (högst 200 ändringar).
4. **Inte gjort än:** kurvavstånd, tunna ytor och att slå ihop små ytor till grannen kräver geometri (förskjutning och
   union av ytor) som ska prövas mot riktiga kartor; normkontrollen visar dem.

## Tillägg 2026-11-09: DWG via LibreDWG i geo-arbetaren (K6b, del 2, migration 0106)

1. **DWG-ritningar** (t.ex. kommunens baskarta) läses in som andra vektorfiler: importen skickar ritningen till servern
   (`POST …/geo-jobs/dwg`, högst 75 MB, måste börja med en DWG-version `AC10xx`), den sparas som jobbets fil `indata.dwg` och
   ett geo-jobb av slaget `DWG` läggs (migration 0106 vidgar jobbets kontroll av slaget; inga data ändras).
2. **Geo-arbetaren** hämtar ritningen (`GET /api/geo-worker/jobs/:id/input`) och läser den med LibreDWG:s `dwgread -O JSON`
   (GPL-3, korskompilerat ur källkoden 0.13.3 med kontrollsumma, eget program). Omvandlingen till DXF och till GeoJSON tappar
   skraffyrerna, där baskartans ytor ligger, så `scripts/geo-dwg.ts` tolkar JSON:en själv, ett objekt i taget ur strömmen:
   modellrymdens linjer, polylinjer med bågar, cirklar, bågar, skraffyrer (ytor med hål), fyllda fyrhörningar, punkter och
   blockens insättningspunkter (med blockets namn), med lagrets namn. Texter hoppas över. Resultatet är `ritning.geojson`.
   DWG tolkas aldrig på O-Tids egen server.
3. **Resultatet** läses in som kandidater från jobblistan; koordinatsystemet gissas ur koordinaterna eller anges i importen,
   och Stockholms lagernamn ger symbolförslag som förut.
4. **Kvar (K6b):** städning av baskartor (ytor av slutna kanter, trappor) och passpunkter för att räta upp en karta.

## Tillägg 2026-11-09: lagren efter normen (ingen migration)

Ägaren: lagerhanteringen ska bygga på normen, och målet är kartor som följer normen. Äldre kartor kan ha objekt efter en äldre
norm, och när kartor kombineras ska det synas tydligt vad som slås ihop.

1. **Huvudlagren** är normens grupper (ISOM 2017-2 eller ISSprOM 2019-2 efter kartans skala: landformer, berg, vatten,
   vegetation, anläggningar, tekniska, banpåtryck) med kartans symboler som underlager. Symboler vars nummer inte finns i
   normen ligger i lagret **Utanför normen**.
2. **Tänd, släck och lås** per lager och per symbol (symbolens val går före lagrets tills lagret ändras igen). Släckta och
   låsta lager går inte att markera; ett låst lager visas fullt eller **nedtonat** (Workern ritar de nedtonade symbolerna
   först med 30 % av färgen och resten ovanpå). Valen sparas i webbläsaren per projekt och person.
3. **Slå ihop symboler:** förslag när två symboler har samma nummer (t.ex. två kartor med var sin 406) eller samma namn, och
   ett eget val (från, till; samma slag). Förhandsvisningen säger hur många objekt som får vilken symbol och varnar när båda
   finns i normen. Varje objekt blir en ändring av symbolen (som går att ångra, och blir förslag där det gäller).
4. **Nästa steg:** skisslager och egna arbetslager (objekt som inte hör till kartan) kräver en egen lagring och kommer
   därefter, liksom en tabell för äldre normers nummer (ISOM 2000, ISSOM 2007).

### Tillägg 2026-11-09: städning av baskartor vid importen (K6b)

Importen städar redan (klipper mot kartan, tar bort dubbletter och korta stumpar, slår ihop brutna linjer). Nytt:

1. **Ytor av slutna linjer:** öppna linjer i ett lager som kopplats till en yta (t.ex. fasadlinjer → byggnad 521) slås ihop,
   och de som sluter sig (ändarna inom 0,05 mm) blir ytor. Det som inte sluter sig räknas som fel form, som förut.
2. **Samma yta från två lager:** dubbletter jämförs oberoende av startpunkt och riktning, så en byggnad som finns både som
   skraffyr och som fasadlinjer blir en yta.
3. **Trappor av steg:** i ett lager som kopplats till trappan (532) blir korta raka steglinjer (högst 3 mm) som ligger
   parallellt (högst 15°) och tätt (högst 1 mm mellan mitterna, inte i förlängningen av varandra) en trapplinje genom
   stegens mitter. Grupper med färre än tre steg lämnas som de är.
4. Allt sker bara inom samma symbol; olika symboler slås aldrig ihop vid importen. Antalen visas i importens sammanfattning.

### Tillägg 2026-11-09: passpunkter för underlag (K6b)

1. En PNG eller JPEG (eller GeoTIFF) **utan georeferens** läggs mitt på kartan (90 % av kartans utbredning, i kartans
   koordinatsystem) i stället för att avvisas.
2. **Passpunkter** för ett underlag (den som lade till det eller ägarna): ett klick på en punkt i bilden, sedan där den ska
   ligga på kartan. Två punkter ger en likformig transform (flytt, vridning, skala), tre eller fler en affin med minsta kvadrat
   (likformig kan väljas). Bilden flyttas direkt; avvikelsen visas per punkt och som medel i meter. Ritningen skiljer bildens
   punkt (kryss) från målet (ring).
3. **Spara** ger underlaget en ny världsfil i kartans koordinatsystem (`PUT …/layers/:id` med `crs` och `transform`, som bara
   ändras tillsammans). Ingen migration: kolumnerna finns sedan 0097.
4. **Rätta kartan med passpunkter** (K6b, samma dag): för en äldre karta som ligger fel mot ortofoto, laser eller vägar. Ett
   klick där något ligger på kartan och ett där det ska ligga ger en passpunkt. Kartan rättas **likformigt** (2+), **affint**
   (3+) eller som **gummiduk** (3+, tunn platta som går exakt genom punkterna och är affin långt bort). Workern flyttar alla
   objekt (också dolda symbolers) eller de i ett delområde: kurvornas styrpunkter följer med, och punkters och texters vinkel
   vrids med kartan där de ligger. Flyttarna lämnas som förslag med källan **PROCESS** (högst 200 ändringar per förslag; källan
   kontrolleras redan med ett mönster i databasen, ingen migration) och räknas inte i statistiken.
5. Försök som sparas och jämförs (planens `map_project_variant`) och kartans georeferens som rättas i stället för objekten är
   nästa steg.

### Tillägg 2026-11-09: K7, begränsad revidering av OCAD (bakom flaggan `OTID_OCAD_WRITE`)

1. `applyMapRevision(original, sats, { ocad: true })` lappar OCAD 9 och senare. Servern skickar flaggan bara när
   `OTID_OCAD_WRITE=1`; utan den vägras en ny version av en OCAD-karta som förut (ändringarna kan exporteras).
2. **Ta bort** = indexpostens status 0. **Ändra** = ny objektpost på samma plats om den ryms i indexets längd, annars sist i
   filen; indexposten får ny position, längd, symbol och rektangel. Objekthuvudets övriga fält behålls, och punkter som inte
   ändrats får tillbaka originalets heltal med alla flaggbitar. **Lägga till** = ny post sist och en ledig indexpost, eller ett
   nytt indexblock som länkas sist. Nya objekt får huvudet, färgen och visningen från ett befintligt objekt med samma symbol.
3. **Vägras:** version 8, krypterade objekt, objekt med objektsträngar (databasattribut, version 12+) och nya textobjekt.
4. **Kontrollen** läser filen igen: orörda objekt på samma plats med samma bytes, ändrade och nya som beställt (0,01 mm,
   hörn, streck och luckor), borttagna borta, rätt antal och originalets bytes utanför de ändrade intervallen.
5. Flaggan tas bort när en lappad fil har öppnats och sparats i riktiga OCAD (2018 eller senare) utan fel.

### Tillägg 2026-11-09: lagren fas 2, arbetslager och skisslager (migration 0107)

1. **Arbetslager** (`map_project_work_layer`, `SYMBOLS`): en namngiven grupp av normens symbolnummer, delad i projektet
   (t.ex. "Stigar att reka"). Lagret tänds, släcks, låses och tonas som huvudlagren, per person i webbläsaren. Ordningen för en
   symbol: symbolens eget val, sedan arbetslagren (släckt, låst eller tonat om något arbetslager med symbolen är det), sedan
   normens huvudlager.
2. **Skisslager** (`SKETCH`) med skisser (`map_project_sketch`): linjer på fri hand (förenklade på 0,15 mm), punkter och korta
   texter i kartans mm, i lagrets färg. Skisserna hör inte till kartan och skrivs aldrig till kartfilen. Ett skisslager kan
   släckas och tonas.
3. **Behörighet:** alla medlemmar ser lagren och skisserna; Föreslå eller mer (projektet öppet) lägger till; den som skapade
   och ägarna ändrar och tar bort. Ett skisslager tas bort med sina skisser. Högst 50 lager och 5 000 skisser per projekt.
4. Kvar: tabell för äldre normers nummer (ISOM 2000, ISSOM 2007) när ägaren har en.


### Tillägg 2026-11-13: AI-kopplingen startar och läser laserkörningar (etapp 1 av «AI:n tar fram ett kartblad»)

1. **Verktygen** (MCP, behörigheten `kartprojekt`): `list_laser_jobs`, `start_laser_job` och `read_laser_output`
   (`packages/application/src/mcp-laser.ts`).
2. **Samma väg som webben:** `start_laser_job` söker rutorna (`searchMapProjectLaserAsAi`) och lägger jobbet
   (`createGeoJobAsAi`) med samma kod som laserpanelen: kontots egna uppgifter till Lantmäteriet, den nyaste skanningen per
   ruta, klipprutan kring kartans område eller etappen (`areaBox` och `laserClip` ligger nu i map-revision), förvalen
   (`GEO_JOB_DEFAULTS`), 30 sökningar i timmen, två körningar samtidigt, månadskvoten, högst 25 rutor och 12 km i sida.
3. **AI-läget:** en körning ändrar inte kartan, den skapar bara underlag och drar av kontots kvot. Den tillåts därför i
   lägena PROPOSE och AUTONOMOUS men inte i READ (`aiGate`), och kontot ska ha rollen Föreslå eller högre i ett öppet projekt
   (som i webben). Att lista jobb och läsa filer kräver bara att kontot ser projektet, också i läget READ.
4. **Kartans mm:** det som behöver georeferensen görs som kartjobb i utskriftsarbetaren (`LASER_AREA`, `LASER_OUTPUT`,
   `map-project-job-laser.ts`). Webben har prövat behörigheten och skickar med etappens polygon och filens innehållsnyckel, så
   utskriftsarbetarens roll behöver inga nya rättigheter. Filerna är i SWEREF 99 TM (5845 läses som 3006) och räknas om med
   `sourcePointToMap`; GeoJSON-objektens egenskaper följer med (`parseGeoJson(text, { properties: true })`).
5. **Gränser i svaren:** högst 500 objekt, 500 punkter per objekt och 5 000 punkter per svar; filer över 24 MB läses inte
   (gränsen är satt efter arbetarens minne, inte uppmätt).
6. Kvar (nästa etapp): ett verktyg som sätter ihop hela grundkartan på servern och lägger in den i projektet;
   sammansättningen ligger i dag i webbläsaren (`apps/web/src/lib/map-project-base-map.ts`). Gjort i tillägget nedan.

### Tillägg 2026-11-13: AI-kopplingen lägger in grundkartan (`apply_base_map`, etapp 2 av «AI:n tar fram ett kartblad»)

1. **Delad sammansättning:** `mergeBaseMap` och det den behöver (hyggen, små ringar, tomter, sankmark, vattenklippning,
   masken för bebyggt, valen bland kullar och branter, `computeCandidates`) är flyttade från `apps/web/src/lib` till
   `packages/map-revision/src/base-map` med en egen ingång, `@o-tid/map-revision/base-map` (den behöver
   `polygon-clipping`, som resten av paketet klarar sig utan). Webbläsaren (kandidaternas Worker och panelerna) och servern
   kör samma kod; `assembleBaseMap` är hela vägen från filerna till kartans objekt med importens förval.
2. **Var det körs:** kartjobbet `BASE_MAP` i utskriftsarbetaren (`map-project-job-base-map.ts`), där grundfilen och
   georeferensen ändå läses, med nivåmätningens gränser (5 minuter, 512 MB) i stället för 60 s och 256 MB. Inte i webben
   (ett helt blad tar sekunder av ren CPU och hundratals MB) och inte i geo-arbetaren (symbolerna, området och det redan
   ritade finns i kartprojektet, och OpenStreetMap och hyggena hämtas vid inläggningen). Webben prövar behörigheten,
   hämtar OpenStreetMap och hyggena (`fetchMapProjectOsmAsAi`, `fetchMapProjectClearCutsAsAi`, kontots 20 hämtningar i
   timmen) och skickar dem med jobbet tillsammans med filernas innehållsnycklar och etappens polygon; `otid_print`
   behöver inga nya rättigheter. Huvudprocessen i arbetaren får inte underlagen (`claimMapJob` utelämnar dem).
3. **Samma resultat som webben:** filerna i `baseMapOutputs` ordning, OpenStreetMap och hyggena för jobbets klippruta,
   symbolerna ur lagernamnen (`suggestedMapping`), klippning mot kartans område och etappen (`areaId`), masken för det
   bebyggda och normens generalisering. `knolls` och `cliffs` (1–10) är reglagen i panelerna (`kullar.geojson`,
   `brantlinjer.geojson`); utelämnade används jobbets egna lager, som när man bara trycker «Hämta grundkartan». Sparade
   lagerprofiler används inte.
4. **Inläggningen:** objekten blir AI-förslag i omgångar om högst 200 ändringar och 3 MB (som importens «Lämna som
   förslag»), genom `createMapProjectProposalAsAi`: öppna i läget PROPOSE (ägaren använder «Godkänn alla»), införda direkt
   i AUTONOMOUS när kontot får ändra kartan, nekat i READ. Varje omgång har ett fast `requestId` ur kartjobbets id, så
   ett upprepat anrop fortsätter där det förra slutade; ett anrop väntar högst 25 s på sammansättningen och lägger in i
   högst 20 s. Ett laserjobb som redan lagts in (märket i förslagens anteckning) nekas utan `again: true`.
5. **Gränser:** laserjobbets filer högst 32 MB tillsammans, högst 60 000 objekt och 48 MB ändringar per laserjobb; större
   blad läggs in en etapp i taget. Uppmätt med syntetiska filer (16 km², 37 MB: 9 s inom 512 MB; 52 MB: minnet tog slut),
   inte med ett riktigt laserjobb. Kartjobbets resultat rensas efter en timme; en inläggning som avbrutits längre än så
   kan inte fortsättas (delarna som hann in står kvar).

### Tillägg 2026-11-13: berg i dagen med reglage

Geo-arbetaren 31 skriver bergbilden `berg.png` + `berg.pgw` (markrastrets rutnät): R = ojämnheten i mm, G = 128 om vegetationen
är öppen plus höjden över omgivningen i dm, B = avståndet till vatten i m (255 = inget). Valet av berg görs i webbläsaren
(panelen «Berg i dagen med reglage», mängd 1–10, förval 3) och på servern med samma kod (`rockAreas`, `rock-choice.ts`):
`berg.dxf` skrivs som förut, men när körningen har bergbilden ersätter regeln med förvalet laserns berg i dagen när
grundkartan läses in och i `apply_base_map` (svarets `rock`); stenar och kullar står kvar. Äldre körningar utan bergbild
behåller `berg.dxf`:s berg. Gränserna (ojämnhet 0,12 → 0,04 m, strand 0 → 40 m, minsta yta 200 → 50 m²) är ägarens första
förslag och ännu inte inställda mot facit.

### Tillägg 2026-11-14: ingen sankmark på sand och grus (SGU:s jordartskarta)

Fuktsteget ser bara höjdmodellen, så på flack mark blir sand som dränerar lika blöt som torv (ägaren 2026-11-13). Servern hämtar
SGU:s öppna jordartskarta (OGC API Features, `jordarter25k-100k`, grundlagret; `OTID_SGU_JORDARTER_URL`, tillskrivning
«Jordarter 1:25 000–1:100 000 © SGU») för rutan på samma sätt som hyggena (`fetchMapProjectSoil`, `…AsAi`, POST
`…/sources/jordarter`, behörigheten `propose`, kontots 20 hämtningar i timmen, högst 10 sidor à 1000 via next-länken som
bara följs på tjänstens egen adress). Klassningen (`classifySoil`, `soil.ts`) är torr = isälvssediment, svallsediment, klapper,
flygsand och postglacial sand/finsand, blöt = torv, gyttja och gyttjelera, annat = resten. Berg, blockmark, talus och
vittringsjord är medvetet inte torra (små myrar i bergsvackor syns inte i kartan), och svämsediment och älvsediment är
översvämningsmark. Regeln (`marshOffDrySoil`, `soil-marsh.ts`) är `difference(sankmark, torr − vattenbuffert)` med 30 m
buffert runt vatten (kartans `vatten` och SGU:s kod 91) så att strandkärr blir kvar; rester under 400 m² tas bort och blöt jord
ändrar inget. Kartans lägesnoggrannhet är 25–200 m, så en liten myr i ett sandområde kan försvinna. Regeln gäller i panelen
«Fukt med reglage» (kryssruta, förvald på; blött och fuktigt), när grundkartan läses in (alla sankmarkens lager, med etapper
för unionens ruta; beskedet säger hur många hektar) och i `apply_base_map` (svarets `soil`). Ett misslyckat anrop stoppar inget:
grundkartan läses in och reglaget räknar som förut (`missing` har `soil`).

### Tillägg 2026-11-17: släpstigar och spår ur lasern, OpenStreetMaps stigar flyttas, etapperna med marginal

Ägaren: «släpstigar … andra former än släpstigar också», «om släpstigarna syns men har hål en liten bit kanske man får gissa att
de fortsätter mellan», «Jag tror att stigarna från OpenStreetMap ligger fel och kan behöva flyttas. Gäller även andra stigar» –
«Ofta».

- **Spår ur reliefen** (geo-arbetaren v39, `scripts/geo-tracks.ts`, steget `tracks`): reliefen (höjden minus medel inom 4 m) i
  1 m, ett linjefilter i 16 riktningar (fåran lägre än marken både 1,5 m och 4 m åt båda sidor, den lägsta punkten räknas,
  längs 25 m), hysteres (95:e/88:e percentilen, minst 3/1,5 cm), masken stängd med 1 m (hjulspåren blir en fåra), mittlinjer,
  raka bitar (minst 24 m, rakhet 0,8), glapp upp till 50 m där ändarna pekar mot varandra (högst 25° fel) binds ihop, kedjor
  under 80 m tas bort. Fuktigt till mer än hälften är diken och tas inte med. Filen `spar.dxf`, lagret `spar_laser`, föreslås
  som otydlig stig (507). Mätt mot kartritarnas stigar och vägar (inom 6 m): Lida P 0,48 / R 0,24, Högdalen P 0,47 / R 0,26;
  ett första prov med sidornas medel på 4 m och 2 m-celler gav många linjer längs hällarnas fot (Högdalen P 0,25). Järvsö
  östra (38 km²) knappt 3 minuter.
- **OpenStreetMaps stigar flyttas** (`snapPathsToTracks`, `base-map/path-snap.ts`) i grundkartan: stigar, traktorvägar och
  gång- och cykelvägar flyttas till en fåra som löper parallellt (högst 25°) inom 15 m längs minst 30 m. Flyttningen jämnas ut
  (10 m) och tonas av mot noll inom 20 m där matchningen slutar och vid punkter som delas med andra vägar och stigar, så att
  nätet hänger ihop. Fåror inom 10 m från och parallella med en stig, väg eller järnväg tas bort efteråt; resten är spår som
  OpenStreetMap saknar.
- **Etapperna räknas med marginal.** Reliefen i Järvsö östra hade raka skarvar mellan etapperna: en etapp klipptes exakt till
  sin remsa, så allt som räknas med ett grannskap (reliefen, kurvorna, fuktigheten) saknade halva grannskapet vid snittet.
  En etapp har nu `reach`, remsan med 50 m (`GEO_CLIP_MARGIN_M`) åt grannetapperna, inom hela klipprutan; lasern klipps till
  `reach` och etappen äger fortfarande bara `clip` (sammanläggningen och webbläsarens `joinStages` klipper till `clip`).

### Tillägg 2026-11-17: Naturvårdsverkets marktäckedata (NMD) och hyggenas kanter

Lasern skiljer inte öppen blöt mark från öppen torr (ägaren 2026-11-17: «kör NMD»). Servern hämtar NMD2023 v2.x (10 m, CC0,
tillskrivning «NMD2023, Naturvårdsverket») ur Naturvårdsverkets visningstjänst (WMS på `geodata.naturvardsverket.se/inspire/lc-nmd/ows`,
`OTID_NMD_URL`; tjänsten har ingen WCS med data). Färgkartan (GetLegendGraphic som JSON, typen «values») ger en färg per klass, och
kartbilden i exakt 10 m per bildpunkt läses tillbaka till klasskoder (`readLandCover`, `map-project-land-cover.ts`; PNG med
palett eller RGBA). Prövat för Gömmaren, Lida och Nåttarö: alla bildpunkter hade en färg ur färgkartan. Samma skydd som
jordarterna (POST `…/sources/marktacke-nmd`, `…AsAi`, kontots hämtningar i timmen). Öppen våtmark (200–228) blir lagret
`sankmark_oppen_nmd` (308) i grundkartan och i `apply_base_map` (`missing` har `land_cover` när hämtningen inte gick); laserns blöta
mark går först och fuktigt klipps mot den. Mätt mot öppna kärr i kartorna: Gömmaren F 0,67 (laserns öppna mark 0,06), Lida 0,27.
NMD:s häll (411) träffade berg i dagen dåligt (Lida P 0,08) och används inte.

Skogsstyrelsens hyggen kommer ur en skillnadsanalys i 10 m-rutor och har hackiga kanter. Ett hygge som laserskanningen är
nyare än tas inte med alls (lasern visar det); annars generaliseras kanten (`cutRing`: 12 m minsta bredd, rundade hörn).

## Tillägg 2026-11-14: etapperna läggs ihop på geo-servern

Ägaren: «det verkade som den andra tråden inte gjorde ihopläsningen på servern. jag skulle vilja att det var så». En körning
som delats i etapper (`split`) blir en körning igen:

- När den sista etappen är klar köar `finishGeoJob` ett jobb med `merge` i begäran (omgången, etapperna med klipprutor, etappernas
  rutor). Jobbet har inga egna rutor och räknas inte mot gränsen för samtidiga körningar. `mergeGeoStages` (POST
  `…/geo-jobs/[jobId]/merge`) köar samma jobb för en äldre körning; den som startade körningen eller förvaltar projektet.
- Geo-arbetaren (version 32, `runMergeJob`) hämtar etappernas filer med GET `/api/geo-worker/jobs/[jobId]/stages/[stageId]/[name]`
  (bara för jobbets egna etapper och bara medan jobbet körs av den arbetaren) och lägger ihop dem (`scripts/geo-merge.ts`) med
  samma regler som webbläsaren använde (`base-map/stages.ts`): objekten klipps till etappens ruta, punkter hör till en etapp,
  slutna linjer i ytfilerna (vegetation, fukt, berg, belagt) klipps som ytor. Bilderna läggs ut hela och sedan etappens egen ruta
  överst, så att skarven går i snittet och inte i marginalen; förskjutningen avrundas till hela bildpunkter. En fil som inte går
  att lägga ihop eller blir över 100 MiB hoppas över (sammanfattningens `skippedOutputNames`), utom kartbilden.
- När sammanläggningen är klar tar `completeStageMerge` bort etapperna och deras underlag och flyttar rutorna till det
  sammanlagda jobbet, så att kvoten räknar dem en gång. Misslyckas den står etapperna kvar och kan läggas ihop igen.
- Vattenytor som klippts i snittet slås ihop i webbläsaren när grundkartan läses in (`joined`, `unionWater`), eftersom
  geo-arbetaren bara har Nodes egna moduler. Övriga ytor möts kant i kant i snittet.
- Under sammanläggningen räknas både etappernas och de sammanlagda filerna mot kontots lagring.

### Bilderna att titta på som WebP (geo-arbetaren 33, migration 0122)

Ägaren: «om det gör det snabbare är det bra». Terrängskuggningen för en etapp på Ornö södra är 4,1 MB som PNG, 3,2 MB som
gråskala med radfilter och 0,75 MB som WebP (kvalitet 80). Geo-arbetaren gör därför om kartbilden, terrängskuggningen och
reliefen till WebP med `cwebp` (libwebp, paketet `webp` i geo-avbildningen; kvalitet 80, alfa utan förlust) innan de skickas:
`karta.webp`, `skuggning.webp`, `relief.webp`, med samma världsfiler. Mätvärdena (fuktdjup, vegetationsklasser, berg, höjd
och laserns raster) förblir PNG, eftersom reglagen läser talen i dem.

- Saknas `cwebp`, går den fel, är bilden större än 16 383 bildpunkter på en sida eller blir WebP inte mindre, skickas PNG som
  förut. En etapp i en delad körning skickar PNG (jobbet har `stage`), och sammanläggningen gör om den sammanlagda bilden.
- Servern tar emot `image/webp` som resultatfil, hittar bilden under endera namnet (`imageNamed`) och läser måtten med
  `webpDimensions` (VP8, VP8L, VP8X). Uppladdade underlag prövas med `imageDimensions` som förut och är PNG eller JPEG.
- Migration 0122 lättar `map_project_layer_media_check` från en lista till formen `image/…`; listan står i
  `MAP_PROJECT_LAYER_MEDIA_TYPES` med ett test. Inga rader ändras.
- AI-kopplingens `training_raster` ger relief och skuggning som WebP från nya körningar.


## Tillägg 2026-11-14: tydligare kurvbild och färre punkthöjder som förval

Ägaren: «det finns en kritik mot autogenererade kartor att det är plottrigt och att läsbarheten tappas … jämföra mot bra
kartritare för att kunna göra medvetna generaliseringar».

- Generaliseringen av kurvbilden görs i webbläsaren på kandidaterna (`clearContours`), inte i geo-arbetaren: den går att
  ändra utan ny körning och kartritaren ser vad som händer. Höjden läses ur jobbets `hojd.png`.
- Tre regler med var sitt reglage 0–10 (förval 5, satta efter Högdalen, Gömmaren och Djurgården): utjämning längs kurvan
  bara där marken är flack (full under 4 %, ingen över 12 %), hjälpkurvor bara där marken ligger över ringen 60 m bort och
  inte närmare en höjdkurva än 5 m, och slutna hjälpkurvor under 150 m² bort.
- En kurvpunkt flyttas aldrig till mark som ligger mer än 1,25 m i höjd från där den låg (25 % av ekvidistansen, ISOM
  2017-2 § 101; hjälpkurvor hälften). Därmed kan två kurvor inte korsas av utjämningen.
- Ingen form på marken skilde kartritarnas behållna små ringar från de andra; därför styr bara ytan, och kartritaren väljer.
- Punkthöjdernas förval är 1,2 m, 85 % och 15 m (geo-arbetaren 34 och `DEFAULT_KNOLL_LIMITS`). Alla möjliga kullar sparas
  som förut.
- Förvalen läggs på direkt när grundkartan läses in (som «Lugna kurvor»), så att första bilden är den generaliserade; panelens
  knapp före/efter visar laserns kurvor som de var. Höjden läses utan färgomräkning (värdet ligger i färgerna).

## Tillägg 2026-11-14: kartans märkning

- En karta som görs ny i O-Tid märks när grundkartan läggs in: ram, logga och en ruta med ursprung, datum, inställningar,
  källor och villkor. Märkningen är vanliga kartobjekt med egna symboler (990–992) i ett eget lager; den går att släcka
  och ta bort och är en upplysning, inget skydd. Importerade kartor märks inte.
- Villkoren följer SOFT:s tävlingsregler (samråd med markägare, jägare och andra berörda inför arrangemang) och Stockholms
  Orienteringsförbunds riktlinjer (kartägaren först). Ingen rad om samråd inför kartritning: det samrådet finns för att
  klubbar inte ska bekosta kartor som inte går att använda (ägaren).
- Nya textobjekt skrivs till Mapper-filer (ankaret nere till vänster på baslinjen, en rad per objekt).

## Tillägg 2026-11-14: en äldre karta passas in mot lasern

- En äldre kartas objekt flyttas med ett mjukt fält, inte objekt för objekt: fältet söks ur kartans höjdkurvor mot laserns
  höjd (en kurva ska ligga på jämn höjd), och föremålen följer då med kurvorna de är ritade mot. Arboga visade att samma
  fält förbättrar branter, punkthöjder, grönt och byggnader, så en gemensam gummiduk räcker som första steg.
- Fältet blir passpunkter i den befintliga rättningen (K6b), så att förhandsvisning, förslag och ångra är desamma. Noder
  utan laserhöjd blir inga passpunkter.
- Att göra om ett tema (kurvbild, grönt) görs i kandidaternas rad: kartans objekt med samma symboler inom kandidaternas
  område tas bort i samma steg som de nya läggs in. Lutningsstreck och andra symboler rörs inte.
- Förvalen för «Tydligare kurvbild» följer terrängen (andelen kurvlängd på flack mark).

## Tillägg 2026-11-16: AI-kopplingen byter ut ett tema och städar det bebyggda

- `apply_base_map` tar `symbols` (bara objekten med de symbolnumren läggs in; grundkartan sätts ihop hel först) och `replace`
  (kartans objekt med samma symbolnummer tas bort i samma steg, för en etapps laserjobb bara i etappen). Det är kandidatradens
  «Byt ut kartans objekt med samma symboler här» för AI-kopplingen. Anledningen var Järflotta: kartans område hade vuxit, havet
  var klippt mot det gamla området, och genom `read_laser_output` och `propose_changes` (500 punkter per objekt, 500 × 500 m
  per förslag) går en kust inte att lägga in rätt.
- `clear_built` städar det som redan ligger i kartan ur tomtmark, hårdgjord yta, byggnader och skärmtak med regeln som gäller
  när grundkartan läses in (`maskBuilt`): tomter som kommit till efteråt, t.ex. ur fastighetsindelningen, fick annars behålla
  berghäll, sankmark och punkthöjder, som ritas över olivgrönt. Kartjobbet är GENERALIZE med `clearBuilt`, så ingen ny jobbtyp.

## Tillägg 2026-11-16: större ändringar genom AI-kopplingen, utan att den drar mer än den behöver

Ägaren: «ska vi stärka ai-kopplingen så att du får göra större ändringar» och «se över så att det inte drar för mycket».

- **Större ändringar bara i läget självständigt.** `propose_changes` får täcka 3 × 3 km när projektet är satt till AUTONOMOUS
  och kontot självt får ändra kartan; förslag som en människa ska granska håller sig inom 500 × 500 m. Allt står i historiken
  som godkända AI-förslag och går att ångra som förut.
- **Ytor med hål** (`rings`, yttre ringen först) i `add` och `reshape`.
- **Hellre peka än skicka koordinater.** `subtract` klipper en yta mot andra ytor på servern; `clear_built` och
  `apply_base_map` med `symbols` och `replace` gör hela teman. Verktygens beskrivningar säger att de ska väljas före `reshape`.
- **Geometri på begäran.** `list_objects` glesar som förut till 40 punkter per objekt; `max_points` (högst 2 000) ger hela
  geometrin, `keys` pekar ut objekten och `brief` utelämnar namn, ruta och ändrad-märke. Ett svar har högst 6 000 punkter och
  säger var nästa anrop fortsätter.
- **Kompakta svar.** Verktygens JSON skrivs med tal och koordinatpar på en rad (`mcp-text.ts`). Med vanlig indragning tog
  varje koordinat tre–fyra rader; ett svar med geometri blir nu mindre än hälften så långt.


## Tillägg 2026-11-17: arbetsstegen i kartprojektet (översynen av kartstegen, ingen migration)

Ägaren: «arbetsstegen för att göra en karta kan vara förvirrande med många oklara namn och undermenyer av samma storlek». Bara
gränssnittets texter, ordning och utseende; beräkningarna och ritverktygen är orörda.

- **Ordningen uppifrån och ned.** Under fliken Lager heter delen «Underlag och grundkarta» och har tre numrerade huvudsteg (h3
  med en siffra i en ring och en rad om vad steget ger): 1 Hämta underlag, 2 Ta fram grundkartan (guiden, sedan «Andra sätt»:
  laserkörningarna, vektorfil/OpenStreetMap, underlag för frihandsritning), 3 Gå igenom utkastet (reglagen). Valen inom ett steg
  står indragna i mindre stil; en rad sist pekar vidare till Symboler, Granska › Normkontroll och projektsidans Exportera.
  Guidens egna steg heter delsteg (h4), så att de inte krockar med huvudstegen.
- **Ett ord per sak.** «Kandidater» heter utkast (det som visas på kartan men inte är inlagt); förslag är fortfarande det som en
  ägare godkänner. Delområde används överallt där man väljer område (inte «etapp», som bara är en laserkörning delad i delar).
  Hänvisningarna till den rubrik som inte fanns («Vektorfil») pekar på raden under kartan. Rubriker: «Laserkörningar
  (avancerat)», «Läs in vektorfil eller OpenStreetMap», «Ortofoto från annan karttjänst (WMS)», «Skogsstyrelsens kartor
  (hyggen, nyckelbiotoper)», «Lägg till en egen bild», «Generalisera kartan», «Färga delområdena efter revidering».
- **Granska i arbetsordning:** Förslag, Normkontroll, Notiser, Rekning, Delområden; arbetssättet och AI-kopplingen (sällan ändrade)
  i en utfällning sist.
- **Projektsidan:** «Nästa steg» får steget Kontrollera och exportera (klart när projektet har en ny kartversion). «Grundversion»
  heter Kartan och exporten står på ett ställe, «Exportera» (ny kartversion, bara ändringarna, versionerna). «Byt namn» heter
  Namn och status.
- Större omflyttningar (en egen flik för stegen, laserpanelen ihop med guiden m.m.) är förslag till ägaren, inte gjorda.

## Tillägg 2026-11-17: första kartan och sedan redigera (översynen av första kartan, ingen migration)

Ägaren (svar på förslagen i tillägget ovan): «kör vidare, bara det blir tydligt vilka steg användare måste gå igenom för att ta
fram en karta första gången. och sen att redigera den», och en beskrivning av vad som behövs hos Lantmäteriet, «kommer upp för
de som försöker göra en karta utan fungerande api-koppling». Bara gränssnittet; beräkningarna, hämtningarna och ritverktygen
är orörda.

- **Lantmäteriet.** En hjälpartikel «Så kopplar du Lantmäteriet» (`lantmateriet-koppla`): Geotorgets användarnamn och lösenord
  (privatperson) eller API-portalens nyckel och hemlighet (organisation), produkterna att beställa (Laserdata Nedladdning, skog
  behövs för första kartan; Ortofoto Nedladdning, Ortofoto historiska Nedladdning och Marktäcke, Byggnad och Fastighetsindelning
  är valfria), var uppgifterna läggs in (Mitt konto › Lantmäteriet), hur man provar (Sök laserrutor) och vad som går utan
  Lantmäteriet. Samma produktlista står på Mitt konto. Kontots läge läses ur det befintliga `GET /api/account/map-sources/lantmateriet`
  (ingen ny fråga till servern): kopplat, inte kopplat, behöver sparas igen (nyckeln bytt) eller går inte på installationen
  (ingen masternyckel). Felkoderna `SOURCE_NO_CREDENTIAL`, `SOURCE_REJECTED` och `REJECTED` (ortofotobilden) ger ett lugnt besked
  (`LantmaterietNotice`, inte rött) i guiden, i laserkörningarna och i steg 1 (ortofoto) med «Så kopplar du Lantmäteriet» och
  «Mitt konto». Fel uppgifter och en produkt som inte är beställd går inte att skilja (Lantmäteriet svarar 401/403 i båda
  fallen); beskedet säger att det är det ena eller det andra. Guidens första delsteg och projektsidans Nästa steg 1 visar läget
  innan man trycker.
- **Fliken Grundkarta** (K1): de tre stegen flyttas ur Lager till en egen flik. Lager har bara lagren: symbollagren, arbets- och
  skisslagren, underlagen (med «Lägg till en egen bild» och passpunkterna) och sist «Kartans inställningar» (magnetisk nord och
  färgerna) i en stängd utfällning (K6). Grundkarta väljs först för en ny karta utan objekt, annars Symboler. Steg 1 heter
  fortfarande Hämta underlag men är uttryckligen valfritt; steg 2 och 3 behövs.
- **Laserkörningarna i guiden** (K2): «Laserkörningar (avancerat)» står som en utfällning sist i guiden («välj rutor och
  inställningar själv»), inte bredvid den under «Andra sätt».
- **Exporten från redigeraren** (K3): «Till Exportera» sist i Granska, efter normkontrollen, till projektsidans `#exportera`.
- **En «Öppna kartan»** (K7): på projektsidan står den i Nästa steg när den visas där, annars under Kartan.
- **Delområden från guiden** (K5): när området är för stort leder guiden till Granska › Delområden.
- **Bearbeta** (K4) står kvar som egen flik; den behövs inte första gången och konkurrerar inte med stegen.
- **Efter första kartan:** när grundkartan är inlagd säger guiden «Rita färdigt» (välj en symbol under Symboler och rita; ändra
  ett objekt med Redigera) med en knapp till Symboler; Nästa steg och hjälpen säger samma sak. En ny hjälpartikel «Redigera en karta
  som redan finns» (`ritlaget-redigera`).

## Tillägg 2026-11-30: otidgeo ritar som en kartritare (geo-arbetare 48, ingen migration)

Ägaren: Detaljerad och Normal var för kantiga och Generaliserad för utsmetad; otidgeo ska ge rena kurvor med de viktiga detaljerna
där det händer något, som en kartritare och efter vad en löpare ser i fart. Orsaken var att motorn bara hade en knapp, hur mycket hela
höjdmodellen jämnades ut, och i brant terräng nästan ingen utjämning alls (σ 0,3–0,5 m plus en förstärkning under metern).

1. **Kurvytan** (`tools/otidgeo/src/forms.rs`) byggs av en ren grundyta (Gauss σ 6 m i skog, 3 m i sprint) och en formyta (σ 1,5 m /
   0,9 m). En form (nos, svacka, kulle, rygg) räknas om den är tillräckligt hög mot omgivningen (dubbla grundytans σ) och stor; slutna
   sänkor räknas för sig. Där en form räknas blandas formytan in mjukt, annars gäller grundytan.
2. **Kartritarens frihet:** formerna förstärks något (1,0–1,3), och en tydlig, rund liten kulle vars topp slutar högst 0,4–0,8 m
   under en nivå lyfts så att den får sin ring. Höjdvakten (högst en fjärdedel av ekvidistansen från markhöjden) gäller som förut.
3. **Linjen** jämnas ut längs kurvan med en längd i meter i stället för Taubin, och hjälpkurvor läggs bara i formernas kärna.
4. **Profilerna** styr vilka former som räknas (minsta form 0,5–1,35 m), inte hur hackig linjen blir. Jobbet bär profilen som
   `settings.profile` (0–4) och ett handskrivet `form_rise`; `smooth_m`, `taubin` och otidgeos `curviness` tas bort ur kontraktet.
   Äldre jobb får sin profil ur `smooth_m` både i «Kör om» och i geo-arbetaren.
5. **Mätningen** görs på Neons bänk (Högdalen, Tyresta, Gömmaren, Lida, Djurgården, med kartritarens kurvor som 2 m-raster) med
   krokighet (grader per 15 m) och träff mot kartritaren med höjdtolerans, inte bara träff inom 3–6 m: det måttet straffade inte hacken.
   Normal: hälften så krokiga kurvor som förut, med samma träff; Detaljerad träffar lika bra eller bättre.
6. **Spärren** `OTID_GEO_OTIDGEO=off` (tillägget i `docs/drift.md`) ligger kvar på servern tills ägaren har provat en riktig körning.

### Tillägg till tillägget 2026-11-30 (natt): kartritarens frihet större

Ägaren: «dra ut svängarna mer och gör mer som kartritarna». En tydlig kulle eller nos (minst 0,5–1,55 m hög mot omgivningen,
lägre krav i mer detaljerad profil) vars kärna ligger helt mellan två nivåer lyfts nu upp till 0,5–1,0 m (Generaliserad–Mycket
detaljerad; Mycket generaliserad lyfter inte), så att en kurva inom ca 10 m böjer sig in i formen, eller, för en rund kulle,
så att den får sin ring. Lyft plus marginal högst 23 % av ekvidistansen (höjdvakten 25 % gäller). Svackor sänks inte: mätt i
Högdalen, Tyresta och Gömmaren drar kartritarna kurvan rakt över svackorna. Mätt med samma metod för alla (kartritarens
kurvpixlar och de genererade kurvorna, marken mot närmaste nivå i lagom lutning): andelen kurva mer än 0,5 m från nivån är
9–11 % i Detaljerad mot kartritarnas 7 % (Högdalen) och 14 % (Tyresta); förut 3–6 %.

### Tillägg 2026-12-01: samma övriga objekt i båda motorerna

Ägaren: «hur hanteras andra objekt i otidgeo … det kändes som den inte hanterade det lika bra som de inställningar vi gjort för
Karttapullautin». Kärr, branter, berg, diken, spår, vatten och laserns kullar (`kullar.geojson`, `dotknoll_laser` i `berg.dxf`)
räknas i det gemensamma steget `otidgeo rasters` för båda motorerna, och grönt och gult med otidgeos vegetation också i
Karttapullautin-vägen (`otidgeo veg`). Beslut: motorn får bara skilja i kurvor och hjälpkurvor.

1. `otidgeo run` sätter inte längre `veg_smooth` efter kurvprofilen och räknar vegetationens lutning som `otidgeo veg`; utan
   egna val blir `vegetationsklasser.png` byte för byte lika (test `run_gives_the_same_vegetation_as_veg_whatever_the_contour_profile`).
2. `mergeBaseMap`: finns laserns kullar ersätter de också `knollar.dxf`:s avlånga knollar (110), inte bara de runda; avlånga
   punkthöjder kommer då ur laserns kullar med avlång form (`elongateKnolls`), som för Karttapullautin. Groparna behålls.

Kvar som skiljer: varje motors egna gropar (`udepression`, svaga i båda: högst 12 % av dem ligger nära en grop hos kartritaren på bänken) och gränsen där en
liten ring blir punkthöjd (`ringGeneralize`). Karttapullautins egna reglage för vegetation (`yellowheight`, `greenground`,
`greenhigh`) och knollar (`knolls`) påverkar inte längre grundkartan när otidgeo finns på servern.

### Tillägg 2026-12-01 (eftermiddag): färre punkthöjder och gropar

Ägaren: «kolla över punkthöjder och gropar för båda, känns fortfarande som de sätter ut för många». Mätt i hela
sammansättningen (`assembleBaseMap` med förvalen, laserns kullar ur markrastret) på bänkens fem kartor mot kartritarnas
109/110 och 111 (inom 10 m):

| | Punkthöjder (KP / otidgeo), kartritaren | Gropar, kartritaren |
|---|---|---|
| Förut | Högdalen 223/219 (145), Tyresta 742/692 (464), Gömmaren 677/637 (341), Lida 204/193 (160) | 12–58 per karta, 0–17 % rätt utom KP i Tyresta |
| Nu | 115/95, 489/384, 380/311, 97/68 | otidgeo 0–9, KP 2–36 |

1. Laserns kullar (`KNOLL_MIN_RISE`): 1,1 m stigning, 85 % lägre ring, fot 8–70 m², i otidgeos rastersteg, `scripts/geo-rock.ts`
   och webbens `DEFAULT_KNOLL_LIMITS` (förut 0,9 / 0,82 m och olika andel och fot). Andelen rätt steg i Högdalen 54 → 70 %
   och Tyresta 60 → 76 %; i Gömmaren och Lida (äldre kartor) är träffen låg med alla gränser.
2. Sänksökningen (`DEFAULT_PIT_LIMITS`, skog): gropsymbol från 0,7 m och 25 m emellan (förut 0,4 m och 15 m). Ringarna och
   sprintens förval är oförändrade.
3. `confirmEnginePits`: otidgeos egna gropar (`udepression`, också små sänkekurvor) står kvar bara med en sänka minst lika
   djup inom 8 m i höjdrastret. Karttapullautins små sänkor prövas inte: i Tyresta låg 10 av 16 vid en grop hos kartritaren,
   där sänksökningen inte ser dem.

Reglagen för kullar och gropar (1–10) gäller som förut med 5 som de nya förvalen. Kräver ny geo-avbild för otidgeos rastersteg.

### Tillägg 2026-12-01: tävlingsspärren för laserkörningarna

Inför nattävlingen 9 december (ägaren: regler som skyddar servern *under* en tävling). Geo-jobben hade ingen spärr, till
skillnad från arkivet, förrådets flytt och de automatiska kartbilderna (tävlingsdygnet, `raceDayNow`). Laserfilerna och
resultaten (upp till 200 MB) går genom `web`, samma process och databaspool som avläsningen.

1. **Fönster per tävling** (`geoRaceWindow`/`geoRaceBlockAt` i `@o-tid/domain`, ren och enhetstestad): från 60 min före
   första start till 150 min efter sista planerade start. Starterna är deltagarnas fasta starttider (inte strukna),
   stafettens masstarter och omstarter och "Första start" (HH:MM i tävlingens tidszon); vid masstart blir det första start
   + 2,5 h. Överlappar fönster gäller det som slutar sist. Utan någon starttid inget fönster. Inställbart:
   `OTID_GEO_RACE_BLOCK_BEFORE_MIN`, `OTID_GEO_RACE_BLOCK_AFTER_MIN`, `OTID_GEO_RACE_BLOCK_MIN_ENTRIES`, och
   `OTID_GEO_RACE_BLOCK=off` stänger av.
2. **Bara riktiga tävlingar:** minst 20 deltagare som inte är strukna, och inte gästdemons övningstävlingar (konto med
   `guest_expires_at`, som `raceDayNow`). Tävlingsdygnet (ADR-0178) användes inte: det spärrar ett helt dygn för varje
   tävling, även en träning med fem löpare, och skulle stoppa allas kartjobb de flesta kvällar. Det finns ingen
   flagga för test- eller demotävlingar utöver gästkontot; `OTID_DEMO_RACE` pekar på en gammal, publicerad tävling och spärrar
   inte (inga starter nu). Tävlingstypen (t.ex. TRAINING) används inte: en stor klubbträning belastar avläsningen lika mycket.
3. **Under fönstret:** nya jobb tas emot och köas (status QUEUED som förut), `claimGeoJob` lämnar inget ut (inte heller
   etapper eller sammanläggningar), och geo-serverns varv räknar kön som tom: ingen ny server startas och en server utan jobb
   raderas efter tomgången. Jobb som redan körs får köra klart. Listan (`GeoJobList.raceBlock`), AI-kopplingens svar och
   superadmins "Laserkörningar" säger "En tävling pågår i O-Tid. Laserkörningen startar automatiskt ca HH:MM." (klockslaget i
   tävlingens tidszon). När fönstret är slut fortsätter kön av sig själv (arbetarens och varvets vanliga pollning).
4. Ingen migration; fönstret räknas ur befintliga tabeller vid varje fråga (tävlingar med datum två dygn bakåt till ett framåt).

### Tillägg 2026-12-03: sammanslagning av sprintkartor

Ägaren: sprintkartorna kring Älvsjö, Långbro och Fruängen (olika år och normer) ska bli en karta i ISSprOM 2019-2, med
luckor som ritas nytt. Beslut:

1. En äldre karta läses in som en vektorkälla (`mapFileSource`), inte som en kopia: varje symbol blir ett lager med koden och
   namnet, och lagren översätts med en fast tabell (`symbol-crosswalk.ts`) som kan ändras per lager i importen. Kartan måste
   vara georefererad (EPSG); annars stoppas inläsningen.
2. Varje källkarta läggs i en egen etapp och klipps till den; luckor är egna etapper. Etappens revideringsdatum sätts ur
   kartans år, så att «Färga delområdena efter revidering» visar vad som är gammalt.
3. Kurvbilden tas ur lasern (höjdlagren av som förval), eftersom de gamla kartornas kurvor är i olika ekvidistans och läge.
4. Skarvarna fogas efter inläsningen och bara mellan olika etapper (`seamPlan`), inom en tolerans i meter; det som inte får en
   partner listas för hand. Allt blir ett ångrasteg.
5. Guiden minns per karta i webbläsaren (som guiden «Ny grundkarta»); inget sparas på servern utöver kartans ändringar och
   etappens revideringsdatum.

