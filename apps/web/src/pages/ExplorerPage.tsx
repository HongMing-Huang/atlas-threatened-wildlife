import { useEffect, useRef, useState } from "react";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { Search } from "lucide-react";
import { AtlasShell } from "../components/AtlasShell";
import { GlobeView } from "../components/GlobeView";
import { ReleaseOverviewCard } from "../components/OverviewPanel";
import { SpeciesProfileCard } from "../components/SpeciesDetailPanel";
import { SpeciesListPanel } from "../components/SpeciesListPanel";
import { api } from "../lib/api";
import { downloadText, releaseFilename, toCsv } from "../lib/csv";
import {
  TAXON_ORDER,
  categoryColor,
  formatNumber,
  timeAgo,
} from "../lib/format";
import { useApi, useLiveSync } from "../lib/useApi";
import { useI18n } from "../lib/i18n";
import { useSeo } from "../lib/seo";

const LEVEL_VALUES = ["", "CR", "EN", "VU", "EW", "NT", "LC"] as const;

export function ExplorerPage() {
  const { lang, t } = useI18n();
  useSeo({
    title: "Atlas — threatened species explorer",
    description:
      "Explore threatened animal species on a 3D globe. Filter by IUCN Red List status, taxon and country, and trace each record back to GBIF, Wikidata and its source.",
    path: "/",
  });

  const [query, setQuery] = useQueryStates(
    {
      q: parseAsString.withDefault(""),
      level: parseAsStringLiteral(LEVEL_VALUES).withDefault(""),
      taxon: parseAsString.withDefault(""),
      country: parseAsString.withDefault(""),
      species: parseAsString.withDefault(""),
    },
    { history: "replace" },
  );
  const [locateSignal, setLocateSignal] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!localStorage.getItem("atlas-hint-seen")) setShowHint(true);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "SELECT" ||
        target?.tagName === "TEXTAREA";
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape" && query.species) {
        setQuery({ species: "" });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query.species, setQuery]);

  function dismissHint() {
    setShowHint(false);
    localStorage.setItem("atlas-hint-seen", "1");
  }

  const meta = useApi((signal) => api.meta(signal), [], { pollMs: 120_000 });
  const list = useApi(
    (signal) =>
      api.species(
        {
          q: query.q,
          level: query.level,
          taxon: query.taxon,
          country: query.country,
          limit: 300,
        },
        signal,
      ),
    [query.q, query.level, query.taxon, query.country],
  );
  const regions = useApi(
    (signal) => api.regions({ level: query.level, taxon: query.taxon }, signal),
    [query.level, query.taxon],
  );
  const points = useApi(
    (signal) =>
      api.points(
        { level: query.level, taxon: query.taxon, country: query.country },
        signal,
      ),
    [query.level, query.taxon, query.country],
  );
  const detail = useApi(
    (signal) =>
      query.species ? api.speciesDetail(query.species, signal) : Promise.resolve(null),
    [query.species],
  );

  useLiveSync(() => {
    meta.reload();
    list.reload();
    regions.reload();
    points.reload();
    detail.reload();
  });

  const release = meta.data?.release ?? null;
  const categories = meta.data?.categories ?? {};
  const species = list.data?.items ?? [];
  // useApi keeps the previous payload while a new request is in flight. Only
  // hand the card a profile that matches the selected id, otherwise switching
  // species would keep the old card on screen instead of showing the skeleton.
  const loadedDetail = detail.data?.item ?? null;
  const selected = loadedDetail && loadedDetail.id === query.species ? loadedDetail : null;
  const selectedInList = species.find((item) => item.id === query.species) ?? null;

  const filters = [
    query.level
      ? {
          key: "level",
          label: t(`category.${query.level}`),
          onRemove: () => setQuery({ level: "", species: "" }),
        }
      : null,
    query.taxon
      ? {
          key: "taxon",
          label: t(`taxon.${query.taxon}`),
          onRemove: () => setQuery({ taxon: "", species: "" }),
        }
      : null,
    query.country
      ? {
          key: "country",
          label:
            meta.data?.countries.find((country) => country.code === query.country)?.name ??
            query.country,
          onRemove: () => setQuery({ country: "", species: "" }),
        }
      : null,
    query.q
      ? {
          key: "q",
          label: `“${query.q}”`,
          onRemove: () => setQuery({ q: "" }),
        }
      : null,
  ].filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  function changeLevel(value: string) {
    setQuery({ level: value as typeof query.level, species: "" });
  }

  function selectCountry(code: string) {
    setQuery({ country: query.country === code ? "" : code, species: "" });
  }

  function exportView() {
    const rows = species.map((item) => ({
      name_en: item.nameEn,
      name_zh: item.nameZh,
      scientific_name: item.scientificName,
      category: item.category,
      category_source: item.categorySource,
      occurrence_count: item.occurrenceCount,
      country_count: item.countryCount,
      gbif_key: item.gbifKey ?? "",
    }));
    downloadText(
      releaseFilename(release?.id),
      toCsv(rows, [
        "name_en",
        "name_zh",
        "scientific_name",
        "category",
        "category_source",
        "occurrence_count",
        "country_count",
        "gbif_key",
      ]),
    );
  }

  return (
    <AtlasShell active="explorer">
      <div className={`explorer ${selected ? "has-selection" : ""}`}>
        <GlobeView
          points={points.data}
          regions={regions.data?.items ?? []}
          selected={selectedInList ?? selected}
          locateSignal={locateSignal}
          onSelectSpecies={(id) => setQuery({ species: id })}
          onSelectCountry={selectCountry}
        />

        <div className="explorer-topbar">
          <label className="explorer-search">
            <Search size={15} />
            <span className="sr-only">{t("explorer.searchLabel")}</span>
            <input
              ref={searchRef}
              type="search"
              value={query.q}
              placeholder={t("explorer.search")}
              onChange={(event) => setQuery({ q: event.target.value })}
            />
          </label>

          <select
            className="explorer-select"
            value={query.level}
            onChange={(event) => changeLevel(event.target.value)}
            aria-label={t("explorer.statusLabel")}
          >
            <option value="">{t("explorer.allStatuses")}</option>
            {LEVEL_VALUES.filter(
              (value) => value && (categories[value] ?? 0) > 0,
            ).map((value) => (
              <option key={value} value={value}>
                {value} · {t(`category.${value}`)} ({categories[value]})
              </option>
            ))}
          </select>

          <select
            className="explorer-select"
            value={query.taxon}
            onChange={(event) => setQuery({ taxon: event.target.value, species: "" })}
            aria-label={t("explorer.taxonLabel")}
          >
            <option value="">{t("explorer.allTaxa")}</option>
            {TAXON_ORDER.filter((value) => (meta.data?.taxons[value] ?? 0) > 0).map((value) => (
              <option key={value} value={value}>
                {t(`taxon.${value}`)} ({meta.data?.taxons[value]})
              </option>
            ))}
          </select>

          <select
            className="explorer-select"
            value={query.country}
            onChange={(event) => setQuery({ country: event.target.value, species: "" })}
            aria-label={t("explorer.countryLabel")}
          >
            <option value="">{t("explorer.allCountries")}</option>
            {(meta.data?.countries ?? []).map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.name} ({entry.count})
              </option>
            ))}
          </select>
        </div>

        <SpeciesListPanel
          items={species}
          total={list.data?.total ?? 0}
          loading={list.loading}
          error={list.error}
          selectedId={query.species}
          filters={filters}
          onSelect={(id) => setQuery({ species: id })}
          onClearAll={() =>
            setQuery({ q: "", level: "", taxon: "", country: "", species: "" })
          }
          onExport={exportView}
        />

        {showHint && (
          <div className="explorer-hint">
            <span>{t("explorer.hint")}</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={dismissHint}>
              {t("explorer.gotIt")}
            </button>
          </div>
        )}

        <div className="globe-legend">
          <span className="globe-legend__label">{t("explorer.urgency")}</span>
          <span className="legend-gradient" />
          <span className="globe-legend__range">{t("explorer.range")}</span>
          <span className="globe-legend__divider" />
          <div className="globe-legend__dots">
            {(["CR", "EN", "VU", "EW", "NT", "LC"] as const)
              .filter((category) => (categories[category] ?? 0) > 0)
              .map((category) => (
                <span key={category}>
                  <i style={{ background: categoryColor(category) }} />
                  {category} {categories[category] ?? 0}
                </span>
              ))}
          </div>
          <span className="globe-legend__divider" />
          <span className="globe-legend__source">
            {release
              ? t("explorer.points", {
                  count: formatNumber(points.data?.points.length ?? 0),
                  time: timeAgo(release.publishedAt, lang),
                })
              : `${formatNumber(points.data?.points.length ?? 0)} GBIF points · ${t("explorer.noRelease")}`}
          </span>
        </div>

        {query.species ? (
          <SpeciesProfileCard
            detail={selected}
            error={detail.error}
            onRetry={detail.reload}
            onClose={() => setQuery({ species: "" })}
            onCountry={selectCountry}
            onLocate={() => setLocateSignal((value) => value + 1)}
          />
        ) : (
          <ReleaseOverviewCard
            meta={meta.data}
            regions={regions.data?.items ?? []}
            onCountry={selectCountry}
          />
        )}

        <span className="sr-only" role="status">
          {list.loading
            ? t("explorer.loading")
            : t("explorer.matchCount", {
                count: formatNumber(list.data?.total ?? 0),
              })}
        </span>
      </div>
    </AtlasShell>
  );
}
