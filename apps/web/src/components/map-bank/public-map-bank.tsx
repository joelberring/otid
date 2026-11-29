"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicMapAccessMode, PublicMapListingDetail, PublicMapListingSummary, PublicMapNorm } from "@o-tid/contracts";
import { countyByCode, municipalityByCode, searchMunicipalities, SWEDEN_COUNTIES, SWEDEN_MUNICIPALITIES } from "@o-tid/domain";
import { mapBankEn } from "../../i18n/map-bank-en";
import { mapBankSv } from "../../i18n/map-bank-sv";
import { useTexts } from "../language-provider";
import { Button, Notice, SearchField } from "../ui";
import { OsmCatalogMap, type OsmBounds, type OsmMapFeature, type OsmMapFeatureTone } from "../ui/osm-map";
import { PublicMapBankDetail } from "./public-map-bank-detail";
import styles from "./public-map-bank.module.css";

interface CatalogListResponse {
  readonly formatVersion: 1;
  readonly items: readonly PublicMapListingSummary[];
  readonly total: number;
  readonly municipalityCounts: Readonly<Record<string, number>>;
}

export interface PublicMapBankProps {
  /** Valfria startdata för tester eller serverrendering. */
  readonly initialItems?: readonly PublicMapListingSummary[];
  readonly initialTotal?: number;
  readonly initialMunicipalityCounts?: Readonly<Record<string, number>>;
  readonly initialSelectedDetail?: PublicMapListingDetail | null;
}

function toneForAccessMode(mode: PublicMapAccessMode): OsmMapFeatureTone {
  if (mode === "OPEN_DOWNLOAD") return "open";
  if (mode === "USE_IN_OTID_LOCKED") return "otid";
  return "info";
}

type MapBankView = "grid" | "map";

/** Steg F8 (docs/form.md «Filter står i adressen»): valen i kartbankens adress, t.ex. `/kartbank?typ=sprint&q=nacka`. */
const TYPE_PARAM: Readonly<Record<PublicMapNorm, string>> = { ISOM: "skog", ISSprOM: "sprint", OTHER: "annan" };
const ACCESS_MODES: readonly PublicMapAccessMode[] = ["OPEN_DOWNLOAD", "USE_IN_OTID_LOCKED", "INFO_ONLY"];

export function mapBankFiltersFromSearch(search: string): { query: string; norm: "" | PublicMapNorm; municipality: string; county: string;
  accessMode: "" | PublicMapAccessMode; view: MapBankView } {
  const params = new URLSearchParams(search);
  const type = params.get("typ");
  const norm = (Object.keys(TYPE_PARAM) as PublicMapNorm[]).find(key => TYPE_PARAM[key] === type) ?? "";
  const access = params.get("tillgang") ?? "";
  return { query: params.get("q") ?? "", norm, municipality: municipalityByCode(params.get("kommun") ?? "")?.code ?? "",
    county: countyByCode(params.get("lan") ?? "")?.code ?? "", accessMode: ACCESS_MODES.find(mode => mode === access) ?? "",
    view: params.get("vy") === "karta" ? "map" : "grid" };
}

export function mapBankSearch(filters: ReturnType<typeof mapBankFiltersFromSearch>): string {
  const params = new URLSearchParams();
  if (filters.query.trim()) params.set("q", filters.query.trim());
  if (filters.norm) params.set("typ", TYPE_PARAM[filters.norm]);
  if (filters.municipality) params.set("kommun", filters.municipality);
  if (filters.county) params.set("lan", filters.county);
  if (filters.accessMode) params.set("tillgang", filters.accessMode);
  if (filters.view === "map") params.set("vy", "karta");
  const text = params.toString();
  return text ? `?${text}` : "";
}

const previewUrl = (item: PublicMapListingSummary) =>
  `/api/public/map-bank/${encodeURIComponent(item.id)}/preview${item.previewSha ? `?v=${encodeURIComponent(item.previewSha)}` : ""}`;

function formatScale(scale: number): string {
  return `1:${scale.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")}`;
}

