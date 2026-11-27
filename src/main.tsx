import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./styles.css";
import App from "./App";
import { AlertOverlay } from "./views/AlertOverlay";
import { I18nProvider } from "./i18n";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      {/* Full-screen alert windows load the same page with "#alert". */}
      {window.location.hash === "#alert" ? <AlertOverlay /> : <App />}
    </I18nProvider>
  </React.StrictMode>,
);
