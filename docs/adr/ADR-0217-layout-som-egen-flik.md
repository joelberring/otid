# ADR-0217: Layout som egen flik – layouter, ark (bana × layout), justeringar per skala, klassens layout och sparade lägen

Status: beslutad 2026-11-07 (grenen `b3-layoutflik`, ägarens godkända skiss samma dag). Ingen migration: allt står i
banläggningens JSON-dokument. Bygger på ADR-0183 (layoutmallar, "Kartor per ark"), ADR-0197 (papperet), ADR-0203 (kartbyten),
ADR-0211 (beslut 5: skalan hör till banan) och ADR-0213 (löparkopplade kartor).

## Bakgrund

En bana skrivs ibland ut i flera format: Elit på A3 i 1:15 000, äldre på A4 i 1:7 500, resten som banan är lagd. I dag finns
en skala, en tryckyta och ett papper per bana, och papperet redigeras på utskriftssidan. Ägaren vill skilja på *model space*
(Banläggning: kartan och banorna), *paper space* (Layout: allt om papperet) och utskriften (vad, hur många, vart).

## Beslut

1. **Flikarna** i banläggningen: Banläggning | Layout | Utskrift. Layoutfliken har överblicken, layouterna, arket, klasserna
   och lägena; Utskrift har bara vad, antal, färger och PDF/skrivare (ingen redigering av papperet).
2. **Layout** (`event.layouts[]`, `PrintLayout`): id, namn, skala, papper (storlek, marginal och riktning i 1/100 tum som
   `PrintArea.page`), mall för papperet (`paperTemplate`, ADR-0197) och "Kartor per ark" (`layoutTemplate`, ADR-0183).
   **Huvudlayouten** (`MAIN_LAYOUT` = "MAIN") är det som finns i dag: banans skala (`Course.printScale`), banans tryckyta och
   papper (`printArea`, `partPrintAreas`, `event.paperLayouts`); namnet och "Kartor per ark" i `event.mainLayout`. Den är den
   enda som skrivs till .ppen.
3. **Ark** = bana × layout. Huvudlayoutens ark är banans fält som förut. En annan layouts ark står i
   `event.layoutSheets[layout][bana]` (`LayoutSheet`): utsnitt (`printArea` utan papper; papperet är layoutens), delarnas
   utsnitt (`partPrintAreas`), papperet (`paper`, `partPapers`; ärver layoutens mall tills det ändras, "Återställ till mallen"),
   och justerade nummer. Ett ark finns när en klass med banan har layouten eller när det lagts till ("+ Lägg till ark").
4. **Justering per skala**: nummerplaceringen per ark (`LayoutSheet.numbers[banans kontroll]`, kartans mm; null = automatisk
   i layouten), ringavbrotten per layout (`PrintLayout.circleGaps[kontroll]`, grader) och sträckavbrotten per layout
   (`PrintLayout.legGaps[legKey]`, mm från sträckans början och längd, `SET_LAYOUT_LEG_GAPS`; ändrat 2026-11-07, fas 3). Det som
   inte är justerat följer banläggningen, också när den ändras.
5. **Utskriften räknar arket genom en projektion** (`layoutDocument(dokument, layout)`): dokumentet med layoutens skala,
   arkets utsnitt med layoutens papper, arkets papper och justeringarna i banans och kontrollernas vanliga fält. Allt efter det
   (`layoutCoursePage`, `sheetLayoutSheets`, papperet, klippningen, delarna, PDF:en) är oförändrat. `SheetItem.layout` och
   PDF-jobbets `items[].layout` säger arkets layout; utan den (eller "MAIN") är resultatet byte för byte som förut.
6. **Klassens layout** (`event.classLayouts[klassnamn] = layout`): en klass har en layout, reserverna följer klassen. Banan
   kommer från tävlingen som förut. Kartor till starten delar grupperna per bana, variant *och* layout (`group.layout`),
   tryckantalet räknas per grupp, och löparkartorna (ADR-0213) får klassens layout. Utan val = huvudlayouten.
7. **Ändringar** (med ångra och kollaborationsnycklar per layout, ark, klass och läge): `ADD_LAYOUT` (id från klienten),
   `UPDATE_LAYOUT`, `DELETE_LAYOUT`, `PUT_LAYOUT_SHEET`, `SET_LAYOUT_CIRCLE_GAPS`, `CLEAR_LAYOUT_ADJUSTMENTS`,
   `SET_CLASS_LAYOUTS`, `SAVE_LAYOUT_STATE`, `RESTORE_LAYOUT_STATE`, `DELETE_LAYOUT_STATE`; `SET_PRINT_AREA`,
   `SET_PAPER_LAYOUT` och `MOVE_NUMBER` har `printLayout` för ett ark i en annan layout än huvudlayouten.
