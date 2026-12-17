import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Lang = "en" | "zh";

const STORAGE_KEY = "atlas-lang";

const EN: Record<string, string> = {
  "brand.tagline": "Threatened species monitor",
  "nav.explorer": "Explorer",
  "nav.rankings": "Rankings",
  "nav.changes": "Changes",
  "nav.method": "Method",
  "nav.data": "Data",
  "mission.chip": "Public-interest project",
  "sync.live": "Live · synced {time}",
  "sync.snapshot": "Frozen snapshot · {time}",
  "sync.last": "Last sync {status} · {time}",
  "sync.connecting": "Connecting to data pipeline",
  "sync.refresh": "Refresh sync status",
  "explorer.search": "Search a species, e.g. snow leopard",
  "explorer.searchLabel": "Search species",
  "explorer.allStatuses": "All statuses",
  "explorer.allTaxa": "All taxa",
  "explorer.allCountries": "All countries",
  "explorer.statusLabel": "Conservation status",
  "explorer.taxonLabel": "Taxon",
  "explorer.countryLabel": "Country",
  "explorer.species": "Species",
  "explorer.speciesList": "Species list",
  "explorer.inView": "{count} in view",
  "explorer.loading": "Loading…",
  "explorer.clear": "Clear",
  "explorer.emptyTitle": "No species match this filter",
  "explorer.emptyBody": "Try another status, taxon, country or spelling.",
  "explorer.reset": "Reset filters",
  "explorer.showing": "Showing {shown} of {total}",
  "explorer.matchCount": "{count} species match the current filter",
  "explorer.records": "{count} records",
  "explorer.countries": "{count} countries",
  "explorer.download": "Download this filtered list as CSV",
  "explorer.tracked": "{count} tracked species",
  "explorer.hint": "Click a dot or species · drag to rotate · scroll to zoom · press / to search",
  "explorer.gotIt": "Got it",
  "explorer.urgency": "Urgency",
  "explorer.range": "low → high",
  "explorer.points": "{count} GBIF points · updated {time}",
  "explorer.noRelease": "no release",
  "overview.latest": "Latest release",
  "overview.label": "Release overview",
  "overview.pending": "pending",
  "overview.none": "No release yet",
  "overview.waiting": "Waiting for the first sync",
  "overview.catalog": "{count} species in catalog",
  "overview.warning": "Live source temporarily unavailable. Showing the last published release; the next sync will retry automatically.",
  "overview.tracked": "tracked species",
  "overview.regions": "regions with records",
  "overview.lastSync": "last sync",
  "overview.statusMix": "Status mix",
  "overview.urgentRegions": "Most urgent regions",
  "overview.coverage": "Coverage",
  "overview.photos": "{count} licensed photos",
  "overview.countries": "{count} countries",
  "overview.errors": "{count} source errors",
  "overview.allRankings": "All rankings",
  "overview.changes": "Release changes",
  "profile.species": "Species",
  "profile.title": "Species profile",
  "profile.copied": "Link copied",
  "profile.copy": "Copy link to this species",
  "profile.locate": "Rotate globe to this species",
  "profile.close": "Close profile",
  "profile.records": "GBIF records",
  "profile.countries": "Countries",
  "profile.threats": "Threats",
  "profile.delta": "{delta} records since the previous release",
  "profile.distribution": "Distribution",
  "profile.habitat": "Habitat",
  "profile.mainThreats": "Main threats",
  "profile.history": "Change history",
  "profile.gbif": "GBIF taxon",
  "profile.imageSource": "Image source",
  "profile.iucn": "IUCN assessment",
  "profile.citable": "Citable page",
  "profile.sourceLink": "Open status source",
  "profile.reason.source_upgrade": "Source upgrade",
  "profile.reason.source_change": "Source change",
  "profile.reason.reassessment": "Reassessment",
  "profile.reason.first_appearance": "First appearance",
  "profile.reason.catalog_removal": "Removed from catalog",
  "profile.photo": "Photo: {credit}",
  "profile.errorTitle": "This profile could not be loaded",
  "profile.retry": "Try again",
  "lang.label": "Language",
  "category.EX": "Extinct",
  "category.EW": "Extinct in the Wild",
  "category.CR": "Critically Endangered",
  "category.EN": "Endangered",
  "category.VU": "Vulnerable",
  "category.NT": "Near Threatened",
  "category.LC": "Least Concern",
  "category.DD": "Data Deficient",
  "category.NE": "Not Evaluated",
  "taxon.mammal": "Mammals",
  "taxon.bird": "Birds",
  "taxon.reptile": "Reptiles",
  "taxon.amphibian": "Amphibians",
  "taxon.fish": "Fishes",
  "taxon.other": "Other animals",
};

