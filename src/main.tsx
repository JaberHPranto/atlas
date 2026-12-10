import "@/design/global.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/app";
import { applyTheme } from "@/core/ui/prefs";

applyTheme();

// Excalidraw (boards) reads this when it loads: its fonts are served by Atlas
// itself (vite.config.ts), never fetched from a CDN.
window.EXCALIDRAW_ASSET_PATH = "/excalidraw/";

const root = document.querySelector("#root");
if (!root) {
  throw new Error("Atlas: #root element missing from index.html");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
