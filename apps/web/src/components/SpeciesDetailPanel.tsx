import { useState } from "react";
import { ArrowUpRight, Crosshair, ExternalLink, Share2, X } from "lucide-react";
import type { SpeciesDetail } from "../lib/api";
import {
  SOURCE_LABEL,
  categoryBg,
  categoryColor,
  formatDelta,
  formatNumber,
  timeAgo,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import { SpeciesImage } from "./SpeciesImage";

interface SpeciesProfileCardProps {
  detail: SpeciesDetail | null;
  error?: string | null;
  onRetry?: () => void;
  onClose: () => void;
  onCountry: (code: string) => void;
  onLocate: () => void;
}

export function SpeciesProfileCard({
  detail,
  error,
  onRetry,
  onClose,
  onCountry,
  onLocate,
}: SpeciesProfileCardProps) {
  const { lang, t } = useI18n();
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  if (!detail) {
    return (
      <aside className="profile-card" aria-label={t("profile.title")}>
        <div className="profile-card__head">
          <span className="eyebrow">{t("profile.species")}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t("profile.close")}
          >
            <X size={16} />
          </button>
        </div>
        {error ? (
          <div className="detail-error">
            <strong>{t("profile.errorTitle")}</strong>
            <p>{error}</p>
            {onRetry && (
              <button type="button" className="btn btn--outline btn--sm" onClick={onRetry}>
                {t("profile.retry")}
              </button>
            )}
          </div>
        ) : (
          <div className="detail-skeleton" aria-busy="true">
            <span className="detail-skeleton__media" />
            <span />
            <span className="is-short" />
          </div>
        )}
      </aside>
    );
  }

  const accent = categoryColor(detail.category);
  const delta = detail.previous?.occurrenceDelta ?? null;

  return (
    <aside className="profile-card" aria-label={t("profile.title")}>
      <div className="profile-card__head">
        <span className="eyebrow">{t("profile.title")}</span>
        <div className="profile-card__head-actions">
          {copied && <span className="profile-card__copied">{t("profile.copied")}</span>}
          <button
            type="button"
            className="icon-btn"
            onClick={copyLink}
            aria-label={t("profile.copy")}
            title={t("profile.copy")}
          >
            <Share2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onLocate}
            aria-label={t("profile.locate")}
            title={t("profile.locate")}
          >
            <Crosshair size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={t("profile.close")}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="profile-card__title">
        <div>
          <h2>{detail.nameEn}</h2>
          <p className="profile-card__sci">{detail.scientificName}</p>
          {detail.nameZh && detail.nameZh !== detail.nameEn && (
            <p className="profile-card__zh">{detail.nameZh}</p>
          )}
        </div>
        <div className="profile-card__thumb">
          <SpeciesImage
            src={detail.image}
            alt={detail.nameEn}
            category={detail.category}
          />
        </div>
      </div>

      <div className="profile-card__status" style={{ borderColor: `${accent}55` }}>
        <span className="pill" style={{ background: categoryBg(detail.category), color: accent }}>
          {detail.category}
        </span>
        <strong style={{ color: accent }}>{t(`category.${detail.category}`)}</strong>
        <span className="profile-card__source">
          {SOURCE_LABEL[detail.categorySource] ?? detail.categorySource}
        </span>
        {detail.categorySourceUrl && (
          <a
            href={detail.categorySourceUrl}
            target="_blank"
            rel="noreferrer"
            aria-label={t("profile.sourceLink")}
          >
            <ArrowUpRight size={13} />
          </a>
        )}
      </div>

      <div className="profile-card__stats">
        <div>
          <strong>{formatNumber(detail.occurrenceCount)}</strong>
          <span>{t("profile.records")}</span>
        </div>
        <div>
          <strong>{detail.countryCount}</strong>
          <span>{t("profile.countries")}</span>
        </div>
        <div>
          <strong>{detail.threats.length || "—"}</strong>
          <span>{t("profile.threats")}</span>
        </div>
      </div>

      {delta !== null && (
        <p className={`profile-card__delta ${delta >= 0 ? "is-up" : "is-down"}`}>
          {t("profile.delta", { delta: formatDelta(delta) })}
        </p>
      )}

      <div className="profile-card__body">
        {detail.countries.length > 0 && (
          <section className="profile-section">
            <h3>{t("profile.distribution")}</h3>
            <div className="country-grid">
              {detail.countries.slice(0, 8).map((country) => (
                <button
                  key={country.code}
                  type="button"
                  className="country-tile"
                  onClick={() => onCountry(country.code)}
                >
                  <span className="country-tile__code">{country.code}</span>
                  <span className="country-tile__name">{country.name}</span>
                  <span className="country-tile__count">{formatNumber(country.occurrences)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {detail.habitat && (
          <section className="profile-section">
            <h3>{t("profile.habitat")}</h3>
            <p className="profile-copy">{detail.habitat}</p>
          </section>
        )}

        {detail.threats.length > 0 && (
          <section className="profile-section">
            <h3>{t("profile.mainThreats")}</h3>
            <ol className="threat-list">
              {detail.threats.map((threat) => (
                <li key={threat.label}>
                  <span>{threat.label}</span>
                  {threat.severity && <small>{threat.severity}</small>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {detail.changes.length > 0 && (
          <section className="profile-section">
            <h3>{t("profile.history")}</h3>
            <ul className="change-list">
              {detail.changes.slice(0, 3).map((change, index) => (
                <li key={`${change.created_at}-${index}`}>
                  <strong>{t(`profile.reason.${change.reason}`)}</strong>
                  <span>
                    {change.old_category ?? "—"} → {change.new_category ?? "—"} ·{" "}
                    {timeAgo(change.created_at, lang)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="profile-links">
          <a href={`/species/${detail.id}/`}>
            {t("profile.citable")} <ArrowUpRight size={12} />
          </a>
          {detail.gbifKey && (
            <a href={`https://www.gbif.org/species/${detail.gbifKey}`} target="_blank" rel="noreferrer">
              {t("profile.gbif")} <ExternalLink size={12} />
            </a>
          )}
          {detail.imageSourceUrl && (
            <a href={detail.imageSourceUrl} target="_blank" rel="noreferrer">
              {t("profile.imageSource")} <ExternalLink size={12} />
            </a>
          )}
          <a
            href={`https://www.iucnredlist.org/search?query=${encodeURIComponent(detail.scientificName)}`}
            target="_blank"
            rel="noreferrer"
          >
            {t("profile.iucn")} <ExternalLink size={12} />
          </a>
        </div>

        {detail.imageCredit && (
          <p className="profile-credit">
            {t("profile.photo", { credit: detail.imageCredit })}
            {detail.imageLicense ? ` · ${detail.imageLicense}` : ""}
          </p>
        )}
      </div>
    </aside>
  );
}
