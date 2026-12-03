import { plural } from "./plural";

/**
 * Guiden «Slå ihop kartor» (ägaren 2026-12-03: «kartorna kring Älvsjö, Långbro och Fruängen ska slås ihop … målet är ny
 * kartnorm … en särskild guide i steg som man kan följa»). Åtta steg från flera äldre kartor till en karta i sprintnormen.
 */
export const mapMergeGuideSv = {
  heading: "Guiden: slå ihop flera kartor till en",
  intro: "Flera kartor från olika tider (OCAD eller Mapper) blir en karta i ISSprOM 2019-2. Varje karta läses in i sin egen etapp, "
    + "symbolerna översätts till den nya normen, skarvarna fogas, kurvbilden görs om ur lasern för hela området och luckorna mellan "
    + "kartorna fylls med en grundkarta. Guiden minns var du är i den här webbläsaren.",
  show: "Visa stegen",
  hide: "Dölj stegen",
  marks: { done: "Klart", current: "Här är du", todo: "Kommer sedan" },
  stepLabel: (number: number, name: string, mark: string) => `Steg ${number} av 8: ${name} (${mark})`,
  stepNames: { target: "Målet: en sprintkarta", stages: "En etapp per karta och lucka", load: "Läs in kartorna", seams: "Foga skarvarna",
    height: "Kurvbilden ur lasern", gaps: "Fyll luckorna", norm: "Rätta efter sprintnormen", review: "Granska och reka" },
  markDone: "Markera som klart",
  markUndo: "Inte klart",
  finished: "Klart. Kartan är ihopslagen; fortsätt rita och reka som vanligt.",
  restart: "Börja om guiden",
  target: {
    ok: (scale: number) => `Kartan är en sprintkarta i ISSprOM 2019-2, 1:${scale.toLocaleString("sv-SE")}.`,
    wrong: "Kartan är inte i sprintnormen ISSprOM 2019-2. Skapa en ny, tom karta med sprintmallen (1:4 000 eller 1:3 000) under "
      + "Kartor › Ny karta, med en yta som täcker alla kartorna, och öppna guiden där.",
    why: "Kartorna läses in i den här kartan och får dess symboler. Ingen av källkartorna ändras."
  },
  stages: {
    help: "Rita en etapp där varje karta ska gälla, och en för varje lucka mellan kartorna. Där två kartor överlappar: låt den nyaste "
      + "gälla och lägg gränsen längs en gata eller en husvägg, där skarven syns minst. Etappernas kanter ska ligga kant i kant.",
    count: (count: number) => count === 0 ? "Inga etapper än." : `${plural(count, "etapp", "etapper")} i kartan.`,
    areas: "Till Delområden",
    tip: "Tips: öppna en källkarta i «Läs in vektorfil eller OpenStreetMap» utan att lägga in den; förslaget syns i kartan och visar var kartan slutar."
  },
  load: {
    help: "Läs in den nyaste kartan först. Välj kartfilen för etappen: symbolerna översätts (den äldre svenska sprintnumreringen och "
      + "OCAD:s varianter), allt utanför etappen klipps bort och kurvorna lämnas till lasern. Kontrollera lagren utan förslag, passa sedan in "
      + "kartan mot det som redan ligger (Passa in mot kartan) och lägg in.",
    choose: "Välj kartfil",
    open: (name: string) => `${name} är inläst och klippt till etappen. Gå igenom lagren i «Läs in vektorfil eller OpenStreetMap» och lägg in.`,
    show: "Visa lagren",
    placed: (file: string, year: number | undefined, objects: number) => `${file}${year ? ` (${year})` : ""}: ${plural(objects, "objekt", "objekt")}`,
    gap: "Lucka (ingen karta)",
    notGap: "Inte en lucka",
    isGap: "Lucka: fylls i steg 6",
    revise: (year: number) => `Sätt etappens datum till ${year}`,
    revised: (date: string) => `Reviderad ${date}`,
    forget: "Glöm",
    left: (count: number) => `${plural(count, "etapp", "etapper")} saknar karta och är inte markerade som lucka.`
  },
  seams: {
    help: "Linjer, ytor och punkter med samma symbol som möts över gränsen mellan två etapper fogas: vägkanter, staket och murar blir "
      + "hela linjer, hårdgjorda ytor och grönt blir en yta, och samma träd eller sten tas en gång. Det som inte hittar sin partner listas.",
    tolerance: (metres: number) => `Avstånd som fogas: ${metres} m`,
    find: "Sök skarvar",
    finding: "Söker …",
    found: (lines: number, areas: number, points: number) => `${plural(lines, "linje", "linjer")} att foga, ${plural(areas, "yta", "ytor")} att slå ihop, ${plural(points, "dubblett", "dubbletter")} vid gränsen.`,
    open: (count: number) => count ? `${plural(count, "ställe", "ställen")} vid en gräns utan partner: titta på dem efteråt (ritas för hand).` : "",
    apply: (count: number) => `Foga (${plural(count, "ändring", "ändringar")}, ett steg att ångra)`,
    nothing: "Inget att foga.",
    applied: (count: number) => `${plural(count, "ändring", "ändringar")} gjorda. Ctrl+Z ångrar.`,
    needStages: "Skarvarna fogas mellan etapper: rita minst två etapper först."
  },
  height: {
    help: "Kartorna har kurvor från olika tider och med olika ekvidistans. Gör en gemensam kurvbild ur lasern för hela kartan: kör guiden "
      + "«från laserdata till grundkarta» ovan för Hela kartan. När utkastet visas: tryck «Bara kurvbilden» och lägg in.",
    only: "Bara kurvbilden i utkastet",
    all: "Alla lager i utkastet igen",
    noDraft: "Knappen gäller när ett utkast från lasern visas.",
    shown: (kept: number) => `Utkastet visar bara kurvbilden (${plural(kept, "objekt", "objekt")}).`
  },
  gaps: {
    help: "Luckorna mellan kartorna får en grundkarta: kör guiden «från laserdata till grundkarta» ovan för etappen. När utkastet visas: "
      + "tryck «Utan kurvbilden» (kurvorna ligger redan i kartan) och lägg in. Etappen markeras sedan som klar för rekning.",
    list: (names: string) => `Luckor: ${names}.`,
    none: "Inga etapper är markerade som luckor.",
    without: "Utan kurvbilden i utkastet"
  },
  norm: {
    help: "Under Granska › Rätta efter sprintnormen: symbolerna mot normen, kant runt husen, trappor, tomtmark kring flerbostadshus, "
      + "kärr och stigar i bebyggt, dubbletter och stora ytor (ytor som slogs ihop i skarvarna kan bli för stora). Kör sedan normkontrollen.",
    go: "Till Rätta efter sprintnormen"
  },
  review: {
    help: "Slå på «Färga delområdena efter revidering» under Granska › Delområden (färgen visar hur gammal varje del är) och gå igenom skarvarna, luckorna och de äldsta delarna. "
      + "Fältutskrift med rutnät finns under Grundkarta › Underlag för frihandsritning. Sätt etappens datum när den är rekad."
  }
};
