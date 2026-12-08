import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installAiBridge } from "./lib/ai";
import { installPrefs } from "./lib/prefs";
import { seedIfFirstVisit } from "./lib/seed";
import "./styles.css";

installPrefs();
seedIfFirstVisit();
installAiBridge();

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
