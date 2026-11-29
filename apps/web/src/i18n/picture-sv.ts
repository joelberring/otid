/**
 * Steg F5 (docs/form.md «Bilder»): klubbens, arrangemangets och kartprojektets egen bild.
 */
export const pictureSv = {
  noImage: "Ingen bild än",
  alt: (name: string) => `Bild: ${name}`,
  title: { club: "Klubbens bild", event: "Bild på tävlingssidan", "map-project": "Kartprojektets bild" },
  help: {
    club: "Valfri. Logga, eget foto eller kartutsnitt. Syns för alla där klubben visas.",
    event: "Valfri. Eget foto, logga eller kartutsnitt. En bild över hela kartan visas först efter tävlingen.",
    "map-project": "Valfri. Ett utsnitt av kartan, eget foto eller logga. Syns där kartprojektet visas."
  },
  choose: "Välj bild",
  change: "Byt bild",
  remove: "Ta bort bild",
  excerpt: "Använd ett utsnitt av kartan",
  excerptHelp: "Flytta och zooma kartan tills den visar det du vill ha som bild. Sedan beskär du utsnittet.",
  excerptTake: "Ta utsnittet",
  excerptNotReady: "Kartan är inte ritad än. Vänta ett ögonblick och försök igen.",
  cropTitle: "Beskär bilden",
  cropHelp: "Dra i bilden för att flytta den och zooma med reglaget. Bilden sparas i formatet 4:3.",
  zoom: "Zoom",
  preview: "Förhandsvisning av utsnittet",
  fullMap: "Bilden visar tävlingskartan",
  fullMapHelp: "Då syns den bara för arrangörerna tills tävlingen är genomförd eller dagen har passerat. Banan ska aldrig synas på bilden före tävlingen.",
  hiddenNow: "Bilden visar tävlingskartan och syns för andra än arrangörerna först när tävlingen är över.",
  shownNow: "Bilden visar tävlingskartan. Tävlingen är över, så den syns för alla.",
  save: "Spara bild",
  saving: "Sparar …",
  cancel: "Avbryt",
  saved: "Bilden är sparad.",
  removed: "Bilden är borttagen.",
  confirmRemove: "Ta bort bilden?",
  unreadable: "Bilden gick inte att läsa. Välj en JPEG-, PNG- eller WebP-bild.",
  tooLarge: "Bilden blev för stor även nedskalad. Zooma in eller välj en annan bild.",
  failed: "Bilden kunde inte sparas. Försök igen.",
  forbidden: "Du får inte byta bilden här.",
  loading: "Läser bilden …"
};