8. **Sparat läge** (`event.layoutStates[]`): namngiven ögonblicksbild av layouterna, arken (också huvudlayoutens tryckytor
   och papper), justeringarna, klassernas val, mallarna och färgprofilen (`printProfileId` och tävlingens egna profiler). Inte banorna.
   "Återställ" är en ändring som kan ångras; "Jämför" listar layouter, ark och klasser som skiljer. Vid inläsning av en .ppen
   görs läget "Från Purple Pen" automatiskt (ersätter det förra).
9. **Gamla dokument** läses utan migration: saknade fält = bara huvudlayouten, och utskriften är identisk (golden-test på ark
   och PDF). En ny .ppen behåller layouterna, arken för banor som finns kvar, klassvalen och lägena (`keepPaperOnImport`).
10. **Ordlista** (`docs/domain-rules.md`): tryckyta = `printArea` (i UI "utsnitt" på arket), kartram = `SheetFrame`.

**Tillägg 2026-11-08 (ägaren: "klippningen hoppar tillbaka till grundinställningen"):** ett ark utan eget papper i en
layout utan mall för papperet har huvudlayoutens papper för banan (klippning, vita ytor, texter, bilder, beskrivningen,
delarnas papper) tills arket ändras; har layouten en mall gäller mallen som förut. Arket visar var papperet kommer ifrån och
"Som huvudlayouten" tar bort arkets eget. Utsnittet ärvs inte (layoutens skala och papper ger en annan ram).

## Följder

- Dokumentet växer med layouter och lägen; högst 20 layouter och 20 sparade lägen.
- Huvudlayoutens ark ändras i banans fält som förut, så .ppen och Purple Pen ser samma sak som i dag.

## Tillägg 2026-11-17 (översynen av användbarheten): namnen

- Ordet **Utskrift** betyder bara fliken Utskrift (sidan där banorna skrivs ut). Panelfliken i banläggningen som hette
  Utskrift (vald banas utskriftsskala, delar och tryckytans ram, länkarna till förhandsvisningen och Layout) heter nu
  **Utsnitt** (en. *Print area*).
- Panelfliken och verktygsknappen **Träning** (ADR-0192) heter **Träningsformer** (en. *Training forms*), så att ordet
  Träning bara betyder tävlingstypen.
- **Lägen** (beslut 8) heter i gränssnittet **Sparade kopior av layouten** (en. *Saved copies of the layout*); datat
  (`event.layoutStates`) är oförändrat.
- Verktygen som kräver en bana (Lägg in, Brytpunkt, Gaffling) är gråa i Alla kontroller men går att trycka på; ett tryck
  säger varför.

## Tillägg 2026-12-03 (ägaren: en löpare med läkarintyg ska ha 1:7 500 på A3)

- **Löpare → layout** (`event.runnerLayouts`, deltagarens id i tävlingen → layout): går före klassens layout för just den
  löparens karta; bana och variant är oförändrade. Bara id:t sparas, inget om varför. Ändras med `SET_RUNNER_LAYOUTS`
  (null eller "MAIN" = som klassen igen), högst 500 löpare; ångra som övriga Layout-ändringar. `DELETE_LAYOUT` tar också bort
  löparnas val av layouten, och sparade lägen bär löparnas val som klassernas.
- **Kartor till starten** (`planMapBundles`): löparens karta ligger i en egen grupp (bana, variant och layouten) utan reserv;
  klassens grupp och reserv räknas som förut. Därmed följer valet med i tryckantalet, baksidorna, kartor per löpare
  (`runnerPrintItems`, som också läser valet direkt ur dokumentet) och tryckjobbets `items[].layout`, och via jobbet tryckarens länk.
- **Arket** bana × layout finns när en löpare har layouten (layoutens förval för utsnittet som för klasser); överblicken
  räknar löparen i den layouten och rutan «Löpare med egen layout» i Layout varnar när banan inte ryms.
- Klassernas kartor (läget Klasser i Utskrift, antal per klass) räknar fortfarande löparen i klassens layout.

## Tillägg 2026-12-04 (ägaren: ärvd klippning i en annan skala klippte bort halva banan)

- Klippningen (`PaperClip`) står i ramens mm på papperet. Ett ark i en layout utan mall som ärver huvudlayoutens papper
  (banans, delens eller via banans mall) får nu klippningen **omräknad via kartans mm**: huvudarkets ram och transform
  (papper → karta), sedan arkets egen ram och transform (karta → papper), så att den täcker samma terräng
  (`layoutDocumentFollowingClip`, `packages/course-setting/src/layout-clip.ts`). En rektangel förblir en rektangel.
- Ramarna räknas som utskriften gör: layoutens «Kartor per ark», annars en sida per bana (första sidan, utan rubrik).
  Samma ram (samma skala, papper och utsnitt) ger exakt samma klippning. Går en ram inte att räkna ut ärvs ingen
  klippning, och arket säger «Klippningen följer inte med till en annan skala – rita en ny under Klippning av kartan.»
- Gäller PDF:en, förhandsvisningen och överblickens status (alla via `printSheetGroups` respektive layoutens arkvy).
  Texter, bilder, logotyper, vita ytor och beskrivningen ärvs som förut i papperets mm. En layout med egen mall berörs inte.
