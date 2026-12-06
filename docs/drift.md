# Drift

O-Tid körs med `docker-compose.prod.yml` på en vanlig VPS:

- PostgreSQL 17 (den officiella bilden, fast version `postgres:17.11-trixie`, finns för både x86 och ARM),
- `backup-before-migrate` och `migrate` (ADR-0186): vid varje `up` tas först en dump och sedan migreras databasen, i var sin
  engångstjänst; webben startar först när båda har lyckats,
- webben (Next standalone) i två slags instanser (steg 54, [ADR-0177](adr/ADR-0177-tavlingen-forst.md)):
  - `web` – tävlingen: arbetsytan, avläsningen, funktionärerna, inloggningen och admin-API:t. Hämtar radiostämplingar.
  - `web-public` och `web-public2` – publiken: publika sidor och API:er, Live och resultatströmmen. Två, eftersom en
    Node-process bara använder en kärna (steg 51). Startar när `web` har migrerat.
  Se [Tävlingen först](#tävlingen-först),
- Caddy (HTTPS med Let's Encrypt och HSTS, skickar publika anrop till `web-public`/`web-public2` och allt annat till `web`),
- utskriftsarbetaren `print-worker`,
- en backuptjänst (dump varje timme, valfri krypterad kopia utanför servern) och hälsokontrollen `monitor` (ADR-0186),
- serverns bevakning i `web` (ADR-0216): veckorapport och larm till superadmin per e-post (se
  [Serverrapport och larm](#serverrapport-och-larm)).

All data, även kartbilder, kartfiler från OCAD och Mapper (steg 59, högst 75 MB per tävling) och GPS-rutter för vägval
(PLAN.md steg 16), ligger i PostgreSQL och kommer med i backupen. MinIO behövs inte. Kartfilens uppladdning är den enda
stora bodyn; `deploy/Caddyfile` tillåter 110 MB för just den sökvägen.

## Starta

Krav: en Linux-server (x86) med Docker och Compose (1 vCPU och 1–2 GB minne räcker till en klubbträning; servern bygger
inget själv, se [Uppdatera](#uppdatera)). Du behöver också ett domännamn vars A/AAAA-post pekar på servern (se
[Server och domän](#server-och-domän)). Portarna 80 och 443 ska vara öppna.

```bash
git clone https://github.com/joelberring/otid.git && cd otid
cp deploy/prod.env.example .env      # fyll i OTID_DOMAIN och POSTGRES_PASSWORD
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

Öppna `https://<OTID_DOMAIN>/organizer` och skapa det första kontot (e-post, namn och lösenord).
Gör sedan dig själv till superadmin (se nedan).

## Uppdatera

ADR-0195: GitHub Actions bygger webben och backupen när CI är grön för en push till `main` (arbetsflödet `Avbildningar`,
`.github/workflows/images.yml`) och lägger dem i GitHub Container Registry som publika paket, så servern behöver ingen
inloggning:

- `ghcr.io/joelberring/otid-web` och `ghcr.io/joelberring/otid-backup`, var och en med taggarna `<sha>` (hela
  commit-sha:n), `<kort sha>` (7 tecken) och `main` (den senaste gröna på `main`). Bara linux/amd64 (servern är x86).
- De finns omkring **25 minuter** efter en push till `main`: CI tar 17–19 minuter och bygget av avbildningarna några till.
  Se Actions → Avbildningar, eller `docker manifest inspect ghcr.io/joelberring/otid-web:<kort sha>` på servern.
- Inget serverspecifikt byggs in: domänen, lösenorden och filmernas adresser (`NEXT_PUBLIC_INTRO_FILM_URL` m.fl.) läses från `.env` när tjänsterna
  startar, så samma avbildning fungerar på alla servrar.
- Paketen ska vara publika. Ett nytt paket på ghcr.io är privat; efter den första publiceringen ändrar repots ägare det en
  gång för vart och ett av `otid-web`, `otid-backup` och `otid-geo` (ADR-0219 K5): GitHub → profilen → Packages → paketet → Package settings → Change
  visibility → Public. (`docker compose ... pull` svarar annars `unauthorized` eller `denied`.)

```bash
sh deploy/update.sh
```

Skriptet (PLAN.md steg M5) gör det som annars är fyra kommandon: `git pull --ff-only`, `pull`, `up -d`, `restart caddy` när
`deploy/Caddyfile` ändrats (se nedan) och sist städningen. Det stannar vid första felet, så en misslyckad uppdatering städar inget.
Det gamla sättet fungerar också och ger samma resultat:

```bash
git pull && docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d
```

**Städa efter uppdateringen** (PLAN.md steg M3 och M5): gamla avbildningar och byggcachen fyller annars disken (2026-11-21:
4,4 GB avbildningar, varav 3 GB oanvända, och 3,9 GB byggcache). `deploy/update.sh` städar sist av allt, när den nya versionen
har startats; städningen kan också köras för sig (till exempel när disklarmet kommer):

```bash
sh deploy/update.sh prune
# samma sak för hand:
docker image prune -af --filter "until=72h"   # avbildningar som ingen behållare använder och som är äldre än tre dygn
docker builder prune -f --filter "until=72h"  # byggcachen (bara reserven nedan bygger; nästa sådana bygge tar då längre tid)
df -h /
```

Avbildningar som en körande behållare använder tas aldrig bort, och de tre senaste dygnens finns kvar för en tillbakagång
(`OTID_TAG`); en äldre version hämtas annars igen från ghcr.io med `pull`. Fristen ändras med `OTID_PRUNE_HOURS` (förval 72).

*Varför ett steg i uppdateringskommandot och inte en tjänst i compose:* en tjänst som raderar avbildningar måste ha Docker-uttaget
(`/var/run/docker.sock`), och det ger i praktiken root på servern åt en behållare. Ingen av O-Tids tjänster har det, och en
städning som ändå bara behövs efter en uppdatering vinner inget på att köras av en sådan tjänst. Uppdateringen sker alltid för
hand av ägaren (inte på en tävlingsdag), så städningen följer med den. Larmet för disken och veckorapporten pekar på
`sh deploy/update.sh prune`.

`git pull` behövs fortfarande: compose-filen, `deploy/Caddyfile` och skripten i `deploy/` kommer från repot, och de ska höra
ihop med avbildningen. Med förvalet (`OTID_TAG` tom eller `main`) hämtar `pull` den senaste gröna avbildningen från `main`;
kör alltså uppdateringen först när arbetsflödet `Avbildningar` för den commit du drog ned är klart, annars får du förra
versionens avbildning med den nya compose-filen. `pull` krävs: `up -d` ensam byter inte en avbildning som redan finns på
servern.

**Ändrad `deploy/Caddyfile`:** `up -d` startar inte om Caddy när bara Caddyfile har ändrats, och Caddy ser inte den nya filen
(den är monterad som en enskild fil, och `git pull` skriver en ny fil i stället för att ändra den gamla, så `caddy reload` i
behållaren läser fortfarande den gamla). Kör därför efter uppdateringen:

```bash
docker compose -f docker-compose.prod.yml restart caddy
```

Det tar någon sekund och är ofarligt även när filen inte ändrats; `git diff --stat ORIG_HEAD HEAD -- deploy/Caddyfile` efter
`git pull` visar om den gjort det.

ADR-0186: `up` tar först en dump (`./backups/fore-migrering/`, de 10 senaste sparas) och kör sedan nya migreringar i tjänsten
`migrate`; först därefter startas den nya webben. Misslyckas dumpen eller en migrering fortsätter den gamla webben att köra
(se [Om en migrering misslyckas](#om-en-migrering-misslyckas)); `docker compose -f docker-compose.prod.yml logs backup-before-migrate migrate`
visar varför. Det gäller likadant med hämtade avbildningar.

**Låsa versionen (inför en tävling):** sätt den commit som ska köras i `.env`, så ändrar inget `pull` den förrän du ändrar
raden. Ingen driftsättning på en tävlingsdag (AGENTS.md, ADR-0178):

```bash
git log --oneline -1                  # t.ex. a1b2c3d
echo "OTID_TAG=a1b2c3d" >> .env       # kort eller hel sha; en sha som Avbildningar har publicerat
docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d
```

Ta bort raden (eller sätt `OTID_TAG=main`) efter tävlingen för att följa `main` igen.

**Tillbaka till förra versionen:** sätt `OTID_TAG=<förra sha>` i `.env` (`git log --oneline -5` visar dem) och kör
`docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d`. Repot behöver inte
backas så länge `docker-compose.prod.yml`, `deploy/Caddyfile` och `deploy/*.sh` inte ändrats mellan versionerna
(`git diff --stat <förra sha> HEAD -- docker-compose.prod.yml deploy` visar det); annars även `git checkout <förra sha>`, men
aldrig till en commit före ADR-0195 (den compose-filen använder inte `OTID_TAG`). En äldre version kan inte ta bort en
migrering som redan har körts; den fungerar så länge migreringarna bara lagt till (AGENTS.md, ADR-0185). Se
[Om en migrering misslyckas](#om-en-migrering-misslyckas). Tillbaka till `main`: ta bort raden (och `git checkout main`)
och uppdatera.

### Bygga på servern (reserv)

Om GitHub Actions eller ghcr.io inte fungerar kan servern bygga själv som förut. Sätt lokala namn i `.env`, så används
inget från ghcr.io och `build` taggar avbildningarna med de namnen (kör inte `pull` då):

```bash
printf 'OTID_IMAGE=otid-web\nOTID_BACKUP_IMAGE=otid-backup\nOTID_TAG=local\n' >> .env
git pull
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
```

Bygg först och starta sedan (steg 45): då körs den gamla webben vidare medan den nya byggs, och ett misslyckat bygge stoppar
ingenting. Ta bort de tre raderna för att gå tillbaka till de färdiga avbildningarna. Docker-bygget hoppar över
typkontrollen (CI gör den; `OTID_SKIP_BUILD_CHECKS` i `Dockerfile`) och sparar pnpm:s paket och Nexts byggcache mellan
byggen (BuildKit-cache, försvinner med `docker builder prune`). Uppmätt 2026-11-03 (2 vCPU, bara `next build`): första
bygget tar omkring 1,5 minut med en topp på 2,7 GB under några sekunder i slutet av kompileringen (förut 2,5 minuter och
dessutom 2,2–2,3 GB i en minut medan typerna kontrollerades); nästa bygge med cachen 15 sekunder och 1,2 GB. På en server
med 4 GB där databasen och webben redan använder 1–1,5 GB räcker det inte utan swap; lägg till 3 GB:

```bash
sudo fallocate -l 3G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h                               # Swap ska visa 3,0Gi
```

Samma sätt gäller en ARM-server (CAX11, Oracle): de färdiga avbildningarna finns bara för x86.

### Swap

Rekommenderat på CX23 (4 GB) även när servern inte bygger (2026-12-01): 2 GB swap gör att en minnestopp (en publik instans,
en stor utskrift) går långsammare i stället för att kärnans OOM-killer stoppar en tjänst. Med `vm.swappiness=10` används den
bara när minnet verkligen tar slut. Kör en gång på värden (inte på en tävlingsdag), som root eller med sudo:

```bash
swapon --show                         # tomt = ingen swap; finns /swapfile redan (3 GB för bygget ovan) behövs inget mer
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-otid-swap.conf && sudo sysctl -p /etc/sysctl.d/99-otid-swap.conf
free -m                               # Swap ska visa ca 2047
```

Swap tar 2 GB av disken; kontrollera först med `df -h /` att minst 5 GB är lediga.

## Loggar och äldre övergångar

Loggarna begränsas till fem filer på 10 MB per tjänst (`logging` i `docker-compose.prod.yml`), så de fyller inte disken.

**Färdiga avbildningar (ADR-0195, 2026-11):** första gången efter att ändringen kommit till `main` och arbetsflödet
`Avbildningar` är klart: `git pull`, kontrollera att `.env` inte har `OTID_IMAGE`/`OTID_TAG`, kör sedan `pull` och `up -d` som
i [Uppdatera](#uppdatera). Webbens tjänster startas om på den hämtade avbildningen (med dump och migrering först, som vanligt).
När allt fungerar kan de gamla lokala avbildningarna och byggcachen tas bort: `docker image rm otid-web otid-backup` och
`docker builder prune`.

**Baslinjen i steg 23 (2026-10-18):** de 106 gamla migrationerna (och borttagningen av tolv döda
tabeller) är ihopslagna till `0000_baseline.sql` (ADR-0173; det fanns ingen produktionsdata). En databas som skapats med de gamla
migrationerna kan inte uppgraderas. Skapa den på nytt: `docker compose -f docker-compose.prod.yml down -v`
(driftmiljön; raderar databasen och Caddys
certifikat men inte `./backups`, vars dumpar hör till det gamla schemat) eller `docker compose down -v` (lokalt), och starta igen.
Testdatabaser (`otid_test`, `otid_e2e`) tas bort med `DROP DATABASE` och skapas tomma igen.

**Vanlig PostgreSQL i steg 28 (2026-10-20):** `postgis/postgis:17-3.5` (bara amd64) är utbytt mot `postgres:17`.
Samma huvudversion och samma datakatalog (`/var/lib/postgresql/data`), så den befintliga volymen används som den är
och datan finns kvar. `git pull && docker compose -f docker-compose.prod.yml up -d --build` byter bild, och webben kör
migrering 0007 som tar bort det oanvända PostGIS-tillägget. Den nya bilden har nyare glibc (Debian trixie i stället
för bullseye); 0007 bygger då om textindexen och uppdaterar databasens sorteringsversion (annars varnar PostgreSQL för
"collation version mismatch"). Lokalt: se README (säkerhetskopia, `git pull`, `docker compose up -d postgres`,
`pnpm db:migrate`). Dumpar från före steg 28 innehåller `CREATE EXTENSION postgis`; vid återställning på den nya
bilden skriver `pg_restore` fel för just tillägget, och de kan ignoreras.

## Tävlingen först

Steg 54 ([ADR-0177](adr/ADR-0177-tavlingen-forst.md), mätt i [lasttest.md](lasttest.md)): när många tittar ska
avläsningen, arbetsytan och funktionärerna fungera som vanligt, och resultatredovisningen till publiken får bli
långsammare. Servern skalas inte upp (CX23 räcker), utan tävlingen får gå före:

- **Uppdelning (Caddy, `deploy/Caddyfile`):** publika sökvägar (`/`, `/om`, `/integritet`, `/results/…`, `/starts/…`, `/t/…`,
  `/fest/…`, `/g/…`, `/kartfel/…`, `/api/public/…`, den publika startlistan, Nexts statiska filer, ikonerna och manifestet;
  listan är `PUBLIC_PATHS` i `apps/web/src/lib/public-paths.ts`, och ett test kräver att Caddyfile har samma) går till `web-public` eller `web-public2`
  (färst pågående anrop; svarar den ena inte prövas den andra) för den som inte är inloggad. Sedan 2026-12-01
  ([ADR-0177](adr/ADR-0177-tavlingen-forst.md) tillägg) går de publika *läsvägarna* (`/results…`, `/starts…`, `/t/…`,
  `/api/public/races/…`, den publika startlistan, Nexts statiska filer, ikonerna; `PUBLIC_READ_PATHS`) dit också för den som
  är inloggad: en klubbmedlem som tittar på Live tar inte `web`. Speakerns publika anrop (frågan `staff=1`) med sessionskaka
  går till `web`. Allt annat för den som är inloggad (`/`, `/g/…`, `/fest/…`, `/kartfel/…`, arbetsytan, admin) går till `web`
  som förut. Varje instans klarar alla sökvägar: lokalt och med `pnpm dev` finns bara en (`OTID_INSTANCE_ROLE` saknas, `all`).
  **En ändring i `deploy/Caddyfile` kräver att Caddy startas om:** `sh deploy/update.sh` gör det, annars
  `docker compose -f docker-compose.prod.yml restart caddy`.
- **AI-kopplingen (`/api/mcp`) går till `web-public`.** Verktygen som startar laserkörningar och lägger in grundkartan
  behöver därför samma kartuppgifter som `web`: `OTID_EVENTOR_MASTER_KEY` (öppnar kontots uppgifter till Lantmäteriet),
  `OTID_LM_*`, `OTID_OVERPASS_URL`, `OTID_SKS_AVVERKNING_URL`, `OTID_SGU_JORDARTER_URL`, `OTID_GEO_TILES_PER_MONTH` och `OTID_GEO_SPLIT_KM2`. De ges i
  `docker-compose.prod.yml`. Hetzner-nyckeln och arbetarens nyckel ges inte dit: geo-servern startas av `web`.
- **Processortid:** `cpu_shares` i `docker-compose.prod.yml` är 1024 för `postgres`, `web` och Caddy, 256 för var och en av
  `web-public` och `web-public2`, 128 för backupen och 64 för utskriftsarbetaren (`print-worker`, steg 65, som dessutom
  kör med nice 19). Vikterna gäller bara när processorn inte räcker till alla: då går
  tävlingen och databasen före publiken. Annars får publiken all ledig tid.
- **Minne (CX23, 4 GB; ändrat inför tävlingskvällen 2026-12-01):** `postgres` 1 GB, `web` 1 GB (Node 768 MB), `web-public` och
  `web-public2` 384 MB var (Node 256 MB; förut 640/448), utskriftsarbetaren 640 MB (förut 1024; huvudprocessen 96 MB, varje
  jobb i en barnprocess med 256 MB; 300 kartor per löpare på Högdalen 2026 tog 130 MB; ADR-0219 K2: ett kartjobb åt
  AI-kopplingen kan köras samtidigt i en egen barnprocess med 256 MB, nivåmätningen och grundkartan 512 MB), Caddy 192 MB,
  backupen 128 MB, hälsokontrollen 32 MB. Summan ca 3,7 GB (förut 4,75 GB); taken är gränser, inte reserverat minne. Når en
  tjänst sitt eget tak dödas en process i just den behållaren (en utskrift eller ett kartjobb blir FAILED med en förklaring,
  en publik instans startar om och Caddy tar den andra). Tar minnet ändå slut på värden väljer kärnan efter `oom_score_adj`:
  utskriftsarbetaren (800) och publikens instanser (500) först, Caddy (-500), `web` och databasen (-800) sist. En stor
  nivåmätning mitt i en utskrift kan nå utskriftsarbetarens tak; `OTID_PRINT_WORKER_MEM_LIMIT=1024m` i `.env` ger det gamla
  taket (inte på tävlingskvällen). `OTID_PUBLIC_MEM_LIMIT` och `OTID_PUBLIC_NODE_HEAP_MB` ändrar publikens. Databasen:
  `shared_buffers` 192 MB, `work_mem` 8 MB och `max_connections` 60 (poolerna tar högst ca 40), så att värsta fallet ryms i 1 GB.
  Lägg till swap på värden (se [Swap](#swap)), så att en topp inte väcker OOM-killern alls. Servern bygger inget
  (ADR-0195); bygger den ändå (reserv) behövs swap, se [Bygga på servern](#bygga-på-servern-reserv).
- **Utskrift (steg 65, ADR-0184):** PDF:er för tryck skrivs av `print-worker`, ett jobb i taget ur tabellen
  `course_setting_print_job`. Klara PDF:er sparas 7 dagar (högst 10 per tävling) och tas inte med i säkerhetskopian;
  raden om jobbet sparas 30 dagar. ADR-0186: varje jobb körs i en barnprocess med tidsgräns (`OTID_PRINT_JOB_TIMEOUT_MS`,
  förval 600000 = 10 minuter); ett jobb som hänger eller tar slut på minnet blir FAILED med en förklaring och kön går vidare.
  Står tjänsten stilla väntar jobben i kön och hälsokontrollen larmar efter 15 minuter;
  `docker compose -f docker-compose.prod.yml logs print-worker` visar vad den gör.
- **Databasen:** separata pooler. `web` har tävlingens pool (högst 10 anslutningar, inga tidsgränser) och en liten pool
  för de publika listorna (3). `web-public` och `web-public2` har bara publikens pool (8 var). Publikens frågor avbryts
  efter 5 s (`statement_timeout`), väntar högst 2 s på lås och en transaktion får inte stå öppen i mer än 10 s. Totalt
  högst ungefär 30 av PostgreSQL:s 100 anslutningar; publiken kan aldrig ta tävlingens.
- **Lastavlastning i `web-public` och `web-public2`:** när processen inte hinner (händelseloopen ligger mer än 150 ms efter, eller anrop
  köar) ges den senast färdiga listan i upp till 10 s när bara nya resultat kommit in, listorna räknas om högst var tredje
  sekund, resultatströmmen väcker publiken högst var tredje sekund och sidan ombeds hämta igen först efter 5 s. Högst 24
  publika anrop åt gången; nästa väntar i kö (högst 600, högst 8 s). Som sista utväg svarar servern 503 med Retry-After
  och sidan försöker igen tyst med det den redan visar. Högst 3 000 öppna resultatströmmar per instans; nästa får 503,
  och sidan hämtar själv tills den ansluter igen efter 10–30 s. Bara tävlingens arrangörer och funktionärer (inte alla inloggade) går
  före kön och räknas inte mot taket för strömmar.
- **Avläsningar går aldrig förlorade:** avläsningsdatorn lägger varje avläsning i sin lokala kö och tar bort den först
  när servern har kvitterat den. Avläsningen läser bara löparens eller lagets del av tävlingen (steg 54).

Gränserna kan ändras i `.env` (förvalen räcker för CX23): `OTID_PUBLIC_CONCURRENCY`, `OTID_PUBLIC_QUEUE`,
`OTID_PUBLIC_MAX_WAIT_MS`, `OTID_PUBLIC_STREAMS_MAX`, `OTID_PUBLIC_LAG_MS`, `OTID_DB_POOL_MAX`, `OTID_PUBLIC_DB_POOL_MAX` och
`OTID_PUBLIC_STATEMENT_TIMEOUT_MS`. Lägg i så fall till dem under `environment` i `docker-compose.prod.yml`.

**Se läget under tävlingen:**

```bash
docker stats otid-web-1 otid-web-public-1 otid-web-public2-1 otid-postgres-1   # CPU och minne per tjänst
docker compose -f docker-compose.prod.yml exec postgres psql -U otid -c \
  "select application_name, state, count(*) from pg_stat_activity group by 1, 2 order by 1"   # otid-web / otid-public
```

## Tävlingskväll

Inför en tävling som körs i O-Tid (ägaren 2026-12-01, nattävlingen 9 december). Se också [Tävlingen först](#tävlingen-först).

- **Dagen före:** lås versionen. Sätt `OTID_TAG=<commit-sha>` i `.env` (den som körs nu: `docker compose -f
  docker-compose.prod.yml images web`), kör `sh deploy/update.sh` en sista gång och prova avläsning, Live och speakern.
  Ändringar i `deploy/Caddyfile` kräver en omstart av Caddy; `update.sh` gör den.
- **På tävlingsdagen:** ingen `update.sh`, ingen `pull` och ingen migrering (AGENTS.md: inte på tävlingsdygnet utom för
  ett fel som stoppar tävlingen).
- **Före start:** `df -h /` (minst några GB lediga; larm över 80 %), `free -m` (swap finns, se [Swap](#swap)) och
  `docker compose -f docker-compose.prod.yml ps` (alla `healthy`).
- **Serverns klocka (ägaren 2026-12-06):** `timedatectl` ska visa `System clock synchronized: yes` och `NTP service: active`.
  Behållarna har värdens klocka; Kontrollera enheter jämför datorns klocka med `/api/time` innan enheternas klockor ställs. Repot
  ställer inte in NTP själv: Hetzners avbildningar kör normalt `systemd-timesyncd`, men det är inte kontrollerat här. Är klockan inte
  synkad: `sudo timedatectl set-ntp true`.
- **Laserkörningarna spärras** från en timme före första start till 2,5 timmar efter sista start för tävlingar med minst 20
  deltagare: nya jobb köas och startar av sig själva efteråt, ingen geo-server startas ([Geo-arbetaren](#geo-arbetaren-adr-0219-k5)).
  `OTID_GEO_RACE_BLOCK=off` stänger av spärren.
- **Hälsokontrollen** kör varje minut (`OTID_MONITOR_INTERVAL_MINUTES`); serverns bevakning larmar superadmin efter tre
  misslyckade kontroller i rad. `docker compose -f docker-compose.prod.yml logs --tail 20 monitor` visar de senaste.
- **Om avläsningen hänger eller `web` inte svarar:** avläsningsdatorerna köar lokalt och skickar om (inget går förlorat).
  Starta om tävlingens instans; den är uppe igen inom ungefär en halv minut:

  ```bash
  docker compose -f docker-compose.prod.yml restart web
  docker compose -f docker-compose.prod.yml logs --tail 50 web   # vad hände
  ```

  Publikens instanser startas om på samma sätt (`restart web-public web-public2`) och påverkar inte avläsningen.
- **Databasen full eller slut på minne:** avläsningen svarar 503 och avläsningsdatorerna försöker igen (inget hålls åt
  sidan). Frigör disk (`docker image prune -a` tar bort avbildningar som ingen behållare använder, inte data) eller starta om tjänsten som tar minnet
  (`docker stats`).
- **Minnesordningen:** tar minnet slut på värden dödas utskriftsarbetaren och publikens instanser före Caddy, `web` och
  databasen. Kontrollera efter en driftsättning att ordningen gäller:
  `cat /proc/$(docker inspect -f '{{.State.Pid}}' otid-postgres-1)/oom_score_adj` ska ge `-800`.

## Server och domän

O-Tid behöver en liten Linux-server med Docker. De färdiga avbildningarna för webben och backupen (ADR-0195) finns för
x86; `postgres:17` och Caddy finns för både x86 och ARM, så en ARM-server fungerar om den bygger webben själv
([reserv](#bygga-på-servern-reserv); inte provat på en ARM-server ännu). Priserna är ungefärliga
(oktober 2026):

| Alternativ | Vad | Att tänka på |
| --- | --- | --- |
| Hetzner CX23 | 2 vCPU (x86), 4 GB, ≈6 €/mån | Betalas per timme: skapa servern före tävlingen och radera den efteråt (spara `backups/` först). |
| Hetzner CAX11 | 2 vCPU (ARM), 4 GB, ungefär samma pris | Som CX23, men ARM. |
| Oracle Cloud Always Free | ARM (Ampere), upp till 4 vCPU och 24 GB, gratis | Region Stockholm finns. Registreringen kan nekas, och ledig ARM-kapacitet saknas ibland. |
| Google Cloud e2-micro | 2 delade vCPU, 1 GB, gratis | Bara amerikanska regioner. Räcker med de färdiga avbildningarna; för att bygga på servern räcker 1 GB inte. |
| Lokalt med Cloudflare Tunnel | Din egen dator, gratis | `cloudflared` ger en HTTPS-adress utan öppna portar (domänen måste ligga hos Cloudflare). Datorn måste vara på och ha nät hela tävlingen. Inte provat med O-Tid; Caddy behövs inte då. |

**DNS:** lägg en A-post (och gärna AAAA för IPv6) för ett namn under klubbens domän som pekar på serverns adress,
till exempel hos domänleverantören:

```text
tid.exempelklubb.se.   3600   IN   A      203.0.113.10
tid.exempelklubb.se.   3600   IN   AAAA   2001:db8::10
```

Sätt sedan `OTID_DOMAIN=tid.exempelklubb.se` i `.env`. Kontrollera med `dig +short tid.exempelklubb.se` att namnet
pekar rätt innan du startar; Caddy hämtar certifikatet från Let's Encrypt första gången någon öppnar adressen.

## Eventor

Klubbens Eventor-nyckel klistras in av administratören under Inställningar → Eventor
och sparas krypterad i databasen. Krypteringen kräver en masternyckel som bara finns
i serverns `.env` (aldrig i databasen eller dess backup):

```bash
echo "OTID_EVENTOR_MASTER_KEY=$(openssl rand -base64 32)" >> .env
docker compose -f docker-compose.prod.yml up -d
```

Utan masternyckel startar O-Tid ändå; Inställningar visar då att Eventor inte är
påslaget, och serverns logg säger "Eventor: servern saknar OTID_EVENTOR_MASTER_KEY". De gamla namnen
`OTID_EVENTOR_MASTER_KEY_ID` och `OTID_EVENTOR_MASTER_KEY_BASE64` används inte längre; står de kvar i `.env`
varnar servern vid start. Byt dem mot raden ovan. Spara masternyckeln separat från backupen. Byts eller tappas den kan de
sparade Eventor-nycklarna inte läsas, och administratören klistrar in klubbens nyckel igen.
`OTID_EVENTOR_BASE_URL` används bara för test (pekar O-Tid mot en falsk Eventor) och
ska inte sättas i drift.

### Klubblistan och klubbytornas koppling (ADR-0209)

Klubblistan (Eventors förbund, distrikt och klubbar) används när man väljer klubb, arrangörsklubb och i klubbytan. Hämta den
med en klubbs API-nyckel från Eventor (en klubbadministratör skapar den i Eventor; den är hemlig och ska aldrig committas):

```bash
echo "OTID_EVENTOR_API_KEY=<klubbens nyckel>" >> .env
docker compose -f docker-compose.prod.yml up -d web
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs clubs refresh
```

Eventor ber om högst en hämtning per dygn; kommandot vägrar annars (`--force` bara vid behov). Lägg det gärna i cron en gång
per natt. Utan `OTID_EVENTOR_API_KEY` används en nyckel som ett klubbarkiv har sparat med "Koppla till Eventor". En lista
hämtad på annat sätt läses in med `clubs import <fil.xml>` (eller `clubs import -` med filen på stdin, t.ex.
`... exec -T web node superadmin.mjs clubs import - < organisationer.xml`). `OTID_EVENTOR_BASE_URL` gäller också här (bara test).

Klubbytornas koppling ("Koppla till Eventor") och medlemslistorna kräver `OTID_EVENTOR_MASTER_KEY` ovan: klubbens nyckel sparas
krypterad med den, och e-posthasharna räknas med en nyckel härledd ur den. Byts masternyckeln behöver klubbytorna lägga in sin
nyckel igen, och nästa hämtning räknar om hasharna. Medlemslistorna hämtas i underhållet en gång per dygn;
`node superadmin.mjs clubs sync` gör samma sak direkt. Har fel klubbyta kopplats till en klubb och dess ägare inte svarar:
`node superadmin.mjs clubs unlink <Eventors organisations-id>` tar bort kopplingen, så att rätt klubbyta kan koppla med nyckeln.

## Spärrar mot upprepade försök

Inloggning, registrering, återställning av lösenord och självregistrering räknas per IP-adress (och e-post eller tävling).
Adresserna sparas bara som HMAC med en hemlighet: `OTID_THROTTLE_SECRET` om den finns i `.env`, annars härleds den ur
`DATABASE_URL` (databasens lösenord), så en befintlig server behöver inte ändras. Vill du ha en egen hemlighet:

```bash
echo "OTID_THROTTLE_SECRET=$(openssl rand -base64 32)" >> .env
docker compose -f docker-compose.prod.yml up -d
```

Ett byte nollställer bara räknarna. Raderna tas bort efter två dygn.

ADR-0189: fem felaktiga inloggningar spärrar adressen bara från den IP-adressen i 15 minuter (och 30 fel från en IP-adress
spärrar den IP-adressen), så ingen kan låsa ute en funktionär från en annan adress. Gruppsidan (`/g/<kod>`) svarar "För många
försök" efter 30 missade koder i timmen från samma IP-adress. Bakom Caddy är IP-adressen klientens (`X-Forwarded-For`).

## Superadmin

Superadmin ser alla konton och tävlingar på `/superadmin` och kan dölja eller ta bort en tävling,
spärra eller ta bort ett konto och skapa en återställningslänk. Varje åtgärd loggas med vem, när och varför.
Rollen sätts bara med kommando på servern, aldrig i appen. Kontot måste finnas först. Flera konton kan vara superadmin samtidigt:
rapporten och alla larm skickas till varje konto med rollen som inte är spärrat (ett mejl var, adresserna syns inte för varandra).

```bash
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs grant anna@exempelklubb.se
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs revoke anna@exempelklubb.se
```

**Lägga till en andra superadmin:** personen skapar först ett eget konto i O-Tid (och bekräftar adressen). Sedan, på servern:

```bash
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs grant kollega@exempelklubb.se "Reserv för driften"
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs list     # alla superadmin och vilka som får mejlen
```

Kontot får veckorapporten och larmen från och med nästa varv (högst 15 minuter), utan omstart. Den som ska sluta tas bort med
`revoke`; `list` visar spärrade superadmin, som inte får några mejl. Behåll alltid minst en aktiv superadmin: utan någon
mejlas ingenting (larmen skrivs då i `logs web`).

Ett skäl kan läggas sist (`… grant anna@exempelklubb.se "Driftansvarig"`); det syns i loggen på
`/superadmin` med "Serverkommando" som utförare. Lokalt: `pnpm account:superadmin grant <e-post>`.

Superadmin får också serverns veckorapport och larm per e-post (ADR-0216, [Serverrapport och larm](#serverrapport-och-larm)).

## E-post och glömt lösenord

Med e-post inställd skickar O-Tid en återställningslänk till den som har glömt sitt lösenord. Länken gäller
en timme och en gång, och alla kontots inloggningar slutar gälla när lösenordet byts. Svaret på sidan är
detsamma oavsett om adressen har ett konto, och mejlet skickas efter svaret (ADR-0186).

ADR-0186: med e-post bekräftar nya konton sin adress med en länk (gäller ett dygn) innan de kan logga in, och registreringen
svarar likadant oavsett om adressen redan har ett konto. Behörigheter som andra ger ett konto (administratör, funktionär,
banläggning, gruppledare och gruppmedlem) gäller först när adressen är bekräftad; under Personer med behörighet står
"väntar på bekräftad e-post". Konton från före 2026-11-02 räknas som bekräftade. **Utan e-post** loggar registreringen in
direkt som förut, men då måste superadmin bekräfta adressen för hand innan någon annans behörighet gäller:

```bash
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs verify anna@exempelklubb.se
```

(ett lösenordsbyte med en återställningslänk från superadmin bekräftar också adressen). Sedan 2026-11-12 finns samma åtgärd
på `/superadmin`: "Bekräfta adressen" på ett konto med obekräftad adress, med skäl som loggas. Kommandot loggas också
(utförare "Serverkommando").

ADR-0205 (ändrar ADR-0186): bekräftelselänken kräver inte lösenordet från registreringen. Den bevisar att personen har
adressen, och på sidan väljer personen lösenordet (två gånger). Återställningslänken fungerar alltid, också för ett konto
som aldrig bekräftades: den bekräftar adressen och loggar in där den öppnades. Ett nytt lösenord häver inloggningsspärren
för adressen. Den som har skrivit fel lösenord vid registreringen kommer alltså in med vilken av länkarna som helst. Tillägg
2026-11-12: öppnas bekräftelselänken inom en timme i webbläsaren som registrerade (kakan `__Host-otid-registration`) gäller
lösenordet från registreringen och inget skrivs igen; någon annanstans väljs lösenordet som förut.

Lägg till e-post i `.env` och starta om:

```bash
OTID_SMTP_URL=smtp://användare:lösenord@smtp.exempelklubb.se:587   # STARTTLS; eller smtps://…:465
OTID_MAIL_FROM=O-Tid <noreply@exempelklubb.se>
```

Utan `OTID_SMTP_URL` säger sidan "Glömt lösenordet" att man ska kontakta den som driver O-Tid. Superadmin
skapar då en länk på `/superadmin` (Konton → Återställningslänk) och ger den till personen. Länken visas
en gång. En felaktig inställning stänger av e-posten och skrivs i `logs web` (utan lösenord eller adresser).

ADR-0206: med e-post mejlas också inbjudningar (klubbarkivets medlemmar, Personer med behörighet och träningsgruppernas
ledare och medlemmar) med en länk som gäller 14 dagar; listan visar när de skickades och har "Skicka igen". Spärrar: högst
100 inbjudningar per avsändare och timme (300 per dygn) och 3 per mottagare och timme (10 per dygn). Mejl som inte gick iväg
skrivs i `logs web` som "Inbjudan kunde inte skickas (kod)" utan adress eller länk. **Utan e-post** sparas inbjudningarna som
förut och listan har "Kopiera länken", så att administratören kan skicka länken själv.

`OTID_CONTACT_EMAIL` (valfri, förval otid@berring.se) visas på sidan om personuppgifter (`/integritet`) och på "Glömt lösenordet".
Adressen för frågor om programmet (sidfoten, Om O-Tid och Hjälp) är fast i `apps/web/src/lib/contact.ts`.
Filmerna (valfria): `NEXT_PUBLIC_INTRO_FILM_URL` är adressen till filmen om banläggning, tävling och klubbyta och
`NEXT_PUBLIC_MAP_FILM_URL` till filmen om kartritningen. Med `_EN` efter namnet anges den engelska versionen; saknas den visas
den svenska också för den som valt engelska. När en adress är satt visas länken längst ned på startsidan («Se vad O-Tid kan
(film)», «Så fungerar kartritningen (film)»), på Om O-Tid och i Hjälp; tom eller osatt = ingen länk. Bara
`https://`/`http://`-adresser eller en sökväg på samma värd (`/…`) godtas. Värdena läses när sidan visas (inte när avbildningen
byggs), så det räcker att ändra `.env` och köra `docker compose -f docker-compose.prod.yml up -d`; `web` och `web-public` får dem.
Filmerna kan ligga på servern: lägg filerna i mappen `media/` bredvid `docker-compose.prod.yml` (`mkdir -p media`, sedan t.ex.
`scp otid-intro-sv.mp4 otid-intro-en.mp4 otid-kartritning-sv.mp4 otid-kartritning-en.mp4 root@servern:/root/otid/media/`) och sätt
```
NEXT_PUBLIC_INTRO_FILM_URL=/media/otid-intro-sv.mp4
NEXT_PUBLIC_INTRO_FILM_URL_EN=/media/otid-intro-en.mp4
NEXT_PUBLIC_MAP_FILM_URL=/media/otid-kartritning-sv.mp4
NEXT_PUBLIC_MAP_FILM_URL_EN=/media/otid-kartritning-en.mp4
```
Caddy visar `media/` skrivskyddat under `/media/` (med spolning) och låter webbläsaren spara filerna ett dygn, så en film som
byts ut bör få ett nytt filnamn. Mappen är inte med i git eller i säkerhetskopian; den första gången behövs
`docker compose -f docker-compose.prod.yml up -d caddy` så att mappen monteras.
`OTID_REGISTRATION_LIMIT_PER_HOUR` (valfri, förval 10) är hur många konton som får skapas per IP-adress och timme.

Endast test: CI pekar `OTID_SMTP_URL` mot en falsk SMTP-server på värden (`tests/e2e/fake-smtp.ts`), på samma
sätt som `OTID_EVENTOR_BASE_URL`. Appen har ingen särskild testväg för e-post.

## Inloggning med Google

ADR-0205: med en OAuth-klient från Google visar inloggningen och registreringen "Logga in med Google" (OpenID Connect med
PKCE, `state` och `nonce`; ID-token kontrolleras mot Googles nycklar). Bara adresser som Google har bekräftat godtas. Finns ett
konto med samma adress kopplas Google till det och adressen blir bekräftad; annars skapas ett konto. Ett spärrat konto förblir
spärrat. Utan variablerna syns ingen knapp, och allt annat fungerar som förut.

Skapa klienten i Google Cloud Console (en gång):

1. Gå till <https://console.cloud.google.com/>, välj eller skapa ett projekt (t.ex. "O-Tid").
2. **APIs & Services → OAuth consent screen** (i nyare konsol: **Google Auth Platform → Branding/Audience**): välj
   **External**. Fyll i appens namn (O-Tid), supportadress och utvecklarens kontaktadress. Under **Authorized domains**:
   `berring.se`. Lägg gärna in länken till `https://otid.berring.se/integritet` som integritetspolicy.
3. **Scopes (Data Access)**: lägg till `openid`, `.../auth/userinfo.email` (email) och `.../auth/userinfo.profile` (profile).
   Inga andra behövs, och de kräver ingen granskning av Google.
4. **Audience / Publishing status**: tryck **Publish app** (In production). I läget Testing kan bara de testanvändare du
   lagt in logga in.
5. **Credentials → Create credentials → OAuth client ID**: typ **Web application**, namn "O-Tid". Under
   **Authorized redirect URIs**: `https://otid.berring.se/api/account/google/callback` (exakt, med https och utan snedstreck
   sist; den följer `O_TID_PUBLIC_ORIGIN`). **Authorized JavaScript origins** behövs inte.
6. Kopiera **Client ID** och **Client secret** till `.env` på servern och starta om:

```bash
OTID_GOOGLE_CLIENT_ID=123456789012-abc….apps.googleusercontent.com
OTID_GOOGLE_CLIENT_SECRET=GOCSPX-…
docker compose -f docker-compose.prod.yml up -d
```

Hemligheten är bara serverns (aldrig `NEXT_PUBLIC_`) och följer inte med i säkerhetskopian. Är bara en av variablerna satt
skriver `logs web` ett `KONFIGURATIONSFEL` och ingen knapp visas. Koppling: tabellen `user_account_google_identity`
(migration 0072) håller Googles `sub` per konto. Den som loggar in med Google och vill ha ett lösenord väljer ett med
"Glömt lösenordet".


### Två konton efter Google-inloggningen (Koppla Google-konto)

Har Google-kontot en annan adress än kontot i O-Tid skapar "Logga in med Google" ett nytt konto med Google-adressen. Personen
rättar det själv: logga in med e-postadressen och lösenordet, öppna Mitt konto och tryck på "Koppla Google-konto". Är det andra
kontot tomt (inga tävlingar, behörigheter, klubbar, grupper, arkivinnehåll eller banläggningsändringar) visar O-Tid vad som händer
och flyttar kopplingen när personen bekräftar med lösenordet; det tomma kontot tas bort och syns i superadmins logg. Används det
andra kontot vägras kopplingen. Då, eller när personen inte själv kan, flyttar superadmin kopplingen på servern:

```bash
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs google move joel.exempel@gmail.com joel@exempelklubb.se
docker compose -f docker-compose.prod.yml exec web node superadmin.mjs google move joel.exempel@gmail.com joel@exempelklubb.se --delete-source-if-empty
```

Första adressen är Googles adress eller källkontots adress, den andra målkontots. Kommandot skriver bara antal och adresser. Utan
flaggan står källkontot kvar utan Google-koppling; med `--delete-source-if-empty` tas det bort om det är tomt (loggas som
"Serverkommando"), annars står det kvar och kommandot säger hur många rader som pekar på det. Lokalt:
`pnpm account:superadmin google move <källa> <mål>`.

Inloggningen gäller 30 dygn bara med "Kom ihåg mig på den här datorn"; annars tolv timmar och en sessionskaka. "Logga ut från
alla enheter" under Mitt konto spärrar alla kontots inloggningar.

## Radiokontroller (ROC/OResults)

Administratören kopplar tävlingen under Inställningar → Radiokontroller: källa (ROC eller OResults), enhetens id
och vilka kontroller som är radiokontroller. Webbprocessen hämtar sedan nya stämplingar själv:

- Pollern startar med servern (`apps/web/src/instrumentation.ts`, inte under `next build`) och går var tionde sekund.
  Den frågar bara tävlingar med radion påslagen och tävlingsdagen i tävlingens tidszon; "Hämta nu" fungerar alla dagar.
- Bara en instans hämtar: den som håller PostgreSQL-låset (`pg_try_advisory_lock`, egen anslutning). Dör den tar
  nästa instans över inom tio sekunder. Varje hämtning frågar med tävlingens `lastId` och sparar stämplingarna och det
  nya `lastId` i samma transaktion; samma stämpling sparas aldrig två gånger.
- Fel (tjänsten svarar inte, nekar, fel enhet, oläsbart svar) sparas och visas i klartext för admin. Efter fel väntar
  pollern längre: 20, 40 och sedan 60 sekunder. `logs web` visar felkoden, aldrig bricknummer eller namn.
- `OTID_RADIO_POLLER=off` stänger av hämtningen i en instans (t.ex. om en annan process ska hämta).
- Adresserna: OResults `https://api.oresults.eu/roc?unitId=…&lastId=…` (dokumenterad) och ROC
  `https://roc.olresultat.se/ver7.1/getpunches.php?unitId=…&lastId=…`. **ROC-adressen är inte provad mot den
  riktiga tjänsten** – kontrollera den med en riktig enhet före första tävlingen (konstanterna finns i
  `packages/roc/src/client.ts`).

Endast test: `OTID_ROC_BASE_URL` pekar O-Tid mot en falsk ROC (`tests/e2e/fake-roc.ts`, port 4331 i CI) och ska inte
sättas i drift.

## Backup

Tjänsten `backup` (`deploy/backup.sh`, avbildningen `otid-backup` = `postgres:17.11-trixie` med restic och curl) tar en
`pg_dump` direkt vid start och sedan varje hel timme **dygnet runt** (ADR-0186; tidigare bara 08–23). Före varje start av
webben tar `backup-before-migrate` dessutom en dump (`./backups/fore-migrering/`, de 10 senaste).

- `./backups/hourly/otid-<tid>.dump`: de 12 senaste timdumparna (ADR-0216 tillägg 2026-11-21 (M3); tidigare 24 och 48). Kopian utanför
  servern behåller 48 timvisa, 30 dagliga och 12 månatliga.
- `./backups/daily/otid-<datum>.dump`: dagens senaste dump, sparad i 14 dagar.
- `./backups/map-content/<id>.copy` (ADR-0216): kartfilerna och kartbilderna (`map_content_part`), **en fil per innehåll**. De
  ändras aldrig, så de sparas en gång i stället för i varje dump; dumparna har bara tabellens struktur. Bredvid varje dump står
  `<dump>.contents` med innehållen den pekar på, och en fil tas bort först när varken databasen eller någon sparad dump pekar på
  den. Hinner ett innehåll tas bort under dumpen tas dumpen om med kartinnehållet i, så varje dump går att återställa.
  Innehåll i förrådet (ADR-0229) sparas inte här, och när ett innehåll flyttats dit (PLAN.md steg M3) tas dess fil bort också om
  äldre dumpar pekar på det; dess id skrivs i `map-content/.store-ids`. Det ligger i objektlagringen, med bucketens versioner och (valfritt) en egen kopia utanför servern ([Skydd för förrådet](#skydd-för-förrådet-versioner-och-kopia-utanför-servern)).
- Inte med i dumparna (går att skapa igen): utskriftsjobbens PDF:er (steg 65) och klubbarkivets miniatyrer och kartkontroller
  (`club_archive_entry_thumbnail`, `club_map_version_check`; ADR-0196 – de ritas om i en administratörs webbläsare när
  klubbarkivet öppnas, högst sex kartversioner per besök) och AI-kopplingens kartjobb (`map_project_job`: tillfälliga svar med
  bilder som rensas efter en timme; ADR-0216 tillägg 2026-11-21 (M3)).
- `./backups/.backup-status`: resultatet av senaste körningen och antalet misslyckade i rad (läses av serverns bevakning,
  som larmar först när två körningar i rad har misslyckats).
- En dump skrivs först till en dold fil (`.….partial`) och byter namn när `pg_dump` är klar, så en avbruten dump ser
  aldrig ut som en hel.
- Ett misslyckat försök loggas som `BACKUP MISSLYCKADES` i `docker compose -f docker-compose.prod.yml logs backup` och
  görs om nästa timme. Med bevakning (nedan) får du också ett mejl.

Intervallet och antalen ställs in i `.env` (`BACKUP_INTERVAL_MINUTES`, förval 60; `BACKUP_KEEP_HOURLY`, förval 24;
`BACKUP_KEEP_DAYS`, förval 14; `BACKUP_KEEP_HOURLY`, förval 12). Vad dumparna består av:
`docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store status` skriver de största tabellerna. Före ADR-0216 hade varje dump alla kartfiler, så 48 + 14 dumpar tog 62 gånger kartornas storlek;
nu tar kartinnehållet sin storlek en gång. Gamla timdumpar (med kartinnehållet i) gallras som vanligt inom ett dygn efter
uppdateringen och dagsbackuperna inom 14 dagar; de går att återställa precis som förut.
Dumpar från före steg 45 ligger kvar direkt i `./backups/` och tas inte bort av tjänsten.

**Dump nu** (före och efter ett arrangemang):

```bash
docker compose -f docker-compose.prod.yml exec backup sh /backup.sh dump
```

Kommandot skriver `Backup klar: hourly/otid-<tid>.dump` och avslutas med fel om dumpen misslyckades.

### Kopia utanför servern (valfri, krypterad)

En backup på samma server skyddar inte mot att servern försvinner. Med restic skickas hela `./backups` krypterad efter varje
dump (bara det som är nytt går över nätet). restic gallrar en gång per dygn: en kopia per timme i två dygn, en per dag i 30
dagar och en per månad i 12 månader. Lösenordet krypterar kopian; **utan det går kopian inte att läsa**, så spara det
också utanför servern (t.ex. i en lösenordshanterare). Utan `RESTIC_REPOSITORY` görs ingen kopia och allt fungerar som förut.

Lägg i `.env` (ett av målen) och kör `docker compose -f docker-compose.prod.yml up -d`:

```bash
RESTIC_PASSWORD=<långt slumpat lösenord, t.ex. openssl rand -base64 32>

# Backblaze B2 (en "Application Key" med åtkomst till en egen bucket):
RESTIC_REPOSITORY=b2:<bucket>:otid
B2_ACCOUNT_ID=<keyID>
B2_ACCOUNT_KEY=<applicationKey>

# eller S3 (t.ex. AWS, Hetzner Object Storage):
RESTIC_REPOSITORY=s3:https://<endpoint>/<bucket>/otid
AWS_ACCESS_KEY_ID=<nyckel>
AWS_SECRET_ACCESS_KEY=<hemlighet>

# eller Hetzner Storage Box över SFTP (port 23). Lägg en egen SSH-nyckel utan lösenfras i deploy/backup-ssh/
# (id_ed25519 och en known_hosts-rad för boxen) och lägg den publika nyckeln i Storage Boxens inställningar:
# Skriv adressen med sftp:// – formen sftp:användare@värd:23/otid läser "23/otid" som en katalog och ansluter på port 22,
# och då stämmer inte known_hosts ("Host key verification failed").
RESTIC_REPOSITORY=sftp://u123456@u123456.your-storagebox.de:23/otid
```

För Storage Box: `mkdir -p deploy/backup-ssh && ssh-keygen -t ed25519 -N '' -f deploy/backup-ssh/id_ed25519` och
`ssh-keyscan -p 23 u123456.your-storagebox.de > deploy/backup-ssh/known_hosts` (katalogen är inte med i git).

Kontrollera efter en timme: `docker compose -f docker-compose.prod.yml logs backup | grep -E "Kopia|KOPIA"` ska visa
`Kopia klar (restic).` Lista kopiorna:

```bash
docker compose -f docker-compose.prod.yml run --rm --entrypoint restic backup snapshots
```

### Bevakning (valfri)

Skapa två kontroller hos t.ex. [healthchecks.io](https://healthchecks.io) (gratis upp till 20 kontroller) och lägg deras
ping-adresser i `.env`:

```bash
OTID_HEARTBEAT_BACKUP_URL=https://hc-ping.com/<uuid-1>    # period 1 timme, grace 1 timme
OTID_HEARTBEAT_HEALTH_URL=https://hc-ping.com/<uuid-2>    # period 5 minuter, grace 5 minuter (pingar varje minut)
```

- Backupen pingar efter varje lyckad dump (och kopia), och `…/fail` när något misslyckades.
- Hälsokontrollen (`monitor`) pingar varje minut (`OTID_MONITOR_INTERVAL_MINUTES`, förval 1 sedan 2026-12-01, förut var 15:e
  minut) när webben och databasen svarar
  (`/api/health`), publikens instanser svarar, inget utskriftsjobb har väntat mer än 15 minuter, disken är högst 80 % full
  (`OTID_DISK_ALERT_PERCENT`) och den senaste dumpen är färsk; annars `…/fail` med vad som är fel.
- Går servern ner kommer inga pingar alls, och tjänsten mejlar dig när perioden och grace har gått.

Utan adresserna skriver tjänsterna bara i loggen (`logs monitor`, `HÄLSOKONTROLL MISSLYCKADES`). Prova nu:
`docker compose -f docker-compose.prod.yml exec monitor sh /monitor.sh once`.

Webben skriver också fel inställningar i loggen när den startar (`KONFIGURATIONSFEL: …`, t.ex. fel `O_TID_PUBLIC_ORIGIN`
eller `OTID_SMTP_URL`): `docker compose -f docker-compose.prod.yml logs web | grep KONFIGURATIONSFEL`.

**Kopiera till din Mac** (behövs inte med kopian utanför servern, men skadar inte). Kör på din Mac, med serverns adress och
användare:

```bash
mkdir -p ~/otid-backup
rsync -av otid@tid.exempelklubb.se:otid/backups/ ~/otid-backup/
```

## Serverrapport och larm

ADR-0216: `web` (tävlingens instans) mäter servern var 15:e minut (`OTID_HEALTH_INTERVAL_MINUTES`) och mejlar kontona med
**superadmin** (systemrollen, se [Superadmin](#superadmin); spärrade konton får inget) med den vanliga e-posten (`OTID_SMTP_URL`).
Utan e-post skrivs larmen och rapporten i `logs web` i stället. Inget behöver läggas till i `.env`: allt har förval, och efter
den vanliga uppdateringen (`git pull`, `pull`, `up -d`) ser `web` säkerhetskopiorna (`./backups`, skrivskyddat) och
hälsokontrollens resultat (`./status/monitor.log`, som `monitor` skriver). Katalogen `./status` skapas av Docker vid `up -d`.

**Veckorapporten** går söndag kl. 19 (svensk tid). Den första går söndagen efter uppdateringen (en ny version mejlar inte mitt i
veckan), och den skickas inte två gånger efter en omstart (tiden sparas i databasen, migration 0085). Innehåll:

- disken: använt, ledigt och **prognosen**: tillväxten per vecka (ur mätningarna de senaste fyra veckorna) och ungefär hur
  många veckor det är kvar till full disk med den takten, med ett råd om större disk behövs,
- kartornas kvot (`OTID_MAP_QUOTA_TOTAL_MB`) och om den ryms på disken (varje GB kartor tar ungefär 2 GB: databasen och
  säkerhetskopiornas kartinnehåll),
- nödbromsens läge och gränser (ADR-0232),
- databasens storlek uppdelad: kartfiler och kartbilder, kartprojekt, bilder och miniatyrer, utskrifter och resten,
- säkerhetskopiornas totala storlek (dumpar och kartinnehåll) och senaste dump,
- antal konton (nya senaste veckan), klubbar och tävlingar, och tävlingarna de kommande 14 dagarna (antal, publicerade,
  anmälda; inga namn),
- larm och "löst" senaste veckan och hälsokontrollerna uppdelade i **misslyckade** (webben, databasen, publiken eller
  utskriftskön) och **varningar** (bara disken eller säkerhetskopian över sin gräns; de har egna larm), med orsakerna per kod,
- förrådets läge (svarar eller fel),
- belastningens topp (1 minut, mätt varje minut; 2 = båda kärnorna fullt använda) och minst ledigt minne.

**Hälsokontrollens siffror** (rapport v. 47: 349 misslyckade av 678): kontrollen körde då var 15:e minut, 672 per vecka, så 678 är i
princip alla (sedan 2026-12-01 varje minut, ca 10 000 per vecka; `monitor.log` behåller en vecka). Före 2026-11-22 räknades varje kontroll där disken låg över 80 % som misslyckad, och disken låg över gränsen
ungefär halva veckan, samtidigt som disklarmen. Orsaken syns i `monitor.log`, där varje rad har koderna `web`, `db`, `print`,
`public`, `disk`, `backup`; rapporten visar nu antal per kod och skiljer fel från varningar. Se orsakerna för hela loggen
(senaste 1 000 raderna, drygt en vecka):

```bash
docker compose -f docker-compose.prod.yml exec web sh -c "cut -f2,3 /status/monitor.log | sort | uniq -c | sort -rn"
docker compose -f docker-compose.prod.yml exec web sh -c "grep -P '\tfail\t' /status/monitor.log | grep -v -P '\tfail\t(disk|backup|disk,backup)\t' | tail -20"
```

Första kommandot räknar kontroller per resultat och koder (t.ex. `300 fail disk`); det andra visar de senaste riktiga felen
(rad: epoktid, resultat, koder, text; `date -d @<epoktid>` ger tiden). Syns bara `disk` är det disken som över gränsen och
inget annat som felat.

Se rapporten som den ser ut just nu (skickar och sparar inget):
`docker compose -f docker-compose.prod.yml exec web node superadmin.mjs server-report`.

**Larm** (ett mejl per varv med alla nya larm och "löst", till alla superadmin): **samma larm mejlas högst en gång per 6 timmar**
(står problemet kvar kommer en påminnelse efter 6 timmar) och ett "löst" när problemet har gått över, om det larmades. Ett
problem som går över och kommer tillbaka inom 6 timmar ger varken nytt larm eller nytt "löst". Larmen kommer inom 15 minuter
efter att problemet uppstått (bevakningens varv).

| Sort | Larmar när | Inställning (förval) |
|---|---|---|
| Disken | fullare än gränsen (samma som hälsokontrollens df) | `OTID_DISK_ALERT_PERCENT` (80) |
| Kartornas kvot | kartorna tar minst så stor del av `OTID_MAP_QUOTA_TOTAL_MB` | `OTID_MAP_QUOTA_ALERT_PERCENT` (90) |
| Säkerhetskopian | senaste körningen misslyckades, ingen dump finns eller den senaste är äldre än gränsen | `OTID_BACKUP_ALERT_HOURS` (3) |
| Hälsokontrollen | `monitor` har misslyckats tre gånger i rad (webben, databasen, publiken, utskriftskön) eller inte rapporterat på en timme | – |
| Minnet | mindre ledigt minne (MemAvailable, hela servern) än gränsen | `OTID_MEMORY_ALERT_PERCENT` (10) |
| Förrådet | objektlagringen svarar inte på ett prov (HEAD av ett objekt som inte finns; "saknas" är friskt, nätfel, 403, 5xx och tidsgräns är fel), uppgifterna `OTID_ARCHIVE_*` är ofullständiga eller mellanlagret går inte att skriva i; bara med `OTID_STORE_MODE=on` | – |
| Nödbromsen på disken | disken har nått bromsens gräns och tunga tillägg nekas ([Nödbromsen](#nödbromsen-på-disken)) | `OTID_DISK_BRAKE_PERCENT` (85) |
| Geo-servern | geo-servern kan inte startas: ingen typ går att skapa, Hetzner avvisar nyckeln eller gränsen, budgeten är slut, ingen typ är stor nog för ett jobb i kön, eller servrar som inte startade den senaste timmen; bara med `OTID_HETZNER_TOKEN` | `OTID_GEO_*` |

Disken och säkerhetskopian larmar bara här, inte också som "hälsokontrollen". Geo-serverns tidigare egna mejl (ingen typ går att
skapa, budgeten slut, startade inte) har ersatts av larmet "geo-servern" (samma text, nu med "löst"); mejlet om att en reservtyp
användes (allt fungerar) finns kvar. Med `OTID_SERVER_ALERTS=off` eller `OTID_SERVER_WATCH=off` mejlas inga geo-larm. Går hela servern eller `web` ner kan inget mejlas:
det fångar bevakningstjänsten (OTID_HEARTBEAT_HEALTH_URL, [Bevakning](#bevakning-valfri)).

Valfritt i `.env` (sedan `docker compose -f docker-compose.prod.yml up -d`): `OTID_SERVER_REPORT_DAY` (1 = måndag … 7 = söndag) och
`OTID_SERVER_REPORT_HOUR` (0–23); `OTID_SERVER_REPORT=off` stänger av rapporten, `OTID_SERVER_ALERTS=off` larmen och
`OTID_SERVER_WATCH=off` hela bevakningen. Ett ogiltigt värde skrivs som KONFIGURATIONSFEL i `logs web` och förvalet används.

**Disken** (ägarens fråga "ska jag köpa större disk redan nu?"): svaret står i rapporten varje vecka. Före ADR-0216 var
säkerhetskopiorna det som växte snabbast (varje dump hade alla kartor); nu tar de ungefär databasens storlek utan kartor gånger
antalet dumpar plus kartorna en gång. Behövs mer plats: ta bort gamla dumpar från före steg 45 direkt i `./backups/`, kör
`sh deploy/update.sh prune` (gamla avbildningar och byggcache) eller köp en Hetzner Volume eller större server. Kvoten för kartor (förval 20 GB)
ryms inte på CX23:s disk om klubbarna fyller den; rapporten säger vilken kvot som ryms.

## Nödbromsen på disken

ADR-0232: när serverns disk är fylld till `OTID_DISK_BRAKE_PERCENT` (förval 85) nekas allt tungt som skriver mycket – nya
kartprojekt, laserkörningar och grundkartan (webben och AI-kopplingen), import till kartprojekt, kartuppladdningar (tävlingskarta
utom till en tävling inom 14 dygn, klubbarkivet, gruppens bibliotek, kartbanken), förslag med fler än 100 ändringar och PDF:en ur kartläget. Användaren får
«Servern är nästan full just nu, så nya kartor och stora importer är pausade. Det du redan har fungerar som vanligt.» Synken
(handritat), allt som rör tävlingar (anmälan, avläsning, resultat, live, utskrift) och inloggning fungerar alltid. Bromsen
släpper när disken är 2 procentenheter under gränsen. `0` eller `off` stänger av den. Disken mäts som bevakningen (samma
procent som `df`) högst en gång i minuten per instans: `/backups` i `web`, `/cache` i publikens instanser.

När bromsen slår till: larmet «nödbromsen på disken» mejlas till superadmin (inom 15 minuter), raden står i `logs web`
(`Nödbromsen på disken slog till`), och superadminsidan (Gränser → Installationen) och veckorapporten visar läget. Frigör plats:

```bash
sh deploy/update.sh prune                       # gamla avbildningar och byggcache
df -h / && du -sh backups/* | sort -h | tail    # vad som tar plats
```

Ta bort gamla dumpar i `./backups/` som inte behövs, eller köp en Hetzner Volume eller större disk. Bromsen släpper av sig själv
inom en minut efter att disken är under släppgränsen; ändrad gräns i `.env` gäller efter `up -d`.

**Kartprojekten i kontots kvot.** Kartprojektens ritade objekt (`map_project_object`) räknas mot projektets ägarkonto (kontot
som skapade det) i samma kvot som kartfilerna (`OTID_MAP_QUOTA_ACCOUNT_MB` eller superadmins gräns för kontot). Är kontot vid
gränsen nekas tunga tillägg med ett besked om använt och tak; handritat fungerar. Mitt konto och superadmins lista visar
kartprojektens del. Databasens fördelning i veckorapporten har en egen rad för kartprojekten (`map_project*`).

## Belastningstest

ADR-0216: `scripts/load-test.ts` simulerar N samtidiga tävlingar mot en server och mäter svarstiderna. Bara Node (fetch), körs
från din dator (inte på servern, så att lastgeneratorn inte stjäl processorn). Per tävling skapas ett lopp med en bana, en
klass och påhittade löpare, som publiceras; sedan, samtidigt i alla tävlingar: avläsningar (`--readouts-per-minute`, samma API
som avläsningssidan), besökare (`--visitors`, var och en hämtar resultatlistan eller Live var femte sekund och laddar om sidan
varje minut) och speakerskärmar (`--speakers`, speakerlistan och Kvar i skogen var tionde sekund). Efteråt skrivs en tabell med
antal, fel och p50/p95/p99 per slags anrop, och tävlingarna tas bort (`--keep` behåller dem).

Kör en vardagskväll (inte på en tävlingsdag), med ett vanligt konto på servern:

```bash
git clone https://github.com/joelberring/otid.git && cd otid && pnpm install
export LOADTEST_EMAIL=<konto> LOADTEST_PASSWORD=<lösenord>
# Börja smått, öka sedan --races tills p95 för avläsningen går över 1 s eller fel dyker upp.
pnpm load-test -- --base https://<OTID_DOMAIN> --races 2 --minutes 5 --runners 150 --readouts-per-minute 20 --visitors 30
pnpm load-test -- --base https://<OTID_DOMAIN> --races 6 --minutes 5 --out lasttest-6.json
```

Titta samtidigt på servern med `docker stats` och `uptime`. Lokalt mot en databas utan e-post: `--register` skapar ett konto.
Mätningen och siffrorna nedan står i [docs/lasttest.md](lasttest.md#adr-0216-samtidiga-arrangemang).

**Grov bedömning för en CX23 (2 kärnor, 4 GB)** utifrån mätningarna i docs/lasttest.md (steg 51, 54 och 57; ADR-0174:
25 sträckor × 300 lag): en målrusning med 3 000 löpare och 1 000 besökare använde ungefär 1,5 kärnor (publiken 1,0, tävlingen
0,3 med två arbetsytor, två speakerskärmar och 150 avläsningar på 5 minuter, databasen 0,2), alltså ungefär 0,001 kärna per
besökare.
Ett vanligt klubbarrangemang (100–300 löpare, 50–100 besökare, högst 20 avläsningar per minut) blir då 0,15–0,25 kärnor, och med
marginal (högst 1,4 kärnor sammanlagt) klarar servern **ungefär 5–6 sådana samtidigt**, eller 15–20 små träningar (under 50
löpare och 20 besökare). Ett stort arrangemang (1 000 besökare, 3 000 löpare) tar ensamt det mesta; två samtidigt blir långsamma
för publiken, men avläsningen går före (steg 54). En stafett med många samtidiga växlingar (25-manna, 300 lag) är tyngst per
avläsning. Minnet (4 GB) räcker för detta; tjänsternas tak står i `docker-compose.prod.yml`. Kör testet ovan på servern för en
riktig siffra.

## Återställa

Provat lokalt 2026-10-03 och 2026-11-02 (dagens schema med migration 0040, dump som ägarrollen `otid_owner`, återställd i en
tom databas: samma antal anmälda, konton, avläsningar, resultatrevisioner och tävlingar). ADR-0216, provat lokalt 2026-11-07
(migration 0085, `deploy/backup.sh dump` och återställning i en tom databas): samma kartinnehåll byte för byte (md5 över alla
delar), också för en dump som togs om med kartinnehållet i. Så här gör du på samma server:

```bash
docker compose -f docker-compose.prod.yml stop web web-public web-public2 print-worker
docker compose -f docker-compose.prod.yml exec -T backup \
  pg_restore --clean --if-exists --no-owner -d otid /backups/daily/otid-<datum>.dump
docker compose -f docker-compose.prod.yml exec -T backup sh /backup.sh restore-map-content
docker compose -f docker-compose.prod.yml start web web-public web-public2 print-worker
```

`restore-map-content` (ADR-0216) läser in kartinnehållet ur `./backups/map-content/` för varje karta i databasen som saknar sitt
innehåll och skriver `Kartinnehåll inläst: N, saknas: 0, i arkivet eller förrådet: M, flyttat till förrådet efter dumpen: K.` Det går
att köra flera gånger.

**Innehåll i förrådet efter en återställning** (ADR-0229, PLAN.md steg M3): det läses aldrig in i databasen. Det som var `STORE`
när dumpen togs hämtas ur förrådet när det läses. Det som flyttades till förrådet *efter* att dumpen togs (K ovan, ur
`map-content/.store-ids`) står i den återställda databasen som `DB` utan delar; webben (med `OTID_STORE_MODE=on` och samma
`OTID_ARCHIVE_*` som förut) ser att objektet finns i förrådet och markerar det som `STORE` inom tio minuter efter start
(`logs web | grep Återkopplat`), och `map-store status` säger sedan `Kvar i databasen` utan dem. Både databasen och bucketen
måste alltså finnas (är bucketen borta: [Återställ hela förrådet ur kopian](#skydd-för-förrådet-versioner-och-kopia-utanför-servern));
bucketen ska ha versionerna påslagna (`map-store protect`), och objekt raderas där tidigast
`OTID_ARCHIVE_ORPHAN_DAYS` (35) dygn efter att innehållet släppts, längre än servern sparar dumpar. En dump från före ADR-0216 (eller en som
togs om med kartinnehållet i) har innehållet själv; då läses inget in. Glömmer du steget fungerar allt utom kartorna, som
saknar bild och fil tills du kör det.

Välj en fil i `/backups/hourly/` för en senare tidpunkt samma dag. `pg_restore -l <fil> | head` visar när dumpen togs.
Efter övergången till databasroller körs kommandot som `otid_owner` (backuptjänstens användare); kör sedan
`sh deploy/db-roles.sh setup` igen så att rättigheterna gäller också för det återställda.

### Till en ny server

1. Skapa servern och starta O-Tid enligt [Starta](#starta) med **samma** `.env` som den gamla servern (spara den, och
   `OTID_EVENTOR_MASTER_KEY`, utanför servern) men **utan** raderna `OTID_DB_*`: rollerna finns inte än i en ny databas.
   Vänta tills sidan svarar. Databasen är då tom men migrerad.
2. Hämta dumpen och kartinnehållet till `./backups/` på den nya servern: från din Mac (`scp ~/otid-backup/daily/otid-<datum>.dump
   otid@<ny-server>:otid/backups/daily/` och `rsync -av ~/otid-backup/map-content/ otid@<ny-server>:otid/backups/map-content/`)
   eller från kopian utanför servern:

   ```bash
   docker compose -f docker-compose.prod.yml run --rm --entrypoint restic backup snapshots
   docker compose -f docker-compose.prod.yml run --rm --entrypoint restic -v ./backups/aterstallt:/aterstallt backup \
     restore latest --target /aterstallt --include /backups/daily --include /backups/map-content
   ls backups/aterstallt/backups/daily/       # dagsbackuperna; flytta den du vill ha till backups/daily/
   mkdir -p backups/map-content && cp -a backups/aterstallt/backups/map-content/. backups/map-content/   # också .store-ids
   ```

3. Återställ som superusern i en tom databas och starta webben:

   ```bash
   docker compose -f docker-compose.prod.yml stop web web-public web-public2 print-worker
   docker compose -f docker-compose.prod.yml exec postgres dropdb -U otid otid
   docker compose -f docker-compose.prod.yml exec postgres createdb -U otid otid
   docker compose -f docker-compose.prod.yml exec -T postgres pg_restore -U otid --no-owner -d otid < backups/daily/otid-<datum>.dump
   docker compose -f docker-compose.prod.yml run --rm backup restore-map-content   # kartinnehållet (ADR-0216)
   sh deploy/db-roles.sh setup      # skapar rollerna igen (nya lösenord i .env) och ger dem ägarskap och rättigheter
   docker compose -f docker-compose.prod.yml up -d
   ```

4. Peka DNS-posten på den nya serverns adress (se [Server och domän](#server-och-domän)).

## Arrangörens säkerhetskopia

ADR-0187 ([docs/export.md](export.md)): utöver serverns backup kan arrangören själv ladda ner hela tävlingen under
Inställningar → Säkerhetskopia (bara administratör). Filen (`otid-sakerhetskopia-…zip`) har banor, kartfil, deltagare, brickor,
starttider, avläsningar, resultat och journal, men inga konton, lösenord, sessioner eller Eventor-nycklar. Den ersätter inte
serverns backup: konton, andra tävlingar och behörigheternas historik finns bara i dumpen. Råd till arrangören:

- ladda ner efter lottningen, före start och efter sista målgång (Inställningar visar när den senast laddades ner),
- spara filen på en dator som följer med till tävlingen och utanför servern, och ta bort gamla kopior: **filen innehåller
  personuppgifter, och kopior på arrangörens dator är arrangörens ansvar** (står också på `/integritet`).

**Servern går sönder på tävlingsdagen.** Det går snabbare än att återställa hela databasen när bara en tävling behövs:

1. Starta O-Tid på en annan server (se [Starta](#starta) och [Server och domän](#server-och-domän)), eller använd en annan
   installation som redan finns. Den behöver inte samma `.env`; Eventor-nyckeln klistras in igen.
2. Skapa ett konto (eller logga in) och välj Mina tävlingar → **Återställ tävling från säkerhetskopia**. Välj filen och
   "Kontrollera filen": servern kontrollerar kontrollsummorna och varje rad och visar tävlingen, datum, antal klasser,
   deltagare och avläsningar och formatversionen innan något sparas.
3. "Skapa tävlingen". Det blir en **ny** tävling (nya id, ny kort adress, opublicerad) med samma resultat och sträcktider;
   en befintlig tävling skrivs aldrig över. Med "Bjud in dem med samma roller" får administratörer, funktionärer och banläggare
   i kopian en inbjudan (mejl) till sin adress; den syns under Personer med behörighet och gäller när de loggar in med adressen.
4. Publicera tävlingen, slå på radiokontrollerna och klistra in Eventor-nyckeln under Inställningar om de användes. Avläsningen
   kopplas till den nya tävlingen (öppna Avläsning i den nya arbetsytan). Det som lästes ut efter att kopian togs finns inte i
   den: läs ut de brickorna igen i den nya tävlingen. Avläsningsdatorns kö (IndexedDB) hör till den gamla tävlingens id och
   skickas **aldrig** till den återställda; inget i den tas bort. Har datorn avläsningar som inte kom fram till den gamla
   tävlingen visar avläsningssidan för den nya tävlingen "Avläsningar till en annan tävling har inte skickats" med bricka och
   tid för var och en och "Ladda ner listan" (Playwright `aterstallning`). Kön finns bara i webbläsaren på samma adress: på en
   ny domän syns den inte alls. Provat på servern (integrationstestet `aterstallning`): skickas den gamla köns sats ändå till
   den återställda tävlingen avvisas den på samma server (`SEQUENCE_CONTEXT_CONFLICT`, enheten finns i den gamla tävlingen);
   på en ny server tas den emot som en ny avläsning av samma bricka (en dubblett i avläsningarna och en ny resultatrevision
   med samma tid och sträcktider).
5. Peka om domänen eller ge funktionärerna den nya adressen.

En kopia med en formatversion som servern inte känner till (gjord med en nyare O-Tid) avvisas med versionen i beskedet:
uppdatera servern och försök igen. Uppladdningen får vara högst 200 MB; Caddy har ingen lägre gräns.

## Databasroller

ADR-0186: före övergången använder alla tjänster databasens superuser (`otid`, `POSTGRES_USER`). Efter den har varje tjänst
bara det den behöver:

| Roll | Tjänster | Får |
| --- | --- | --- |
| `otid_owner` | `migrate`, `backup`, `backup-before-migrate` | äger tabellerna, ändrar schemat, läser allt för dumpen |
| `otid_app` | `web`, `web-public`, `web-public2` | läsa och skriva data, inte ändra schemat |
| `otid_print` | `print-worker` | utskriftskön, tävlingens namn och kartfilen (`race_map_source`, `map_content`, `map_content_part`); ADR-0219 K2: kartjobben (`map_project_job`) och kartprojektens grundfil och ändrade objekt (`map_project`, `map_project_object`); kartprojektens automatiska bild (`map_project_auto_picture`, ADR-0230 tillägg 2026-11-30), inget annat |

Superusern finns kvar för `deploy/db-roles.sh` och underhåll för hand. Ingen data flyttas, bara ägare och rättigheter.
Provat 2026-11-02 mot en kopia med data (PostgreSQL 16, 1 286 anmälda och 689 konton): övergången, migrering 0040 som
`otid_owner`, appens vanliga flöden som `otid_app` (registrering, tävling, IOF-import, publicering, borttagning av konto
med tävling), utskriftsarbetaren som `otid_print`, dump som ägaren och återställning, tillbakagång och övergång igen. CI gör
övergången på den körande driftmiljön och kör sedan alla webbläsartester med rollerna.

**Övergången** (på servern, i repots katalog, gärna inte under en tävling):

```bash
git pull && docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d   # ny version, superuser
docker compose -f docker-compose.prod.yml exec backup sh /backup.sh dump  # en dump för säkerhets skull
sh deploy/db-roles.sh setup     # skapar rollerna, lägger OTID_DB_*-raderna i .env, ger ägarskap och rättigheter
sh deploy/db-roles.sh check     # sex rader som börjar med OK
docker compose -f docker-compose.prod.yml up -d                           # tjänsterna byter till rollerna
docker compose -f docker-compose.prod.yml ps                              # alla "running"/"healthy"; migrate och backup-before-migrate "exited (0)"
docker compose -f docker-compose.prod.yml exec postgres psql -U otid -d otid -c \
  "select usename, application_name, count(*) from pg_stat_activity where datname = 'otid' group by 1, 2"
```

Den sista frågan ska visa `otid_app` (otid-web, otid-public), `otid_print` (otid-print-worker) och inga anslutningar från
tjänsterna som `otid`. Logga in och öppna en tävling för att se att allt fungerar. Spärrarnas räknare (inloggning,
registrering) börjar om, eftersom deras hemlighet härleds ur `DATABASE_URL` när `OTID_THROTTLE_SECRET` saknas.

**Tillbaka** (om något inte fungerar): ta bort raderna `OTID_DB_OWNER_*`, `OTID_DB_APP_*` och `OTID_DB_PRINT_*` ur `.env`
och kör `docker compose -f docker-compose.prod.yml up -d`; då använder alla tjänster superusern igen och allt fungerar som
före övergången (superusern når allt oavsett ägare). Vill du också ta bort rollerna: `sh deploy/db-roles.sh rollback`.

Index som byggs med `CREATE INDEX CONCURRENTLY` (ADR-0185) bygger ägarrollen, som äger tabellerna (provat 2026-11-02 med
migration 0038–0040 som `otid_owner` på kopian). En framtida migrering som kräver superuser (t.ex. `CREATE EXTENSION`) misslyckas i `migrate`; kör den då för hand med
`docker compose -f docker-compose.prod.yml exec postgres psql -U otid -d otid`. Det står i så fall i STATUS.md.

## Kartornas lagring

ADR-0189: kartbilder och kartfiler lagras en gång (`map_content` och `map_content_part`, adresserade med sha256). Tävlingar,
kopior, träningstillfällen, gruppens bibliotek och återställda tävlingar pekar på samma innehåll, som tas bort när den sista
tävlingen eller biblioteksraden som pekar på det tas bort. Uppladdningen strömmas till databasen i delar om 1 MiB, så webben
håller aldrig hela filen i minnet.

**Kvoten** (i `web` och `web-public`, i MB): `OTID_MAP_QUOTA_ACCOUNT_MB` (förval 5120 sedan ADR-0229, tidigare 2048) är vad ett
konto får ha laddat upp, räknat på nytt innehåll som kontot laddade upp först; `OTID_MAP_QUOTA_TOTAL_MB` (förval 20480, med
förrådet påslaget 1 048 576) är vad hela installationen lagrar. Totalgränsen går också att ändra på superadminsidan
(Lagring och laserrutor → Installationen), och den inställningen går före `.env`. `0` stänger av en
gräns. Samma fil igen, en kopia eller ett träningstillfälle kostar ingenting. Arrangören får ett besked med hur mycket som
används. Ett ogiltigt värde skrivs som KONFIGURATIONSFEL i loggen och förvalet används. Se läget med
`docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-content status`.

**Övergången i två steg** (AGENTS.md, migrationsregeln):

1. Migration 0044 lägger till tabellerna och referenserna (bara tillägg). Den nya versionen läser både gamla rader (bilden och
   filen i `race_map.image`, `race_map_source.file` och bibliotekets kolumner) och nya, och skriver bara nya. Kopior av gamla
   rader pekar på innehållet direkt; den gamla raden ändras inte. Går något fel kan den förra versionen köras igen, men den
   kan inte läsa kartor som laddats upp eller kopierats efter uppdateringen (de ser ut att sakna kartbild).
2. När den nya versionen fungerar (inte på en tävlingsdag): flytta de gamla raderna och ta bort dubbletterna:

   ```bash
   docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-content move
   ```

   En rad per transaktion (inga långa lås); kommandot kan avbrytas och köras om och säger hur många rader som är kvar.
   Utrymmet i databasen återanvänds direkt för nya rader; vill du få tillbaka det till disken, kör
   `VACUUM (FULL) race_map, race_map_source, training_group_map, training_group_map_source` som superuser en lugn dag
   (låser tabellerna en kort stund).

Kolumnerna `image` och `file` tas bort i en senare migration när `map-content status` säger 0 rader kvar på servern.

## Arkivet (objektlagring, ADR-0224)

Laserkörningars resultatfiler (höjdbild, kurvor, vegetation …) är det som tar mest plats. När en körning vilar flyttas
filerna till en bucket i S3-kompatibel objektlagring (Hetzner Object Storage) och tas bort från serverns disk. Kartprojektet,
ändringarna och själva kartan ligger alltid kvar i databasen. När någon öppnar en arkiverad körning hämtas filerna tillbaka
av sig själva (det tar några sekunder till någon minut för en stor körning) och ligger sedan kvar minst ett dygn.

Med förrådet i bruk (`OTID_STORE_MODE=on`, nästa avsnitt) startas arkivet inte: allt innehåll flyttas då till förrådet, också
laserkörningarnas (PLAN.md steg M3). Det som redan ligger i arkivet blir förrådets innehåll utan ny uppladdning.

**Slå på:** skapa en bucket (privat) och S3-nycklar i Hetzner Cloud Console under Object Storage, och sätt i `.env`:

```
OTID_ARCHIVE_ENDPOINT=hel1.your-objectstorage.com    # platsen där bucketen skapades: fsn1, nbg1 eller hel1
OTID_ARCHIVE_BUCKET=<bucketens namn>
OTID_ARCHIVE_ACCESS_KEY=<access key>
OTID_ARCHIVE_SECRET_KEY=<secret key>
OTID_ARCHIVE_MODE=log
```

Vid start provas anslutningen med ett litet provobjekt (`Arkivet: anslutningen till objektlagringen fungerar`, annars
`fungerar INTE` med statuskoden: 403 = fel nycklar, 404 = fel bucket eller plats). Med `log` skriver `logs web` en gång i timmen vad som skulle ha flyttats (`Arkivet (bara logg): …`) utan att röra något.
När siffrorna ser rimliga ut: `OTID_ARCHIVE_MODE=on` och `docker compose -f docker-compose.prod.yml up -d web`. `off` (eller
tomt) stänger av flytten; det som redan ligger i arkivet hämtas ändå tillbaka vid läsning så länge uppgifterna står kvar.

**Reglerna** (alla går att ändra i `.env`; tomt = förvalet):

| Variabel | Förval | Betyder |
|---|---|---|
| `OTID_ARCHIVE_MIN_AGE_HOURS` | 6 | En körning rörs aldrig förrän så länge efter att den blev klar. Pågående och köade aldrig. |
| `OTID_ARCHIVE_SUPERSEDED_HOURS` | 24 | En körning som ersatts av en nyare klar körning (samma projekt och etapp) flyttas så länge efter den nya. |
| `OTID_ARCHIVE_IDLE_DAYS` | 3 | Alla körningar i ett projekt som ingen öppnat på så många dygn flyttas. |
| `OTID_ARCHIVE_ACCOUNT_HOT_MB` | 500 | Så mycket laserfiler får ett konto ha på serverns disk. Över det flyttas de som längst varit oöppnade direkt (0 = ingen gräns). |
| `OTID_ARCHIVE_TOTAL_HOT_MB` | 10240 | Samma för alla konton tillsammans. |
| `OTID_ARCHIVE_PRESSURE_IDLE_HOURS` | 3 | Utrymmesregeln rör inte ett projekt som öppnats de senaste så många timmarna. |
| `OTID_ARCHIVE_GRACE_HOURS` | 24 | Så länge ligger filerna kvar på disken efter uppladdningen (inte under utrymmesregeln). |
| `OTID_ARCHIVE_RESTORED_HOT_HOURS` | 24 | Det som hämtats tillbaka ligger kvar minst så länge. |
| `OTID_ARCHIVE_ORPHAN_DAYS` | 35 | En borttagen körnings filer raderas i arkivet först efter så många dygn (backupens tid). |
| `OTID_ARCHIVE_RUN_MB` | 2048 | Högst så mycket laddas upp per timme. |
| `OTID_ARCHIVE_MIN_MB` | 1 | Mindre filer flyttas inte. |

På en tävlingsdag gäller bara utrymmesregeln. Varje fil laddas upp, hämtas tillbaka och jämförs med sin sha256 innan den
räknas som arkiverad, och storleken i arkivet kontrolleras en gång till innan delarna tas bort här.

**Backupen** sparar inte det som ligger i arkivet (det räknas inte som saknat), och `restore` skriver hur många innehåll
som ligger där. Efter ett haveri måste alltså både databasen (backupen) och bucketen finnas; `OTID_ARCHIVE_*` ska stå i
`.env` innan `web` startas. Laserfilerna går annars att skapa igen genom att köra om laserkörningen. Arkiverat innehåll
räknas tills vidare fullt mot kontots kartkvot. Utrymmet som frigörs i databasen återanvänds av nya filer; diskens siffra
i `df` sjunker först efter `VACUUM (FULL) map_content_part` (låser tabellen en stund, kör en lugn dag).

## Förrådet och mellanlagret (ADR-0229)

Med förrådet påslaget sparas **nytt** kartinnehåll (uppladdningar och laserkörningarnas resultat) i objektlagringen i stället för
i databasen; servern håller bara en kopia av det som används i mellanlagret (`./map-cache`). Allt som redan finns ligger kvar i
databasen tills flytten nedan tagit det. Förrådet använder samma bucket och nycklar som
[arkivet](#arkivet-objektlagring-adr-0224) (`OTID_ARCHIVE_ENDPOINT`, `_BUCKET`, `_ACCESS_KEY`, `_SECRET_KEY`); arkivets läge
behöver inte vara på.

**Slå på** (inte på en tävlingsdag), först när uppdateringen med migration 0133 körts med läget av:

1. Uppdatera som vanligt, med `OTID_STORE_MODE` tomt eller `off`. Allt fungerar som förut.
2. Skapa mellanlagrets katalog, som webbens användare (uid 1000) ska kunna skriva i, och ge utskriftsarbetaren dess nya
   rättigheter om databasrollerna används:

   ```bash
   mkdir -p map-cache && sudo chown 1000:1000 map-cache
   sh deploy/db-roles.sh setup && sh deploy/db-roles.sh check    # bara om OTID_DB_*-rollerna används
   ```

3. Kontrollera att `OTID_ARCHIVE_*` står i `.env` (se Arkivet) och lägg till `OTID_STORE_MODE=on`. Starta om:
   `docker compose -f docker-compose.prod.yml up -d`.
4. Läs loggraden: `docker compose -f docker-compose.prod.yml logs web | grep Förrådet`. Den ska säga
   `Förrådet: på; nytt kartinnehåll laddas upp till objektlagringen …` och sedan `anslutningen till objektlagringen fungerar`.
   Står det `Förrådet: AV trots OTID_STORE_MODE=on` saknas en uppgift eller går `map-cache` inte att skriva i; då sparas allt
   i databasen som förut. Superadminsidan visar läget under Lagring och laserrutor → Installationen.
5. Ladda upp en liten karta och se att `Hämtningar ur förrådet` och mellanlagrets storlek rör sig när den öppnas.

**Tillbaka:** `OTID_STORE_MODE=off` och `up -d`. Det som sparats i förrådet läses ändå därifrån (läsningen avgörs av varje
innehålls rad), så låt `OTID_ARCHIVE_*` stå kvar. En äldre version av O-Tid hämtar det som arkiverat innehåll.

**Mellanlagrets tak** (förval 10 240 MB, eller `OTID_CACHE_MAX_MB`) ändras på superadminsidan. Var 5:e minut, och direkt efter
en hämtning som gör att taket passeras, tas det som använts minst nyligen bort tills mellanlagret är under 90 % av taket; det
finns kvar i förrådet och hämtas igen (och kontrolleras mot sin sha256) nästa gång det läses. En fil som någon läser just då
läses klart (Linux behåller en öppen fil tills den stängs).

**Fastspikning för tävlingar** (PLAN.md steg M2): kartbilder och kartfiler som en tävling eller träning använder spikas fast i
mellanlagret från dagen före till dagen efter tävlingsdagen (i tävlingens tidszon), så att tävlingsdagen aldrig behöver
objektlagringen. Var 5:e minut hämtas det som saknas (och kontrolleras mot sin sha256); en karta som laddas upp eller byts i
fönstret spikas direkt. Städningen tar aldrig det fastspikade, och det räknas utanför taket med en egen gräns (förval 3 072 MB,
ändras bredvid taket). Superadminsidan visar under Installationen hur många innehåll och hur många MB som är spikade, en gul
varning om något av dem saknas i mellanlagret (röd när tävlingen är i dag) och en varning när gränsen passeras (allt spikas ändå).
Loggen: `docker compose -f docker-compose.prod.yml logs web | grep Fastspikningen` (antal och storlek, inga namn). Står en röd
varning kvar: kontrollera anslutningen till objektlagringen (raden `Förrådet: anslutningen …`) och diskens utrymme.

**Backupen** sparar inte innehåll i förrådet och räknar det inte som saknat; efter ett haveri måste både databasen och
bucketen finnas. Skydda bucketen med versionerna och kopian utanför servern ([Skydd för förrådet](#skydd-för-förrådet-versioner-och-kopia-utanför-servern)). Ett innehåll som ingen längre pekar på tas bort ur förrådet efter `OTID_ARCHIVE_ORPHAN_DAYS` (35) dygn.

### Rå laserdata (PLAN.md steg M6)

Lantmäteriets laserfiler (LAZ) sparas aldrig efter en körning: servern strömmar dem bara vidare till geo-servern, och
geo-servern tar bort arbetskatalogen efter varje jobb, och dessutom kvarlämnade jobbkataloger och rutornas förråd när
geo-arbetaren startar (efter en krasch) och när den slutar. Med förrådet i bruk kan användaren kryssa i **Spara även rå
laserdata åt mig** före körningen. Då packar geo-servern laserfilerna (klippta till körningens ruta, annars hela rutor) i en zip
och laddar upp den **direkt** till objektlagringen under prefixet `raw-laser/` med en försignerad länk (zip-filen går aldrig
genom O-Tids disk och räknas inte mot någon kvot). Användaren får en försignerad hämtningslänk som gäller i 7 dygn, i körningen
och i ett mejl (kräver e-post, se ovan). Webben (tävlingsinstansen) tar bort zip-filerna en gång i timmen när de 7 dygnen gått;
loggen: `logs web | grep "Rå laserdata"`. Är förrådet av visas inte rutan.

En livscykelregel i bucketen tar bort det som O-Tids städning missat (t.ex. om webben stått still länge): objekt under
`raw-laser/` raderas efter 8 dygn. `map-store protect` (se [Skydd för förrådet](#skydd-för-förrådet-versioner-och-kopia-utanför-servern))
lägger den regeln (`otid-ra-laserdata`) åt dig; för hand med `aws` (eller `s3cmd`, `mc`) mot Hetzners adress:

```bash
cat > raw-laser-lifecycle.json <<'JSON'
{ "Rules": [ { "ID": "ra-laserdata-8-dygn", "Status": "Enabled", "Filter": { "Prefix": "raw-laser/" }, "Expiration": { "Days": 8 } } ] }
JSON
aws s3api put-bucket-lifecycle-configuration --endpoint-url "https://$OTID_ARCHIVE_ENDPOINT" --bucket "$OTID_ARCHIVE_BUCKET" \
  --lifecycle-configuration file://raw-laser-lifecycle.json
```

Regeln gäller bara `raw-laser/`; kartinnehållet (`map-content/`) får **ingen** regel som tar bort aktuella objekt (bara de borttagna versionerna, nedan). Finns redan regler i bucketen,
lägg till den här i samma lista (kommandot ersätter hela listan).

### Skydd för förrådet (versioner och kopia utanför servern)

ADR-0229 tillägg 2026-12-06. Säkerhetskopian (dumparna och restic-kopian av `./backups`) tar **inte** med förrådet. Två skydd:

1. **Versioner i bucketen** (Hetzner stöder versioning och livscykelregler för gamla versioner). Ett borttaget eller överskrivet
   objekt blir en icke-aktuell version som går att hämta tillbaka i `OTID_STORE_KEEP_DELETED_DAYS` dygn (förval 30). Slå på en
   gång (inte på en tävlingsdag), med `OTID_ARCHIVE_*` i `.env`:

   ```bash
   docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store protect
   docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store status   # efter 15 minuter
   ```

   `protect` slår på versionerna och lägger reglerna `otid-behall-borttaget` (gamla versioner bort efter 30 dygn),
   `otid-raderingsmarkorer` och `otid-ra-laserdata` (`raw-laser/` efter 8 dygn, gamla versioner efter 1 dygn); andra regler i
   bucketen behålls. Det går att köra igen (t.ex. efter att `OTID_STORE_KEEP_DELETED_DAYS` ändrats). Hetzner: en ändring kan gälla
   ojämnt i upp till 15 minuter. `status` skriver `Versioner i bucketen: på; borttaget och överskrivet sparas 30 dygn` och varnar
   om någon annan regel tar bort aktuella objekt utanför `raw-laser/`. Versionerna skyddar mot fel i O-Tid och misstag, inte mot en
   läckt nyckel (den kan ta bort versioner) eller mot att Hetzner-kontot försvinner: därför också kopian.
2. **Kopia utanför servern** (valfri): backuptjänsten kopierar varje natt det som är nytt i bucketen (inte `raw-laser/`) till
   **samma restic-förråd** som säkerhetskopian (`RESTIC_REPOSITORY`, krypterat med `RESTIC_PASSWORD`), ett objekt i taget och
   strömmat (inget på serverns disk). Kräver att [Kopia utanför servern](#kopia-utanför-servern-valfri-krypterad) är inställd.
   Lägg `OTID_STORE_COPY=on` i `.env` och kör `docker compose -f docker-compose.prod.yml up -d backup`. Den startar kl. 01–06,
   börjar inga nya objekt efter kl. 07 (resten nästa natt) och pausar på tävlingsdygnet. Något som tagits bort ur förrådet glöms
   i kopian först `OTID_STORE_KEEP_DELETED_DAYS` dygn senare. Första gången går allt över (8,9 GB i dag); prova direkt med

   ```bash
   docker compose -f docker-compose.prod.yml exec backup sh /store-copy.sh run --now
   docker compose -f docker-compose.prod.yml logs backup | grep Förrådskopian
   docker compose -f docker-compose.prod.yml exec backup sh /store-copy.sh status
   docker compose -f docker-compose.prod.yml run --rm --entrypoint restic backup snapshots --host otid-forrad --compact | tail
   ```

**Bevakningen:** veckorapporten (under Disken) och `map-store status` visar versionerna och senaste lyckade kopian. Larmet
«förrådets skydd» kommer när versionerna är av medan förrådet är i bruk, när kopian inte lyckats på två dygn (inte när den
pausat för ett tävlingsdygn) eller när den aldrig lyckats och tre försök i rad misslyckats.

**Hämta tillbaka ett borttaget eller överskrivet objekt ur versionerna** (inom 30 dygn). Med `aws` (eller `mc`, `s3cmd`) på din
dator eller servern, med samma uppgifter som `OTID_ARCHIVE_*` (`aws configure` med nyckeln och hemligheten, region `hel1` el. likn.):

```bash
B="$OTID_ARCHIVE_BUCKET"; E="https://$OTID_ARCHIVE_ENDPOINT"; K="map-content/<sha256>"   # nyckeln: innehållets sha256
aws s3api list-object-versions --endpoint-url "$E" --bucket "$B" --prefix "$K"
# Borttaget: ta bort raderingsmarkören (DeleteMarkers, IsLatest=true) – då är den senaste versionen aktuell igen:
aws s3api delete-object --endpoint-url "$E" --bucket "$B" --key "$K" --version-id <raderingsmarkörens VersionId>
# Överskrivet (andra nycklar än map-content/, som aldrig skrivs över): kopiera den gamla versionen till aktuell:
aws s3api copy-object --endpoint-url "$E" --bucket "$B" --key "$K" --copy-source "$B/$K?versionId=<VersionId>"
```

Står innehållets rad i databasen som `GONE` (återskapbart, M4) eller saknas den, återskapas den inte av detta; ett innehåll som
fortfarande har sin rad (`STORE`) läses som vanligt när objektet är tillbaka (mellanlagret kontrollerar sha256). Hittar du inte
nyckeln: `select sha256, stored_in from map_content where content_id = '<id>'` i databasen.

**Återställ hela förrådet ur kopian efter ett haveri** (bucketen borta eller tömd), tillsammans med databasen:

1. Skaffa en bucket (samma eller en ny, gärna med versionerna på) och sätt `OTID_ARCHIVE_*` i `.env` till den. Starta med
   `OTID_STORE_MODE=off` tills förrådet är tillbaka, så att inget nytt laddas upp under tiden.
2. Återställ databasen och kartinnehållet i dumparna enligt [Återställa](#återställa) (på en ny server [Till en ny
   server](#till-en-ny-server); `restic restore` hämtar dumparna och `map-content/`).
3. Lägg tillbaka objekten ur kopian (ett i taget via `./backups/.store-restore`, kontrollerat mot sha256; kan köras igen och tar
   bara det som saknas):

   ```bash
   docker compose -f docker-compose.prod.yml run --rm --entrypoint sh backup /store-copy.sh restore --dry-run
   docker compose -f docker-compose.prod.yml run --rm --entrypoint sh backup /store-copy.sh restore
   ```

   Den lägger tillbaka den senaste kopian av varje objekt, också sådant som tagits bort men ännu väntar på sina dygn (en äldre
   dump kan peka på det; det som ingen pekar på blir kvar som skräp i bucketen).
4. Sätt `OTID_STORE_MODE=on` och `docker compose -f docker-compose.prod.yml up -d`. Webben återkopplar det som flyttats efter
   dumpen inom tio minuter (`logs web | grep Återkopplat`), och `map-store status` ska visa allt i förrådet. Det som laddats upp
   efter nattens kopia men före haveriet finns inte i kopian: `Kartinnehåll saknas` vid läsningen gäller bara det.
5. Kör `map-store protect` mot den nya bucketen och låt `OTID_STORE_COPY=on` stå kvar.

### Flytten till förrådet (PLAN.md steg M3)

Med förrådet i bruk flyttar webben (bara tävlingsinstansen) befintligt kartinnehåll ur databasen till förrådet: laserkörningars
resultat först, sedan underlag, grundfiler och övrigt, sist tävlingars och träningars kartor, störst först. Varje innehåll laddas
upp, läses tillbaka och jämförs (längd och sha256) innan det byter till förrådet; det som arkivet redan laddat upp kontrolleras i
förrådet i stället för att laddas upp igen. Delarna i databasen ligger kvar en frist (24 h) och tas bort först när objektet i
förrådet kontrollerats igen. En karta till en tävling eller träning från dagen före till dagen efter läggs direkt i mellanlagret
och spikas. Arkivet (ovan) är avstängt så länge förrådet är i bruk: allt innehåll hamnar i förrådet, och förrådets löpare tar bort
släppta objekt.

- **När:** var 10:e minut kl. 01–06 svensk tid, högst 2 048 MB uppladdat per varv (ett större innehåll flyttas ensamt), **aldrig
  på tävlingsdygnet** (ADR-0178; en träning räknas). 5 GB tar alltså två–tre nätter.
- **Inställningar** i `.env` (tomt = förvalet, `up -d web` efter ändring): `OTID_STORE_MIGRATE=off` stänger av flytten,
  `OTID_STORE_MIGRATE_HOURS=1-6` (fönstret; `0-24` = hela dygnet), `OTID_STORE_MIGRATE_RUN_MB=2048`,
  `OTID_STORE_MIGRATE_GRACE_HOURS=24`.
- **Starta direkt** (inte på tävlingsdygnet, men utan att vänta på natten), med förloppet rad för rad:

  ```bash
  docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store migrate-now            # högst 2 048 MB
  docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store migrate-now --mb 6000  # högst 6 000 MB
  ```

  Samma som knappen **Flytta nu** på superadminsidan (Lagring och laserrutor → Installationen; varvet startar inom en minut).
  Ett varv i taget: kör webben redan ett säger kommandot det. Kommandot kan avbrytas (Ctrl-C) och köras om.
- **Läget:** `docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store status` och superadminsidan visar
  kvar i databasen (antal, MB), i förrådet, väntar på frist, senaste varvet med fel. Loggen: `logs web | grep "Flytten till förrådet"`.
- **Backupen:** när ett innehåll flyttats tar nästa backupkörning bort dess fil i `backups/map-content`, så katalogen krymper i
  takt med flytten.

### Återskapbart underlag (PLAN.md steg M4)

Laserkörningarnas resultat och hämtade bilder (ortofoton, markfuktighet, Skogsstyrelsen, WMS) har ett recept och räknas mot kontots
gräns för återskapbart (förval 10 240 MB, ändras per konto på superadminsidan), inte mot kartlagringens. När gränsen passeras tas
det som använts minst nyligen bort ur förrådet direkt; underlag i projekt öppnade de senaste 3 dygnen och projektets senaste klara
laserkörning tas aldrig bort för gränsen. Det som är orört i 90 dagar (superadminsidan → Installationen, «Återskapbart orört»; 0 = av)
tas också bort. Ingenting tas bort automatiskt på tävlingsdygnet. Användaren ser i projektet vad som saknas och trycker «Återskapa»
(laserkörningen körs om utan att räknas mot laserkvoten, bilderna hämtas igen); kontosidan visar gränsen och vad som tas bort härnäst.
Bara innehåll i förrådet tas bort, så inget av detta händer med `OTID_STORE_MODE=off`. Loggen: `logs web | grep "återskapbar"`
(antal och MB, inga namn). Äldre laserresultat får sitt recept av löparen de första varven efter uppdateringen.

### Efter flytten: frigör databasens utrymme

Borttagna delar frigör inte disken: PostgreSQL återanvänder utrymmet men lämnar det inte tillbaka. När allt är flyttat:

1. Kontrollera att inget är kvar och att fristen gått ut, och se tabellens storlek:

   ```bash
   docker compose -f docker-compose.prod.yml exec web node superadmin.mjs map-store status
   # ska säga "Kvar i databasen: 0 …", "Väntar på frist: 0 …" och "VACUUM FULL rekommenderas"
   docker compose -f docker-compose.prod.yml exec postgres psql -U otid -d otid -c \
     "select pg_size_pretty(pg_total_relation_size('map_content_part')) as tabellen, pg_size_pretty(pg_database_size('otid')) as databasen"
   df -h /
   ```

2. En dag utan tävling (VACUUM FULL låser tabellen, så kartor som ännu inte flyttats går inte att läsa under tiden; efter flytten
   läses inget därifrån). Den skriver en ny kopia av tabellen och behöver ledigt utrymme ungefär lika med det som fortfarande
   används, vilket då är nästan 0:

   ```bash
   docker compose -f docker-compose.prod.yml exec postgres psql -U otid -d otid -c "VACUUM FULL map_content_part;"
   docker compose -f docker-compose.prod.yml exec postgres psql -U otid -d otid -c "VACUUM (ANALYZE);"
   ```

3. Kör frågan i steg 1 och `df -h /` igen: tabellen ska vara nära 0 och databasen och disken några GB mindre. Med databasroller
   (`OTID_DB_*`) körs kommandona som `otid` (ägaren) som ovan.

### Kartprojektens historik och vilande projekt (ADR-0233)

Ändringsloggen och förslagen i kartprojekten (`map_project_edit`, `map_project_proposal_edit`) och projektens objekt
(`map_project_object`) var de största tabellerna i databasen. Med förrådet i bruk flyttar förrådets löpare (tävlingsinstansen) en
gång i timmen, aldrig på tävlingsdygnet och i små omgångar (högst 50 000 rader historik och fem projekt per varv):

- **Historiken:** `state` i ändringsloggen för rader äldre än `OTID_MAP_PROJECT_HISTORY_HOURS` (förval 1) och i förslagens ändringar
  när förslaget är avgjort (godkänt, avvisat, återkallat) packas per projekt i komprimerade bitar i förrådet. Den smala raden står
  kvar (vem, när, vad, seq), så synken, statistiken och topplistan fungerar som förut; ett avgjort förslags ändringar hämtas ur
  förrådet när förslagslistan visas. Öppna förslag rörs inte.
- **Vilande projekt:** ett projekt som ingen använt på `OTID_MAP_PROJECT_SLEEP_DAYS` (förval 14) dygn, utan pågående laserkörning,
  kartjobb eller synk, söver: alla objekt packas i en fil i förrådet och raderna tas bort. När någon öppnar kartan (synken, export,
  banläggningens ögonblicksbild, AI-kopplingen) läggs raderna tillbaka exakt, med samma seq; arbetsytan visar «Kartan hämtas ur
  arkivet …» så länge. Listorna och den automatiska bilden väcker inte sovande projekt.
- **Säkerheten:** varje bit och fil laddas upp, läses tillbaka och jämförs (längd och sha256) innan något nollas eller tas bort i
  databasen. Svarar inte förrådet ändras ingenting och varvet prövas nästa timme; loggen säger antal och MB, aldrig namn.
  Bitarna är kartinnehåll i förrådet (`map_content`, `stored_in = 'STORE'`, utan konto) och tas bort `OTID_ARCHIVE_ORPHAN_DAYS`
  efter att projektet raderats eller väckts.
- **Förutsätter skyddet av förrådet:** säkerhetskopian (`deploy/backup.sh`) tar inte med förrådet, så efter flytten finns historiken
  och vilande projekts kartor bara i objektlagringen. Slå på arkivet först när förrådet har versioner och en kopia utanför servern
  (ADR-0229 tillägg om förrådets skydd); annars `OTID_MAP_PROJECT_ARCHIVE=off` (eller `log`, som bara skriver vad som skulle ha
  flyttats).
- **Läget:** `node superadmin.mjs map-store status` visar historiken i förrådet, rader med `state` kvar, sovande projekt och senaste
  varvet; `node superadmin.mjs map-store archive-now` kör ett varv direkt (inte på tävlingsdygnet), t.ex. för den första stora flytten.

**Efter den första stora flytten** (när `map-store status` säger få rader med `state` kvar): en dag utan tävling lämnar
engångskommandot tillbaka utrymmet (tabellerna låses medan det pågår, några minuter):

```bash
docker compose -f docker-compose.prod.yml exec postgres psql -U otid -d otid -c "VACUUM FULL map_project_edit; VACUUM FULL map_project_object; VACUUM FULL map_project_proposal_edit;"
```

## Gallring

ADR-0189 beslut 6: av som förval. Sätt i `.env` och kör `docker compose -f docker-compose.prod.yml up -d`:

- `OTID_RETENTION=anonymize`: tävlingar vars datum är äldre än `OTID_RETENTION_MONTHS` månader (tom = 24) anonymiseras; alla
  deltagare blir "Anonym deltagare", resultaten och sträcktiderna står kvar.
- `OTID_RETENTION=delete`: evenemang där alla lopp är så gamla tas bort med allt som hör till; det syns i superadmins logg som
  "Automatisk gallring".

Underhållet i `web` kör gallringen fem minuter efter start och sedan en gång i timmen, högst fem tävlingar per varv. Loggen
(`logs web`) säger vid start vad som gäller och efter varje varv hur många tävlingar som gallrats (bara antal). Integritetssidan
visar inställningen; `web-public` får samma värden i `docker-compose.prod.yml`. Tänk på att det som gallrats finns kvar i
backuperna tills de skrivs över (14 dagar på servern, upp till 12 månader i kopian utanför servern).

## Om en migrering misslyckas

Tjänsten `migrate` migrerar databasen innan webben startar (`node migrate.mjs`, ADR-0186; före det gjorde webben det själv).
Varje migrering körs i en egen transaktion, så en som misslyckas lämnar inga halva ändringar; den nya webben startar inte,
och den gamla kör vidare om den var igång (annars svarar sidan 502). En dump togs strax före (`./backups/fore-migrering/`).

1. Läs felet: `docker compose -f docker-compose.prod.yml logs --tail=100 migrate`.
2. Gå tillbaka till förra versionen, som fungerade med databasen:

   ```bash
   git log --oneline -5                  # hitta förra versionen
   echo "OTID_TAG=<förra-commit>" >> .env  # ADR-0195: förra versionens avbildning (kort sha)
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```

   (Se [Tillbaka till förra versionen](#uppdatera) om compose-filen också ändrats. Bygger servern själv,
   [reserv](#bygga-på-servern-reserv): `git checkout <förra-commit>` och `build` i stället för `pull`.)

3. Startar den inte heller (en tidigare migrering i samma uppdatering hann köras): återställ dumpen i
   `./backups/fore-migrering/` enligt [Återställa](#återställa), med förra versionen igång.
4. Skicka felet till den som driver O-Tid. När det är rättat: `git checkout main`, ta bort raden `OTID_TAG`, och
   [uppdatera](#uppdatera) när rättelsens avbildning finns.

## Miljövariabler

`deploy/prod.env.example` har de vanliga. Övriga, med förval när de saknas eller är tomma. Variabler som `docker-compose.prod.yml`
inte skickar vidare (markerade "ej i compose") gäller i drift först när de läggs under tjänstens `environment` där.

| Namn | Förval | Vad den gör |
| --- | --- | --- |
| `OTID_IMAGE`, `OTID_BACKUP_IMAGE` | `ghcr.io/joelberring/otid-web`, `…/otid-backup` | Avbildningarnas namn; lokala namn när servern bygger själv ([reserv](#bygga-på-servern-reserv)). |
| `OTID_DB_OWNER_USER`/`_PASSWORD`, `OTID_DB_APP_*`, `OTID_DB_PRINT_*` | `otid` och `POSTGRES_PASSWORD` | Databasrollerna; skrivs av `deploy/db-roles.sh setup` ([Databasroller](#databasroller)). |
| `BACKUP_INTERVAL_MINUTES`, `BACKUP_KEEP_HOURLY`, `BACKUP_KEEP_DAYS` | 60, 12, 14 | Dumpens intervall och hur många tim- och dagsdumpar som sparas ([Backup](#backup)). |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | tomma | restic-kopian till S3 ([Kopia utanför servern](#kopia-utanför-servern-valfri-krypterad)). |
| `OTID_HEALTH_INTERVAL_MINUTES`, `OTID_DISK_ALERT_PERCENT` | 15, 80 | Serverns bevakning i `web` (mätningen) och diskens larmgräns i procent ([Bevakning](#bevakning-valfri)). |
| `OTID_DISK_BRAKE_PERCENT` | 85 | Nödbromsen: från den fyllnadsgraden nekas tunga tillägg (nya kartor, grundkarta, import, kartuppladdningar, stora förslag); släpper 2 procentenheter under; `0` eller `off` = av ([Nödbromsen](#nödbromsen-på-disken)). |
| `OTID_MONITOR_INTERVAL_MINUTES` | 1 | Hälsokontrollens (`monitor`) intervall i minuter ([Tävlingskväll](#tävlingskväll)). |
| `OTID_DB_CONNECTION_TIMEOUT_MS` | 5000 | Hur länge tävlingens pool i `web` väntar på en ledig databasanslutning innan anropet ger fel (avläsningen svarar då 503 och skickar om). Ej i compose. |
| `OTID_PUBLIC_MEM_LIMIT`, `OTID_PUBLIC_NODE_HEAP_MB`, `OTID_PRINT_WORKER_MEM_LIMIT` | 384m, 256, 640m | Minnestaken för publikens instanser och utskriftsarbetaren ([Tävlingen först](#tävlingen-först), Minne). |
| `OTID_EVENTOR_API_KEY` | tom (en nyckel som ett klubbarkiv sparat) | Klubbens Eventor-nyckel för klubblistan, bara i `web` ([Eventor](#eventor)). |
| `OTID_REGISTRATION_LIMIT_PER_HOUR` | 10 | Nya konton per IP-adress och timme. |
| `OTID_RADIO_POLLER` | på (`off` i publikens instanser) | `off` = instansen hämtar inga radiostämplingar. |
| `OTID_GEO_SPLIT_KM2` | 16 | Största yta (km²) för en laserkörning; ett större område delas i etapper som körs efter varandra. 0 = dela aldrig. |
| `OTID_GEO_OTIDGEO` | `on` i `docker-compose.prod.yml` (öppen utan värde) | `off` spärrar O-Tids egen lasermotor (otidgeo): alla nya laserkörningar går med Karttapullautin och valet döljs i panelen och guiden. Öppen igen sedan 2026-12-01 som «experimentell» med Karttapullautin som förval; sätt `off` i `.env` och starta om web för att spärra den. |
| `OTID_MAP_QUOTA_ACCOUNT_MB`, `OTID_MAP_QUOTA_TOTAL_MB` | 5120, 20480 (med förrådet 1 048 576) | Kartornas kvot per konto (kartfiler och, sedan ADR-0232, kartprojektens ritade objekt) och för installationen; 0 = ingen gräns. Enskilda konton och totalgränsen ändras på superadminsidan under "Lagring och laserrutor" ([Kartornas lagring](#kartornas-lagring)). |
| `OTID_STORE_MODE` | off | `on` = nytt kartinnehåll sparas i förrådet (objektlagringen, `OTID_ARCHIVE_*`) i stället för i databasen ([Förrådet](#förrådet-och-mellanlagret-adr-0229)). |
| `OTID_STORE_KEEP_DELETED_DAYS` | 30 | Dygn som borttagna och överskrivna versioner sparas i bucketen (`map-store protect`) och borttaget i förrådets kopia ([Skydd för förrådet](#skydd-för-förrådet-versioner-och-kopia-utanför-servern)). Bara web och backup. |
| `OTID_STORE_COPY` | off | `on` = backuptjänsten kopierar förrådet varje natt till `RESTIC_REPOSITORY` (kräver `RESTIC_*` och `OTID_ARCHIVE_*`) ([Skydd för förrådet](#skydd-för-förrådet-versioner-och-kopia-utanför-servern)). |
| `OTID_STORE_MIGRATE`, `_HOURS`, `_RUN_MB`, `_GRACE_HOURS` | on, 1-6, 2048, 24 | Flytten av befintligt kartinnehåll till förrådet ([Flytten](#flytten-till-förrådet-plan-md-steg-m3)). |
| `OTID_MAP_PROJECT_ARCHIVE` | on med förrådet (`OTID_STORE_MODE=on`), annars off | Kartprojektens historik och vilande projekt till förrådet varje timme: `on`, `log` (skriver bara vad som skulle ha flyttats) eller `off` ([Kartprojektens historik](#kartprojektens-historik-och-vilande-projekt-adr-0233)). |
| `OTID_MAP_PROJECT_HISTORY_HOURS`, `OTID_MAP_PROJECT_SLEEP_DAYS` | 1, 14 | Historik äldre än så många timmar flyttas; projekt orörda så många dygn söver. |
| `OTID_CACHE_DIR` | `/cache` i compose (annars en katalog under tmp) | Mellanlagret för innehåll i förrådet; volymen `./map-cache` i web, web-public, web-public2 och print-worker. |
| `OTID_CACHE_MAX_MB` | 10240 | Förvalet för mellanlagrets tak; superadminsidans inställning går före. |
| `OTID_RETENTION`, `OTID_RETENTION_MONTHS` | av, 24 | Gallring av gamla tävlingar (`anonymize` eller `delete`) ([Gallring](#gallring)). |
| `OTID_PRINT_JOB_TIMEOUT_MS` | 600000 | Tidsgräns för ett utskriftsjobb. |
| `OTID_PRINT_JOB_MEMORY_MB` | 256 (minst 64) | Minnestak för ett utskriftsjobbs barnprocess. Ej i compose. |
| `OTID_PRINT_POLL_MS` | 2000 (minst 200) | Hur ofta utskriftsarbetaren tittar efter nya jobb. Ej i compose. |
| `OTID_PRINT_FONT_DIR` | `fonts` bredvid `print-worker.mjs`, annars `packages/print-pdf/fonts` | Mappen med PDF:ens typsnitt. Ej i compose. |
| `OTID_PRINT_WORKER` | på | Bara lokalt: `off` = `pnpm dev` startar ingen utskriftsarbetare. |
| `OTID_MAINTENANCE` | på i `web` (aldrig i publikens instanser) | `off` = instansen kör inget underhåll (kartinnehåll utan tävling, gallringen, klubbarnas medlemslistor). Ej i compose. |
| `OTID_IMPORT_TOKEN` | tom (fråga) | Bara på datorn som kör `pnpm archive-import`: klubbarkivets importnyckel (annars `--nyckel-fil` eller en fråga). |
| `OTID_EVENTOR_BASE_URL`, `OTID_ROC_BASE_URL`, `OTID_GOOGLE_BASE_URL`, `OTID_GOOGLE_AUTHORIZE_URL` | tomma = de riktiga tjänsterna | Endast test: CI pekar på falska tjänster. Lämna tomma i drift. |
| `OTID_OVERPASS_URL` | tom = `https://overpass-api.de/api/interpreter` | Kartprojektets hämtning från OpenStreetMap (K4c). En egen Overpass går att ange; CI pekar på en falsk. |
| `OTID_OVERPASS_FALLBACK_URLS` | tom = `overpass.private.coffee` och `overpass.kumi.systems` (ingen reserv när `OTID_OVERPASS_URL` är satt) | Reserver, kommaseparerade, som prövas i tur och ordning när den första svarar 429, 5xx, avbryter frågan eller inte svarar. |
| `OTID_LM_STAC_HOJD_URL`, `OTID_LM_LASER_COLLECTION` | tomma = `https://api.lantmateriet.se/stac-hojd/v1` och samlingen vars namn nämner laser och skog | Laserdata från Lantmäteriet (K5, provas). |
| `OTID_GEO_WORKER_TOKEN`, `OTID_GEO_TILES_PER_MONTH` | tom, 200 | Geo-arbetarens nyckel och laserrutor per konto och månad ([Geo-arbetaren](#geo-arbetaren-adr-0219-k5)). |
| `OTID_SLU_MOISTURE_WMS_URL`, `OTID_SLU_MOISTURE_LAYER` | tomma = Skogsstyrelsens öppna WMS för SLU:s markfuktighetskarta, första lagret | Markfuktigheten som underlag (K5c, provas). |
| `OTID_SKS_AVVERKNING_URL`, `OTID_SKS_REST_URL` | tomma = Skogsstyrelsens öppna ArcGIS-tjänster | Hyggen efter ålder och Skogsstyrelsens kartbilder som underlag (provas). |
| `OTID_SGU_JORDARTER_URL` | tom = SGU:s öppna OGC API Features, grundlagret i jordarter 1:25 000–1:100 000 | Jordartskartan som tar bort sankmark på sand och grus (ägaren 2026-11-13). |
| `OTID_HETZNER_TOKEN`, `OTID_GEO_SERVER_TYPES`, `OTID_GEO_SERVER_LOCATIONS` | tom, `cx33,cx23,cax11,cpx32,cpx22`, `fsn1,nbg1,hel1` | Geo-servern hos Hetzner: nyckeln och typerna och platserna som provas i tur och ordning ([Geo-arbetaren](#geo-arbetaren-adr-0219-k5)). |
| `OTID_GEO_IDLE_MINUTES`, `OTID_GEO_BUDGET_EUR_PER_MONTH`, `OTID_GEO_MAX_HOURS`, `OTID_GEO_IMAGE` | 60, 10, 8, `ghcr.io/joelberring/otid-geo:<OTID_TAG>` | Tomgång innan geo-servern raderas, månadens budget, längsta tid per server och avbildningen. |
| `OTID_GEO_MAX_SERVERS`, `OTID_GEO_EXTRA_IDLE_MINUTES` | 10, 10 | Ägaren 2026-11-22: geo-servrar samtidigt. En ny startas för varje jobb som väntar utöver de lediga (etapperna i en körning går samtidigt). Medan någon server arbetar raderas de lediga efter den korta tomgången; när alla är lediga behåller den som arbetade senast `OTID_GEO_IDLE_MINUTES`. Budgeten gäller alla tillsammans. Hetzner-projektets gräns för antal servrar kan behöva höjas hos Hetzner. |
| `OTID_GEO_RACE_BLOCK`, `_BEFORE_MIN`, `_AFTER_MIN`, `_MIN_ENTRIES` | på, 60, 150, 20 | Tävlingsspärren för laserkörningarna: inga geo-jobb lämnas ut och ingen geo-server startas från 60 min före första start till 150 min efter sista start, för tävlingar med minst 20 deltagare. `off` = av ([Geo-arbetaren](#geo-arbetaren-adr-0219-k5)). |
| `OTID_LM_STAC_BILD_URL`, `OTID_LM_TOKEN_URL` | tomma = `https://api.lantmateriet.se/stac-bild/v1` och `https://apimanager.lantmateriet.se/oauth2/token` | Ortofoton från Lantmäteriet med användarens egna uppgifter (K4c, provas). Uppgifterna krypteras med `OTID_EVENTOR_MASTER_KEY`; utan den kan de inte sparas. CI pekar på en falsk STAC. |

## Prova driftuppsättningen lokalt

Sätt `OTID_DOMAIN=localhost` i `.env`. Caddy ger då ett lokalt certifikat.
Kör sedan webbläsartesterna mot den körande miljön:

```bash
E2E_BASE_URL=https://localhost pnpm test:e2e
```

CI-jobbet `production` gör samma sak vid varje push.

## Export av en tävling

Inställningar → "Exportera tävlingen" ger en JSON-fil med allt om loppet, för att spara efter tävlingen
(format i `docs/export.md`). Databasens backup är fortfarande den som gäller för hela servern.

## AI-koppling (ADR-0219, steg K2)

O-Tid är inloggningsserver (OAuth 2.1) och MCP-server för Claude med personens eget konto. Ingen AI-nyckel finns på servern.

- **Koppla:** i Claude, lägg till en anslutning (custom connector) med adressen `https://<O_TID_PUBLIC_ORIGIN>/api/mcp`.
  Claude registrerar sig själv, personen loggar in i O-Tid och godkänner på `/oauth/authorize`. Kopplingen syns under Mitt
  konto → AI-kopplingar och kan tas bort där.
- **Verktyg:** `list_map_projects`, `map_overview`, `render_view`, `render_compare`, `list_objects`, `norm_check`, `training_labels` och `training_raster` (träningsdata: kartan som klassraster och laserkörningens raster) och
  `propose_changes` (bara förslag som en ägare godkänner). Laserkörningar: `list_laser_jobs` (jobben med status, förlopp,
  geo-arbetarens version, etapp och filer), `start_laser_job` (köar en körning för kartan eller en etapp på samma väg som
  laserpanelen: kontots uppgifter till Lantmäteriet, samma klippruta, förval, strypning och kvot; ändrar inte kartan och
  tillåts i AI-lägena PROPOSE och AUTONOMOUS men inte READ, för rollen Föreslå eller högre) och `read_laser_output` (en
  vektorfil ur en klar körning i kartans mm, med lager, egenskaper, utsnitt och sidindelning; filer över 24 MB läses inte).
  `apply_base_map` lägger in hela grundkartan ur en klar körning (samma sammansättning och förval som «Hämta grundkartan»
  i webben, med OpenStreetMap och hyggen): AI-förslag i omgångar om 200 i läget PROPOSE, direkt i AUTONOMOUS, inte i READ.
  Sammansättningen är kartjobbet `BASE_MAP` (minst 5 minuter och 512 MB, som nivåmätningen); filerna får vara högst 32 MB
  tillsammans, annars en etapp i taget. Med `symbols` läggs bara de symbolnumren in och med `replace` tas kartans objekt med
  samma symbolnummer bort i samma steg (t.ex. vatten och strandlinje när kartans område vuxit). `clear_built` städar det som
  redan ligger i kartan ur tomtmark, hårdgjord yta, hus och skärmtak (regeln som gäller när grundkartan läses in).
  `propose_changes` får i läget AUTONOMOUS täcka 3 × 3 km (annars 500 × 500 m), tar ytor med hål (`rings`) och kan klippa en
  yta mot andra (`subtract`); `list_objects` ger hela geometrin först med `max_points`. Svaren skrivs med koordinater på en rad.
- **Var det körs:** webben (`web`) tar emot anropen och använder publikens databaspool; bilder, objektlistor, kontroller
  och laserverktygens omräkning till kartans mm (kartjobben `LASER_AREA` och `LASER_OUTPUT`; webben skickar med etappens
  polygon och filens innehållsnyckel, så `otid_print` behöver inga nya rättigheter) görs som kartjobb av `print-worker` (lägsta prioritet, barnprocess per jobb, `OTID_MAP_JOB_TIMEOUT_MS` förval 60000,
  `OTID_MAP_JOB_MEMORY_MB` förval 256). Resultaten rensas efter en timme.
- **Gränser:** 30 kartjobb per minut och konto (två samtidigt), 20 registreringar och 300 token-anrop per IP och timme.
- **Rollerna:** kör `sh deploy/db-roles.sh setup` efter migrering 0093 så att `otid_print` får kartjobben (migreringen ger
  samma rättigheter när rollerna redan finns).

## Geo-arbetaren (ADR-0219, K5)

Karttapullautin på laserdata körs av geo-arbetaren på en egen geo-server, aldrig på tävlingsservern. Avbildningen
`ghcr.io/joelberring/otid-geo` (amd64 och arm64) innehåller Karttapullautin (GPL-3, byggt oförändrat ur källkoden) och
`scripts/geo-worker.ts`. Geo-servern talar bara HTTPS med O-Tid; inga portar öppnas på den.

- **DWG (K6b):** avbildningen har också LibreDWG:s `dwgread` (GPL-3, byggt oförändrat ur källkoden). En DWG-ritning som läses
  in i kartprojektet blir ett geo-jobb; geo-servern läser den (JSON, så att skraffyrerna kommer med) och resultatet läses in som
  kandidater. DWG-filen tolkas aldrig på tävlingsservern. Kräver migration 0106.
- **Laserdata:** användaren lägger in sina egna uppgifter till Lantmäteriet (Mitt konto) och beställer Laserdata Nedladdning,
  skog på Geotorget. Servern hämtar rutorna åt geo-arbetaren med de uppgifterna; de lämnar aldrig tävlingsservern. Laserdata
  gäller under CC BY 4.0 (© Lantmäteriet) och kan innehålla personuppgifter enligt Lantmäteriets villkor.
- **Automatiskt (K5b):** lägg Hetzners nyckel (projektet → Säkerhet → API-tokens, Läs och skriv) som `OTID_HETZNER_TOKEN` i
  `.env` och starta om `web`. Varje minut tittar `web` efter väntande geo-jobb: finns inget och ingen server startas en, med
  typerna i `OTID_GEO_SERVER_TYPES` och platserna i `OTID_GEO_SERVER_LOCATIONS` i tur och ordning (den första som går att
  skapa). Servern får en egen nyckel i sin uppstart (cloud-init: Docker och `otid-geo`), hörs av inom några minuter och
  raderas när den stått utan jobb `OTID_GEO_IDLE_MINUTES` minuter, när den inte hört av sig inom 15 minuter eller när den gått
  `OTID_GEO_MAX_HOURS` timmar. Högst tre starter i timmen. Servrar med O-Tids etikett (`otid-geo=<domänen>`) som O-Tid inte
  känner till raderas.
- **Kostnaden:** varje påbörjad timme räknas mot `OTID_GEO_BUDGET_EUR_PER_MONTH`; när budgeten inte räcker startas ingen
  server och jobben väntar.
- **Larm till superadmin** (larmet "geo-servern", högst ett per 6 timmar och med "löst", se Serverrapport och larm): när ingen typ
  går att skapa (med andra typer med minst 4 GB som förslag), när budgeten är slut och när en server inte startade. Ett eget
  mejl (högst ett per dygn) kommer när en reservtyp användes. Lägg till en typ i `OTID_GEO_SERVER_TYPES` och starta om `web`.
- **Avbildningen** `otid-geo` måste vara publik på ghcr.io (se Uppdatera); annars kan geo-servern inte hämta den.
- **Med en egen fast server i stället:** sätt `OTID_GEO_WORKER_TOKEN` (`openssl rand -hex 32`) i `.env`, starta om `web` och
  kör på servern (Docker installerat)

  ```bash
  docker run -d --restart unless-stopped --name otid-geo -e OTID_GEO_ORIGIN=https://<OTID_DOMAIN> \
    -e OTID_GEO_WORKER_TOKEN=<samma nyckel> -e OTID_GEO_EXIT_IDLE_MIN=0 ghcr.io/joelberring/otid-geo:main
  docker logs -f otid-geo
  ```

  En sådan server raderar du själv; den kostar per timme.
- **Belagd yta för sprintkartor:** med inställningen `paved` (1 som förval när kartans norm är en sprintnorm, annars 0) skriver
  geo-arbetaren `belagt.dxf` (lagret `belagd_yta_laser`, kandidater för 501): öppna 2 m-celler där markträffarnas intensitet
  är mörk (asfalt), med en gräns som anpassas till skanningen (`scripts/geo-paved.ts`). Kanten jämnas ut och dras mellan
  cellerna (`scripts/geo-paved-contour.ts`), och ytor som är sådana får räta vinklar eller blir rektanglar
  (`scripts/geo-paved-generalize.ts`); ringarnas sammanlagda yta hålls inom 10 % från cellernas. Jobbets sammanfattning har `pavedHa`
  och `pavedLimit`. I grundkartan ersätter den OpenStreetMaps gator och gångvägar med antagen bredd.
- **Minne:** Karttapullautin tar en ruta i taget (`processes=1`), så 4 GB räcker. Fler än fyra rutor slås ihop i halv
  upplösning, och bilden krymps tills den ryms som underlag (högst 40 MB och 30000 px).
- **Gränser:** två jobb per konto åt gången, högst 16 rutor per jobb och `OTID_GEO_TILES_PER_MONTH` rutor per konto och
  månad. Resultaten räknas mot kontots kartkvot.
- **Tävlingsspärren (ADR-0219 tillägg 2026-12-01):** all geo-trafik (laserfiler, resultat) går genom `web`, så under en
  tävling lämnas inga geo-jobb ut och ingen ny geo-server startas. Fönstret är från `OTID_GEO_RACE_BLOCK_BEFORE_MIN` (60)
  minuter före tävlingens första start till `OTID_GEO_RACE_BLOCK_AFTER_MIN` (150) minuter efter den sista planerade starten
  (fasta starttider, stafettens masstarter och omstarter, och "Första start" i inställningarna; vid masstart alltså första
  start + 2,5 h). Bara tävlingar med minst `OTID_GEO_RACE_BLOCK_MIN_ENTRIES` (20) deltagare som inte är strukna räknas, och
  inte gästdemons övningstävlingar, så att en liten träning inte stoppar allas kartjobb. En tävling utan några starttider
  spärrar inte. Nya jobb tas emot och läggs i kön; laserpanelen, guiden, AI-kopplingen (`start_laser_job`, `list_laser_jobs`) och
  superadmins "Laserkörningar" säger "En tävling pågår i O-Tid. Laserkörningen startar automatiskt ca HH:MM." Jobb som redan
  körs får köra klart; en geo-server utan jobb raderas efter tomgången som vanligt. När fönstret är slut tas kön av den
  vanliga pollningen. Stäng av spärren med `OTID_GEO_RACE_BLOCK=off` i `.env` och starta om `web` och publikens instanser
  (`docker compose -f docker-compose.prod.yml up -d`).
