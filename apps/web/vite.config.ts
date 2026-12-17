import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// site.config.json is the single source of truth for the public origin, so a
// deploy that forgets SITE_URL cannot ship localhost canonicals.
const siteConfig = JSON.parse(
  readFileSync(new URL("../../site.config.json", import.meta.url), "utf8"),
) as { siteUrl?: string };
const envSiteUrl = (process.env.SITE_URL ?? "").trim().replace(/\/+$/, "");
const configuredSiteUrl =
  envSiteUrl || siteConfig.siteUrl?.trim().replace(/\/+$/, "") || "";
const buildSiteUrl = configuredSiteUrl || "http://localhost:8000";
const devSiteUrl = configuredSiteUrl || "http://127.0.0.1:5173";

function siteUrlPlaceholder(): Plugin {
  let command = "build";
  return {
    name: "atlas-site-url",
    configResolved(config) {
      command = config.command;
    },
    transformIndexHtml: (html) =>
      html.replaceAll("__SITE_URL__", command === "serve" ? devSiteUrl : buildSiteUrl),
  };
}

export default defineConfig({
  plugins: [react(), siteUrlPlaceholder()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (
            id.includes("node_modules/three/") ||
            id.includes("node_modules/react-globe.gl") ||
            id.includes("node_modules/globe.gl") ||
            id.includes("node_modules/three-render-objects") ||
            id.includes("node_modules/kapsule")
          ) {
            return "globe-vendor";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    fs: {
      allow: ["../.."],
    },
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
});
