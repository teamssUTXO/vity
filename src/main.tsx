import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./styles.css";
import App from "./App";
import { AlertOverlay } from "./views/AlertOverlay";
import { FocusWindow } from "./views/FocusWindow";
import { I18nProvider } from "./i18n";

/**
 * The same page serves three kinds of windows:
 * "#alert" full-screen alerts, "#focus=<alert id>" small in-progress notes, else the app.
 */
const hash = window.location.hash;
const focusId = /^#focus=(\d+)$/.exec(hash)?.[1];
if (focusId) document.documentElement.classList.add("vity-transparent");

function Root() {
  if (hash === "#alert") return <AlertOverlay />;
  if (focusId) return <FocusWindow alertId={Number(focusId)} />;
  return <App />;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      <Root />
    </I18nProvider>
  </React.StrictMode>,
);
