import { Link } from "react-router-dom";
import { ArrowRight, Radio } from "lucide-react";
import type { Meta, RegionItem } from "../lib/api";
import {
  categoryBg,
  categoryColor,
  formatDate,
  formatNumber,
  percent,
  timeAgo,
} from "../lib/format";
import { useI18n } from "../lib/i18n";

interface ReleaseOverviewCardProps {
  meta: Meta | null;
  regions: RegionItem[];
  onCountry: (code: string) => void;
}

export function ReleaseOverviewCard({ meta, regions, onCountry }: ReleaseOverviewCardProps) {
  const { lang, t } = useI18n();
  const release = meta?.release ?? null;
  const total = meta?.total ?? 0;
  const categories = meta?.categories ?? {};
  const topRegions = regions.slice(0, 4);
  const maxScore = Math.max(1, ...topRegions.map((region) => region.score));
  const imageCount = (meta?.licenses ?? []).reduce((sum, entry) => sum + entry.count, 0);

  return (
    <aside className="profile-card profile-card--overview" aria-label={t("overview.label")}>
      <div className="profile-card__head">
        <span className="eyebrow">{t("overview.latest")}</span>
        <span className="overview-live">
          <Radio size={12} /> {meta?.sync.latest?.status ?? t("overview.pending")}
        </span>
      </div>

      <div className="overview-title">
        <h2>{release ? formatDate(release.publishedAt) : t("overview.none")}</h2>
        <p>
          {release ? release.id : t("overview.waiting")}
          {meta?.tracked ? ` · ${t("overview.catalog", { count: meta.tracked })}` : ""}
        </p>
      </div>

      {meta?.sync.latest?.status === "failed" && (
        <p className="overview-warning">{t("overview.warning")}</p>
      )}

      <div className="overview-stats">
        <div>
          <strong>{formatNumber(total)}</strong>
          <span>{t("overview.tracked")}</span>
        </div>
        <div>
          <strong>{regions.length}</strong>
          <span>{t("overview.regions")}</span>
        </div>
        <div>
          <strong>
            {timeAgo(meta?.sync.latest?.finishedAt ?? release?.publishedAt, lang)}
          </strong>
          <span>{t("overview.lastSync")}</span>
        </div>
      </div>

      <div className="profile-card__body">
        <section className="profile-section">
          <h3>{t("overview.statusMix")}</h3>
          <div className="status-mix">
            {["CR", "EN", "VU", "EW", "NT", "LC"].map((category) => {
              const count = categories[category] ?? 0;
              if (!count) return null;
              return (
                <div key={category} className="status-mix__row">
                  <span
                    className="status-mix__label"
                    style={{ background: categoryBg(category), color: categoryColor(category) }}
                    title={t(`category.${category}`)}
                  >
                    {category}
                  </span>
                  <span className="status-mix__track">
                    <i
                      style={{
                        width: `${percent(count, total)}%`,
                        background: categoryColor(category),
                      }}
                    />
                  </span>
                  <span className="status-mix__count">{count}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="profile-section">
          <h3>{t("overview.urgentRegions")}</h3>
          <div className="region-mini">
            {topRegions.map((region) => (
              <button
                key={region.code}
                type="button"
                className="region-mini__row"
                onClick={() => onCountry(region.code)}
              >
                <span className="region-mini__name">{region.name}</span>
                <span className="region-mini__track">
                  <i style={{ width: `${(region.score / maxScore) * 100}%` }} />
                </span>
                <span className="region-mini__score">{region.score}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="profile-section">
          <h3>{t("overview.coverage")}</h3>
          <p className="profile-credit">
            {t("overview.photos", { count: formatNumber(imageCount) })} ·{" "}
            {t("overview.countries", { count: meta?.countries.length ?? 0 })} ·{" "}
            {t("overview.errors", { count: meta?.sync.latest?.speciesFailed ?? 0 })}
          </p>
        </section>

        <div className="profile-links">
          <Link to="/rankings">
            {t("overview.allRankings")} <ArrowRight size={12} />
          </Link>
          <Link to="/changes">
            {t("overview.changes")} <ArrowRight size={12} />
          </Link>
        </div>
      </div>
    </aside>
  );
}
