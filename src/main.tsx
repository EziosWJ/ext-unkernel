import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Terminal engine styles first, then the app shell theme that overrides them.
import "@wterm/dom/css";
import "./styles.css";
import App from "./App";
import { resolveCurrentLanguage } from "./i18n/language";
import { applyDocumentLanguage, setActiveLanguage } from "./i18n/translate";
import { loadPreferences } from "./runtime/preferences";

// Resolve the interface language before React's first render so the document
// lang attribute and every rendered string agree from the start.
const initialLanguage = resolveCurrentLanguage(loadPreferences().language);
setActiveLanguage(initialLanguage);
applyDocumentLanguage(initialLanguage);

const root = document.getElementById("root");
if (!root) {
  throw new Error("root container missing");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
