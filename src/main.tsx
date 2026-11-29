import React, { type ComponentType } from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./styles.css";
import { I18nProvider } from "./i18n";

/**
 * The same page serves four kinds of windows: "#alert" full-screen calls,
 * "#reminder" the reminder card, "#bar" the in-progress bar, else the app.
 */
const hash = window.location.hash;
// The card and the bar float on screen: only they show, not their window.
if (hash === "#bar" || hash === "#reminder") document.documentElement.classList.add("vity-transparent");

// Each window loads its own view only: an alert does not wait for the whole app.
const view: Promise<ComponentType> =
  hash === "#alert"
    ? import("./views/AlertOverlay").then((m) => m.AlertOverlay)
    : hash === "#reminder"
      ? import("./views/ReminderCard").then((m) => m.ReminderCard)
      : hash === "#bar"
        ? import("./views/BarWindow").then((m) => m.BarWindow)
        : import("./App").then((m) => m.default);

void view.then((View) =>
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <I18nProvider>
        <View />
      </I18nProvider>
    </React.StrictMode>,
  ),
);
