# ADR-0177: Tävlingen först

Status: beslutad 2026-10-26 (PLAN.md steg 54, ägarens önskemål samma dag), beslut 10 2026-10-27 (steg 57). Bygger på steg 51 (`docs/lasttest.md`).

## Bakgrund

Steg 51 visade att en CX23 (2 vCPU, 4 GB) klarar 3 000 löpare och 300 samtidiga besökare, men att publiken och
tävlingen delar samma processer: när många tittar blir avläsningens kvitto segt (p95 1,3–1,7 s) och en 25-mannastafett
hinner bara ungefär en utläsning per sekund. Ägaren (2026-10-26): "det är ju ett problem om själva tävlingsservern börjar
strula för att det är för många som ska kolla på tävlingen. det vore bra om tävlingsdata alltid prioriterades om det
gick?" och "bra om du fixar så att tävlingsadmin alltid fungerar bra även om resultatredovisningen blir långsammare. jag
tänker att vi inte skalar upp än".

## Beslut

1. **Två slags webbinstanser** (`OTID_INSTANCE_ROLE`, `apps/web/src/lib/instance-role.ts`): `web` (`competition`:
   arbetsytan, avläsningen, funktionärerna, inloggningen, admin-API:t; migrerar och hämtar radiostämplingar) och
   `web-public` och `web-public2` (`public`: publika sidor och API:er, Live, resultatströmmen). Utan värde (`all`) gör en
   instans allt, som lokalt och med `pnpm dev`. Steg 51:s `web2` ersätts av två publika instanser: med bara en fick
   publiken högst en kärna och fick tidsgränser vid 1 000 besökare (mätt, `docs/lasttest.md`).
2. **Caddy delar upp per sökväg och inloggning** (`deploy/Caddyfile`): publika sökvägar utan sessionskaka till
   `web-public`/`web-public2` (färst pågående anrop), allt annat till `web`. Den som är inloggad (arrangör, funktionär,
   speakern) går alltid till `web`, även på publika sidor, och berörs därför aldrig av publikens lastavlastning.
   Ändrat 2026-11-07: de publika sökvägarna står en gång i koden (`PUBLIC_PATHS`, `apps/web/src/lib/public-paths.ts`) och ett
   enhetstest kräver att Caddyfiles `@public` har samma; träningsgruppernas sidor (`/g/…`), ikonerna och manifestet lades till.
3. **Processortid och minne:** `cpu_shares` 1024 för `postgres`, `web` och Caddy, 256 för var publik instans, 128 för backupen;
   minnestak per tjänst så att summan ryms i 4 GB (`docker-compose.prod.yml`, `docs/drift.md`). Vikterna gäller bara när
   processorn inte räcker, så publiken får all ledig tid annars. En hård gräns (`cpus`) för publiken provades och gav
   tidsgränser för publiken utan att avläsningen blev snabbare, så den används inte.
4. **Separata databaspooler** (`lib/db.ts`, `createDatabase(…, { max, statementTimeoutMs, … })`): tävlingens pool i `web`
   (10, utan tidsgränser) och publikens pool (3 i `web`, 8 i var publik instans) med `statement_timeout` 5 s, `lock_timeout`
   2 s och `idle_in_transaction_session_timeout` 10 s. Publikens frågor kan inte ta tävlingens anslutningar eller hålla
   lås länge. De publika listorna räknas alltid i publikens pool.
5. **Lastavlastning för publiken** (`lib/public-load.ts`): tryck = händelseloopen ligger mer än 150 ms efter (p99 per
   sekund) eller publika anrop köar; ett tryck varar minst 10 s. Under tryck ger cachen den senast färdiga listan i upp
   till 10 s (bara när enbart nya resultat kommit in; allt annat väntar in den nya listan som förut), räknar om högst var
   tredje sekund, resultatströmmen väcker högst var tredje sekund och svaret ber sidan vänta 5 s (`x-otid-stale-retry`).
   Högst 24 publika anrop åt gången, kö på högst 600 i högst 8 s, sedan 503 med Retry-After (2–5 s); sidan visar det den
   har och försöker igen tyst (`PublicBusyError`). Högst 3 000 öppna resultatströmmar per instans; en stängd ström öppnas
   igen efter 10–30 s. Inloggade räknas inte.
