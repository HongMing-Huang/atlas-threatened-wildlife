import { Link } from "react-router-dom";
import {
  BookOpen,
  Database,
  GitCompareArrows,
  Globe2,
  HeartHandshake,
  Leaf,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../lib/api";
import { timeAgo } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useApi, useLiveSync } from "../lib/useApi";

export type ShellSection = "explorer" | "rankings" | "changes" | "method" | "data";

const NAV: Array<{ key: ShellSection; to: string; label: string; icon: ReactNode }> = [
  { key: "explorer", to: "/", label: "Explorer", icon: <Globe2 size={17} /> },
  { key: "rankings", to: "/rankings", label: "Rankings", icon: <TrendingUp size={17} /> },
  { key: "changes", to: "/changes", label: "Changes", icon: <GitCompareArrows size={17} /> },
  { key: "method", to: "/method", label: "Method", icon: <BookOpen size={17} /> },
  { key: "data", to: "/data", label: "Data", icon: <Database size={17} /> },
];

interface AtlasShellProps {
  active: ShellSection;
  children: ReactNode;
  wide?: boolean;
}

export function AtlasShell({ active, children, wide }: AtlasShellProps) {
  const { lang, setLang, t } = useI18n();
  const sync = useApi((signal) => api.syncStatus(signal), []);
  useLiveSync(() => sync.reload());

  const latest = sync.data?.latest;
  const statusText =
    latest?.status === "snapshot"
      ? t("sync.snapshot", { time: timeAgo(latest.finishedAt ?? latest.startedAt, lang) })
      : latest?.status === "success"
        ? t("sync.live", { time: timeAgo(latest.finishedAt, lang) })
        : latest
          ? t("sync.last", {
              status: latest.status,
              time: timeAgo(latest.finishedAt ?? latest.startedAt, lang),
            })
          : t("sync.connecting");

  return (
    <div className="shell">
      <header className="shell-header">
        <Link to="/" className="brand" aria-label="Atlas home">
          <span className="brand-mark">
            <Leaf size={17} />
          </span>
          <span className="brand-text">
            <strong>Atlas</strong>
            <small>{t("brand.tagline")}</small>
          </span>
        </Link>

        <nav className="shell-nav" aria-label="Main navigation">
          {NAV.map((item) => (
            <Link
              key={item.key}
              to={item.to}
              className={`shell-nav__link ${active === item.key ? "is-active" : ""}`}
            >
              {item.icon}
              <span>{t(`nav.${item.key}`)}</span>
            </Link>
          ))}
        </nav>

        <div className="shell-header__right">
          <div className="lang-switch" role="group" aria-label={t("lang.label")}>
            <button
              type="button"
              className={lang === "en" ? "is-active" : ""}
              onClick={() => setLang("en")}
            >
              EN
            </button>
            <button
              type="button"
              className={lang === "zh" ? "is-active" : ""}
              onClick={() => setLang("zh")}
            >
              中文
            </button>
          </div>
          <Link to="/method#mission" className="mission-chip">
            <HeartHandshake size={14} />
            {t("mission.chip")}
          </Link>
          <div className="shell-live" title={statusText}>
            <span className={`live-dot ${latest?.status === "success" ? "is-live" : ""}`} />
            <span className="shell-live__text">{statusText}</span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => sync.reload()}
              aria-label={t("sync.refresh")}
            >
              <RefreshCw size={14} className={sync.loading ? "spin" : ""} />
            </button>
          </div>
        </div>
      </header>

      <main className={`shell-content ${wide ? "is-wide" : ""}`}>{children}</main>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {NAV.map((item) => (
          <Link
            key={item.key}
            to={item.to}
            className={`mobile-nav__item ${active === item.key ? "is-active" : ""}`}
          >
            {item.icon}
            <span>{t(`nav.${item.key}`)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
