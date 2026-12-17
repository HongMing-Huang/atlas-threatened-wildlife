import { useEffect, useRef, useState } from "react";
import { categoryBg, categoryColor } from "../lib/format";

interface SpeciesImageProps {
  src: string | null | undefined;
  alt: string;
  category?: string;
  className?: string;
}

/**
 * List and card thumbnails are at most a few dozen pixels wide, so asking the
 * source for a full-resolution original wastes bandwidth. Wikimedia thumbnails
 * and iNaturalist originals both expose smaller variants by URL.
 */
function optimizedImageUrl(src: string): string {
  try {
    const url = new URL(src);
    if (/inaturalist/i.test(url.hostname) && /\/original\.(jpe?g|png)$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/original\.(jpe?g|png)$/i, "/small.$1");
      url.search = "";
      return url.toString();
    }
    // Wikimedia's thumbnail CDN only serves a few standard widths on some
    // hosts; 960px is reliably available and the browser can scale it down.
    if (/^thumb\.wikimedia\.org$/i.test(url.hostname)) {
      url.hostname = "upload.wikimedia.org";
      url.pathname = url.pathname.replace(/\/(\d+)px-/, "/960px-");
      url.search = "";
      return url.toString();
    }
    if (/upload\.wikimedia\.org$/i.test(url.hostname) && url.pathname.includes("/thumb/")) {
      url.pathname = url.pathname.replace(/\/(\d+)px-/, "/960px-");
      url.search = "";
      return url.toString();
    }
  } catch {
    // Local /species-images paths are returned unchanged.
  }
  return src;
}

/**
 * Renders a remote species image and falls back to a status tile when the
 * source is missing, stops resolving, or hangs (third-party hosts can go dark).
 */
export function SpeciesImage({ src, alt, category, className }: SpeciesImageProps) {
  const [failed, setFailed] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    loadedRef.current = false;
    setFailed(false);
    if (!src) return;
    const timer = window.setTimeout(() => {
      if (!loadedRef.current) setFailed(true);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [src]);

  if (!src || failed) {
    return (
      <span
        className={`species-image-fallback ${className ?? ""}`}
        style={{
          background: category ? categoryBg(category) : "rgba(255,255,255,0.05)",
          color: category ? categoryColor(category) : "var(--atlas-muted)",
        }}
        aria-label={alt}
      >
        {category ?? "—"}
      </span>
    );
  }

  return (
    <img
      className={`species-image ${className ?? ""}`}
      src={optimizedImageUrl(src)}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      style={{
        background: category ? categoryBg(category) : "rgba(255, 255, 255, 0.06)",
      }}
      onLoad={() => {
        loadedRef.current = true;
      }}
      onError={() => setFailed(true)}
    />
  );
}
