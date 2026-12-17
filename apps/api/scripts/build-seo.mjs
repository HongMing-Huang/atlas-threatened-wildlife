#!/usr/bin/env node
/**
 * Generates the crawlable half of Atlas: one static, citable page per tracked
 * species, a species index, a sources/citation page, plus robots.txt,
 * sitemap.xml and llms.txt. Runs after the Vite build has been copied into
 * apps/api/src/public, so every file it writes ships with the production server.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(scriptDir, "..");
const publicDir = path.join(apiRoot, "src/public");
const snapshotPath = process.env.SNAPSHOT_PATH ?? path.join(apiRoot, "src/snapshot.json");

const envSite = (process.env.SITE_URL ?? "").trim().replace(/\/+$/, "");
const configSite = (
  JSON.parse(readFileSync(path.join(apiRoot, "../../site.config.json"), "utf8")).siteUrl ?? ""
)
  .trim()
  .replace(/\/+$/, "");
const configuredSite = envSite || configSite;
const SITE = configuredSite || "http://localhost:8000";
if (!configuredSite) {
  console.warn(
    "[seo] SITE_URL is not set. Canonical URLs, sitemap entries and llms.txt " +
      "fall back to http://localhost:8000 — set SITE_URL for a real deployment.",
  );
}

const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
const release = snapshot.meta?.release ?? null;
const meta = snapshot.meta ?? {};
const species = [...(snapshot.species ?? [])].sort((a, b) =>
  displayName(a).localeCompare(displayName(b), "en"),
);
const comparisonItems = (snapshot.comparison?.items ?? []).filter(
  (item) => item.kind === "category_change" && item.species_id,
);

const CATEGORY = {
  EX: { label: "Extinct", color: "#8d8d8d" },
  EW: { label: "Extinct in the Wild", color: "#b79cff" },
  CR: { label: "Critically Endangered", color: "#ff6b52" },
  EN: { label: "Endangered", color: "#ffb057" },
  VU: { label: "Vulnerable", color: "#ffd76a" },
  NT: { label: "Near Threatened", color: "#7bd6a8" },
  LC: { label: "Least Concern", color: "#7fae92" },
  DD: { label: "Data Deficient", color: "#9a9a9a" },
  NE: { label: "Not Evaluated", color: "#8a8a8a" },
};

const CATEGORY_ORDER = ["CR", "EN", "VU", "EW", "NT", "LC", "DD", "NE", "EX"];

const SOURCE = {
  iucn: {
    label: "IUCN Red List API",
    note: "The category comes from the IUCN Red List API and follows IUCN terms of use.",
    href: "https://api.iucnredlist.org",
  },
  wikidata: {
    label: "Wikidata (P141)",
    note: "The category mirrors Wikidata property P141, a community-maintained copy of the IUCN Red List category. It may lag the latest published assessment.",
    href: "https://www.wikidata.org/wiki/Property:P141",
  },
  gbif: {
    label: "GBIF species record",
    note: "The category is the value held in the GBIF species data used for this release. GBIF may mirror an older Red List value.",
    href: "https://www.gbif.org",
  },
  curated: {
    label: "Atlas curated record",
    note: "The category comes from an Atlas editorial seed record, not a live assessment lookup.",
    href: "",
  },
};

const REASON_LABEL = {
  source_upgrade: "Source upgrade",
  source_change: "Source change",
  reassessment: "Reassessment",
  first_appearance: "New in catalog",
  catalog_removal: "Removed from catalog",
};

const TAXON_LABEL = meta.taxonLabels ?? {
  mammal: "Mammals",
  bird: "Birds",
  reptile: "Reptiles",
  amphibian: "Amphibians",
  fish: "Fishes",
  other: "Other animals",
};

const numberFormat = new Intl.NumberFormat("en-US");
const longDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const buildDate = new Date();
const releaseDate = release?.publishedAt ? new Date(release.publishedAt) : null;
const releaseDateLong = releaseDate ? longDate.format(releaseDate) : "an undated release";
const todayLong = longDate.format(buildDate);

function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
}

function num(value) {
  return Number.isFinite(value) ? numberFormat.format(value) : "—";
}

function fmtDate(value) {
  if (!value) return "not reported";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "not reported" : longDate.format(date);
}

function isoDay(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function clamp(text, max) {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const boundary = cut.lastIndexOf(" ");
  return `${(boundary > max * 0.6 ? cut.slice(0, boundary) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

function jsonLd(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function displayName(item) {
  const english = (item.nameEn ?? "").trim();
  if (!english || english.toLowerCase() === (item.scientificName ?? "").toLowerCase()) {
    return item.scientificName ?? item.id;
  }
  return english;
}

function nameAndSci(item) {
  const name = displayName(item);
  const showSci = name.toLowerCase() !== (item.scientificName ?? "").toLowerCase();
  return `${esc(name)}${showSci ? ` <span class="sci">${esc(item.scientificName)}</span>` : ""}`;
}

function statusLabel(item) {
  return CATEGORY[item.category]?.label ?? item.categoryLabel ?? item.category ?? "Unassessed";
}

function statusColor(item) {
  return CATEGORY[item.category]?.color ?? "#b8452a";
}

function sourceInfo(item) {
  return SOURCE[item.categorySource] ?? SOURCE.curated;
}

function gbifUrl(item) {
  return item.gbifKey ? `https://www.gbif.org/species/${encodeURIComponent(item.gbifKey)}` : "";
}

function speciesPath(item) {
  return `/species/${encodeURIComponent(item.id)}/`;
}

function speciesUrl(item) {
  return `${SITE}${speciesPath(item)}`;
}

function categoryCounts() {
  const counts = {};
  for (const item of species) counts[item.category] = (counts[item.category] ?? 0) + 1;
  return counts;
}

function taxonCounts() {
  const counts = {};
  for (const item of species) counts[item.taxon] = (counts[item.taxon] ?? 0) + 1;
  return counts;
}

function sourceCounts() {
  const counts = {};
  for (const item of species) counts[item.categorySource] = (counts[item.categorySource] ?? 0) + 1;
  return counts;
}

function coordinateLabel(item) {
  if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) return "not plotted";
  if (item.lat === 0 && item.lng === 0) return "not plotted";
  const lat = `${Math.abs(item.lat).toFixed(2)}°${item.lat >= 0 ? "N" : "S"}`;
  const lng = `${Math.abs(item.lng).toFixed(2)}°${item.lng >= 0 ? "E" : "W"}`;
  return `${lat}, ${lng}`;
}

function headTags({ title, description, canonical, image, imageAlt, noindex }) {
  return `<title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1"}" />
    <link rel="canonical" href="${esc(canonical)}" />
    <link rel="alternate" hreflang="en" href="${esc(canonical)}" />
    <link rel="alternate" hreflang="x-default" href="${esc(canonical)}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="Atlas" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:locale" content="en" />
    <meta property="og:image" content="${esc(image || `${SITE}/images/kakapo.jpg`)}" />
    <meta property="og:image:alt" content="${esc(imageAlt || "Atlas threatened species explorer")}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${esc(image || `${SITE}/images/kakapo.jpg`)}" />
    <meta name="theme-color" content="#1f5c4a" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="stylesheet" href="/seo.css" />`;
}

function shell({ title, description, canonical, image, imageAlt, jsonLdData, noindex, body }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    ${headTags({ title, description, canonical, image, imageAlt, noindex })}
    <script type="application/ld+json">${jsonLd(jsonLdData)}</script>
  </head>
  <body>
    <a class="sr-only" href="#main">Skip to content</a>
    <header class="site-head">
      <div class="wrap site-head__inner">
        <a class="brand" href="/"><strong>Atlas</strong><span>Threatened species monitor</span></a>
        <nav class="site-nav" aria-label="Main navigation">
          <a href="/species/">Species</a>
          <a href="/rankings">Rankings</a>
          <a href="/changes">Changes</a>
          <a href="/method">Method</a>
          <a href="/data">Data</a>
          <a href="/sources/">Sources</a>
        </nav>
      </div>
    </header>
    <main id="main">
      <div class="wrap">${body}</div>
    </main>
    <footer class="site-foot">
      <div class="wrap">
        <p>
          Atlas is a public-interest, non-commercial project. It does not re-assess species:
          conservation status is mirrored from the linked source, and occurrence counts are GBIF
          records rather than population estimates.
          <a href="/sources/">Sources, licences and citation</a> ·
          <a href="/method">Method</a> · <a href="/data">Open data</a>
        </p>
        <p>
          Release <code>${esc(release?.id ?? "unknown")}</code>
          ${releaseDate ? `published <time datetime="${esc(releaseDate.toISOString())}">${esc(releaseDateLong)}</time>` : ""}
          · Page generated <time datetime="${esc(buildDate.toISOString())}">${esc(todayLong)}</time>
        </p>
      </div>
    </footer>
  </body>
</html>
`;
}

function breadcrumbsJsonLd(items) {
  return {
    "@type": "BreadcrumbList",
    "@id": items[items.length - 1].url + "#breadcrumbs",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

function breadcrumbsHtml(items) {
  return `<nav class="crumbs" aria-label="Breadcrumb">${items
    .map((item, index) => {
      const label = index === items.length - 1 ? `<span>${esc(item.name)}</span>` : `<a href="${esc(item.path)}">${esc(item.name)}</a>`;
      return index === 0 ? label : ` / ${label}`;
    })
    .join("")}</nav>`;
}

function imageBlock(item) {
  if (!item.image) {
    return `<div class="no-image">No image available in this release.<br />Atlas shows a placeholder rather than an unrelated photo.</div>`;
  }
  const credit = [item.imageCredit, item.imageLicense].filter(Boolean).join(" · ");
  const creditLabel = item.imageSourceUrl
    ? `<a href="${esc(item.imageSourceUrl)}" rel="noopener">${esc(credit || "Source")}</a>`
    : esc(credit);
  return `<figure>
    <img
      src="${esc(item.image)}"
      alt="${esc(`${displayName(item)} (${item.scientificName})`)}"
      loading="eager"
      fetchpriority="high"
      referrerpolicy="no-referrer"
    />
    <figcaption>${creditLabel}${credit ? "." : ""} Image shown as recorded by the source; not an Atlas assessment.</figcaption>
  </figure>`;
}

function changeFor(item) {
  return comparisonItems.find((entry) => entry.species_id === item.id) ?? null;
}

function renderSpeciesPage(item) {
  const name = displayName(item);
  const label = statusLabel(item);
  const color = statusColor(item);
  const source = sourceInfo(item);
  const sourceUrl = item.categorySourceUrl || source.href;
  const gbif = gbifUrl(item);
  const countries = [...(item.countries ?? [])].sort((a, b) => b.occurrences - a.occurrences);
  const topCountries = countries.slice(0, 15);
  const change = changeFor(item);
  const path = speciesPath(item);
  const url = speciesUrl(item);
  const taxonLabel = TAXON_LABEL[item.taxon] ?? item.taxon;
  const detail = snapshot.details?.[item.id] ?? null;
  const habitat = detail?.habitat && !/pending/i.test(detail.habitat) ? detail.habitat : null;
  const threats = Array.isArray(detail?.threats) ? detail.threats : [];
  const recordCount = item.occurrenceCount ?? 0;
  const countryCount = item.countryCount ?? 0;
  const hasRecords = recordCount > 0;

  const title = `${name}${name !== item.scientificName ? ` (${item.scientificName})` : ""} — ${label} (${item.category}) | Atlas`;
  const description = clamp(
    hasRecords
      ? `${item.scientificName}${name !== item.scientificName ? ` (${name})` : ""} is listed as ${label} (${item.category}) in Atlas, with ${num(recordCount)} GBIF occurrence records across ${num(countryCount)} countries. Status source: ${source.label}.`
      : `${item.scientificName}${name !== item.scientificName ? ` (${name})` : ""} is listed as ${label} (${item.category}) in Atlas. No GBIF occurrence records are linked in the current release. Status source: ${source.label}.`,
    158,
  );

  const answer = `${esc(name)}${name !== item.scientificName ? ` (<i>${esc(item.scientificName)}</i>)` : ""} is listed as
    <strong>${esc(label)} (${esc(item.category)})</strong> in Atlas release
    <code>${esc(release?.id ?? "unknown")}</code>, published
    <time datetime="${esc(releaseDate?.toISOString() ?? "")}">${esc(releaseDateLong)}</time>.
    ${
      hasRecords
        ? `GBIF holds <strong>${num(recordCount)} occurrence records</strong> across
           <strong>${num(countryCount)} countries</strong>.`
        : `Atlas has <strong>no linked GBIF occurrence records</strong> for this species in this
           release, so it is not plotted on the map.`
    }`;

  const statusRows = [
    ["Conservation status", `<span class="chip" style="--cat:${color}">${esc(item.category)} · ${esc(label)}</span>`],
    [
      "Status source",
      sourceUrl
        ? `<a href="${esc(sourceUrl)}" rel="noopener">${esc(source.label)}</a>`
        : esc(source.label),
    ],
    ["Source updated", item.categoryUpdatedAt ? esc(fmtDate(item.categoryUpdatedAt)) : "Not recorded"],
    [
      "Recorded range",
      countryCount > 0
        ? `${num(countryCount)} countries with GBIF occurrence records`
        : "No GBIF occurrence records in this release",
    ],
    ["GBIF occurrence records", hasRecords ? num(recordCount) : "None in this release"],
    [
      "Representative point",
      gbif && coordinateLabel(item) !== "not plotted"
        ? `<a href="${esc(gbif)}" rel="noopener">${esc(coordinateLabel(item))}</a>`
        : esc(coordinateLabel(item)),
    ],
    ["Population trend", item.trend && item.trend !== "Unknown" ? esc(item.trend) : "Not reported in this release"],
    ["Data status", item.dataStatus === "curated" ? "Curated seed record" : "Live sync"],
  ];

  const countryRows = topCountries
    .map(
      (country) => `<tr>
        <td><a href="/?country=${encodeURIComponent(country.code)}">${esc(country.name)}</a></td>
        <td class="num">${num(country.occurrences)}</td>
      </tr>`,
    )
    .join("\n");

  const threatSection = threats.length
    ? `<section>
        <h2>Threats and habitat</h2>
        <ul>
          ${threats
            .map(
              (threat) =>
                `<li><strong>${esc(threat.label ?? threat.code ?? "Threat")}</strong>${
                  threat.severity ? ` — severity: ${esc(threat.severity)}` : ""
                }${threat.scope ? `; scope: ${esc(threat.scope)}` : ""}${
                  threat.source ? ` (source: ${esc(threat.source)})` : ""
                }</li>`,
            )
            .join("\n")}
        </ul>
        ${habitat ? `<p><strong>Habitat:</strong> ${esc(habitat)}</p>` : ""}
      </section>`
    : `<section>
        <h2>Threats and habitat</h2>
        <div class="note">
          <p><strong>Not included in this release.</strong> Atlas does not infer threats or habitat
          from occurrence records. This section stays empty until a sourced classification is added
          for this species.</p>
          <p>For an authoritative assessment:
            ${gbif ? `<a href="${esc(gbif)}" rel="noopener">GBIF species record</a> · ` : ""}
            <a href="https://www.iucnredlist.org/search?query=${encodeURIComponent(item.scientificName)}&amp;searchType=species" rel="noopener">IUCN Red List search</a>.
          </p>
        </div>
        ${habitat ? `<p><strong>Habitat:</strong> ${esc(habitat)}</p>` : ""}
      </section>`;

  const changeSection = change
    ? `<section>
        <h2>Status change in this release</h2>
        <table>
          <thead><tr><th>From</th><th>To</th><th>Reason</th><th>Evidence</th></tr></thead>
          <tbody><tr>
            <td>${esc(change.old_category ?? "—")}</td>
            <td>${esc(change.new_category ?? "—")}</td>
            <td>${esc(REASON_LABEL[change.reason] ?? change.reason ?? "—")}</td>
            <td>${change.evidence_url ? `<a href="${esc(change.evidence_url)}" rel="noopener">${esc(change.evidence_source ?? "source")}</a>` : "not linked"}</td>
          </tr></tbody>
        </table>
        <p style="margin-top:10px">A change can come from a new assessment, a corrected source value or a
        taxonomy update. Atlas records the reason rather than assuming a real population change.</p>
      </section>`
    : "";

  const relatedByCategory = species
    .filter((other) => other.id !== item.id && other.category === item.category)
    .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
    .slice(0, 6);
  const relatedByTaxon = species
    .filter((other) => other.id !== item.id && other.taxon === item.taxon && other.category !== item.category)
    .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
    .slice(0, 6);

  const relatedList = (items, heading) =>
    items.length
      ? `<h3>${esc(heading)}</h3>
        <ul class="link-list">
          ${items
            .map(
              (other) =>
                `<li><a href="${speciesPath(other)}"><span>${nameAndSci(other)}</span><span class="chip" style="--cat:${statusColor(other)}">${esc(other.category)}</span></a></li>`,
            )
            .join("\n")}
        </ul>`
      : "";

  const citation = `Atlas. (${releaseDate ? releaseDate.getUTCFullYear() : "n.d."}). ${name}${name !== item.scientificName ? ` (${item.scientificName})` : ""} — conservation status and range. Atlas threatened species release ${release?.id ?? "unknown"}. Retrieved ${todayLong}, from ${url}`;

  const body = `${breadcrumbsHtml([
    { name: "Home", path: "/" },
    { name: "Species", path: "/species/" },
    { name, path },
  ])}

  <article>
    <header>
      <p class="eyebrow" style="--cat:${color}">${esc(label)} · ${esc(taxonLabel)}</p>
      <h1>${esc(name)}${name !== item.scientificName ? `<span class="sci">${esc(item.scientificName)}</span>` : ""}</h1>
      <p class="lede">${answer}</p>
      <p class="caveat">${esc(source.note)} Atlas does not re-assess species; confirm the status
      against the linked source.</p>
      <ul class="meta-row">
        <li>Release <code>${esc(release?.id ?? "unknown")}</code></li>
        <li>${esc(releaseDateLong)}</li>
        <li>${esc(taxonLabel)}</li>
        ${item.nameZh ? `<li lang="zh-Hans">${esc(item.nameZh)}</li>` : ""}
      </ul>
    </header>

    <div class="layout">
      <div>
        <section>
          <h2>Status at a glance</h2>
          <dl class="facts">
            ${statusRows.map(([term, value]) => `<div><dt>${esc(term)}</dt><dd>${value}</dd></div>`).join("\n")}
          </dl>
        </section>

        <section>
          <h2>Where it has been recorded</h2>
          ${
            topCountries.length
              ? `<table>
                  <thead><tr><th>Country or territory</th><th class="num">GBIF occurrence records</th></tr></thead>
                  <tbody>${countryRows}</tbody>
                </table>
                <p style="margin-top:12px">The release lists ${num(countryCount)} countries in total; the
                table shows the ${num(topCountries.length)} with the most records.</p>
                <p class="note note--quiet">A country entry means GBIF holds occurrence records there. It does
                not by itself establish that the species is native, resident or breeding in that country.</p>`
              : `<div class="note note--quiet">
                  <p>No country-level GBIF records are linked for this species in the current release, so
                  there is no country range to show. The status above still comes from the stated source.</p>
                </div>`
          }
        </section>

        <section>
          <h2>What the occurrence count means</h2>
          ${
            hasRecords
              ? `<p>The count is the number of GBIF occurrence records linked to this taxon in the release.
                It is an indicator of sampling effort and recorded presence, not a population estimate. A
                high count can reflect intensive survey activity rather than abundance.</p>`
              : `<p>This species has no linked GBIF occurrence records in the current release, so it is not
                plotted on the map and no country range is shown. Atlas shows the gap rather than filling it
                with an estimate.</p>`
          }
          ${gbif ? `<p><a href="${esc(gbif)}" rel="noopener">Open the GBIF species record</a> · <a href="https://www.gbif.org/occurrence/search?taxon_key=${encodeURIComponent(item.gbifKey ?? "")}" rel="noopener">browse the underlying occurrence records</a></p>` : ""}
        </section>

        ${threatSection}
        ${changeSection}

        <section>
          <h2>Data provenance</h2>
          <ul>
            <li><strong>Occurrence records and country range:</strong> ${gbif ? `<a href="${esc(gbif)}" rel="noopener">GBIF species record ${esc(item.gbifKey ?? "")}</a>` : "GBIF"}${hasRecords ? `, ${num(recordCount)} records` : ", no records in this release"}.</li>
            <li><strong>Conservation status:</strong> ${sourceUrl ? `<a href="${esc(sourceUrl)}" rel="noopener">${esc(source.label)}</a>` : esc(source.label)}.</li>
            ${
              item.image
                ? `<li><strong>Image:</strong> ${item.imageSourceUrl ? `<a href="${esc(item.imageSourceUrl)}" rel="noopener">${esc(item.imageCredit || "source")}</a>` : esc(item.imageCredit || "source")}${item.imageLicense ? `, ${esc(item.imageLicense)}` : ""}.</li>`
                : ""
            }
            <li><strong>Release:</strong> <code>${esc(release?.id ?? "unknown")}</code>${releaseDate ? `, published ${esc(releaseDateLong)}` : ""}.${release?.notes ? ` ${esc(release.notes)}` : ""}</li>
          </ul>
          <p style="margin-top:12px">Spotted an error? <a href="/sources/#corrections">See how Atlas records corrections</a>.</p>
        </section>

        <section>
          <h2>Cite this page</h2>
          <p class="cite">${esc(citation)}</p>
          <p style="margin-top:10px">Permalink: <a href="${esc(url)}">${esc(url)}</a>. See
          <a href="/sources/">sources, licences and citation guidance</a> for database-level citation.</p>
        </section>

        <section>
          <h2>Related species</h2>
          ${relatedList(relatedByCategory, `More ${label.toLowerCase()} species`)}
          ${relatedList(relatedByTaxon, `More ${taxonLabel.toLowerCase()}`)}
          <p style="margin-top:14px"><a href="/species/">Browse all ${num(species.length)} tracked species</a></p>
        </section>
      </div>

      <aside>
        ${imageBlock(item)}
        <div class="card">
          <span class="tag">At a glance</span>
          <table>
            <tbody>
              <tr><th scope="row">Status</th><td><span class="chip" style="--cat:${color}">${esc(item.category)}</span></td></tr>
              <tr><th scope="row">GBIF records</th><td class="num">${hasRecords ? num(recordCount) : "None"}</td></tr>
              <tr><th scope="row">Countries</th><td class="num">${countryCount > 0 ? num(countryCount) : "—"}</td></tr>
            </tbody>
          </table>
          <p style="margin:16px 0 8px"><a class="cta" href="/?species=${encodeURIComponent(item.id)}">Open in the explorer</a></p>
          <p style="font-size:0.78rem;color:var(--muted);margin:0">The explorer adds the interactive globe,
          status filters and country rankings. This page stays stable for citation.</p>
        </div>
      </aside>
    </div>
  </article>`;

  const crumbs = [
    { name: "Home", url: `${SITE}/`, path: "/" },
    { name: "Species", url: `${SITE}/species/`, path: "/species/" },
    { name, url, path },
  ];

  const jsonLdData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: title,
        description,
        inLanguage: "en",
        dateModified: release?.publishedAt ?? undefined,
        isPartOf: { "@type": "WebSite", name: "Atlas", url: `${SITE}/` },
        breadcrumb: { "@id": `${url}#breadcrumbs` },
        about: { "@id": `${url}#taxon` },
        primaryImageOfPage: item.image
          ? { "@type": "ImageObject", url: item.image, caption: item.imageCredit ?? undefined }
          : undefined,
      },
      {
        "@type": "Taxon",
        "@id": `${url}#taxon`,
        name: item.scientificName,
        alternateName: [name, item.nameZh].filter((value) => value && value !== item.scientificName),
        url,
        image: item.image ?? undefined,
        sameAs: [...new Set([gbif, item.categorySourceUrl].filter(Boolean))],
        additionalProperty: [
          {
            "@type": "PropertyValue",
            name: "Conservation status",
            value: `${label} (${item.category})`,
            propertyID: "https://www.wikidata.org/wiki/Property:P141",
          },
          {
            "@type": "PropertyValue",
            name: "GBIF occurrence records",
            value: String(item.occurrenceCount ?? ""),
          },
          {
            "@type": "PropertyValue",
            name: "Countries with occurrence records",
            value: String(item.countryCount ?? ""),
          },
        ],
      },
      breadcrumbsJsonLd(crumbs),
    ],
  };

  return shell({
    title,
    description,
    canonical: url,
    image: item.image,
    imageAlt: `${name} (${item.scientificName})`,
    jsonLdData,
    body,
  });
}

function renderSpeciesIndex() {
  const counts = categoryCounts();
  const taxons = taxonCounts();
  const path = "/species/";
  const url = `${SITE}${path}`;
  const title = `All ${species.length} threatened species tracked by Atlas`;
  const description = clamp(
    `Browse every threatened animal species in Atlas release ${release?.id ?? "unknown"}, grouped by IUCN Red List category and cross-linked by taxonomic group. Each page lists GBIF occurrence records, countries and status sources.`,
    158,
  );

  const categorySections = CATEGORY_ORDER.filter((code) => counts[code])
    .map((code) => {
      const items = species
        .filter((item) => item.category === code)
        .sort((a, b) => displayName(a).localeCompare(displayName(b), "en"));
      return `<section id="${code.toLowerCase()}">
        <h2>${esc(CATEGORY[code].label)} (${esc(code)}) — ${num(items.length)} species</h2>
        <ul class="species-grid">
          ${items
            .map(
              (item) =>
                `<li><a href="${speciesPath(item)}"><span>${nameAndSci(item)}</span><span class="num">${num(item.occurrenceCount)}</span></a></li>`,
            )
            .join("\n")}
        </ul>
      </section>`;
    })
    .join("\n");

  const taxonRows = Object.entries(taxons)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([code, count]) =>
        `<tr><td>${esc(TAXON_LABEL[code] ?? code)}</td><td class="num">${num(count)}</td></tr>`,
    )
    .join("\n");

  const body = `${breadcrumbsHtml([
    { name: "Home", path: "/" },
    { name: "Species", path },
  ])}
  <header>
    <p class="eyebrow">Species index</p>
    <h1>Every species Atlas tracks</h1>
    <p class="lede">
      Atlas release <code>${esc(release?.id ?? "unknown")}</code>, published
      <time datetime="${esc(releaseDate?.toISOString() ?? "")}">${esc(releaseDateLong)}</time>, tracks
      <strong>${num(species.length)} threatened animal species</strong> across
      <strong>${num(Object.keys(taxons).length)} taxonomic groups</strong>. Each species page lists its
      conservation status and source, GBIF occurrence records, recorded countries and a stable citation.
      The catalog is a tracked subset, not a complete list of all threatened animals.
    </p>
  </header>

  <div class="stat-row">
    <div class="stat"><strong>${num(species.length)}</strong><span>Threatened species tracked</span></div>
    ${["CR", "EN", "VU"]
      .filter((code) => counts[code])
      .map(
        (code) => `<div class="stat"><strong>${num(counts[code])}</strong><span>${esc(CATEGORY[code].label)} (${esc(code)})</span></div>`,
      )
      .join("\n")}
    <div class="stat"><strong>${num(meta.countries?.length ?? 0)}</strong><span>Countries with records</span></div>
  </div>
  <p class="note note--quiet">Species are listed A–Z inside each category. The number on the right is
  the count of GBIF occurrence records for that species, not a population estimate.</p>

  <section>
    <h2>By taxonomic group</h2>
    <table>
      <thead><tr><th>Group</th><th class="num">Species tracked</th></tr></thead>
      <tbody>${taxonRows}</tbody>
    </table>
  </section>

  ${categorySections}

  <section>
    <h2>How to read this index</h2>
    <p>
      Categories mirror the status recorded in the release, not a fresh Atlas assessment. A category can
      come from Wikidata P141, GBIF or an Atlas seed record; each species page names its own source.
      Occurrence counts reflect recorded presence and sampling effort, so a high count can mean more
      survey activity rather than a larger population.
    </p>
    <p><a href="/sources/">Sources, licences and citation guidance</a> · <a href="/method">Method</a></p>
  </section>`;

  const jsonLdData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        url,
        name: title,
        description,
        inLanguage: "en",
        dateModified: release?.publishedAt ?? undefined,
        isPartOf: { "@type": "WebSite", name: "Atlas", url: `${SITE}/` },
        breadcrumb: { "@id": `${url}#breadcrumbs` },
        about: { "@id": `${SITE}/#website` },
      },
      breadcrumbsJsonLd([
        { name: "Home", url: `${SITE}/`, path: "/" },
        { name: "Species", url, path },
      ]),
    ],
  };

  return shell({ title, description, canonical: url, jsonLdData, body });
}

function renderSourcesPage() {
  const path = "/sources/";
  const url = `${SITE}${path}`;
  const title = "Data sources, licences and how to cite Atlas";
  const description = clamp(
    "Where Atlas data comes from: GBIF occurrences and taxonomy, Wikidata P141 and the IUCN Red List for status, Wikimedia Commons and iNaturalist for images, plus licence notes and citation formats.",
    158,
  );
  const counts = categoryCounts();
  const sources = sourceCounts();
  const sourceLine = Object.entries(sources)
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => `${esc(SOURCE[code]?.label ?? code)} ${num(count)}`)
    .join(" · ");

  const body = `${breadcrumbsHtml([
    { name: "Home", path: "/" },
    { name: "Sources", path },
  ])}
  <header>
    <p class="eyebrow">Provenance</p>
    <h1>Data sources, licences and citation</h1>
    <p class="lede">
      Atlas is a public-interest, non-commercial monitor of threatened animal species. It combines
      occurrence records from GBIF with conservation status mirrored from Wikidata property P141 or the
      IUCN Red List API, and it keeps every fact tied to a dated release. Atlas does not re-assess species.
      The catalog is a tracked subset, not a complete global inventory.
    </p>
  </header>

  <section id="release">
    <h2>Current release</h2>
    <dl class="facts">
      <div><dt>Release ID</dt><dd><code>${esc(release?.id ?? "unknown")}</code></dd></div>
      <div><dt>Published</dt><dd>${esc(releaseDateLong)}</dd></div>
      <div><dt>Species tracked</dt><dd>${num(meta.total ?? species.length)}</dd></div>
      <div><dt>Categories</dt><dd>${CATEGORY_ORDER.filter((code) => counts[code]).map((code) => `${esc(code)} ${num(counts[code])}`).join(" · ")}</dd></div>
      <div><dt>Status sources</dt><dd>${sourceLine}</dd></div>
      <div><dt>Countries with records</dt><dd>${num(meta.countries?.length ?? 0)}</dd></div>
      <div><dt>Source pipeline</dt><dd>${esc(release?.source ?? "gbif+wikidata")}</dd></div>
      ${release?.notes ? `<div><dt>Pipeline notes</dt><dd>${esc(release.notes)}</dd></div>` : ""}
      <div><dt>Page generated</dt><dd>${esc(todayLong)}</dd></div>
    </dl>
    <p style="margin-top:12px">A new release is published after each successful sync. Every species page
    names the release it came from; these static pages are regenerated when the site is deployed.</p>
  </section>

  <section id="sources">
    <h2>Sources</h2>
    <table>
      <thead><tr><th>Source</th><th>Used for</th><th>Licence and terms</th></tr></thead>
      <tbody>
        <tr>
          <td><a href="https://www.gbif.org" rel="noopener">GBIF</a></td>
          <td>Taxonomy backbone, occurrence counts, country distribution, representative coordinates and licensed media.</td>
          <td>Occurrence records keep their dataset-level licence (CC0, CC BY or CC BY-NC). Media keeps its own licence; Atlas shows the credit on each species page.</td>
        </tr>
        <tr>
          <td><a href="https://www.wikidata.org/wiki/Property:P141" rel="noopener">Wikidata (P141)</a></td>
          <td>Conservation status when no IUCN API token is configured.</td>
          <td>CC0. Community-maintained and may lag the latest published IUCN assessment.</td>
        </tr>
        <tr>
          <td><a href="https://api.iucnredlist.org" rel="noopener">IUCN Red List API</a></td>
          <td>Authoritative global assessments when an API token is supplied.</td>
          <td>IUCN terms apply; public redistribution requires written permission. Atlas does not redistribute assessment text.</td>
        </tr>
        <tr>
          <td><a href="https://commons.wikimedia.org" rel="noopener">Wikimedia Commons</a></td>
          <td>Fallback species photos through Wikidata P18.</td>
          <td>Per-file CC0, CC BY or CC BY-SA; author and licence are shown with each image.</td>
        </tr>
        <tr>
          <td><a href="https://www.inaturalist.org" rel="noopener">iNaturalist (via GBIF)</a></td>
          <td>Most still images used in species profiles.</td>
          <td>Per-observation licence, commonly CC BY-NC; Atlas shows the credit and licence on the species page.</td>
        </tr>
      </tbody>
    </table>
  </section>

  <section id="meaning">
    <h2>What the numbers mean — and do not mean</h2>
    <ul>
      <li><strong>Catalog coverage</strong> is a tracked subset of threatened animals, not a complete global inventory of every assessed species.</li>
      <li><strong>Occurrence records</strong> are GBIF records linked to a taxon. They reflect recorded presence and sampling effort, not population size.</li>
      <li><strong>Country range</strong> lists countries where GBIF holds records. It does not prove that a species is native, resident or breeding there.</li>
      <li><strong>Conservation status</strong> mirrors the stated source. When the source is Wikidata or GBIF, it may lag the latest IUCN assessment.</li>
      <li><strong>Threat classification and habitat summaries</strong> are not yet included. Atlas leaves the field empty instead of inferring threats from occurrence data.</li>
      <li><strong>Population trend</strong> is not yet reported in this release.</li>
      <li><strong>Releases are dated and pinned.</strong> A page always names the release it was generated from, so numbers can be reproduced.</li>
    </ul>
  </section>

  <section id="cite">
    <h2>How to cite Atlas</h2>
    <h3>Species page</h3>
    <p class="cite">Atlas. (${releaseDate ? releaseDate.getUTCFullYear() : "n.d."}). Species name (Scientific name) — conservation status and range. Atlas threatened species release ${esc(release?.id ?? "unknown")}. Retrieved ${esc(todayLong)}, from ${SITE}/species/&lt;species-id&gt;/</p>
    <h3>Release snapshot</h3>
    <p class="cite">Atlas. (${releaseDate ? releaseDate.getUTCFullYear() : "n.d."}). Atlas threatened species release ${esc(release?.id ?? "unknown")} [data set]. Published ${esc(releaseDateLong)}. ${SITE}/sources/</p>
    <p style="margin-top:10px">Every species page ends with a ready-to-copy citation that includes its own
    permalink and the release ID.</p>
  </section>

  <section id="corrections">
    <h2>Corrections</h2>
    <p>
      Atlas records corrections rather than silently overwriting values. If a status, name or occurrence
      count looks wrong, check the linked source first. The release notes and change log show when a value
      moved between releases and why.
    </p>
    <p><a href="/changes">See status changes between releases</a> · <a href="/method">Read the method</a> · <a href="/data">Download open data</a></p>
  </section>`;

  const jsonLdData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: title,
        description,
        inLanguage: "en",
        dateModified: release?.publishedAt ?? undefined,
        isPartOf: { "@type": "WebSite", name: "Atlas", url: `${SITE}/` },
        breadcrumb: { "@id": `${url}#breadcrumbs` },
      },
      {
        "@type": "Dataset",
        "@id": `${url}#dataset`,
        name: `Atlas threatened species release ${release?.id ?? "unknown"}`,
        description:
          "A dated snapshot of threatened animal species: GBIF occurrence counts and country ranges, conservation status mirrored from Wikidata P141 or the IUCN Red List API, and image credits.",
        url,
        datePublished: release?.publishedAt ?? undefined,
        dateModified: release?.publishedAt ?? undefined,
        creator: { "@type": "Organization", name: "Atlas", url: `${SITE}/` },
        spatialCoverage: { "@type": "Place", name: "Global" },
        isBasedOn: [
          "https://www.gbif.org",
          "https://www.wikidata.org/wiki/Property:P141",
          "https://api.iucnredlist.org",
        ],
        variableMeasured: [
          "Conservation status (IUCN Red List category)",
          "GBIF occurrence records",
          "Countries with occurrence records",
          "Taxonomic group",
        ],
      },
      breadcrumbsJsonLd([
        { name: "Home", url: `${SITE}/`, path: "/" },
        { name: "Sources", url, path },
      ]),
    ],
  };

  return shell({ title, description, canonical: url, jsonLdData, body });
}

function renderNotFound() {
  const body = `<header>
    <p class="eyebrow">404</p>
    <h1>That page does not exist</h1>
    <p class="lede">The address may be from an older release, or the species ID may have changed.
    Start from the species index or open the explorer.</p>
  </header>
  <ul class="link-list">
    <li><a href="/species/">All tracked species</a></li>
    <li><a href="/">Interactive explorer</a></li>
    <li><a href="/sources/">Sources and citation</a></li>
  </ul>`;
  return shell({
    title: "Page not found | Atlas",
    description: "The requested page does not exist. Browse the species index or open the explorer.",
    canonical: `${SITE}/404.html`,
    noindex: true,
    jsonLdData: { "@context": "https://schema.org", "@type": "WebPage", name: "Page not found" },
    body,
  });
}

function renderSitemap() {
  const lastmod = isoDay(release?.publishedAt);
  const entry = (loc, priority, changefreq) =>
    `  <url>
    <loc>${esc(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
  const urls = [
    entry(`${SITE}/`, "1.0", "daily"),
    entry(`${SITE}/species/`, "0.9", "daily"),
    entry(`${SITE}/sources/`, "0.7", "weekly"),
    entry(`${SITE}/rankings`, "0.7", "daily"),
    entry(`${SITE}/changes`, "0.6", "daily"),
    entry(`${SITE}/method`, "0.6", "monthly"),
    entry(`${SITE}/data`, "0.6", "weekly"),
    ...species.map((item) => entry(speciesUrl(item), "0.8", "weekly")),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

function renderRobots() {
  const agents = [
    "GPTBot",
    "OAI-SearchBot",
    "ChatGPT-User",
    "ClaudeBot",
    "Claude-SearchBot",
    "PerplexityBot",
    "Google-Extended",
    "Applebot-Extended",
    "CCBot",
  ];
  return `# Atlas — threatened species explorer
# Static species pages are open to search engines and AI answer engines.
User-agent: *
Allow: /
Disallow: /api/events

${agents.map((agent) => `User-agent: ${agent}\nAllow: /\nDisallow: /api/events`).join("\n\n")}

Sitemap: ${SITE}/sitemap.xml
`;
}

function renderLlmsTxt() {
  const counts = categoryCounts();
  const categoryLine = CATEGORY_ORDER.filter((code) => counts[code])
    .map((code) => `${code} ${counts[code]}`)
    .join(", ");
  return `# Atlas — threatened species explorer

> Atlas is an open, non-commercial explorer of threatened animal species. It combines GBIF occurrence records with conservation status mirrored from Wikidata P141 (or the IUCN Red List API when configured) and ties every fact to a dated release and a linked source. Atlas does not re-assess species.

## Key facts

- Release: ${release?.id ?? "unknown"}${releaseDate ? `, published ${releaseDateLong}` : ""}.
- Species tracked: ${species.length}.
- Categories: ${categoryLine}.
- Countries or territories with GBIF occurrence records: ${meta.countries?.length ?? 0}.
- Occurrence counts are GBIF records, not population estimates.
- Country entries mean records exist there; they do not prove the species is native, resident or breeding.
- Threat classification and habitat summaries are not yet included. Pages say so explicitly rather than inferring threats.
- Population trend is not yet reported in this release.

## Pages

- [All species](${SITE}/species/): alphabetical and by category, linking every species page.
- [Species page pattern](${SITE}/species/<species-id>/): status, source, GBIF occurrence count, recorded countries, provenance and a ready-to-copy citation.
- [Sources, licences and citation](${SITE}/sources/): data provenance, licence notes and citation formats.
- [Method](${SITE}/method): how the snapshot is built and checked.
- [Changes](${SITE}/changes): status changes between two releases, with reasons.
- [Data](${SITE}/data): coverage and CSV download.
- [Sitemap](${SITE}/sitemap.xml).

## Citation

Atlas. (${releaseDate ? releaseDate.getUTCFullYear() : "n.d."}). Species name (Scientific name) — conservation status and range. Atlas threatened species release ${release?.id ?? "unknown"}. Retrieved from ${SITE}/species/<species-id>/

## Contact and scope

Atlas is a public-interest, non-commercial project. It does not redistribute IUCN assessment text. For authoritative assessments, follow the source links on each species page.
`;
}

function write(file, contents) {
  const target = path.join(publicDir, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function main() {
  rmSync(path.join(publicDir, "species"), { recursive: true, force: true });
  rmSync(path.join(publicDir, "sources"), { recursive: true, force: true });

  write("seo.css", readFileSync(path.join(scriptDir, "seo-page.css"), "utf8"));

  for (const item of species) {
    write(path.join("species", item.id, "index.html"), renderSpeciesPage(item));
  }
  write(path.join("species", "index.html"), renderSpeciesIndex());
  write(path.join("sources", "index.html"), renderSourcesPage());
  write("404.html", renderNotFound());
  write("sitemap.xml", renderSitemap());
  write("robots.txt", renderRobots());
  write("llms.txt", renderLlmsTxt());

  console.log(
    `[seo] wrote ${species.length} species pages, index, sources, 404, sitemap, robots and llms.txt → ${publicDir}`,
  );
  console.log(`[seo] canonical base: ${SITE}`);
}

main();
