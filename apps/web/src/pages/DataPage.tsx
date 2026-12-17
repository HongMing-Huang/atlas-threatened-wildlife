import { useState } from "react";
import {
  AlertTriangle,
  Database,
  Download,
  ExternalLink,
  GitCompareArrows,
  Image as ImageIcon,
  Radio,
} from "lucide-react";
import { AtlasShell } from "../components/AtlasShell";
import { api, type SpeciesItem } from "../lib/api";
import { downloadText, releaseFilename, toCsv } from "../lib/csv";
import {
  categoryBg,
  categoryColor,
  formatDate,
  formatNumber,
  percent,
  timeAgo,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useApi } from "../lib/useApi";
import { useSeo } from "../lib/seo";

const CSV_COLUMNS = [
  "release",
  "id",
  "name_en",
  "name_zh",
  "scientific_name",
  "category",
  "category_source",
  "category_source_url",
  "occurrence_count",
  "country_count",
  "gbif_key",
  "image_url",
  "image_license",
  "image_source_url",
];

export function DataPage() {
  const { lang, t, tr } = useI18n();
  useSeo({
    title: "Open data — download threatened species records | Atlas",
    description:
      "Download the current Atlas threatened species snapshot as CSV, inspect coverage and data-quality notes, and check the licence of every underlying source.",
    path: "/data",
  });
  const meta = useApi((signal) => api.meta(signal), [], { pollMs: 120_000 });
  const releases = useApi((signal) => api.releases(signal), []);
  const [catalogOrigin, setCatalogOrigin] = useState<"" | "curated" | "discovered">("");
  const catalog = useApi(
    (signal) => api.catalog({ origin: catalogOrigin }, signal),
    [catalogOrigin],
  );
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const release = meta.data?.release ?? null;
  const total = meta.data?.total ?? 0;
  const sources = meta.data?.sources ?? {};
  const sourceTotal = Object.values(sources).reduce((sum, value) => sum + value, 0) || 1;
  const imageCount = (meta.data?.licenses ?? []).reduce((sum, entry) => sum + entry.count, 0);
  const latest = meta.data?.sync.latest;

  async function exportCsv() {
    setExporting(true);
    setExportStatus(null);
    try {
      const catalog = await api.species({ limit: 500 });
      const rows = catalog.items.map((item: SpeciesItem) => ({
        release: catalog.release?.id ?? "",
        id: item.id,
        name_en: item.nameEn,
        name_zh: item.nameZh,
        scientific_name: item.scientificName,
        category: item.category,
        category_source: item.categorySource,
        category_source_url: item.categorySourceUrl ?? "",
        occurrence_count: item.occurrenceCount,
        country_count: item.countryCount,
        gbif_key: item.gbifKey ?? "",
        image_url: item.image ?? "",
        image_license: item.imageLicense ?? "",
        image_source_url: item.imageSourceUrl ?? "",
      }));
      downloadText(releaseFilename(catalog.release?.id), toCsv(rows, CSV_COLUMNS));
      setExportStatus(
        tr(
          `Downloaded ${rows.length} species from ${catalog.release?.id ?? "the release"}`,
          `已从 ${catalog.release?.id ?? "该版本"} 下载 ${rows.length} 个物种`,
        ),
      );
    } catch (error) {
      setExportStatus(error instanceof Error ? error.message : tr("Export failed", "导出失败"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <AtlasShell active="data" wide>
      <div className="page-scroll">
        <header className="page-head">
          <div>
            <span className="eyebrow">{tr("Data quality", "数据质量")}</span>
            <h1>
              {tr(
                "Know what is complete, what is missing, and what you may reuse.",
                "清楚哪些完整、哪些缺失，以及哪些可以复用。",
              )}
            </h1>
            <p>
              {tr(
                "A public-interest dataset should show its own gaps. This page exposes release history, source mix, image coverage, sync health and a reusable CSV manifest.",
                "公益数据集应当展示自身的缺口。本页公开版本历史、来源构成、图片覆盖、同步健康度以及可复用的 CSV 清单。",
              )}
            </p>
          </div>
          <div className="page-head__meta">
            <span>{release ? release.id : tr("No release", "暂无发布")}</span>
            <span>{release ? formatDate(release.publishedAt) : ""}</span>
          </div>
        </header>

        <section className="summary-strip" aria-label={tr("Data summary", "数据摘要")}>
          <div className="summary-card">
            <span className="eyebrow">{tr("Published species", "已发布物种")}</span>
            <strong>{formatNumber(total)}</strong>
            <small>{tr(`${meta.data?.tracked ?? 0} in tracked catalog`, `收录目录共 ${meta.data?.tracked ?? 0} 个`)}</small>
          </div>
          <div className="summary-card">
            <span className="eyebrow">{tr("Countries with records", "有记录的国家")}</span>
            <strong>{meta.data?.countries.length ?? 0}</strong>
            <small>{tr("GBIF occurrence facets", "GBIF 观测分面")}</small>
          </div>
          <div className="summary-card">
            <span className="eyebrow">{tr("Licensed photos", "授权图片")}</span>
            <strong>{formatNumber(imageCount)}</strong>
            <small>{tr("per-image license shown in profiles", "每张图片的许可证显示在档案中")}</small>
          </div>
          <div className="summary-card">
            <span className="eyebrow">{tr("Releases", "版本")}</span>
            <strong>{releases.data?.items.length ?? 0}</strong>
            <small>{tr("immutable, shareable snapshots", "不可变、可分享的快照")}</small>
          </div>
        </section>

        <div className="method-grid">
          <section className="method-card">
            <h2>
              <GitCompareArrows size={17} /> {tr("Release history", "版本历史")}
            </h2>
            <div className="release-table">
              {(releases.data?.items ?? []).slice(0, 8).map((item) => (
                <div className="release-table__row" key={item.id}>
                  <div>
                    <strong>{item.id}</strong>
                    <span>
                      {formatDate(item.publishedAt)} · {item.status} ·{" "}
                      {tr(`${item.speciesCount} species`, `${item.speciesCount} 个物种`)}
                    </span>
                  </div>
                  <div className="release-table__meta">
                    <span>{tr(`${formatNumber(item.requestCount)} calls`, `${formatNumber(item.requestCount)} 次调用`)}</span>
                    <span>{tr(`${item.changes ?? 0} changes`, `${item.changes ?? 0} 项变化`)}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="method-card">
            <h2>
              <Database size={17} /> {tr("Status sources", "等级来源")}
            </h2>
            <div className="status-mix">
              {Object.entries(sources).map(([source, count]) => (
                <div className="status-mix__row" key={source}>
                  <span className="status-mix__label status-mix__label--wide">{source}</span>
                  <span className="status-mix__track">
                    <i style={{ width: `${percent(count, sourceTotal)}%` }} />
                  </span>
                  <span className="status-mix__count">{count}</span>
                </div>
              ))}
            </div>
            <p className="method-footnote">
              {tr(
                "Wikidata is CC0. GBIF occurrence records keep their dataset licenses. An IUCN API token switches the status source to the authoritative Red List.",
                "Wikidata 为 CC0。GBIF 观测记录沿用各自数据集许可证。配置 IUCN API 令牌后，等级来源会切换为权威的红色名录。",
              )}
            </p>
          </section>

          <section className="method-card">
            <h2>
              <ExternalLink size={17} /> {tr("Official APIs", "官方 API")}
            </h2>
            <div className="sync-table">
              <div>
                <span>GBIF</span>
                <strong>{meta.data?.official?.gbif === "live" ? tr("Live", "实时") : "—"}</strong>
              </div>
              <div>
                <span>Wikidata P141</span>
                <strong>{meta.data?.official?.wikidata === "live" ? tr("Live", "实时") : "—"}</strong>
              </div>
              <div>
                <span>IUCN Red List</span>
                <strong>
                  {meta.data?.official?.iucn === "configured"
                    ? tr("Token configured", "令牌已配置")
                    : tr("Token not set", "未设置令牌")}
                </strong>
              </div>
              <div>
                <span>Wikimedia Commons</span>
                <strong>{meta.data?.official?.commons === "live" ? tr("Live", "实时") : "—"}</strong>
              </div>
            </div>
            <p className="method-footnote">
              {tr(
                "GBIF supplies taxonomy, occurrence counts and distribution points. Wikidata P141 supplies conservation status until an IUCN token is configured. Commons supplies licensed images.",
                "GBIF 提供分类、观测数量与分布点。在配置 IUCN 令牌前，保护等级来自 Wikidata P141。Commons 提供授权图片。",
              )}{" "}
              <a
                href="https://www.iucnredlist.org/account/api_token"
                target="_blank"
                rel="noreferrer"
              >
                {tr("Get an IUCN API token", "获取 IUCN API 令牌")} <ExternalLink size={11} />
              </a>{" "}
              {tr(
                "(free for non-commercial conservation use) and set IUCN_API_TOKEN on the sync process.",
                "（非商业保护用途免费），并在同步进程中设置 IUCN_API_TOKEN。",
              )}
            </p>
          </section>

          <section className="method-card">
            <h2>
              <ImageIcon size={17} /> {tr("Status mix", "等级构成")}
            </h2>
            <div className="status-mix">
              {["CR", "EN", "VU", "EW", "NT", "LC"].map((category) => {
                const count = meta.data?.categories[category] ?? 0;
                if (!count) return null;
                return (
                  <div className="status-mix__row" key={category}>
                    <span
                      className="status-mix__label"
                      style={{
                        background: categoryBg(category),
                        color: categoryColor(category),
                      }}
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
            <p className="method-footnote">
              {(["CR", "EN", "VU"] as const)
                .map((category) => `${category} ${t(`category.${category}`)}`)
                .join(" · ")}
            </p>
          </section>

          <section className="method-card">
            <h2>
              <Radio size={17} /> {tr("Sync health", "同步健康度")}
            </h2>
            {latest ? (
              <div className="sync-table">
                <div>
                  <span>{tr("Last run", "最近运行")}</span>
                  <strong>{latest.status}</strong>
                </div>
                <div>
                  <span>{tr("Trigger", "触发方式")}</span>
                  <strong>{latest.trigger}</strong>
                </div>
                <div>
                  <span>{tr("Finished", "完成时间")}</span>
                  <strong>{timeAgo(latest.finishedAt ?? latest.startedAt, lang)}</strong>
                </div>
                <div>
                  <span>{tr("Duration", "耗时")}</span>
                  <strong>{latest.durationMs ? `${Math.round(latest.durationMs / 1000)}s` : "—"}</strong>
                </div>
                <div>
                  <span>{tr("Species ok / failed", "物种成功 / 失败")}</span>
                  <strong>
                    {latest.speciesOk} / {latest.speciesFailed}
                  </strong>
                </div>
                <div>
                  <span>{tr("Source requests", "来源请求数")}</span>
                  <strong>{formatNumber(latest.requestCount)}</strong>
                </div>
              </div>
            ) : (
              <p className="method-footnote">{tr("No sync run recorded yet.", "暂无同步记录。")}</p>
            )}
            {latest?.status === "failed" && (
              <div className="data-warning">
                <AlertTriangle size={14} />
                <span>
                  {latest.error ?? tr("The last sync failed.", "最近一次同步失败。")}{" "}
                  {tr(
                    "The last published release stays available; retries run automatically while the API is up.",
                    "上一发布版本仍然可用；API 运行期间会自动重试。",
                  )}
                </span>
              </div>
            )}
          </section>

          <section className="method-card method-card--wide">
            <h2>
              <Database size={17} />{" "}
              {tr(
                `Tracked catalog (${meta.data?.tracked ?? 0})`,
                `收录目录（${meta.data?.tracked ?? 0}）`,
              )}
            </h2>
            <div className="catalog-head">
              <p className="method-footnote">
                {tr(
                  "The catalog is broader than the latest published release. Curated species have verified occurrence snapshots; discovered species wait for the next successful source sync.",
                  "目录范围大于最新发布版本。人工收录物种已有经验证的观测快照；新发现物种需等待下一次成功的数据源同步。",
                )}
              </p>
              <div className="chips" role="group" aria-label={tr("Catalog origin", "目录来源")}>
                <button
                  type="button"
                  className={`chip ${catalogOrigin === "" ? "is-active" : ""}`}
                  onClick={() => setCatalogOrigin("")}
                >
                  {tr("All", "全部")}
                </button>
                <button
                  type="button"
                  className={`chip ${catalogOrigin === "curated" ? "is-active" : ""}`}
                  onClick={() => setCatalogOrigin("curated")}
                >
                  {tr("Curated", "人工收录")}
                </button>
                <button
                  type="button"
                  className={`chip ${catalogOrigin === "discovered" ? "is-active" : ""}`}
                  onClick={() => setCatalogOrigin("discovered")}
                >
                  {tr("Discovered", "自动发现")}
                </button>
              </div>
            </div>
            <div className="catalog-table">
              {catalog.data?.items.map((item) => (
                <div className="catalog-row" key={item.id}>
                  <span
                    className="pill"
                    style={{
                      background: categoryBg(item.category_hint),
                      color: categoryColor(item.category_hint),
                    }}
                  >
                    {item.category_hint}
                  </span>
                  <strong>
                    {item.name_en && item.name_en !== item.scientific_name
                      ? item.name_en
                      : item.scientific_name}
                  </strong>
                  <span className="catalog-row__sci">
                    {item.name_en && item.name_en !== item.scientific_name
                      ? item.scientific_name
                      : ""}
                  </span>
                  <span className="catalog-row__meta">
                    {item.origin}
                    {item.gbif_key ? ` · GBIF ${item.gbif_key}` : ""}
                  </span>
                </div>
              ))}
              {catalog.loading && (
                <p className="board-empty">{tr("Loading catalog…", "加载目录中…")}</p>
              )}
            </div>
            <p className="method-footnote">
              {tr(
                `${catalog.data?.total ?? 0} entries in this filter. Entries without a published snapshot are intentionally excluded from the globe and rankings.`,
                `当前筛选共 ${catalog.data?.total ?? 0} 条。无已发布快照的条目不会出现在地球与排行中。`,
              )}
            </p>
          </section>

          <section className="method-card method-card--wide">
            <h2>
              <Download size={17} /> {tr("Open download", "开放下载")}
            </h2>
            <div className="download-row">
              <div>
                <strong>{tr("Species manifest · CSV", "物种清单 · CSV")}</strong>
                <p>
                  {tr(
                    "One row per published species with category, source URL, occurrence count, country count, GBIF key and image license. Pin the release id in your slides, lesson plan or campaign brief.",
                    "每个已发布物种一行，包含等级、来源链接、观测数、国家数、GBIF 标识与图片许可证。可在幻灯片、教案或活动简报中固定版本号。",
                  )}
                </p>
              </div>
              <button type="button" className="btn btn--outline" onClick={exportCsv} disabled={exporting}>
                <Download size={14} />
                {exporting ? tr("Preparing…", "准备中…") : tr("Download CSV", "下载 CSV")}
              </button>
            </div>
            {exportStatus && <p className="method-footnote">{exportStatus}</p>}
            <p className="method-footnote">
              {tr(
                `Reuse with attribution: “Atlas release ${release?.id ?? "—"} · GBIF occurrence data · Wikidata CC0 · image licenses retained”. IUCN Red List data is not included in this export unless an IUCN token is configured.`,
                `复用请注明出处：“Atlas release ${release?.id ?? "—"} · GBIF occurrence data · Wikidata CC0 · image licenses retained”。除非配置 IUCN 令牌，否则本导出不包含 IUCN 红色名录数据。`,
              )}
            </p>
            <a
              className="overview-link"
              href="https://www.gbif.org/citation-guidelines"
              target="_blank"
              rel="noreferrer"
            >
              {tr("GBIF citation guidelines", "GBIF 引用规范")} <ExternalLink size={12} />
            </a>
          </section>
        </div>
      </div>
    </AtlasShell>
  );
}