6. **Tävlingens instans räknar inte publikt i förväg:** i `web` väcker resultatströmmen bara (ingen uppvärmning), och en
   uträkning av en publik lista får högst en sjättedel av processen (förut en tredjedel). Lastavlastningen (beslut 5)
   gäller inte i `web`: där ges en lista direkt bara om den är högst 3 s gammal och bara nya avläsningar kommit in sedan
   dess (märkt, sidan hämtar igen); efter en ändring i arbetsytan aldrig (beslut 7).
7. **Arrangörens och funktionärernas resultatlista cachas per tävlingsversion** (egen post, privat svar; grinden
   kontrollerar varje anrop). Steg 52 räknade om den vid varje anrop från speakern och arbetsytan. **Kvar i skogen** (1,7 MB
   för 3 000 löpare, 0,3 s) delas av speakerskärmarna och arbetsytan i 2 s efter varje anropares behörighetskontroll.
   **En ändring syns direkt** (rättat efter CI:s driftjobb): varje lyckad skrivning i arbetsytan utom avläsningar räknar
   upp tävlingens ändringsgeneration i `web` (`lib/race-change-generation.ts`), och både Kvar i skogen och listornas
   version har generationen i nyckeln, så nästa läsning räknas om och ingen äldre lista ges. Det räcker med en process,
   eftersom Caddy skickar allt för inloggade till `web`. Tillträdet till en tävling (publicerad, inte dold) cachas inte:
   avpublicering och superadmins döljande syns direkt på alla instanser. Äldre listor under tryck gäller bara publikens
   resultatlistor, och avläsningar (nya resultat) räknar inte upp generationen.
8. **Avläsningen läser bara löparens eller lagets del** (`loadRaceSnapshot(db, raceId, { cardNumber })`): alla klasser,
   banor och rättningar, men bara deltagarna som har brickan (även en inaktiv koppling), deras lagkamrater och deras
   kopplingar. Stafettens omräkning efter nya starter läser bara de berörda lagen (`{ entryIds }`). Bedömningen ser samma
   sak som med hela paketet (integrationstestet `steg-54-tavlingen-forst` jämför). Utan flygande omstart låses klassen
   delat och laget ensamt (förut hela klassen), så avläsningar för olika lag görs samtidigt; med flygande omstart, och
   för det som räknar hela klassen, låses klassen ensam som förut. Resultatreglerna är oförändrade.
9. **Ingen uppskalning:** CX23 kvar. Gränserna står med uppmätta siffror på `/om` ("Hur stora tävlingar klarar O-Tid?")
   och i `docs/lasttest.md`.
10. **Placering i kvittot (steg 57, ägaren 2026-10-26: "det borde stå placering av de som är i mål här och hur långt man är
   efter"):** svaret på en avläsningssats har per godkänd avläsning en preliminär placering (`placement`, se
   docs/domain-rules.md). Den räknas i `web` ur den senast räknade listan i cachen (arrangörens resultatlista respektive
   stafettlistan, samma post som speakern och arbetsytan läser) med de avläsningsresultat som sparats sedan listan började
   räknas (`startedAt`) inlagda (`lib/readout-placement.ts`). Alla avläsningar går till `web`, så processen känner dem. Kvittot
   väntar aldrig på en ny uträkning när bara nya resultat kommit in; den startas i bakgrunden i cachens vanliga takt. Finns
   ingen lista, eller har något annat ändrats (generationen, en ny paketversion …), väntar kvittot högst 0,75 s och saknar
   annars placering – hellre ingen siffra än en från före ändringen. En extra fråga per sats (resultaten bakom kvittot).
   Ett fel i placeringen loggas och ger kvittot utan placering.

## Följder

- Med en publik instans nere tar den andra all publik; med båda nere svarar Caddy 502 för publiken men tävlingen
  påverkas inte. Med `web` nere fungerar publiken men inte arbetsytan, och avläsningsdatorerna köar lokalt tills `web` är
  uppe igen.
- Uppdateringen till publiken blir glesare under tryck (mätt p50 5 s i stället för 2,6 s vid 1 000 besökare); det
  är priset för att tävlingen går före. Kvitto p95 0,68 s och arbetsytan p95 0,69 s (före 6,8 och 4,0 s).
