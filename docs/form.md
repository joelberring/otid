# O-Tids form: «Kartbladet»

Gällande riktlinjer för hur O-Tid ser ut. Överenskomna med ägaren 2026-11-28 (ADR-0170 beslut 2, tillägget samma dag;
`PLAN.md` steg F). Skisserna finns på designduken «O-Tid – form och layout, skisser 2026-11-28» (sidorna Riktlinjer,
Inloggat, Arrangemang och tävlingsdag, Publikt). Det som inte står här byggs inte för en enskild sida: lägg till det
här och i `apps/web/src/components/ui/` först.

Bärande idé: sidan är kartbladet. Vitt papper, bläck för text och linjer, banan i lila. Varje färg har en uppgift.

## Färg

| Namn | Värde | Variabel | Uppgift |
|---|---|---|---|
| Papper | `#ffffff` | `--surface` | Allt innehåll står på vitt. |
| Ram | `#f3f4f2` | `--subtle` | Menyn, stegen och fästa rutor. Aldrig bakom listor. |
| Bläck | `#1a1d1b` | `--ink` | Text, linjer, definitionsrutans ram. |
| Banlila | `#8e2a80` | `--accent` | Hit ska du: huvudknappen, var du är, nästa steg, bästa sträcktid. |
| Öppen gul | `#ffd966` | `--now` | Nu: i dag och pågår. Alltid en fylld rad eller ett märke med ordet. |
| Vatten | `#d6f0f9`, text `#0b5068` | `--live`, `--live-ink` | Live och klockor som går. |
| Godkänd / Fel / Åtgärd | `#1e7a44`, `#b4261b`, `#a84608` | `--ok`, `--mp`, `--attention` | Alltid med tecken och ord: ✓, ✕, ▲. |
| Dämpad text | `#5e6662` | `--muted` | Uppgifter, etiketter, hjälptext. |
| Linje / Kant | `#dce0dd`, `#b9bfbb` | `--line`, `--line-strong` | Mellan rader; runt fält och linjeknappar. |
| Loggans lila | `#a626ff` | `--logo` | Bara i loggan och ordbilden. |

- Ingen lila yta större än en knapp eller en ruta i tävlingssidans rutnät. Uttalat undantag: det lila blocket överst på
  förstasidan (se «Förstasidan»), bara där.
- Gult och blått är aldrig textfärg och aldrig knappfärg.
- Klubbens färg sitter bara som linje över klubbens rubrik, aldrig på något man trycker på.
- Variabler i `tokens.css` byter aldrig namn och tas inte bort (avläsningens och Masterminds fristående skal läser samma
  fil och sparas i webbläsaren). Nya läggs till.

## Ordbild

Loggan (ringen med «tid») och ordet «o-tid» i Poppins Bold, små bokstäver, i bläck, bredvid. Står överst i datorns meny
och i det publika sidhuvudet. I telefonens sidhuvud på inloggade huvudsidor står bara loggan följd av sidans namn. I
löpande text skrivs namnet «O-Tid».

## Typ

Barlow för text. Barlow Semi Condensed för rubriker, datum, tider och etiketter. Poppins Bold bara i ordbilden.

| Vad | Dator | Telefon |
|---|---|---|
| Sidans namn | 40 px, 700 | 24–28 px |
| Avsnitt | 22 px, 700, bläcklinje 1,5 px under | 18 px |
| Etikett | 13 px, 600, versaler via CSS, spärrad | 12 px |
| Radens namn | 17 px, 600 | 16 px |
| Uppgifter | 15 px, dämpad | 14 px |
| Tider och siffror | Semi Condensed, `tabular-nums`; vinnartid fet | samma |

## Text

- Datum som man säger dem: «ons 9 dec». År bara när det inte är i år. Aldrig tidszon. (`lib/human-date.ts`) Datumbrickan har
  året under månaden när loppet inte är i år (`tileYear`), utom där listans rubrik redan säger året (månads- och årsrubriker).
- Klockslag med punkt: 18.30. Tider med kolon: 1:02:09.
- Högst en mening hjälptext under en rubrik. Resten i hjälpen.
- Kartprojektets namn visas, inte filnamnet. Långa namn bryts och kapas till två rader.
- Roller, megabyte och antal «0» visas bara när de säger något.
- Tomma avsnitt döljs. «Inga …» skrivs bara som svar på en sökning.

