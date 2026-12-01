# Säkerhet och integritet

Detta dokument kompletterar CODEX_BRIEF och befintliga ADR:er; det innebär inte
att hela produktionssäkerheten är färdig eller granskad.

## Grundgränser

Privata operativa vyer använder kontots host-only sessionscookie (httpOnly, SameSite=Strict),
CSRF/Origin och no-store. Publika projektioner väljer uttryckliga fält.
Kartor, GPS, dokument och API-nycklar är privata som standard. Servergenererade
interna IDs och immutable beslut används för spårbarhet, inte externa PK:n.

## Behörighet (ADR-0168 beslut 4, ADR-0172 beslut 3)

Det finns tre roller på en tävling och inga koder eller credentials som delas ut i appen:

- **Ägare och administratör** (konto med `OWNER`/`ADMIN` på eventet): allt i tävlingen.
- **Funktionär** (konto med rollen `FUNCTIONARY`): avläsning (avläsningspaket och inskickade
  avläsningar), direktanmälan av okänd bricka och, på avläsningssidan, koppling av en okänd bricka till en anmäld
  deltagare utan bricka eller utan avläsning (PLAN.md steg 29; arbetsytans koppling till valfri deltagare kräver
  administratör), förslag ur löpardatabasen, kvar i skogen
  (läsa, registrera och ta tillbaka återkomst), startläge, startlistor i arbetsytan och speaker.
  Funktionären når inte banor, klasser, anmälda, lottning, resultatändringar, fastställande,
  publicering, inställningar, import, Eventor, kartor, exporter eller listan över behörigheter.
- **Alla andra** läser publicerat innehåll utan inloggning.

Administratören lägger till ett befintligt konto med dess e-post under Inställningar → Personer med
behörighet; bara ägaren lägger till och tar bort administratörer. En borttagen behörighet gäller
direkt, även för öppna sessioner. Samma konto kan vara inloggat på flera enheter (en session per enhet).
Servern avgör rollen för varje adminroute på ett ställe (`apps/web/src/lib/race-roles.ts`) och
tjänsterna och databasen kontrollerar den igen. Borttaget i steg 18: funktionärskoder, stationsparning
och stationscredentials, egna inloggningar för kvar i skogen och incheckning, återställningskoder för
incheckningsappen, eventskapande med credential och "Mina resultat" (`/me`) med deltagarkoder.

## Eventor (ADR-0170 beslut 4)

Klubbens API-nyckel klistras in av tävlingens administratör och lagras per tävling
krypterad med AES-256-GCM. Tävlingens id och masternyckelns id autentiseras med
chiffret. Masternyckeln (`OTID_EVENTOR_MASTER_KEY`) finns bara i serverns miljö,
separat från databasen och dess backup. Nyckeln skickas aldrig tillbaka till
webbläsaren (bara "Nyckel sparad"), loggas inte och skrivs inte i auditloggen.
Eventor anropas med nyckeln i headern `ApiKey`, utan omdirigeringar, med tidsgräns,
storleksgräns och härdad XML-läsning. Basadressen är Eventor Sverige; bara driften
kan peka om den (`OTID_EVENTOR_BASE_URL`, för test). Fel visas som läge
("Eventor godkände inte nyckeln") utan innehåll från Eventor. Liveprov mot Eventor
med klubbens riktiga nyckel: klubbnyckeln, tävlingslistan och klubbens löpare (`cachedcompetitors` med
`organisationIds`) provade 2026-10-19; hela landets löpare och `/api/organisations` är inte provade.

## Löpardatabasen (PLAN.md steg 29)

- **Vad**: klubbens löpare (och, om administratören väljer det, tillagda klubbars eller hela landets) ur Eventors
  `cachedcompetitors`: Eventors person-id, förnamn, efternamn, födelseår, kön, klubb (Eventors id, namn, kortnamn) och
  SPORTident-brickor. Dataminimering: födelsedatum blir år, nationalitet, adresser, andra stämpelsystem och förvalda
  klasser läses inte. Dessutom Eventors organisationer (id, namn, kortnamn, typ) för klubbfältet.
- **Varför**: förslag vid okänd bricka i avläsningen (namn, klubb, klass och anmälda utan bricka), även utan nät, och i
  Ny deltagare; Eventors id följer med till IOF-exporten.
- **Var och hur länge**: en databas per Eventor-organisation (`runner_database*`), delad av klubbens tävlingar. Den
  ersätts helt i en transaktion varje gång den uppdateras (som jobb i bakgrunden; jobbets läge i `runner_database_job` har
  bara steg och antal) och finns kvar tills den uppdateras eller raderas
  ("Radera löpardatabasen"). Auditposten har bara antal, aldrig namn eller brickor.
