import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { ArrowRight, ExternalLink, GitCompareArrows, Info, Send, X } from "lucide-react";
import { AtlasShell } from "../components/AtlasShell";
import { SpeciesImage } from "../components/SpeciesImage";
import { api, type ContributionField } from "../lib/api";
import {
  categoryBg,
  categoryColor,
  formatDate,
  formatDelta,
  formatNumber,
} from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useApi, useLiveSync } from "../lib/useApi";
import { useSeo } from "../lib/seo";

const LEVELS = ["", "CR", "EN", "VU", "EW", "NT"] as const;

const CONTRIBUTION_FIELDS: Array<{ value: ContributionField; en: string; zh: string }> = [
  { value: "habitat", en: "Habitat", zh: "栖息地" },
  { value: "image", en: "Image", zh: "图片" },
  { value: "threat", en: "Threat", zh: "威胁" },
  { value: "name", en: "Name", zh: "名称" },
  { value: "description", en: "Description", zh: "描述" },
  { value: "distribution", en: "Distribution", zh: "分布" },
];

const TOKEN_KEY = "atlas.curator.token";

export function ChangesPage() {
  const { t, tr } = useI18n();
  useSeo({
    title: "Conservation status changes between Atlas releases",
    description:
      "Every conservation status change between two Atlas releases, with the reason, the affected species and the evidence link behind each change.",
    path: "/changes",
  });
  const [query, setQuery] = useQueryStates(
    {
      from: parseAsString.withDefault(""),
      to: parseAsString.withDefault(""),
      level: parseAsStringLiteral(LEVELS).withDefault(""),
      reason: parseAsString.withDefault(""),
    },
    { history: "replace" },
  );

  const releases = useApi((signal) => api.releases(signal), []);
  const comparison = useApi(
    (signal) =>
      api.comparison(
        {
          from: query.from,
          to: query.to,
          level: query.level,
          reason: query.reason,
          limit: 100,
        },
        signal,
      ),
    [query.from, query.to, query.level, query.reason],
  );

  useLiveSync(() => {
    comparison.reload();
    releases.reload();
  });

  const catalog = useApi((signal) => api.catalog({}, signal), []);
  const contributions = useApi((signal) => api.contributions(signal), []);

  const [open, setOpen] = useState(false);
  const [token, setToken] = useState(() =>
    typeof window === "undefined" ? "" : (window.localStorage.getItem(TOKEN_KEY) ?? ""),
  );
  const [form, setForm] = useState({
    speciesId: "",
    field: "habitat" as ContributionField,
    proposedValue: "",
    currentValue: "",
    note: "",
    sourceUrl: "",
  });
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  async function submitCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setStatus(null);
    try {
      const result = await api.submitContribution(
        {
          speciesId: form.speciesId,
          field: form.field,
          proposedValue: form.proposedValue.trim(),
          currentValue: form.currentValue.trim() || undefined,
          note: form.note.trim() || undefined,
          sourceUrl: form.sourceUrl.trim(),
        },
        token.trim(),
      );
      window.localStorage.setItem(TOKEN_KEY, token.trim());
      setStatus({
        tone: "ok",
        text: tr(
          `Saved as #${result.item.id} · ${result.item.status} until a reviewer approves it`,
          `已保存为 #${result.item.id} · ${result.item.status}，等待审核通过`,
        ),
      });
      setForm((current) => ({ ...current, proposedValue: "", currentValue: "", note: "" }));
      contributions.reload();
    } catch (error) {
      setStatus({ tone: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setSending(false);
    }
  }

  const data = comparison.data;
  const fromCounts = data?.counts?.from ?? {};
  const toCounts = data?.counts?.to ?? {};
  const published = (releases.data?.items ?? []).filter((item) => item.status === "published");

  const summary = (["CR", "EN", "VU", "EW", "NT"] as const)
    .map((category) => ({
      category,
      from: fromCounts[category] ?? 0,
      to: toCounts[category] ?? 0,
    }))
    .filter((entry) => entry.from || entry.to);

  return (
    <AtlasShell active="changes" wide>
      <div className="page-scroll">
        <header className="page-head">
          <div>
            <span className="eyebrow">{t("nav.changes")}</span>
            <h1>{tr("What changed between snapshots?", "两次快照之间变了什么？")}</h1>
            <p>
              {tr(
                "Every sync publishes an immutable release. This page compares two releases and attributes each conservation-status change to its source.",
                "每次同步都会发布一个不可变版本。本页对比两个版本，并把每个保护等级变化归因到具体来源。",
              )}
            </p>
          </div>
          <div className="page-head__meta">
            <span>{data?.to ? tr(`To ${data.to.id}`, `至 ${data.to.id}`) : ""}</span>
            <span>{data?.to ? formatDate(data.to.publishedAt) : ""}</span>
          </div>
        </header>

        <div className="toolbar">
          <label className="select-field select-field--inline">
            <span>{tr("From", "起始版本")}</span>
            <select value={query.from} onChange={(event) => setQuery({ from: event.target.value })}>
              <option value="">
                {tr("Auto", "自动")} · {data?.from?.id ?? tr("previous release", "上一版本")}
              </option>
              {published.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.id}
                </option>
              ))}
            </select>
          </label>
          <label className="select-field select-field--inline">
            <span>{tr("To", "目标版本")}</span>
            <select value={query.to} onChange={(event) => setQuery({ to: event.target.value })}>
              <option value="">
                {tr("Auto", "自动")} · {data?.to?.id ?? tr("latest release", "最新发布")}
              </option>
              {published.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.id}
                </option>
              ))}
            </select>
          </label>
          <div className="chips" role="group" aria-label={tr("Status filter", "等级筛选")}>
            <button
              type="button"
              className={`chip ${query.level === "" ? "is-active" : ""}`}
              onClick={() => setQuery({ level: "" })}
            >
              {t("explorer.allStatuses")}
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
        </div>

        <section className="curator-panel" aria-labelledby="curator-title">
          <div className="curator-panel__head">
            <div>
              <span className="eyebrow">{tr("Curator input", "策展人输入")}</span>
              <h2 id="curator-title">{tr("Submit a correction", "提交更正")}</h2>
              <p>
                {tr(
                  "Proposals are written straight to the PostgreSQL catalog and stay pending until a reviewer approves them. The curator token is stored in this browser only.",
                  "提案会直接写入 PostgreSQL 目录，并在审核通过前保持待定状态。策展令牌只保存在当前浏览器中。",
                )}
              </p>
            </div>
            <button
              type="button"
              className="btn btn--outline btn--sm"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X size={13} /> : <Send size={13} />}
              {open ? tr("Close form", "关闭表单") : tr("Propose a correction", "提交更正")}
            </button>
          </div>

          {open && (
            <form className="curator-form" onSubmit={submitCorrection}>
              <label className="curator-field">
                <span>{t("explorer.species")}</span>
                <select
                  required
                  value={form.speciesId}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, speciesId: event.target.value }))
                  }
                >
                  <option value="">{tr("Select a tracked species", "选择一个收录物种")}</option>
                  {(catalog.data?.items ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name_en ?? item.scientific_name} · {item.scientific_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="curator-field">
                <span>{tr("Field", "字段")}</span>
                <select
                  value={form.field}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      field: event.target.value as ContributionField,
                    }))
                  }
                >
                  {CONTRIBUTION_FIELDS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {tr(item.en, item.zh)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="curator-field curator-field--wide">
                <span>{tr("Proposed value", "建议内容")}</span>
                <textarea
                  required
                  rows={2}
                  maxLength={500}
                  placeholder={tr("What should the record say?", "这条记录应该怎么写？")}
                  value={form.proposedValue}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, proposedValue: event.target.value }))
                  }
                />
              </label>

              <label className="curator-field">
                <span>{tr("Current value (optional)", "当前内容（可选）")}</span>
                <input
                  maxLength={500}
                  value={form.currentValue}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, currentValue: event.target.value }))
                  }
                />
              </label>

              <label className="curator-field">
                <span>{tr("Source URL", "来源链接")}</span>
                <input
                  required
                  type="url"
                  maxLength={500}
                  placeholder="https://"
                  value={form.sourceUrl}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, sourceUrl: event.target.value }))
                  }
                />
              </label>

              <label className="curator-field curator-field--wide">
                <span>{tr("Note (optional)", "备注（可选）")}</span>
                <input
                  maxLength={1000}
                  value={form.note}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, note: event.target.value }))
                  }
                />
              </label>

              <label className="curator-field curator-field--wide">
                <span>{tr("Curator token", "策展令牌")}</span>
                <input
                  required
                  type="password"
                  autoComplete="off"
                  placeholder="ATLAS_ADMIN_TOKEN"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                />
              </label>

              <div className="curator-actions">
                <button type="submit" className="btn curator-submit" disabled={sending}>
                  <Send size={13} />
                  {sending ? tr("Submitting…", "提交中…") : tr("Submit correction", "提交更正")}
                </button>
                {status ? (
                  <span className={`curator-status ${status.tone === "ok" ? "is-ok" : "is-error"}`}>
                    {status.text}
                  </span>
                ) : (
                  <span className="curator-hint">
                    {tr(
                      "Writes land in PostgreSQL immediately; the published release stays untouched until review.",
                      "写入会立即落到 PostgreSQL；已发布版本在审核前保持不变。",
                    )}
                  </span>
                )}
              </div>

              {contributions.data && contributions.data.items.length > 0 && (
                <div className="curator-recent">
                  <h3>{tr("Recent proposals", "最近提案")}</h3>
                  <ul>
                    {contributions.data.items.slice(0, 4).map((item) => {
                      const field = CONTRIBUTION_FIELDS.find((entry) => entry.value === item.field);
                      return (
                        <li key={item.id}>
                          <strong>{item.species_name ?? item.species_id ?? tr("unknown", "未知")}</strong>
                          <span>{field ? tr(field.en, field.zh) : item.field}</span>
                          <span className="pill">{item.status}</span>
                          <span>{item.proposed_value.slice(0, 60)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </form>
          )}
        </section>

        {data?.state === "single_release" && (
          <section className="callout">
            <GitCompareArrows size={20} />
            <div>
              <strong>{tr("Only one release is published.", "目前只发布了一个版本。")}</strong>
              <p>
                {tr(
                  `The comparison becomes available after the next sync publishes a second release. The current snapshot is ${data.to?.id ?? "unknown"}.`,
                  `下次同步发布第二个版本后即可对比。当前快照为 ${data.to?.id ?? "未知"}。`,
                )}
              </p>
            </div>
          </section>
        )}

        {data?.state === "ok" && (
          <>
            <section className="summary-strip" aria-label={tr("Comparison summary", "对比摘要")}>
              <div className="summary-card">
                <span className="eyebrow">{tr("Tracked species", "收录物种")}</span>
                <strong>
                  {formatNumber(data.totals?.from.species)} <ArrowRight size={14} />{" "}
                  {formatNumber(data.totals?.to.species)}
                </strong>
                <small>{formatDelta((data.totals?.to.species ?? 0) - (data.totals?.from.species ?? 0))}</small>
              </div>
              <div className="summary-card">
                <span className="eyebrow">{tr("GBIF records", "GBIF 记录")}</span>
                <strong>
                  {formatNumber(data.totals?.from.occurrences)} <ArrowRight size={14} />{" "}
                  {formatNumber(data.totals?.to.occurrences)}
                </strong>
                <small>
                  {formatDelta((data.totals?.to.occurrences ?? 0) - (data.totals?.from.occurrences ?? 0))}
                </small>
              </div>
              {summary.map((entry) => (
                <div className="summary-card" key={entry.category}>
                  <span className="eyebrow">{t(`category.${entry.category}`)}</span>
                  <strong>
                    {entry.from} <ArrowRight size={14} /> {entry.to}
                  </strong>
                  <small className={entry.to - entry.from > 0 ? "is-up" : entry.to - entry.from < 0 ? "is-down" : ""}>
                    {formatDelta(entry.to - entry.from)}
                  </small>
                </div>
              ))}
            </section>

            <div className="reason-row" role="group" aria-label={tr("Change reason filter", "变化原因筛选")}>
              <button
                type="button"
                className={`chip ${query.reason === "" ? "is-active" : ""}`}
                onClick={() => setQuery({ reason: "" })}
              >
                {tr("All reasons", "全部原因")}
                <span>{data.items.length}</span>
              </button>
              {data.groups.map((group) => (
                <button
                  key={`${group.kind}-${group.reason}`}
                  type="button"
                  className={`chip ${query.reason === group.reason ? "is-active" : ""}`}
                  onClick={() =>
                    setQuery({ reason: query.reason === group.reason ? "" : group.reason })
                  }
                >
                  {t(`profile.reason.${group.reason}`)}
                  <span>{group.count}</span>
                </button>
              ))}
            </div>

            <section className="changes-list" aria-label={tr("Changed species", "发生变化的物种")}>
              {data.items.map((item) => (
                <article className="change-row" key={`${item.species_id}-${item.kind}`}>
                  <span className="change-row__thumb">
                    <SpeciesImage
                      src={item.image_url}
                      alt={item.name_en}
                      category={item.new_category ?? item.old_category ?? "NE"}
                    />
                  </span>
                  <div className="change-row__main">
                    <Link to={`/?species=${encodeURIComponent(item.species_id)}`} className="change-row__name">
                      {item.name_en}
                    </Link>
                    <span className="change-row__sci">{item.scientific_name}</span>
                    <span className="change-row__reason">
                      {t(`profile.reason.${item.reason}`)}
                    </span>
                  </div>
                  <div className="change-row__cat">
                    {item.old_category ? (
                      <span
                        className="pill"
                        style={{
                          background: categoryBg(item.old_category),
                          color: categoryColor(item.old_category),
                        }}
                      >
                        {item.old_category}
                      </span>
                    ) : (
                      <span className="pill">{tr("new", "新增")}</span>
                    )}
                    <ArrowRight size={14} />
                    {item.new_category ? (
                      <span
                        className="pill"
                        style={{
                          background: categoryBg(item.new_category),
                          color: categoryColor(item.new_category),
                        }}
                      >
                        {item.new_category}
                      </span>
                    ) : (
                      <span className="pill">{tr("removed", "移除")}</span>
                    )}
                  </div>
                  <div className="change-row__occ">
                    <span>{formatNumber(item.old_occurrence)}</span>
                    <ArrowRight size={12} />
                    <strong>{formatNumber(item.new_occurrence)}</strong>
                    <small>{tr("records", "记录")}</small>
                  </div>
                  {item.evidence_url ? (
                    <a
                      href={item.evidence_url}
                      target="_blank"
                      rel="noreferrer"
                      className="change-row__evidence"
                    >
                      {item.evidence_source ?? tr("source", "来源")} <ExternalLink size={13} />
                    </a>
                  ) : (
                    <Link
                      to={`/?species=${encodeURIComponent(item.species_id)}`}
                      className="change-row__evidence"
                    >
                      {tr("profile", "档案")} <ArrowRight size={13} />
                    </Link>
                  )}
                </article>
              ))}
              {data.items.length === 0 && (
                <p className="board-empty">
                  {query.level || query.reason
                    ? tr("No changes match this filter.", "没有符合筛选的变化。")
                    : tr(
                        "No conservation-status changes between these releases. Occurrence-only drift is summarised above and does not create rows.",
                        "这两个版本之间没有保护等级变化。仅有记录数量波动时会在上方汇总，不会生成条目。",
                      )}
                </p>
              )}
            </section>

            <div className="page-footnote">
              <Info size={14} />
              <span>
                {tr(
                  "“Source upgrade” means the baseline curated category was replaced by a live source. “Reassessment” means the same source reported a different category. Occurrence drift alone never creates a change row.",
                  "“来源升级”指基准的人工等级被实时数据源替换；“重新评估”指同一来源报告了不同等级。仅凭记录数量波动不会生成变化条目。",
                )}
              </span>
            </div>
          </>
        )}

        {comparison.error && <div className="inline-error">{comparison.error}</div>}
      </div>
    </AtlasShell>
  );
}
