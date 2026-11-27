import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./styles.css";
import App from "./App";
import { AlertOverlay } from "./views/AlertOverlay";
import { BarWindow } from "./views/BarWindow";
import { ReminderCard } from "./views/ReminderCard";
import { I18nProvider } from "./i18n";

/**
 * The same page serves four kinds of windows: "#alert" full-screen calls,
 * "#reminder" the reminder card, "#bar" the in-progress bar, else the app.
 */
const hash = window.location.hash;
// The card and the bar float on screen: only they show, not their window.
if (hash === "#bar" || hash === "#reminder") document.documentElement.classList.add("vity-transparent");

function Root() {
  if (hash === "#alert") return <AlertOverlay />;
  if (hash === "#reminder") return <ReminderCard />;
  if (hash === "#bar") return <BarWindow />;
  return <App />;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <I18nProvider>
      <Root />
    </I18nProvider>
  </React.StrictMode>,
);