- En besökare som har en sessionskaka från O-Tid räknas som inloggad av Caddy. Det ger ingen behörighet (tjänsterna
  kontrollerar sessionen), bara att anropet går till `web`.
- Docker-läget (cpu_shares, mem_limit) provas första gången i CI:s driftjobb; lasttestet efterliknar det med cgroups.

## Tillägg 2026-12-01: inloggade åskådare till publikens instanser

Inför nattävlingen 9 december (100–300 åskådare på mobilen). Beslut 2 skickade *allt* för den som har en sessionskaka till
`web`, och beslut 5 släppte förbi varje inloggad i lastavlastningen. En klubbmedlem som är inloggad och tittar på Live
eller resultaten hamnade därför i samma process och pool som avläsningen, utan kö och utan tak för strömmar.

Varför inloggade gick till `web`: (a) arrangörens och funktionärernas listor och Kvar i skogen har tävlingens
ändringsgeneration i nyckeln (beslut 7), och den räknas bara upp i `web`; (b) speakern läser de publika API:erna;
(c) det var enklast i Caddy. Inget annat hindrar: grinden (`publicRaceGate`), funktionärskontrollen (`isRaceStaff`) och
medlemssidorna prövar sessionen i databasen, publikens instanser har kakans namn och databasen, och hemligheterna som inte
ges till `web-public` (e-post, Google, Hetzner) används inte av läsvägarna.

1. **Caddy** (`deploy/Caddyfile`), i ordning: `@staffread` – `/api/public/races/*` med frågan `staff=1` och sessionskaka –
   till `web` (speakerns resultat, radio och resultatström, `STAFF_QUERY`); `@publicread` – `PUBLIC_READ_PATHS`
   (`/results…`, `/starts…`, `/t/…`, `/api/public/races/*`, den publika startlistan, statiska filer) – till
   `web-public`/`web-public2` med eller utan kaka; `@public` som förut för övriga publika sökvägar utan kaka. `/` (Mitt O-Tid),
   `/g/`, `/fest/`, `/kartfel/`, kartlänkens läsning och bilderna går med kaka till `web` som förut. Testet kräver att båda
   listorna stämmer med koden och att ordningen är den här. Kräver omstart av Caddy vid driftsättningen.
2. **Undantaget i lastavlastningen** gäller bara tävlingens arrangörer och funktionärer (`hasVerifiedRaceStaffSession`,
   minns 30 s per tävling och kaka, ett nej 10 s, högst 8 kontroller samtidigt), både för kön och taket för strömmar och i
   alla instanser. Vanliga inloggade köar som publiken.
3. **Kvar:** en arrangör eller funktionär som öppnar de publika sidorna (t.ex. länken "Publika resultat") läses nu av
   `web-public`. Funktionärens vy där (hemliga banor, förhandsvisning) prövas som förut, men den cachade listan har ingen
   ändringsgeneration i `web-public`, så efter en ändring i arbetsytan som inte ändrar tävlingens version kan den vara
   några sekunder äldre än i arbetsytan. Arbetsytan, speakern, avläsningen och Kvar i skogen går till `web` som förut.

## Tillägg 2026-12-01: minnestaken och OOM-ordningen (beslut 3)

Taken summerades till 4,75 GB på en server med 4 GB, så kärnans OOM-killer kunde välja vilken tjänst som helst, också
databasen eller `web`. Nu ca 3,7 GB: `postgres` och `web` 1 GB som förut, publikens instanser 384 MB (Node 256 MB),
utskriftsarbetaren 640 MB, Caddy 192 MB, backupen 128 MB och hälsokontrollen 32 MB. `oom_score_adj` gör att
utskriftsarbetaren (800) och publikens instanser (500) dödas först och databasen och `web` (-800) sist; ett eget tak som nås
dödar bara en process i den behållaren. PostgreSQL får `max_connections=60` (poolerna tar ca 40). 2 GB swap rekommenderas
(docs/drift.md, Swap). Utskrifterna skjuts inte upp under en tävling (reservkartor skrivs ut då); taket och den lägsta
CPU-vikten räcker. Ej provat i Docker här (ingen Docker i utvecklingsmiljön); ett enhetstest kontrollerar summan och ordningen.
