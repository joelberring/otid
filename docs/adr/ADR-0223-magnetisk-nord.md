# ADR-0223: Missvisningen med World Magnetic Model, och omriktningen senare

Status: del 1 beslutad och byggd 2026-11-09 (idéerna 2026-11-08, avsnitt 2: "Den magnetiska deklinationen ändras med åren,
så en äldre karta pekar till slut fel. Kartan ska kunna riktas om."). Del 2 väntar på ägaren.

**Bakgrund.** En ny karta fick hittills missvisningen som kartritaren skrev, och tomt betydde nätnord. En äldre karta har
nordlinjer för missvisningen när den ritades; i Stockholm ändras den med ungefär 0,2° om året.

**Beslut, del 1.**
1. **World Magnetic Model 2025** (NOAA NCEI och BGS, allmän egendom, giltig 2025–2030) räknas i `@o-tid/map-file`
   (`magneticDeclination`, `declinationAt`). Koefficienterna är modellens WMM.COF; beräkningen är kontrollerad mot en
   oberoende implementation (pygeomag) på 1e-9 grader.
2. **Ny karta:** tomt fält ger dagens missvisning i områdets mitt (förslaget visas i formuläret), inte längre nätnord.
3. **Kartredigeraren** visar under "Magnetisk nord" kartans missvisning (grivationen plus meridiankonvergensen i
   referenspunkten), dagens enligt modellen och skillnaden.

**Del 2 (inte byggd): omriktningen.** Ett förslag som vrider alla objekt så att kartans upp blir dagens magnetiska nord:
varje punkt P flyttas till f′⁻¹(f(P)), där f är kartans georeferens och f′ samma med grivationen ökad med skillnaden (så
blir tecknet rätt utan egna antaganden). Nordlinjerna, texterna och punktsymbolernas vinkel vrids inte, och nordlinjerna
ritas om över hela kartan. Det kräver att georeferensen (grivationen) skrivs tillbaka i kartfilen när förslaget godkänns,
vilket skrivningen (OMAP och OCAD) inte gör i dag, och att banläggningar på den gamla versionen räknas om. Eftersom det
ändrar riktiga kartfiler och OCAD-skrivningen ännu inte är provad av ägaren väntar del 2 på ett beslut.

**Tillägg 2026-12-01, del 3: uppräkning i banläggningen utan att ändra kartfilen.** Ägaren 2026-11-30: «Meridianerna måste
vara raka vid en tävling. Högdalen-filen har lite sneda meridianer.» I stället för del 2 (som ändrar kartfilen) visas kartan
vriden i banläggningen:
1. Vinkeln lagras i banläggningens dokument (`event.mapRotation`, grader moturs runt en punkt i kartfilens mm, högst ±20°;
   JSON, ingen migration) och sätts med åtgärden `SET_MAP_ROTATION`, ett steg som kan ångras. Ändras vinkeln vrids allt med
   skillnaden; banorna, nummer, brytpunkter, specialobjekt (rutor på papperet flyttas utan att vridas), tryckytor
   (omslutande rektangel, utsnitt lika stora som papperet behåller storleken), layouternas ark och lägen, passagernas vinkel,
   ringavbrott, vägvalens vägar, godtagna varningar och träningens ytor.
2. Förslaget är nordlinjernas (601) längdviktade median, annars dagens magnetiska nord ur georeferensen («Räta upp kartan» i
   dialogen Byt kartfil, bara admin).
3. Kartan vrids när den läses (`rotateParsedMap`): koordinater och styrpunkter, riktade punktsymboler; texter och ytmönster
   behåller vinkeln på papperet. Georeferensen följer med (grivationen ökar med vinkeln, referenspunkten vrids), så att
   mm → koordinat stämmer. Banläggningens alla kartvyer, vägval, nivåmätningen, banbilderna och PDF:en (också tryckarens) använder
   den vridna kartan.
4. Export: IOF XML i den vridna kartans mm (som den tryckta kartan) med riktiga koordinater; .ppen i kartfilens mm med
   vridningen i eget element (`otid:map-rotation`) som O-Tid läser tillbaka. Överföringen till tävlingen och klubbarkivets IOF
   XML är i kartfilens mm, eftersom tävlingens kartbilder ritas ur kartfilen.