## Byggdelar

- **Knappar.** En lila huvudknapp per vy. En knapp utan angiven sort är en linjeknapp (vit, kant `--line-strong`). Tysta
  handlingar är understrukna textlänkar. «Ta bort» har röd kant och text och står avskilt. Höjd 40 px på datorn, minst
  44 px på pekskärm. I listor är raden länken: inga knappar per rad.
- **Fält och val.** Etikett över fältet. Sök först; övriga val bakom «Fler filter» (datorn) eller «Filter» (telefonen).
  Egna ord som märken på en rad.
- **Raden, datumbrickan och bildrutan** (`ui/list-row.tsx`). Alla listor. Datorn 58–70 px, telefonen 48–56 px. Utan bild:
  ingen grå ruta; i en lista där andra rader har bild lämnas platsen tom så att namnen linjerar.
- **Definitionsrutan.** Fakta i rutnät med bläckram 1,5 px och 1 px mellan rutorna; etikett i versaler över värdet. En per
  sida, aldrig i en lista. Också för siffror som ska synas på håll: kvar i skogen, avlästa, stationens läge.
- **Ringen och stegen.** Ringen hör till loggan och till banans steg: klar är fylld lila, nu är kraftig lila ring, kvar är
  tunn grå ring; linjen mellan klara steg är lila. Arrangemangets steg börjar med starttriangeln och slutar med målets
  dubbelring.
- **Menyn och flikraden.** Aktiv sida markeras med en lila linje (4 px i vänsterkanten på datorn, 3 px ovanför fliken i
  telefonen), lila text och fetare vikt. Ingen ring.
- **Flikar** i en sida: Semi Condensed 17 px, aktiv flik med 3 px lila linje under. **Avsnittsmeny** på långa sidor:
  till vänster i innehållet på datorn, ett avsnitt i taget; i telefonen en lista att gå in i.
- **Märken och status.** `I dag 18.00` och `Pågår` på gult; `● Live` och `uppdaterad 19.42` på blått. Status: ✓ Godkänd,
  ✕ Felstämplad, ▲ Karta saknas; «Ej start» dämpat.
- **Rutnätet på tävlingssidan.** De fyra vägarna. Den som gäller nu är lila: Anmäl dig före, Live under, Resultat efter.
- **Tabeller.** Rubrikrad i versaler med bläcklinje under. Siffror högerställda. Breda tabeller rullar i en ruta.
- **Beskedet i avläsningen.** Störst på skärmen. Ram och vänsterkant i statusfärgen, tecken och ord i samma färg, namn i
  bläck.

### Delarna i koden (steg F3)

