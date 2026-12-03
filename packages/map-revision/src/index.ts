/**
 * ADR-0219: kartrevideringen. Ren TypeScript utan I/O: ändringarnas logg per objekt, krockarna, Ångra och Gör om,
 * redigeringen av ett objekt, träffarna på kartan, kartan med ändringarna, exporten av ändringarna och rekningens status.
 */
export * from "./contract";
export * from "./state";
export * from "./merge";
export * from "./client-log";
export * from "./history";
export * from "./apply";
export * from "./edit";
export * from "./curve-edit";
export * from "./shape-edit";
export * from "./hit";
export * from "./export";
export * from "./areas";
export * from "./recon";
export * from "./stats";
export * from "./vector-parse";
export * from "./seam-join";
export * from "./vector-import";
export * from "./stairs";
export * from "./polygon-clip";
export * from "./osm";
export * from "./laser-area";
export * from "./vector-shape";
export * from "./norm-check";
export * from "./symbol-norm";
export * from "./issprom-symbols";
export * from "./building-outlines";
export * from "./sprint-repair";
export * from "./sprint-clean";
export * from "./generalize";
export * from "./generalize-topology";
export * from "./generalize-parts";
export * from "./covered";
export * from "./stockholm-layers";
export * from "./map-norm";
export * from "./sprint-faces";
export * from "./fill-over";
export { AREA_SPLIT_TABLE, areaSplitLimit, largeAreaPlan, splitArea, splitLargeAreas, type AreaSplitLimit, type AreaSplitRow } from "./area-split";
export * from "./duplicates";
export { sprintLayerSymbol, sprintSymbolForCode, type SprintNorm } from "./sprint-layers";
export * from "./warp";
export * from "./vector-fit";
export * from "./map-file-source";
export * from "./symbol-crosswalk";
export { seamBorders, seamPlan, type SeamChange, type SeamObject, type SeamOptions, type SeamPlan } from "./seam-plan";
export {
  autoDashPointsPlan,
  isDashPointCommand,
  isDashedLineSymbol,
  toggleDashPoint,
  toggleOrInsertDashPoint,
  type AutoDashPointsPlan,
  type DashPointCounts,
  type DashPointEntry,
  type DashPointOptions,
  type DashPointPlacement,
  type DashPointReason,
  type ToggleDashPointResult
} from "./dash-points";
