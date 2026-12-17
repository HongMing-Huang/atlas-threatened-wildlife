import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  BookOpen,
  Database,
  GitCompareArrows,
  GraduationCap,
  HeartHandshake,
  Megaphone,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AtlasShell } from "../components/AtlasShell";
import { api } from "../lib/api";
import { formatNumber } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useApi } from "../lib/useApi";
import { useSeo } from "../lib/seo";

const SOURCES = [
  {
    name: "GBIF",
    role: "Taxonomy backbone, occurrence counts, country distribution, representative coordinates and licensed media.",
    roleZh: "分类主干、观测数量、国家分布、代表性坐标与授权媒体。",
    license: "Occurrence records: dataset-level CC0 / CC BY / CC BY-NC. Media keeps its own license.",
    licenseZh: "观测记录：数据集级 CC0 / CC BY / CC BY-NC；媒体沿用自身许可证。",
    url: "https://www.gbif.org",
  },
  {
    name: "Wikidata (P141)",
    role: "Open conservation-status mirror used when no IUCN API token is configured.",
    roleZh: "未配置 IUCN API 令牌时使用的开放保护等级镜像。",
    license: "CC0. Values are community-maintained and may lag the latest IUCN assessment.",
    licenseZh: "CC0。数值由社区维护，可能落后于最新 IUCN 评估。",
    url: "https://www.wikidata.org/wiki/Property:P141",
  },
  {
    name: "IUCN Red List API",
    role: "Authoritative global assessments when an API token is configured; otherwise the pipeline falls back to Wikidata P141.",
    roleZh: "配置 API 令牌后使用权威全球评估；否则管线回退到 Wikidata P141。",
    license: "IUCN Terms of Use; non-commercial conservation use, attribution and citation required.",
    licenseZh: "IUCN 使用条款；仅限非商业保护用途，需署名与引用。",
    url: "https://api.iucnredlist.org",
  },
  {
    name: "Wikimedia Commons",
    role: "Fallback species photos through Wikidata P18, with author and license metadata.",
    roleZh: "通过 Wikidata P18 回退获取物种图片，并附带作者与许可证信息。",
    license: "Per-file CC0 / CC BY / CC BY-SA; attribution is shown on each profile.",
    licenseZh: "逐文件 CC0 / CC BY / CC BY-SA；每个档案都会展示署名。",
    url: "https://commons.wikimedia.org",
  },
  {
    name: "iNaturalist (via GBIF)",
    role: "Most still images used in species profiles.",
    roleZh: "物种档案中使用的大部分静态图片。",
    license: "Per-image CC0 / CC BY / CC BY-SA / CC BY-NC; attribution shown on each profile.",
    licenseZh: "逐图 CC0 / CC BY / CC BY-SA / CC BY-NC；每个档案都会展示署名。",
    url: "https://www.inaturalist.org",
  },
];

const REASONS: Array<[string, string, string, string]> = [
  [
    "Source upgrade",
    "来源升级",
    "The curated baseline category was replaced by a live source (Wikidata or IUCN).",
    "人工基准等级被实时数据源（Wikidata 或 IUCN）替换。",
  ],
  [
    "Source change",
    "来源变更",
    "Two live sources disagree or the active source changed between releases.",
    "两个实时来源不一致，或版本之间启用的来源发生变化。",
  ],
  [
    "Reassessment",
    "重新评估",
    "The same source reported a different category.",
    "同一来源报告了不同的等级。",
  ],
  [
    "New in catalog",
    "新收录",
    "A species appears in a release for the first time.",
    "某个物种首次出现在版本中。",
  ],
  [
    "Removed from catalog",
    "移出目录",
    "A species is no longer part of a release.",
    "某个物种不再属于该版本。",
  ],
];

