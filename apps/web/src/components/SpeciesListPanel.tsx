import { Download, SlidersHorizontal, X } from "lucide-react";
import type { SpeciesItem } from "../lib/api";
import { categoryBg, categoryColor, formatNumber } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { SpeciesImage } from "./SpeciesImage";

interface ActiveFilter {
  key: string;
  label: string;
  onRemove: () => void;
}

interface SpeciesListPanelProps {
  items: SpeciesItem[];
  total: number;
  loading: boolean;
  error: string | null;
  selectedId: string;
  filters: ActiveFilter[];
  onSelect: (id: string) => void;
  onClearAll: () => void;
  onExport: () => void;
}

export function SpeciesListPanel({
  items,
  total,
  loading,
  error,
  selectedId,
  filters,
  onSelect,
  onClearAll,
  onExport,
}: SpeciesListPanelProps) {
  const { lang, t } = useI18n();

  return (
    <aside className="species-panel" aria-label={t("explorer.speciesList")}>
      <div className="species-panel__head">
        <div>
          <span className="eyebrow">{t("explorer.species")}</span>
          <h2>
            {loading && items.length === 0
              ? t("explorer.loading")
              : t("explorer.inView", { count: formatNumber(total) })}
          </h2>
        </div>
        <div className="species-panel__actions">
          {items.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              onClick={onExport}
              aria-label={t("explorer.download")}
              title={t("explorer.download")}
            >
              <Download size={13} />
            </button>
          )}
          {filters.length > 0 && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClearAll}>
              <X size={13} /> {t("explorer.clear")}
            </button>
          )}
        </div>
      </div>

      {filters.length > 0 && (
        <div className="active-filters">
          {filters.map((filter) => (
            <button key={filter.key} type="button" className="chip chip--small" onClick={filter.onRemove}>
              {filter.label}
              <X size={11} />
            </button>
          ))}
        </div>
      )}

      {error && <div className="inline-error">{error}</div>}

      <div className="species-panel__list">
        {loading && items.length === 0 && (
          <div className="list-skeleton">
            {Array.from({ length: 7 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        )}

        {!loading && items.length === 0 && (
          <div className="empty-state">
            <SlidersHorizontal size={20} />
            <strong>{t("explorer.emptyTitle")}</strong>
            <p>{t("explorer.emptyBody")}</p>
            <button type="button" className="btn btn--outline btn--sm" onClick={onClearAll}>
              {t("explorer.reset")}
            </button>
          </div>
        )}

        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`species-card ${selectedId === item.id ? "is-selected" : ""}`}
            onClick={() => onSelect(item.id)}
          >
            <span className="species-card__thumb">
              <SpeciesImage src={item.image} alt={item.nameEn} category={item.category} />
            </span>
            <span className="species-card__body">
              <span className="species-card__row">
                <strong>{lang === "zh" && item.nameZh ? item.nameZh : item.nameEn}</strong>
                <span
                  className="pill"
                  style={{
                    background: categoryBg(item.category),
                    color: categoryColor(item.category),
                  }}
                >
                  {item.category}
                </span>
              </span>
              <span className="species-card__sci">{item.scientificName}</span>
              <span className="species-card__meta">
                {t("explorer.records", { count: formatNumber(item.occurrenceCount) })} ·{" "}
                {t("explorer.countries", { count: item.countryCount })}
              </span>
            </span>
          </button>
        ))}
      </div>

      <footer className="species-panel__foot">
        {items.length < total
          ? t("explorer.showing", {
              shown: formatNumber(items.length),
              total: formatNumber(total),
            })
          : t("explorer.tracked", { count: formatNumber(total) })}
      </footer>
    </aside>
  );
}