- **Vem**: administratören av en tävling vars sparade nyckel tillhör klubben uppdaterar och raderar
  (`requireRaceRole` ADMIN). Administratörer och funktionärer i klubbens tävlingar får förslag: avläsningspaketet har
  den egna och de tillagda klubbarnas löpare (högst 10 000) och klubbarna; resten söks på servern
  (`…/runner-database/search`, funktionär). Inget publikt svar läser tabellerna; route-testet (`race-roles.test.ts`) och
  integrationstestet `steg-29-lopardatabas` kontrollerar det. Paketet sparas i webbläsarens IndexedDB på avläsningsdatorn
  som resten av avläsningspaketet.

## Radiokontroller (ADR-0172 beslut 5)

Bara administratören ställer in radion (källa, enhetens id, radiokontroller); funktionären och besökare når inte
inställningarna. Radiostämplingarna sparas oförändrade med bricknummer, kontroll och tid. Publikt (resultatlistan,
sträcktidsanalysen, tävlingssidan) och för speakern visas bara namn, klubb, klass, kontroll, tid och placering för
anmälda löpare – aldrig bricknummer eller okända brickor. Okända brickor syns bara för administratören. Tjänsten anropas
utan nyckel, utan omdirigeringar, med tidsgräns och storleksgräns; loggarna har felkod och tävlingens id men inga
bricknummer eller namn. Stämplingarna tas bort med tävlingen.

## Konton och superadmin (ADR-0172)

Kontot identifieras med normaliserad e-post. Lösenord lagras som `scrypt`-verifierare (minst 8 tecken).
Inloggning spärras efter fem fel för en e-postadress från samma IP-adress i 15 minuter (ADR-0189: så att ingen annan kan låsa
ute kontot), och efter 30 fel från samma IP-adress (oavsett konto) i 15 minuter; spärrarna går ut av sig själva och är aldrig
permanenta (steg 46). Registrering, återställningsförfrågningar och
självregistrering räknas per IP-adress (och per e-post eller tävling). Nycklarna sparas bara som HMAC-SHA-256 med serverns
hemlighet (`OTID_THROTTLE_SECRET`, annars härledd ur `DATABASE_URL`), och rader äldre än två dygn tas bort vid nästa
skrivning (`application/src/account-throttle.ts`). Glömt lösenord svarar likadant
oavsett om adressen finns. Länken bär en slumpad engångsnyckel (bara hashen sparas), gäller en timme och
en gång, och alla kontots sessioner spärras när lösenordet byts. Länken ligger i adressens fragment
(`/recover#token=…`), så den hamnar inte i serverloggar, och sidan tar bort den ur adressfältet.
SMTP-fel loggas med felkod, aldrig med adress eller länk.

Superadmin sätts bara med kommando på servern. Varje superadminåtgärd kräver ett skäl och skrivs i en
append-only-logg utan främmande nycklar, så den finns kvar när kontot eller tävlingen är borttagen.
Borttagning av tävling eller konto tar bort alla rader som hör till, också råa avläsningar, i en
transaktion. Vilka personuppgifter som sparas står på `/integritet` (kontakt: `OTID_CONTACT_EMAIL`).

## Svarshuvuden och CSP (PLAN.md steg 46)

- Alla svar (`next.config.ts`): `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` och
  `X-Frame-Options: DENY`. Ingen sida i O-Tid behöver bäddas in i en ram, så det finns inga undantag. Adminsidorna,
  kontosidorna och avläsningsskalet har `Referrer-Policy: no-referrer`.
- Next-sidorna (publika, admin och konto) får en strikt CSP med nonce från `src/proxy.ts`:
  `script-src 'self' 'nonce-…' 'strict-dynamic'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`
  (`lib/content-security-policy.ts`). Next sätter noncen på sina skript; därför renderas alla sidor vid förfrågan
  (rotlayouten väntar på `connection()`). Stilar, bilder och anrop begränsas inte (React sätter style-attribut och festens
  färger); allt laddas från samma värd. Utvecklingsläget har dessutom `'unsafe-eval'`.
- Avläsningsskalet och bardisken (`/admin/{id}/readout` → `/readout/index.html`) har en egen CSP utan inbäddade skript
  (`default-src 'none'`, bara egna filer, service worker) och `Permissions-Policy` med `serial=(self)`, `usb=(self)` och `bluetooth=(self)` (Reader BT).
- API-svaren har `default-src 'none'; frame-ancestors 'none'`.
- Playwright `sakerhetshuvuden` kontrollerar huvudena på en publik sida, en adminsida, avläsningen, fest-sidan och en API-rutt
  och att sidorna fungerar utan CSP-fel.

## Självregistrering och fest (PLAN.md steg 41, 46)

- Självregistrerade deltagare syns direkt i den publika startlistan, märkta "självreg." (kontraktets `selfRegistered`). Att
  vänta på arrangörens bekräftelse valdes bort: det skulle kräva ett nytt beslutsflöde och hindra löparen från att se sig
  själv. Missbruk begränsas av spärren (20 per IP och 10 minuter, 100 per tävling och dygn) och knappen "Stryk alla
  självregistrerade som inte läst ut" under Anmälda (förhandsvisning, bekräftelse, auditpost per deltagare).
