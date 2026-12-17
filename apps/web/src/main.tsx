import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { NuqsAdapter } from "nuqs/adapters/react-router/v7";
import App from "./App";
import { I18nProvider } from "./lib/i18n";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/atlas.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <BrowserRouter>
        <NuqsAdapter>
          <App />
        </NuqsAdapter>
      </BrowserRouter>
    </I18nProvider>
  </StrictMode>,
);

// Reveal the app only after React has produced its first frame, so visitors
// never see half-rendered panels or a blank document during startup.
requestAnimationFrame(() => {
  const splash = document.getElementById("boot-splash");
  if (!splash) return;
  splash.classList.add("is-hidden");
  window.setTimeout(() => splash.remove(), 400);
});