const ZH: Record<string, string> = {
  "brand.tagline": "受威胁物种监测",
  "nav.explorer": "探索",
  "nav.rankings": "排行",
  "nav.changes": "变化",
  "nav.method": "方法",
  "nav.data": "数据",
  "mission.chip": "公益项目",
  "sync.live": "实时 · {time}同步",
  "sync.snapshot": "冻结快照 · {time}",
  "sync.last": "上次同步 {status} · {time}",
  "sync.connecting": "正在连接数据管线",
  "sync.refresh": "刷新同步状态",
  "explorer.search": "搜索物种，例如雪豹",
  "explorer.searchLabel": "搜索物种",
  "explorer.allStatuses": "全部等级",
  "explorer.allTaxa": "全部分类",
  "explorer.allCountries": "全部国家",
  "explorer.statusLabel": "保护等级",
  "explorer.taxonLabel": "类群",
  "explorer.countryLabel": "国家",
  "explorer.species": "物种",
  "explorer.speciesList": "物种列表",
  "explorer.inView": "当前 {count} 个",
  "explorer.loading": "加载中…",
  "explorer.clear": "清除",
  "explorer.emptyTitle": "没有符合筛选的物种",
  "explorer.emptyBody": "试试其他等级、类群、国家或拼写。",
  "explorer.reset": "重置筛选",
  "explorer.showing": "显示 {shown} / {total}",
  "explorer.matchCount": "当前筛选匹配 {count} 个物种",
  "explorer.records": "{count} 条记录",
  "explorer.countries": "{count} 个国家",
  "explorer.download": "下载当前筛选列表为 CSV",
  "explorer.tracked": "共收录 {count} 个物种",
  "explorer.hint": "点击光点或物种 · 拖拽旋转 · 滚轮缩放 · 按 / 搜索",
  "explorer.gotIt": "知道了",
  "explorer.urgency": "紧迫度",
  "explorer.range": "低 → 高",
  "explorer.points": "{count} 个 GBIF 分布点 · {time}更新",
  "explorer.noRelease": "暂无发布",
  "overview.latest": "最新发布",
  "overview.label": "发布概览",
  "overview.pending": "等待中",
  "overview.none": "尚无发布",
  "overview.waiting": "等待首次同步",
  "overview.catalog": "目录共 {count} 个物种",
  "overview.warning": "实时数据源暂时不可用，正在展示上一版发布；下次同步会自动重试。",
  "overview.tracked": "收录物种",
  "overview.regions": "有记录的国家/地区",
  "overview.lastSync": "上次同步",
  "overview.statusMix": "等级构成",
  "overview.urgentRegions": "最紧迫地区",
  "overview.coverage": "覆盖情况",
  "overview.photos": "{count} 张授权图片",
  "overview.countries": "{count} 个国家",
  "overview.errors": "{count} 个数据源错误",
  "overview.allRankings": "全部排行",
  "overview.changes": "版本变化",
  "profile.species": "物种",
  "profile.title": "物种档案",
  "profile.copied": "链接已复制",
  "profile.copy": "复制该物种链接",
  "profile.locate": "将地球旋转到该物种",
  "profile.close": "关闭档案",
  "profile.records": "GBIF 记录",
  "profile.countries": "国家",
  "profile.threats": "威胁",
  "profile.delta": "较上一版本 {delta} 条记录",
  "profile.distribution": "分布",
  "profile.habitat": "栖息地",
  "profile.mainThreats": "主要威胁",
  "profile.history": "变化历史",
  "profile.gbif": "GBIF 分类",
  "profile.imageSource": "图片来源",
  "profile.iucn": "IUCN 评估",
  "profile.citable": "可引用页面",
  "profile.sourceLink": "打开等级来源",
  "profile.reason.source_upgrade": "来源升级",
  "profile.reason.source_change": "来源变更",
  "profile.reason.reassessment": "重新评估",
  "profile.reason.first_appearance": "首次收录",
  "profile.reason.catalog_removal": "移出目录",
  "profile.photo": "图片：{credit}",
  "profile.errorTitle": "该物种档案加载失败",
  "profile.retry": "重试",
  "lang.label": "语言",
  "category.EX": "灭绝",
  "category.EW": "野外灭绝",
  "category.CR": "极危",
  "category.EN": "濒危",
  "category.VU": "易危",
  "category.NT": "近危",
  "category.LC": "无危",
  "category.DD": "数据缺乏",
  "category.NE": "未评估",
  "taxon.mammal": "哺乳动物",
  "taxon.bird": "鸟类",
  "taxon.reptile": "爬行动物",
  "taxon.amphibian": "两栖动物",
  "taxon.fish": "鱼类",
  "taxon.other": "其他动物",
};

const DICTS: Record<Lang, Record<string, string>> = { en: EN, zh: ZH };

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  tr: (en: string, zh: string) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (typeof window === "undefined") return "en";
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "zh" || stored === "en" ? stored : "en";
  });

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  const value = useMemo<I18nValue>(() => {
    const dict = DICTS[lang];
    return {
      lang,
      setLang(next) {
        setLangState(next);
        window.localStorage.setItem(STORAGE_KEY, next);
      },
      t(key, vars) {
        let text = dict[key] ?? EN[key] ?? key;
        if (vars) {
          for (const [name, replacement] of Object.entries(vars)) {
            text = text.replaceAll(`{${name}}`, String(replacement));
          }
        }
        return text;
      },
      tr(en, zh) {
        return lang === "zh" ? zh : en;
      },
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