/**
 * Publik sökbar kartbank (`/kartbank`): delad vy på dator (>= 900 px) med `OsmCatalogMap` + synkad lista och
 * detaljkort, och `Karta | Lista`-växlare med hopfällbara filter på 390 px mobil.
 */
export function PublicMapBank({
  initialItems,
  initialTotal,
  initialMunicipalityCounts,
  initialSelectedDetail = null
}: PublicMapBankProps = {}) {
  const text = useTexts(mapBankSv, mapBankEn);
  const [items, setItems] = useState<readonly PublicMapListingSummary[]>(initialItems ?? []);
  const [total, setTotal] = useState<number>(initialTotal ?? initialItems?.length ?? 0);
  const [municipalityCounts, setMunicipalityCounts] = useState<Readonly<Record<string, number>>>(initialMunicipalityCounts ?? {});
  const [loading, setLoading] = useState(initialItems === undefined);
  const [error, setError] = useState<string>();

  const [query, setQuery] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [municipalityInput, setMunicipalityInput] = useState("");
  const [municipalityOpen, setMunicipalityOpen] = useState(false);
  const [county, setCounty] = useState("");
  const [norm, setNorm] = useState<"" | PublicMapNorm>("");
  const [accessMode, setAccessMode] = useState<"" | PublicMapAccessMode>("");
  const [bbox, setBbox] = useState<OsmBounds | null>(null);
  const [focusBounds, setFocusBounds] = useState<OsmBounds | null>(null);

  const [selectedId, setSelectedId] = useState<string | undefined>(initialSelectedDetail?.id);
  const [hoveredId, setHoveredId] = useState<string | undefined>();
  const [detail, setDetail] = useState<PublicMapListingDetail | null>(initialSelectedDetail);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string>();

  const [view, setView] = useState<MapBankView>("grid");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const skipFirstFetchRef = useRef(initialItems !== undefined);

  const activeFilterCount =
    (query.trim() ? 1 : 0) +
    (municipality ? 1 : 0) +
    (county ? 1 : 0) +
    (norm ? 1 : 0) +
    (accessMode ? 1 : 0) +
    (bbox ? 1 : 0);

  useEffect(() => {
    if (skipFirstFetchRef.current) {
      skipFirstFetchRef.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (municipality) params.set("municipality", municipality);
      if (county) params.set("county", county);
      if (norm) params.set("norm", norm);
      if (accessMode) params.set("accessMode", accessMode);
      if (bbox) {
        params.set("minLon", bbox.minLon.toFixed(5));
        params.set("minLat", bbox.minLat.toFixed(5));
        params.set("maxLon", bbox.maxLon.toFixed(5));
        params.set("maxLat", bbox.maxLat.toFixed(5));
      }
      setLoading(true);
      setError(undefined);
      fetch(`/api/public/map-bank?${params.toString()}`, { signal: controller.signal, cache: "no-store" })
        .then(async response => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data = (await response.json()) as CatalogListResponse;
          setItems(data.items ?? []);
          setTotal(data.total ?? 0);
          if (data.municipalityCounts) setMunicipalityCounts(data.municipalityCounts);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          console.error("Kunde inte hämta kartbanken", err);
          setError(text.loadError);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, query ? 200 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, municipality, county, norm, accessMode, bbox, text.loadError]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(undefined);
      setDetailLoading(false);
      return;
    }
    if (detail?.id === selectedId) return;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(undefined);
    fetch(`/api/public/map-bank/${encodeURIComponent(selectedId)}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { listing: PublicMapListingDetail };
        setDetail(data.listing);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Kunde inte hämta kartdetaljer", err);
        setDetailError(text.detail.loadError);
        setDetail(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selectedId, detail?.id, text.detail.loadError]);

  const mapFeatures = useMemo<readonly OsmMapFeature[]>(
    () =>
      items
        .filter(item => item.minLon !== null && item.minLat !== null && item.maxLon !== null && item.maxLat !== null)
        .map(item => ({
          id: item.id,
          title: item.title,
          minLon: item.minLon!,
          minLat: item.minLat!,
          maxLon: item.maxLon!,
          maxLat: item.maxLat!,
          ...(item.footprint ? { footprint: item.footprint } : {}),
          tone: toneForAccessMode(item.accessMode)
        })),
    [items]
  );

  // Valen läses ur adressen när sidan öppnas och skrivs tillbaka när de ändras (bakåt och länkar behåller dem).
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    const from = mapBankFiltersFromSearch(window.location.search);
    setQuery(from.query); setNorm(from.norm); setCounty(from.county); setAccessMode(from.accessMode); setView(from.view);
    if (from.municipality) { setMunicipality(from.municipality); setMunicipalityInput(municipalityByCode(from.municipality)?.name ?? ""); }
    if (from.municipality || from.county || from.accessMode) setFiltersOpen(true);
    setUrlRead(true);
  }, []);
  useEffect(() => {
    if (!urlRead) return;
    const search = mapBankSearch({ query, norm, municipality, county, accessMode, view });
    if (search !== window.location.search) window.history.replaceState(window.history.state, "", `${window.location.pathname}${search}`);
  }, [urlRead, query, norm, municipality, county, accessMode, view]);

  const cardMeta = (item: PublicMapListingSummary) => [
    [text.typeNames[item.norm], item.scale ? formatScale(item.scale) : ""].filter(Boolean).join(" "),
    item.mapYear ? String(item.mapYear) : "", item.municipalityCodes.map(code => municipalityByCode(code)?.name ?? code).join(", "),
    item.clubName ?? "", text.accessModes[item.accessMode]].filter(Boolean).join(" · ");

  const municipalityOptions = useMemo(() => {
    const trimmed = municipalityInput.trim();
    const base = trimmed ? searchMunicipalities(trimmed, 40) : [...SWEDEN_MUNICIPALITIES];
    return [...base].sort((a, b) => {
      const ca = municipalityCounts[a.code] ?? 0;
      const cb = municipalityCounts[b.code] ?? 0;
      if ((cb > 0) !== (ca > 0)) return cb > 0 ? 1 : -1;
      if (cb !== ca) return cb - ca;
      return a.name.localeCompare(b.name, "sv");
    });
  }, [municipalityInput, municipalityCounts]);

  function selectMunicipality(code: string) {
    setMunicipality(code);
    setMunicipalityOpen(false);
    setBbox(null);
    if (!code) {
      setMunicipalityInput("");
      return;
    }
    const found = municipalityByCode(code);
    if (found) {
      setMunicipalityInput(found.name);
      setCounty("");
      setFocusBounds(found.bounds);
    }
  }

  function selectCounty(code: string) {
    setCounty(code);
    setMunicipality("");
    setMunicipalityInput("");
    setBbox(null);
    if (code) {
      const found = countyByCode(code);
      if (found) setFocusBounds(found.bounds);
    }
  }

  function clearFilters() {
    setQuery("");
    setMunicipality("");
    setMunicipalityInput("");
    setCounty("");
    setNorm("");
    setAccessMode("");
    setBbox(null);
  }

  function handleSelectListing(id: string) {
    setSelectedId(id);
    const found = items.find(item => item.id === id);
    if (found && found.minLon !== null && found.minLat !== null && found.maxLon !== null && found.maxLat !== null) {
      setFocusBounds({ minLon: found.minLon, minLat: found.minLat, maxLon: found.maxLon, maxLat: found.maxLat });
    }
  }

  const typeFilterCount = (municipality ? 1 : 0) + (county ? 1 : 0) + (accessMode ? 1 : 0);
  const cardList = !loading && items.length === 0 ? (
    <div className={styles.emptyState} data-testid="map-bank-empty">
      <h2>{text.emptyTitle}</h2>
      <p className={styles.intro}>{view === "map" ? text.emptyHelp : text.emptyHelpGrid}</p>
    </div>
  ) : null;

  return (
    <main className={`public-page ${styles.page}`} data-testid="public-map-bank">
      <header className={styles.header}>
        <h1>{text.title}</h1>
        <p className={styles.intro}>{text.intro}</p>
      </header>

      {/* Steg F8 (skissen D07): sök först, «Typ» bredvid, övriga val bakom «Fler filter»; valen står i adressen. */}
      <section className={styles.filterBar} aria-label={text.filtersTitle}>
        <div className={styles.toolbar}>
          <SearchField className={styles.search} label={text.searchLabel} placeholder={text.searchPlaceholder} value={query}
            onChange={event => setQuery(event.target.value)} />
          <label className={styles.typeSelect}>
            <span className="visually-hidden">{text.normLabel}</span>
            <select value={norm} onChange={event => setNorm(event.target.value as "" | PublicMapNorm)} data-testid="map-bank-type">
              <option value="">{text.typeAll}</option>
              <option value="ISOM">{text.typeNames.ISOM}</option>
              <option value="ISSprOM">{text.typeNames.ISSprOM}</option>
              <option value="OTHER">{text.typeNames.OTHER}</option>
            </select>
          </label>
          <Button aria-expanded={filtersOpen} aria-controls="map-bank-more-filters" onClick={() => setFiltersOpen(open => !open)}>
            {text.moreFilters(typeFilterCount)}</Button>
          <div className={styles.switcher} role="group" aria-label={text.viewModeLabel}>
            <Button variant={view === "grid" ? "selected" : undefined} aria-pressed={view === "grid"} onClick={() => setView("grid")}>
              {text.viewGrid}</Button>
            <Button variant={view === "map" ? "selected" : undefined} aria-pressed={view === "map"} onClick={() => setView("map")}>
              {text.viewMap}</Button>
          </div>
        </div>

        {filtersOpen && <div className={styles.filtersGrid} id="map-bank-more-filters">
          <div className={`${styles.filterField} ${styles.municipalityCombo}`}>
            <label htmlFor="map-bank-municipality">{text.municipalityLabel}</label>
            <input
              id="map-bank-municipality"
              type="search"
              value={municipalityInput}
              placeholder={text.municipalitySearchPlaceholder}
              autoComplete="off"
              aria-expanded={municipalityOpen}
              onFocus={() => {
                if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
                setMunicipalityOpen(true);
              }}
              onBlur={() => {
                blurTimerRef.current = setTimeout(() => setMunicipalityOpen(false), 150);
              }}
              onChange={event => {
                const next = event.target.value;
                setMunicipalityInput(next);
                setMunicipalityOpen(true);
                if (!next.trim() && municipality) setMunicipality("");
              }}
            />
            {municipalityOpen && (
              <div className={styles.municipalityDropdown} role="listbox" aria-label={text.municipalityLabel}>
                <button
                  type="button"
                  role="option"
                  aria-selected={municipality === ""}
                  className={styles.municipalityOption}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => selectMunicipality("")}
                >
                  <span>{text.municipalityAll}</span>
                </button>
                {municipalityOptions.slice(0, 50).map(item => {
                  const count = municipalityCounts[item.code] ?? 0;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      role="option"
                      aria-selected={municipality === item.code}
                      className={styles.municipalityOption}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => selectMunicipality(item.code)}
                    >
                      <span>{item.name}</span>
                      {count > 0 ? (
                        <span className={styles.municipalityCount} aria-label={text.mapCountInMunicipality(count)}>
                          {count}
                        </span>
                      ) : (
                        <span className={styles.municipalityMeta}>{item.countyName}</span>
                      )}
                    </button>
                  );
                })}
                {municipalityOptions.length === 0 && <p className={styles.municipalityMeta}>{text.municipalityEmpty}</p>}
              </div>
            )}
          </div>

          <div className={styles.filterField}>
            <label htmlFor="map-bank-county">{text.countyLabel}</label>
            <select id="map-bank-county" value={county} onChange={event => selectCounty(event.target.value)}>
              <option value="">{text.countyAll}</option>
              {SWEDEN_COUNTIES.map(item => (
                <option key={item.code} value={item.code}>{item.name}</option>
              ))}
            </select>
          </div>

          <div className={styles.filterField}>
            <label htmlFor="map-bank-access">{text.accessLabel}</label>
            <select id="map-bank-access" value={accessMode} onChange={event => setAccessMode(event.target.value as "" | PublicMapAccessMode)}>
              <option value="">{text.accessAll}</option>
              <option value="OPEN_DOWNLOAD">{text.accessModes.OPEN_DOWNLOAD}</option>
              <option value="USE_IN_OTID_LOCKED">{text.accessModes.USE_IN_OTID_LOCKED}</option>
              <option value="INFO_ONLY">{text.accessModes.INFO_ONLY}</option>
            </select>
          </div>

          {activeFilterCount > 0 && (
            <Button variant="quiet" className={styles.clearButton} onClick={clearFilters}>
              {text.clearFilters}
            </Button>
          )}
        </div>}

        {bbox && view === "map" && (
          <div className={styles.activeBboxBar} role="status">
            <span>{text.bboxActive}</span>
            <Button variant="quiet" onClick={() => setBbox(null)}>{text.clearBbox}</Button>
          </div>
        )}
      </section>

      {error && <Notice tone="error" role="alert">{error}</Notice>}

      {selectedId && (
        <PublicMapBankDetail
          listing={detail}
          loading={detailLoading}
          {...(detailError ? { error: detailError } : {})}
          onClose={() => setSelectedId(undefined)}
        />
      )}

      <p className={styles.listMeta} role="status" aria-live="polite">{loading ? text.loading : text.resultCount(items.length, total)}</p>

      {view === "grid" ? cardList ?? (
        <ul className={styles.grid} data-testid="map-bank-list" aria-label={text.listHeading}>
          {items.map(item => (
            <li key={item.id}>
              <button
                type="button"
                className={styles.card}
                aria-pressed={selectedId === item.id}
                onClick={() => handleSelectListing(item.id)}
              >
                {item.showPreview && item.hasPreview
                  ? <img className={styles.cardPicture} alt="" loading="lazy" decoding="async" src={previewUrl(item)} />
                  : <span className={styles.cardNoPicture}>{text.noPreview}</span>}
                <span className={styles.cardTitle}>{item.title}</span>
                <span className={styles.cardMeta}>{cardMeta(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.split}>
          <section className={styles.mapPane}>
            <OsmCatalogMap
              features={mapFeatures}
              {...(selectedId ? { selectedId } : {})}
              {...(hoveredId ? { hoveredId } : {})}
              focusBounds={focusBounds}
              {...(styles.mapCanvas ? { className: styles.mapCanvas } : {})}
              onSelect={handleSelectListing}
              onHover={setHoveredId}
              onBoundsChange={nextBounds => setBbox(nextBounds)}
            />
            <div className={styles.legend} aria-label={text.legendLabel}>
              <span className={styles.legendItem}>
                <span className={styles.legendSwatch} data-tone="open" aria-hidden="true" />
                {text.accessModes.OPEN_DOWNLOAD}
              </span>
              <span className={styles.legendItem}>
                <span className={styles.legendSwatch} data-tone="otid" aria-hidden="true" />
                {text.accessModes.USE_IN_OTID_LOCKED}
              </span>
              <span className={styles.legendItem}>
                <span className={styles.legendSwatch} data-tone="info" aria-hidden="true" />
                {text.accessModes.INFO_ONLY}
              </span>
            </div>
          </section>
          <section className={styles.listPane} aria-label={text.listHeading}>
            {cardList ?? <ul className={styles.rows} data-testid="map-bank-list">
              {items.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={styles.row}
                    aria-pressed={selectedId === item.id}
                    data-hovered={hoveredId === item.id ? "true" : undefined}
                    onClick={() => handleSelectListing(item.id)}
                    onMouseEnter={() => setHoveredId(item.id)}
                    onMouseLeave={() => setHoveredId(undefined)}
                  >
                    <span className={styles.cardTitle}>{item.title}</span>
                    <span className={styles.cardMeta}>{cardMeta(item)}</span>
                  </button>
                </li>
              ))}
            </ul>}
          </section>
        </div>
      )}
    </main>
  );
}
