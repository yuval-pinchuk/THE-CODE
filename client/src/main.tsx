import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installSoundUnlock } from "./audio/soundEngine";
import { ErrorBoundary } from "./ErrorBoundary";
import { I18nProvider } from "./i18n/I18nProvider";
import "./styles/global.css";
import "./styles/tokens.css";
import "./styles/results.css";

installSoundUnlock();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </I18nProvider>
  </StrictMode>,
);