export function MethodPage() {
  const { t, tr } = useI18n();
  useSeo({
    title: "Methodology — how Atlas sources and checks threatened species data",
    description:
      "How Atlas builds its species snapshot: GBIF occurrences, Wikidata P141 and IUCN Red List status, country ranges, data checks, licences and known limits.",
    path: "/method",
  });
  const meta = useApi((signal) => api.meta(signal), []);
  const points = useApi((signal) => api.points({}, signal), []);

  return (
    <AtlasShell active="method" wide>
      <div className="page-scroll">
        <header className="page-head">
          <div>
            <span className="eyebrow">{tr("Method & data", "方法与数据")}</span>
            <h1>{tr("Every number resolves to a release and a source.", "每个数字都能追溯到版本与来源。")}</h1>
            <p>
              {tr(
                "Atlas is a threatened-species monitor, not an encyclopedia. It tracks a fixed catalog of species, refreshes open occurrence data, and publishes immutable releases that rankings, profiles and change logs all resolve against.",
                "Atlas 是一个受威胁物种监测器，而不是百科全书。它跟踪固定的物种目录，持续刷新开放观测数据，并发布不可变版本，排行、档案与变化记录都以该版本为准。",
              )}
            </p>
          </div>
        </header>

        <section className="mission-hero" id="mission">
          <div className="mission-hero__copy">
            <span className="eyebrow">
              <HeartHandshake size={12} /> {t("mission.chip")}
            </span>
            <h2>
              {tr(
                "Conservation evidence should be visible, verifiable, and free.",
                "保护证据应当可见、可验证，并且免费。",
              )}
            </h2>
            <p>
              {tr(
                "Atlas is built for the people who explain, teach and defend biodiversity: classrooms, local NGOs, student clubs and citizen reviewers. The data is open, the interface is readable, and every claim keeps a route back to its source.",
                "Atlas 为讲解、教学与守护生物多样性的人而建：课堂、本地公益组织、学生社团与公民审阅者。数据开放、界面易读，每条结论都保留回到来源的路径。",
              )}
            </p>
            <div className="mission-actions">
              <Link to="/" className="btn btn--outline">
                {tr("Explore the living map", "探索动态地图")} <ArrowUpRight size={14} />
              </Link>
              <Link to="/changes" className="btn btn--ghost">
                {tr("See what changed", "查看变化")}
              </Link>
            </div>
          </div>
          <div className="mission-stats">
            <div>
              <strong>{formatNumber(meta.data?.tracked ?? 0)}</strong>
              <span>{tr("species in tracked catalog", "收录目录物种")}</span>
            </div>
            <div>
              <strong>{formatNumber(meta.data?.total ?? 0)}</strong>
              <span>{tr("published in latest release", "最新版本已发布")}</span>
            </div>
            <div>
              <strong>{meta.data?.countries.length ?? 0}</strong>
              <span>{tr("countries with records", "有记录的国家")}</span>
            </div>
            <div>
              <strong>{formatNumber(points.data?.points.length ?? 0)}</strong>
              <span>{tr("georeferenced GBIF points", "带地理坐标的 GBIF 点")}</span>
            </div>
          </div>
        </section>

        <div className="mission-grid">
          <article className="mission-card">
            <GraduationCap size={18} />
            <h3>{tr("For classrooms", "面向课堂")}</h3>
            <p>
              {tr(
                "Pick a country, open a species profile, and use the share link to hand students a versioned evidence trail instead of a screenshot.",
                "选择一个国家、打开物种档案，用分享链接把带版本的证据链交给学生，而不是一张截图。",
              )}
            </p>
          </article>
          <article className="mission-card">
            <Megaphone size={18} />
            <h3>{tr("For local campaigns", "面向本地行动")}</h3>
            <p>
              {tr(
                "Regional urgency comes from recorded threatened species, not popularity. It gives a campaign a defensible starting point and a source list.",
                "地区紧迫度来自已记录的受威胁物种，而不是热度。它为行动提供可辩护的起点与来源清单。",
              )}
            </p>
          </article>
          <article className="mission-card">
            <Users size={18} />
            <h3>{tr("For citizen reviewers", "面向公民审阅者")}</h3>
            <p>
              {tr(
                "Names, status sources, occurrence counts and image licenses are visible. Corrections enter a review path instead of silently changing a number.",
                "名称、等级来源、观测数量与图片许可证全部可见。更正会进入审核流程，而不是悄悄改掉一个数字。",
              )}
            </p>
          </article>
        </div>

        <div className="mission-advantages">
          <article>
            <h3>{tr("What makes Atlas different", "Atlas 的不同之处")}</h3>
            <ul>
              <li>
                {tr(
                  "Open pipeline: GBIF occurrences, Wikidata status, optional IUCN API.",
                  "开放管线：GBIF 观测、Wikidata 等级，可选 IUCN API。",
                )}
              </li>
              <li>
                {tr(
                  "Every view is tied to an immutable release, so a shared link never drifts.",
                  "所有视图都绑定不可变版本，分享链接不会漂移。",
                )}
              </li>
              <li>
                {tr(
                  "No black-box risk score: urgency is 3×CR + 2×EN + 1×VU.",
                  "没有黑盒风险评分：紧迫度 = 3×CR + 2×EN + 1×VU。",
                )}
              </li>
              <li>
                {tr(
                  "No paywall and no account needed to read, verify or share.",
                  "阅读、验证与分享都不需要付费或注册。",
                )}
              </li>
              <li>
                {tr(
                  "Low-bandwidth path: the same data is available as lists and tables.",
                  "低带宽友好：同样的数据也以列表和表格提供。",
                )}
              </li>
              <li>
                {tr(
                  "Sensitive locations are reduced to representative sampled points.",
                  "敏感地点会降级为代表性采样点。",
                )}
              </li>
            </ul>
          </article>
          <article>
            <h3>{tr("What we deliberately avoid", "我们刻意避免")}</h3>
            <ul>
              <li>{tr("Publishing exact coordinates for sensitive species.", "公开敏感物种的精确坐标。")}</li>
              <li>{tr("Turning occurrence records into population estimates.", "把观测记录当作种群数量估计。")}</li>
              <li>
                {tr(
                  "Inventing threats or conservation actions when a source is missing.",
                  "在缺少来源时编造威胁或保护行动。",
                )}
              </li>
              <li>
                {tr(
                  "Ranking animals by fame, clicks or an unexplainable AI score.",
                  "按名气、点击量或无法解释的 AI 评分给动物排名。",
                )}
              </li>
            </ul>
          </article>
        </div>

        <div className="method-grid">
          <section className="method-card method-card--wide">
            <h2>
              <Database size={18} /> {tr("Data sources", "数据来源")}
            </h2>
            <div className="source-table">
              {SOURCES.map((source) => (
                <div className="source-row" key={source.name}>
                  <div>
                    <strong>{source.name}</strong>
                    <a href={source.url} target="_blank" rel="noreferrer">
                      {tr("Open", "打开")} <ArrowUpRight size={12} />
                    </a>
                  </div>
                  <p>{tr(source.role, source.roleZh)}</p>
                  <small>{tr(source.license, source.licenseZh)}</small>
                </div>
              ))}
            </div>
            <p className="method-footnote">
              {tr(
                "IUCN citation: “IUCN 2026. IUCN Red List of Threatened Species. Version 2026-2.” Red List categories are shown with attribution and links to the source assessment.",
                "IUCN 引用：“IUCN 2026. IUCN Red List of Threatened Species. Version 2026-2.” 红色名录等级均附署名与来源评估链接。",
              )}
            </p>
          </section>

          <section className="method-card">
            <h2>
              <GitCompareArrows size={18} /> {tr("Release model", "版本模型")}
            </h2>
            <p>
              {tr(
                "A sync fetches every tracked species, writes a new release, and stores per-species members with status, records, countries and image attribution. The previous release is never mutated, so a shared link keeps its version.",
                "每次同步会抓取所有收录物种，写入新版本，并保存每个物种的等级、记录、国家与图片署名。旧版本永不被修改，分享链接会保留其版本。",
              )}
            </p>
            <p>
              {tr(
                "Category changes are diffed into explicit change items with an evidence link. Occurrence-count drift is stored on each member and summarised, but it does not create a change row.",
                "等级变化会被拆成带证据链接的明确条目。记录数量波动会保存在成员上并汇总，但不会生成变化条目。",
              )}
            </p>
          </section>

          <section className="method-card">
            <h2>
              <ShieldCheck size={18} /> {tr("Scoring rules", "评分规则")}
            </h2>
            <p>
              {tr(
                "Regional urgency is the weighted sum of threatened species recorded in that country:",
                "地区紧迫度是该国已记录受威胁物种的加权和：",
              )}
              <strong> 3×CR + 2×EN + 1×VU</strong>
              {tr(". No area normalisation in this version.", "。本版本不做面积归一化。")}
            </p>
            <p>
              {tr(
                "Species rankings sort by conservation weight, then observed GBIF records. Popularity, browsing volume and AI scores are never used.",
                "物种排行先按保护权重、再按 GBIF 观测记录排序；从不使用热度、浏览量或 AI 评分。",
              )}
            </p>
          </section>

          <section className="method-card method-card--wide">
            <h2>{tr("Change reasons", "变化原因")}</h2>
            <div className="reason-table">
              {REASONS.map(([enLabel, zhLabel, enText, zhText]) => (
                <div key={enLabel}>
                  <strong>{tr(enLabel, zhLabel)}</strong>
                  <span>{tr(enText, zhText)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="method-card">
            <h2>
              <BookOpen size={18} /> {tr("Sync cadence", "同步节奏")}
            </h2>
            <p>
              {tr(
                "The API runs a scheduled sync (default: every 6 hours) and exposes a curator endpoint for manual runs. Each run reports request counts, failures and duration in the sync status. The explorer receives a server-sent event when a run finishes.",
                "API 会按计划同步（默认每 6 小时），并提供策展人手动触发接口。每次运行都会在同步状态中报告请求数、失败数与耗时。运行结束时，探索页会收到服务器推送事件。",
              )}
            </p>
            <p>
              {tr(
                "A hosted deployment can serve a frozen snapshot with the same URLs, marked “Read-only snapshot”.",
                "托管部署可以用相同 URL 提供冻结快照，并标记为“只读快照”。",
              )}
            </p>
          </section>

          <section className="method-card">
            <h2>{tr("Known limits", "已知限制")}</h2>
            <ul>
              <li>
                {tr(
                  "GBIF occurrence records are evidence of recorded presence, not population size.",
                  "GBIF 观测记录证明的是被记录到的分布，而非种群规模。",
                )}
              </li>
              <li>
                {tr(
                  "Wikidata status can lag the latest IUCN assessment; the IUCN token is preferred.",
                  "Wikidata 等级可能落后于最新 IUCN 评估；优先使用 IUCN 令牌。",
                )}
              </li>
              <li>
                {tr(
                  "Curated threat summaries cover the original 50 species; newly discovered species show an empty threat panel until an IUCN token imports official classifications.",
                  "人工整理的威胁摘要覆盖最初的 50 个物种；新发现物种在 IUCN 令牌导入官方分类前会显示空的威胁面板。",
                )}
              </li>
              <li>
                {tr(
                  "Coordinates are sampled representative points, not exact sensitive locations.",
                  "坐标是代表性采样点，而非精确的敏感位置。",
                )}
              </li>
              <li>
                {tr(
                  "IUCN data must not be redistributed publicly without written permission.",
                  "未经书面许可，不得公开再分发 IUCN 数据。",
                )}
              </li>
            </ul>
          </section>

          <section className="method-card method-card--wide">
            <h2>{tr("API surface", "API 接口")}</h2>
            <div className="api-grid">
              {(
                [
                  ["GET /api/meta", "Release, status mix, taxa, countries, licenses, sync state.", "版本、等级构成、类群、国家、许可证、同步状态。"],
                  ["GET /api/species", "Filtered catalog with pagination.", "支持筛选与分页的目录。"],
                  ["GET /api/species/:id", "Profile, threats, countries, history.", "档案、威胁、国家、历史。"],
                  ["GET /api/regions", "Country urgency and top species.", "国家紧迫度与代表物种。"],
                  ["GET /api/points", "Sampled GBIF points for the global dot field.", "用于全球光点场的采样 GBIF 坐标。"],
                  ["GET /api/leaderboard", "Region, species or taxon ranking.", "地区、物种或类群排行。"],
                  ["GET /api/comparison", "Category changes between two releases.", "两个版本之间的等级变化。"],
                  ["GET /api/events", "SSE stream for sync completion.", "同步完成的 SSE 事件流。"],
                  ["POST /api/sync", "Curator-only manual sync (bearer token).", "仅策展人可用的手动同步（Bearer 令牌）。"],
                ] as const
              ).map(([endpoint, en, zh]) => (
                <div key={endpoint}>
                  <code>{endpoint}</code>
                  <span>{tr(en, zh)}</span>
                </div>
              ))}
            </div>
            <p className="method-footnote">
              {tr(
                "Write endpoints are disabled unless ATLAS_ADMIN_TOKEN is configured. Contributions require a source URL and are reviewed before they can affect a release.",
                "除非配置 ATLAS_ADMIN_TOKEN，否则写入接口不可用。贡献必须提供来源链接，并在审核通过后才能影响版本。",
              )}
            </p>
          </section>
        </div>

        <div className="page-footnote">
          <span>
            {tr(
              "Want to verify a claim? Open a species profile and use its source links.",
              "想验证某个结论？打开物种档案并使用其中的来源链接。",
            )}
          </span>
          <Link to="/changes">
            {tr("Browse release changes", "浏览版本变化")} <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </AtlasShell>
  );
}