- Fest: "Visa namn på den publika sidan" är av för nya fester. När namnen visas säger formuläret och fest-sidan det
  ("Dina köp visas med ditt visningsnamn på den här sidan."). Belopp, bricknummer och fullt namn visas aldrig publikt.
- Funktionären ser fullt namn och kan ladda ner festens köp som CSV; det är avsiktligt och står i hjälpen och under
  Personer med behörighet.

## Översynen 2026-11-02 (ADR-0186)

- Inget publikt om löpare indexeras: `/results`, `/starts`, `/t`, `/fest`, `/g` och hela `/api` har robots.txt-spärr (också för
  kända AI-robotar), `X-Robots-Tag` och robots-meta (`lib/no-index.ts`). HSTS i Caddy. `/_next/image` är avstängd.
- Före start: variantens bokstav (startlistan, dess IOF XML, stafettlistan) och kartbilden är dolda publikt tills löparen
  (varianten) eller tävlingen (kartan) har startat eller banorna är publika, om inte arrangören valt "Direkt" under Publicera.
  Bricknummer i den publika startlistan är av för nya tävlingar.
- Behörigheter som andra ger med e-postadressen gäller först när adressen är bekräftad (`user_account.email_verified_at`).
  ADR-0188: "Personer med behörighet" svarar likadant oavsett om adressen har ett konto; behörigheten sparas för adressen
  (`race_person_invitation`) och tas när kontot loggar in, bekräftar adressen eller öppnar tävlingen.
  Med e-post svarar registreringen och glömt lösenord likadant oavsett om adressen finns, och arbetet görs efter svaret.
  Bekräftelselänken kräver lösenordet från samma registrering.
- Databasen: `otid_app` för webben (ingen superuser, inga schemaändringar), `otid_print` för utskriftsarbetaren (bara kön,
  tävlingens namn och kartfilen), `otid_owner` för migrering och backup. Eventors masternyckel och SMTP bara i `web`.
- Alla XML-läsare (IOF, GPX, Eventor och Mapper) avvisar DTD/DOCTYPE/ENTITY.

## Lagring och integritet (ADR-0189)

- Kartbilder och kartfiler lagras en gång (`map_content`, sha256) och tas bort med sista tävlingen som pekar på dem; kvot per konto
  och server (`OTID_MAP_QUOTA_ACCOUNT_MB`, `OTID_MAP_QUOTA_TOTAL_MB`). Uppladdningen strömmas till databasen med gränsen under läsningen.
- "Anonymisera" på deltagarkortet: namn, klubb, Eventors id och externa id bort ur anmälan, journalerna (före/efter-JSON, begäranden),
  de publicerade listorna, fastställandet och de inlästa IOF-filerna; GPS-rutten, namnändringarnas journal och PDF:er som nämner
  deltagaren tas bort. Resultatet och sträcktiderna står kvar som "Anonym deltagare". Brickans nummer finns kvar i brickans koppling
  och avläsningarna (oföränderliga, resultatet räknas ur dem). Journalerna får skrivas över bara med `otid.anonymize` i transaktionen.
- Valfri gallring (`OTID_RETENTION=anonymize|delete`, `OTID_RETENTION_MONTHS`, förval av och 24 månader), körd av webbens underhåll.
- Inloggningsspärren gäller adressen per IP-adress. Gruppkoderna har en slumpad del (40 bitar) och missade koder räknas per
  IP-adress (30 i timmen). Ledare och medlemmar i en träningsgrupp sparas för adressen (`training_group_invitation`) och svaret är
  detsamma med och utan konto; personen blir medlem vid inloggning, bekräftelse, Mina tävlingar eller gruppens sida.
- Registreringen avslöjar inte om en adress har ett konto när servern har e-post (ADR-0186 beslut 9: samma svar, lösenordet hashas
  alltid och mejlet skickas efter svaret). Utan e-post på servern loggar registreringen in direkt och en befintlig adress ger
  "finns redan"; det går inte att undvika utan e-post. Driftsätt därför med SMTP.

## Klubbarkivet (ADR-0194)

- Arkivet är bara för klubbens medlemmar (ägare, administratör, läsare) och aldrig publikt eller indexerat. Medlemmar bjuds in med
  adressen (`club_invitation`) med samma svar med och utan konto; den som inte är medlem får 404.
- Importen körs på ägarens dator och läser bara kartfiler, .ppen och CourseData; PDF, Word, Excel, bilder och GPS-filer öppnas aldrig
  och skickas aldrig. Den autentiseras med en importnyckel (hashad i databasen, 12 timmar, bara för klubben, återkallbar) i
  `Authorization`, inga kakor. Kontrollen av vilka kartor servern redan har svarar bara för klubbens och kontots egna kartor.
- Ledarnas namn ur mappnamnen är personuppgifter: de tas med bara om ägaren vill (`--utan-ledare` stänger av) och kan ändras eller
  tas bort i arkivet. Importens rapportfil på datorn innehåller sökvägarna (och ledarna); den lämnar aldrig datorn.
