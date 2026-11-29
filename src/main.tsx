import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Terminal engine styles first, then the app shell theme that overrides them.
import "@wterm/dom/css";
import "./styles.css";
import App from "./App";

const root = document.getElementById("root");
if (!root) {
  throw new Error("root container missing");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