I `apps/web/src/components/ui/`: `Button` (`variant`: ingen = linjeknapp, `primary`, `quiet`, `danger`, `selected` för valt läge i
en grupp) och `LinkButton`; råa `<button>` får klasserna `primary` och `danger` i `globals.css`. `Facts` (definitionsrutan, 2 eller
4 spalter), `SectionHeading` och `Section` (avsnitt med bläcklinje), `Tabs`, `SectionMenu`, `NowBadge`, `LiveBadge`, `Status`,
`StepRing`, `Chip`, `SearchField`, `Field`, `Table` och raden i `list-row.tsx`. Steg F4: `ActionRow` (raden i ett avsnitt: namn, en
rad förklaring och åtgärden till höger) och `SectionPage` (sida med avsnittsmeny; valt avsnitt i adressen, `?avsnitt=…`; i telefonen
raderna eller det valda avsnittet). Ordbilden är `brand/wordmark.tsx`. Typskalan finns som
variabler i `tokens.css`: `--text-page`, `--text-section`, `--text-label`, `--text-row` (telefonens mått under 641 px), och
`--font-word` för ordbilden. Steg F6: `LinkTabs` (flikar som är egna sidor, länkar med `aria-current="page"`; de publika listornas
Resultat, Sträcktider, Live och Startlista) och `Facts` med tre spalter för en rad med tre fakta. I banläggningen och kartredigeraren markeras valt verktyg som förut eller med `selected`, aldrig med en
lila yta. Steg F7: `Section` med `lead` (och `eyebrow`, t.ex. «Steg 1 av 7») är sidans huvud i arbetsytans
steg – rubriken i sidans storlek och åtgärderna till höger, i telefonen etiketten till höger om rubriken och huvudknappen först över
hela bredden – och `Facts` med en spalt för rutor under varandra (Publiceras adress och kod). Steg F8: `WorkHead` (arbetslägets rad
överst på den grå ramen: «‹ tävlingen», funktionens namn och läget till höger; speakern och Läs ut enheter) och `SectionPage` med
`hrefFor` (avsnittets adress när sidan har fler val i adressen, arbetsytans `?del=installningar&avsnitt=…`) och `back` (telefonens väg
tillbaka till raderna där sidan saknar eget «‹»). Långa sidor med avsnittsmeny: Mitt konto, kartprojektet, arrangemangets
Inställningar, träningsgruppen och superadmin. `--font-mono` bara för koder som skrivs av tecken för tecken; `--ok-tint` svag grön ton.
Översynen 2026-11-29: `RowMenu` (`ui/row-menu.tsx`, «⋯» i en rad i telefonen med radens handlingar som meny; tangentbord enligt
WAI-ARIA, «Ta bort» sist och rött – arbetsytans Banor och Klasser, skiss C07), `BackLink` (vägen tillbaka överst på en egen sida,
«‹ namn»; `phone={false}` döljer den under 641 px där sidhuvudet har «‹» – arrangemangets egna sidor via `RaceBack`, kontots
undersidor), `FileInput` (filväljaren med egen linjeknapp «Välj fil» och filnamnet på sidans språk, aldrig webbläsarens «Choose
File») och `WorkHead` med `nav` (flikarna efter namnet): banläggningens sidor Layout, Utskrift, kontrollbeskrivningar och kartfel har
samma överrad (`course-setting/course-setting-head.tsx`) och avsnitt utan yttre ram. `--select` markerar valt ark, vald rad och följ-GPS
i arbetslägena; `--on-accent-muted` är den svaga texten på lila. Breda tabeller rullar i sin ruta upp till 1100 px; ord bryts bara när de
inte ryms (`overflow-wrap: break-word`), rubrikraden aldrig. En flexrad i `<summary>` ritar sin egen pil (▸ stängd, ▾ öppen).

## Skal

En sida hör till ett av tre skal och har aldrig mer än en vänsterspalt.

1. **Inloggat** (Hem, Kartor, Träningar, Klubb, Mitt konto). Datorn: meny 216 px med fem val, hjälp och konto nederst;
   641–1100 px en ikonremsa på 60 px. Telefonen: sidhuvud 48 px (logga på huvudsidorna, annars «‹» till sidans förälder),
   flikrad 60 px. Innehåll högst 1200 px.
2. **Arrangemang och arbetslägen.** I arbetsytan ersätter stegen menyn, med «‹ Mitt O-Tid» överst. Avläsning, speaker,
   banläggning och kartredigerare fyller fönstret utan vänsterspalt, med tillbakavägen överst till vänster. Telefonens
   flikrad byter till stegens eller tävlingsdagens val.
   I koden (steg F7): stegspalten (`race-administrator/shell.tsx`, 232 px) har «‹ Mitt O-Tid», namnet och datumet, banan med
   ringarna, verktygen (banläggningen, avläsningen och speakern i ny flik, Personer, Inställningar) och nederst Hjälp, Uppdatera
   och kontot; den står kvar ned till 641 px. I telefonen sidhuvudet 48 px (`RaceTopBar`: «‹», namnet, Hjälp, kontot) och
   tävlingsraden. Avläsningen och speakern har raden överst på den grå ramen med «‹ tävlingen», funktionens namn och till höger
   Resultat/Hjälp respektive «uppdaterad».
   Steg F8: arrangemangets egna sidor (import, kartor till starten, festetiketter, ledarens bingo) står utan det publika sidhuvudet med
   sin väg tillbaka överst; banläggningens sidor (layout, utskrift, kontrollbeskrivningar, kartfel), kartredigeraren och Läs ut enheter
   likaså (`data-work-mode`, `data-work-page`). I banläggningen och kartredigeraren är panelernas flikar flikar enligt «Flikar» (lila
   linje), den valda panelen i banläggningens lodräta rad markeras som menyn (lila linje i kanten) – valt verktyg som förut.
