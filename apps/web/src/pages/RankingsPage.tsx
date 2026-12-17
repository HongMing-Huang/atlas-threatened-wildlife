import { Link, useNavigate } from "react-router-dom";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { ArrowUpRight, Info } from "lucide-react";
import { AtlasShell } from "../components/AtlasShell";
import { SpeciesImage } from "../components/SpeciesImage";
import { api, type RegionBoardItem, type SpeciesBoardItem, type TaxonBoardItem } from "../lib/api";
import {
  TAXON_ORDER,
  categoryBg,
  categoryColor,
  formatDelta,
  formatNumber,
  timeAgo,
} from "../lib/format";
import { useApi, useLiveSync } from "../lib/useApi";
import { useI18n } from "../lib/i18n";
import { useSeo } from "../lib/seo";

const BOARDS = ["region", "species", "taxon"] as const;
const LEVELS = ["", "CR", "EN", "VU"] as const;

const BOARD_LABEL: Record<(typeof BOARDS)[number], { en: string; zh: string }> = {
  region: { en: "Regions", zh: "国家/地区" },
  species: { en: "Species", zh: "物种" },
  taxon: { en: "Taxa", zh: "类群" },
};

export function RankingsPage() {
  const { lang, t, tr } = useI18n();
  useSeo({
    title: "Threatened species rankings by country, species and taxon | Atlas",
    description:
      "Rankings of threatened animal species by country, taxon and conservation status, built from GBIF occurrence records and release-pinned IUCN Red List categories.",
    path: "/rankings",
  });
  const navigate = useNavigate();
  const [query, setQuery] = useQueryStates(
    {
      board: parseAsStringLiteral(BOARDS).withDefault("region"),
      level: parseAsStringLiteral(LEVELS).withDefault(""),
      taxon: parseAsString.withDefault(""),
      q: parseAsString.withDefault(""),
      release: parseAsString.withDefault(""),
    },
    { history: "replace" },
  );

  const releases = useApi((signal) => api.releases(signal), []);
  const board = useApi(
    (signal) =>
      api.leaderboard(
        {
          board: query.board,
          level: query.level,
          taxon: query.taxon,
          q: query.q,
          release: query.release,
          limit: 30,
        },
        signal,
      ),
    [query.board, query.level, query.taxon, query.q, query.release],
  );
  const regions = useApi(
    (signal) => api.regions({ level: query.level, taxon: query.taxon }, signal),
    [query.level, query.taxon],
  );

  useLiveSync(() => {
    board.reload();
    regions.reload();
    releases.reload();
  });

  const release = board.data?.release ?? null;
  const topSpeciesByRegion = new Map(
    (regions.data?.items ?? []).map((region) => [region.code, region.topSpecies]),
  );
  const maxRegionScore = Math.max(
    1,
    ...((board.data?.items as RegionBoardItem[] | undefined) ?? []).map((item) => item.score),
  );

  function openSpecies(id: string) {
    navigate(`/?species=${encodeURIComponent(id)}`);
  }

  function openCountry(code: string) {
    navigate(`/?country=${encodeURIComponent(code)}`);
  }

  return (
    <AtlasShell active="rankings" wide>
      <div className="page-scroll">
        <header className="page-head">
          <div>
            <span className="eyebrow">{t("nav.rankings")}</span>
            <h1>{tr("Who is most urgent?", "谁最紧迫？")}</h1>
            <p>
              {tr(
                "Ranked from the published snapshot using conservation status and observed records. No popularity, browsing volume or AI scores are involved.",
                "以已发布快照为基准，依据保护等级与观测记录排序；不涉及热度、浏览量或 AI 评分。",
              )}
            </p>
          </div>
          <div className="page-head__meta">
            <span>
              {release
                ? tr(`Release ${release.id}`, `版本 ${release.id}`)
                : tr("No release", "暂无发布")}
            </span>
            <span>
              {release
                ? tr(
                    `Synced ${timeAgo(release.publishedAt, lang)}`,
                    `${timeAgo(release.publishedAt, lang)}同步`,
                  )
                : ""}
            </span>
          </div>
        </header>

        <div className="toolbar">
          <div className="segmented" role="tablist" aria-label={tr("Ranking board", "排行榜")}>
            {BOARDS.map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={query.board === value}
                className={query.board === value ? "is-active" : ""}
                onClick={() => setQuery({ board: value })}
              >
                {tr(BOARD_LABEL[value].en, BOARD_LABEL[value].zh)}
              </button>
            ))}
          </div>

          <div className="chips" role="group" aria-label={tr("Status filter", "等级筛选")}>
            <button
              type="button"
              className={`chip ${query.level === "" ? "is-active" : ""}`}
              onClick={() => setQuery({ level: "" })}
            >
              {tr("All threatened", "全部受威胁")}
            </button>
            {LEVELS.filter(Boolean).map((value) => (
              <button
                key={value}
                type="button"
                className={`chip ${query.level === value ? "is-active" : ""}`}
                onClick={() => setQuery({ level: value })}
              >
                <span className="dot" style={{ background: categoryColor(value) }} />
                {value}
              </button>
            ))}
          </div>

          <label className="select-field select-field--inline">
            <span>{t("explorer.taxonLabel")}</span>
            <select value={query.taxon} onChange={(event) => setQuery({ taxon: event.target.value })}>
              <option value="">{tr("All", "全部")}</option>
              {TAXON_ORDER.map((value) => (
                <option key={value} value={value}>
                  {t(`taxon.${value}`)}
                </option>
              ))}
            </select>
          </label>

          <label className="search-field search-field--inline">
            <span className="sr-only">{t("explorer.searchLabel")}</span>
            <input
              type="search"
              value={query.q}
              placeholder={
                query.board === "region"
                  ? tr("Country…", "国家…")
                  : tr("Species name…", "物种名称…")
              }
              onChange={(event) => setQuery({ q: event.target.value })}
            />
          </label>

          <label className="select-field select-field--inline">
            <span>{tr("Release", "版本")}</span>
            <select
              value={query.release}
              onChange={(event) => setQuery({ release: event.target.value })}
            >
              <option value="">{tr("Latest", "最新")}</option>
              {(releases.data?.items ?? [])
                .filter((item) => item.status === "published")
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
            </select>
          </label>
        </div>

        {board.error && <div className="inline-error">{board.error}</div>}

        {query.board === "region" && (
          <section className="board" aria-label={tr("Regional ranking", "地区排行")}>
            <div className="board__head">
              <span>#</span>
              <span>{tr("Region", "地区")}</span>
              <span>{tr("Composition", "构成")}</span>
              <span>{tr("Species", "物种")}</span>
              <span>{tr("Records", "记录")}</span>
              <span>{tr("Score", "得分")}</span>
            </div>
            {(board.data?.items as RegionBoardItem[] | undefined)?.map((item) => {
              return (
                <button
                  key={item.code}
                  type="button"
                  className="board-row"
                  onClick={() => openCountry(item.code)}
                >
                  <span className="board-row__rank">{String(item.rank).padStart(2, "0")}</span>
                  <span className="board-row__name">
                    <strong>{item.name}</strong>
                    <small>{item.code}</small>
                  </span>
                  <span className="composition">
                    {(["CR", "EN", "VU"] as const).map((category) =>
                      item.categories[category] ? (
                        <i
                          key={category}
                          style={{
                            width: `${(item.categories[category] / Math.max(1, item.speciesCount)) * 100}%`,
                            background: categoryColor(category),
                          }}
                          title={`${category} ${item.categories[category]}`}
                        />
                      ) : null,
                    )}
                    <span className="composition__track">
                      <i style={{ width: `${Math.min(100, (item.score / maxRegionScore) * 100)}%` }} />
                    </span>
                  </span>
                  <span className="board-row__num">
                    {item.speciesCount}
                    <small>
                      {item.categories.CR} CR · {item.categories.EN} EN · {item.categories.VU} VU
                    </small>
                  </span>
                  <span className="board-row__num">{formatNumber(item.occurrences)}</span>
                  <span className="board-row__score">{item.score}</span>
                </button>
              );
            })}
            {!board.loading && (board.data?.items.length ?? 0) === 0 && (
              <p className="board-empty">{tr("No regions match this filter.", "没有符合筛选的地区。")}</p>
            )}
            <p className="board-note">
              {tr(
                "Score = 3×CR + 2×EN + 1×VU. The underline shows score relative to the top region. Top species in the leading region:",
                "得分 = 3×CR + 2×EN + 1×VU。下划线表示相对第一名地区的得分比例。领先地区的代表物种：",
              )}{" "}
              {(topSpeciesByRegion.get((board.data?.items[0] as RegionBoardItem)?.code ?? "") ?? [])
                .slice(0, 2)
                .map((species) => species.nameEn)
                .join(", ") || "—"}
              .
            </p>
          </section>
        )}

        {query.board === "species" && (
          <section className="board board--species" aria-label={tr("Species ranking", "物种排行")}>
            <div className="board__head">
              <span>#</span>
              <span>{tr("Species", "物种")}</span>
              <span>{tr("Status", "等级")}</span>
              <span>{tr("Records", "记录")}</span>
              <span>{tr("Countries", "国家")}</span>
              <span>{tr("Threats", "威胁")}</span>
              <span>{tr("Δ records", "Δ 记录")}</span>
            </div>
            {(board.data?.items as SpeciesBoardItem[] | undefined)?.map((item) => (
              <button
                key={item.id}
                type="button"
                className="board-row"
                onClick={() => openSpecies(item.id)}
              >
                <span className="board-row__rank">{String(item.rank).padStart(2, "0")}</span>
                <span className="board-row__species">
                  <span className="board-row__thumb">
                    <SpeciesImage src={item.image} alt={item.nameEn} category={item.category} />
                  </span>
                  <span>
                    <strong>{item.nameEn}</strong>
                    <small>{item.scientificName}</small>
                  </span>
                </span>
                <span>
                  <span
                    className="pill"
                    style={{ background: categoryBg(item.category), color: categoryColor(item.category) }}
                  >
                    {item.category}
                  </span>
                </span>
                <span className="board-row__num">{formatNumber(item.occurrenceCount)}</span>
                <span className="board-row__num">{item.countryCount}</span>
                <span className="board-row__num">{item.threatCount}</span>
                <span
                  className={`board-row__delta ${
                    (item.occurrenceDelta ?? 0) > 0 ? "is-up" : (item.occurrenceDelta ?? 0) < 0 ? "is-down" : ""
                  }`}
                >
                  {item.occurrenceDelta === null ? tr("new", "新增") : formatDelta(item.occurrenceDelta)}
                </span>
              </button>
            ))}
            {!board.loading && (board.data?.items.length ?? 0) === 0 && (
              <p className="board-empty">{tr("No species match this filter.", "没有符合筛选的物种。")}</p>
            )}
            <p className="board-note">
              {tr(
                "Ordered by conservation weight, then observed records. Δ compares against the previous published release; records are GBIF occurrences, not population estimates.",
                "先按保护权重、再按观测记录排序。Δ 为与上一发布版本的对比；记录数来自 GBIF 观测，不代表种群数量。",
              )}
            </p>
          </section>
        )}

        {query.board === "taxon" && (
          <section className="board board--taxon" aria-label={tr("Taxon ranking", "类群排行")}>
            <div className="board__head">
              <span>#</span>
              <span>{tr("Group", "类群")}</span>
              <span>{tr("Composition", "构成")}</span>
              <span>{tr("Species", "物种")}</span>
              <span>{tr("Records", "记录")}</span>
            </div>
            {(board.data?.items as TaxonBoardItem[] | undefined)?.map((item) => (
              <div key={item.taxon} className="board-row board-row--static">
                <span className="board-row__rank">{String(item.rank).padStart(2, "0")}</span>
                <span className="board-row__name">
                  <strong>{t(`taxon.${item.taxon}`)}</strong>
                  <small>{item.taxon}</small>
                </span>
                <span className="composition">
                  {(["CR", "EN", "VU"] as const).map((category) =>
                    item.categories[category] ? (
                      <i
                        key={category}
                        style={{
                          width: `${(item.categories[category] / Math.max(1, item.speciesCount)) * 100}%`,
                          background: categoryColor(category),
                        }}
                        title={`${category} ${item.categories[category]}`}
                      />
                    ) : null,
                  )}
                </span>
                <span className="board-row__num">
                  {item.speciesCount}
                  <small>
                    {item.categories.CR} CR · {item.categories.EN} EN · {item.categories.VU} VU
                  </small>
                </span>
                <span className="board-row__num">{formatNumber(item.occurrences)}</span>
              </div>
            ))}
            <p className="board-note">
              {tr(
                "Taxon groups come from the GBIF backbone class; groups with only unofficial matches fall back to the curated taxon.",
                "类群依据 GBIF 主干分类；仅有非正式匹配时回退到人工审核类群。",
              )}
            </p>
          </section>
        )}

        <div className="page-footnote">
          <Info size={14} />
          <span>
            {tr(
              "All figures resolve to one published release. Share links keep the release and filters.",
              "所有数字都对应同一个已发布版本；分享链接会保留版本与筛选条件。",
            )}
          </span>
          <Link to="/changes">
            {tr("See what changed between releases", "查看版本间的变化")}{" "}
            <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </AtlasShell>
  );
}
