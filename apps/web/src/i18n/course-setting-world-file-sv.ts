/** Ägaren 2026-12-09: banläggningens Fil → kartan som bild med världsfil (Livelox och liknande vägvalstjänster). */
export const worldFileSv = {
  open: "Exportera karta som bild med världsfil (Livelox)",
  help: "För Livelox och liknande: kartan som bild med världsfil i kartans koordinatsystem (t.ex. SWEREF 99 TM). " +
    "Utan banor – Livelox ritar banorna ur IOF XML.",
  crs: (name: string) => `Koordinatsystem: ${name}.`,
  crsUnknown: (description: string) => `Kartfilens koordinatsystem är okänt för O-Tid (${description}); världsfilen står i det, ` +
    "så du får själv välja rätt koordinatsystem i Livelox.",
  noGeoreference: "Kartan saknar georeferens, så bilden kan inte få någon världsfil. Georeferera kartan i OCAD eller Mapper och ladda upp den igen.",
  noMap: "Ladda upp kartfilen först.",
  locked: "Kartfilen är spärrad för nedladdning, så bilden med världsfil kan inte göras här.",
  dpi: "Upplösning",
  dpiOption: (dpi: number) => `${dpi} dpi`,
  format: "Format",
  formats: { png: "PNG (skarpast)", jpg: "JPG (mindre fil)" },
  courses: "Banor",
  withoutCourses: "Utan banor (förval)",
  allControls: "Alla kontroller",
  size: (width: number, height: number) => `Bilden blir ${width} × ${height} px.`,
  reduced: (wanted: number, dpi: number) => `Kartan är för stor för ${wanted} dpi i webbläsaren; upplösningen sänks till ${dpi} dpi.`,
  download: "Ladda ned (zip)",
  zipHelp: "Zip-filen innehåller bilden, världsfilen (.pgw eller .jgw) med samma namn och en kort läsmig med koordinatsystemet.",
  drawing: (percent: number) => `Ritar kartan … ${percent} %`,
  done: (fileName: string) => `${fileName} är nedladdad.`,
  failed: "Bilden kunde inte göras. Prova en lägre upplösning eller JPG.",
  cancel: "Stäng"
};
