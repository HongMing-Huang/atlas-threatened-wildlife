import type { Category } from "./api";

export const CATEGORY_COLORS: Record<Category, string> = {
  EX: "#8d8d8d",
  EW: "#b79cff",
  CR: "#ff6b52",
  EN: "#ffb057",
  VU: "#ffd76a",
  NT: "#7bd6a8",
  LC: "#7fae92",
  DD: "#9a9a9a",
  NE: "#8a8a8a",
};

export const CATEGORY_BG: Record<Category, string> = {
  EX: "rgba(141, 141, 141, 0.16)",
  EW: "rgba(183, 156, 255, 0.16)",
  CR: "rgba(255, 107, 82, 0.16)",
  EN: "rgba(255, 176, 87, 0.16)",
  VU: "rgba(255, 215, 106, 0.16)",
  NT: "rgba(123, 214, 168, 0.16)",
  LC: "rgba(127, 174, 146, 0.16)",
  DD: "rgba(154, 154, 154, 0.16)",
  NE: "rgba(138, 138, 138, 0.16)",
};

export const CATEGORY_NAME: Record<Category, string> = {
  EX: "Extinct",
  EW: "Extinct in the Wild",
  CR: "Critically Endangered",
  EN: "Endangered",
  VU: "Vulnerable",
  NT: "Near Threatened",
  LC: "Least Concern",
  DD: "Data Deficient",
  NE: "Not Evaluated",
};

export const RISK_WEIGHT: Record<string, number> = { CR: 3, EN: 2, VU: 1 };

export const TAXON_ORDER = ["mammal", "bird", "reptile", "amphibian", "fish", "other"];

export const TAXON_LABEL: Record<string, string> = {
  mammal: "Mammals",
  bird: "Birds",
  reptile: "Reptiles",
  amphibian: "Amphibians",
  fish: "Fishes",
  other: "Other animals",
};

export const SOURCE_LABEL: Record<string, string> = {
  iucn: "IUCN Red List API",
  wikidata: "Wikidata (P141)",
  curated: "Curated seed",
  gbif: "GBIF occurrence records",
};

export function categoryName(category: string): string {
  return CATEGORY_NAME[category as Category] ?? category;
}

export function categoryColor(category: string): string {
  return CATEGORY_COLORS[category as Category] ?? "#6d6d6d";
}

export function categoryBg(category: string): string {
  return CATEGORY_BG[category as Category] ?? "#f0f0f0";
}

const numberFormat = new Intl.NumberFormat("en-US");

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return numberFormat.format(value);
}

export function formatDelta(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  return value > 0 ? `+${numberFormat.format(value)}` : numberFormat.format(value);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(value: string | null | undefined, lang: "en" | "zh" = "en"): string {
  const zh = lang === "zh";
  if (!value) return zh ? "从未" : "never";
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return zh ? "未知" : "unknown";
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return zh ? "刚刚" : "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return zh ? `${hours} 小时前` : `${hours}h ago`;
  return zh ? `${Math.round(hours / 24)} 天前` : `${Math.round(hours / 24)}d ago`;
}

export function percent(value: number, total: number): number {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string),
  );
}
