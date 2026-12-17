import { useEffect } from "react";

interface SeoOptions {
  title: string;
  description: string;
  /** Canonical path without query parameters, e.g. "/rankings". */
  path: string;
}

function upsertMeta(attribute: "name" | "property", key: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute("content", content);
}

/**
 * Keeps the document head in sync with the active route. Static species pages
 * are generated separately; this covers the client-rendered hub pages.
 */
export function useSeo({ title, description, path }: SeoOptions): void {
  useEffect(() => {
    document.title = title;
    upsertMeta("name", "description", description);
    upsertMeta("property", "og:title", title);
    upsertMeta("property", "og:description", description);
    upsertMeta("name", "twitter:title", title);
    upsertMeta("name", "twitter:description", description);

    const configured = document.querySelector<HTMLMetaElement>('meta[name="atlas:site-url"]')?.content;
    const base = (configured || window.location.origin).replace(/\/+$/, "");
    const canonical = `${base}${path}`;
    upsertMeta("property", "og:url", canonical);

    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "canonical";
      document.head.appendChild(link);
    }
    link.href = canonical;
  }, [title, description, path]);
}