3. **Publikt** (startsidan, tävlingssidan, resultat, live, kartbanken, inloggning). Sidhuvud med ordbilden; innehåll
   högst 1120 px, centrerat. Ser likadant ut för inloggade och andra. Ingen flikrad, ingen meny.
   I koden (steg F6): sidhuvudet i rotlayouten över hela bredden (44 px kant, telefonen 48 px högt med sök, språk och konto),
   `main.public-page` (högst 1120 px innehåll), sidfoten med samma kant. Tävlingens listsidor har brödsmulan, namnet och
   `LinkTabs` (`RacePageHead`); i telefonen ersätter raden «‹ Tävlingen» sidhuvudet (`main[data-race-subpage]`).
   Steg F8: kartbanken är rutor med förhandsbild (4:3, «Ingen förhandsbild» utan), sök, «Typ» och «Fler filter» (kommun, län,
   tillgång) och vyn Rutor | Karta; valen står i adressen (`?q=…&typ=skog|sprint|annan&kommun=…&lan=…&tillgang=…&vy=karta`). En
   adress som inte finns ger «Sidan finns inte» i det publika skalet (`app/not-found.tsx`).

## Förstasidan

Steg F9 (skisserna E01/E02, ADR-0170 tillägg 2026-11-29). Huvudbudskapet är vad O-Tid är, lika stort som det som pågår nu.

- **Två block över hela bredden** (`components/home/home-top.tsx`), under sidhuvudet och med en bläcklinje under. Datorn 56/44
  (`--home-split` i `home-top.module.css`: ändra där när det som händer ska få mer plats), under 820 px och i telefonen under
  varandra. Blockens text linjerar med sidans 1120 px.
- **Det lila blocket** (`--accent`, vit text, banan som vit dekor i hörnet, dold för skärmläsare): rubriken «Banor, kartor och
  tid» i Barlow Semi Condensed 700 (datorn upp till 104 px, telefonen 50 px), en rad om vad O-Tid är (kortare i telefonen) och
  knapparna «Skapa konto» (vit fylld) och «Logga in» (vit linje); inloggad en knapp «Till Mitt O-Tid». Den enda lila ytan
  utöver knappar; vit på banlila klarar WCAG AA. Knapparna i blocket är inte sidans lila huvudknapp.
- **Det som händer**: gult (`--now`) bara när något går i dag – «● Pågår nu · sön 29 nov» med de lopp som har börjat (högst tre,
  namnet stort, typ och arrangör, Live och Resultat) och nederst nästa lopp senare i dag («I kväll: …») och «Alla tävlingar»;
  «I dag» när dagens lopp inte har börjat. Inget i dag: ljust (`--subtle`) med «Nästa» och «Senaste resultat» i samma stil. Inga
  publika lopp: bara det lila blocket. Samma data och regler som tävlingslistan (`lib/home-now.ts`).
- **Nytt**: de tre senaste nyheterna i en rad (bild 16:9, datum, rubrik, en mening; hela rutan är länken, utan bild ingen
  ruta), «Alla nyheter» till `/nytt`. Inga nyheter: avsnittet visas inte. Telefonen: två täta rader med liten bild.
- **De tre delarna** «1 Lägg banor», «2 Rita kartor», «3 Ta tid»: skärmbild 3:2 ur programmet (`public/startsida/`, `pnpm
  startbilder`), lila siffra, rubrik och en mening; till verktyget för den inloggade, annars till Skapa konto. Telefonen: täta
  rader utan bild.
- **Kommande och Genomförda** som täta rader bredvid varandra (fem var, «Alla kommande», «Alla resultat»), sist «Mer»
  (kartbanken, Om O-Tid, filmerna, demon) och för den inloggade Ditt O-Tid och veckans målning.
- Ordningen i telefonen: blocken, Nytt, Kommande, de tre delarna, Genomförda.
- Sidhuvudet har på alla publika sidor ett litet sökfält «Sök tävling» (datorn; upp till 760 px en sökikon) och Kartbank.
  Sökningen och «Alla tävlingar» är tävlingslistan (`/?q=…`, `/?visa=alla`): sökfältet, Pågår nu, Kommande och Genomförda.

