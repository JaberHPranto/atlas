import "@/design/global.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/app";
import { applyTheme } from "@/core/ui/prefs";

applyTheme();

const root = document.querySelector("#root");
if (!root) {
  throw new Error("Atlas: #root element missing from index.html");
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