## Täthet och bredder

- Telefonen ska visa mycket på en skärm (390 × 844; prov också i 360 × 640): minst åtta rader innehåll på första skärmen
  i en lista. Ingen bred bild överst i telefonen; bilden är en liten ruta bredvid namnet.
- Inga kort i kort. En ruta med kant bara för det som är klickbart som helhet.
- Tryckytor minst 44 px. Text får växa till 130 % utan att något spricker.
- Nya byggdelar mäter sin egen bredd (container queries), inte fönstrets.
- Listor visar 60 rader och sedan «Visa fler». Sök gäller hela listan. Filter står i adressen.
- Att skapa något («Ny karta», «Ny träning eller tävling») är en handling från en knapp, inte ett formulär som alltid står
  framme. I telefonen är «+ Nytt», «Filter» och «Mer» egna sidor, så att bakåtknappen stänger dem.

## Bilder

- Klubb, arrangemang och kartprojekt kan ha en bild: kartutsnitt, logga eller eget foto. Bilden är valfri och sidan ska
  se färdig ut utan den.
- Egna bilder får synas för alla. En bild över hela kartan visas först efter tävlingen; banan visas aldrig före
  (ADR-0176).
- Beskärningen väljs vid uppladdning. Små WebP, fast format 4:3 i listor, hämtas först när de syns. Inget viktigt står i
  en bild.
- I koden (steg F5): bilden sparas alltid beskuren till 4:3 (högst 960 px). Den byts med `picture/picture-editor.tsx` (Välj
  bild, beskärning med dra och zoom, Byt bild, Ta bort bild i röd kant) och visas med `Thumb` i listorna (klubblistan,
  kartprojektens rader), i rutorna (Kartor, Senaste kartorna) och i sidhuvudet: kartprojektet (datorn 4:3 till vänster, telefonen
  en liten ruta bredvid namnet), klubben (liten ruta bredvid namnet) och Fortsätt där du var (datorn till vänster med fri höjd,
  telefonen en liten ruta). Utan bild: rutorna visar «Ingen bild än», raderna en tom plats bara om någon annan rad har bild,
  sidhuvudet ingenting.
- Kartprojekt utan egen bild får en automatisk bild ur kartan (640 × 480, ritad av utskriftsarbetaren; ADR-0230 tillägg
  2026-11-30). Den egna går före; avsnittet Bild säger att bilden är automatisk och har «Välj egen bild» och «Använd automatisk
  bild». En karta utan objekt har ingen.
- Arrangemangets bild väljs under Publicera. Valet «Bilden visar tävlingskartan» döljer den för alla utom arrangörerna tills
  tävlingen är genomförd eller dagen har passerat (ADR-0230 tillägg 2026-11-29).

## Tävlingsdagen och arbetslägena

- Samma form som resten. Avläsningens besked är lika stora som förut och bärs av tecken och ord.
- Station, internet, kö och tävlingsdata syns alltid, i en definitionsruta.
- Gult för «Pågår», blått för «uppdaterad». Aldrig för ett besked om en löpare.
- Banläggningen och kartredigeraren behåller sin uppbyggnad och får knapparnas och fältens form, typskalan och
  statusfärgerna. Lila i gränssnittet får inte ligga som fylld yta på kartan.

## Appen

Telefonens skal är appens skal: inget webbsidhuvud, ingen sidfot, en väg tillbaka överst till vänster på varje sida,
skärmens kanter hanteras i skalet, flikraden döljs medan man skriver i ett fält, språk och hjälp nås via kontot.
I koden (översynen 2026-11-29): sidfoten döljs under 641 px i det inloggade skalet (`AppShell`) och inne i ett arrangemang (sidan har
tävlingens sidhuvud, `data-race-top`). Inne i arrangemanget följer läget sidan: en sida som är en flik i det andra läget (Banor på
tävlingsdagen) byter läget (`modeForPage`), och arbetsytan utan vald del öppnar i telefonen tävlingsdagens första del på tävlingsdagen.
