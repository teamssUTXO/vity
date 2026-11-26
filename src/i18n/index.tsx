import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { api } from "../lib/api";
import { en, type MessageKey, type Messages } from "./en";
import { fr } from "./fr";

export type Locale = "en" | "fr";

export const LOCALES: { code: Locale; label: string }[] = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
];

const dictionaries: Record<Locale, Messages> = { en, fr };

type Vars = Record<string, string | number>;

function format(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? String(vars[name]) : m,
  );
}

/** Same as format, but placeholders may be React nodes (e.g. a <kbd>). */
function formatRich(template: string, vars: Record<string, ReactNode>): ReactNode {
  const parts = template.split(/(\{\w+\})/g);
  return parts.map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    return <Fragment key={i}>{m && m[1] in vars ? vars[m[1]] : part}</Fragment>;
  });
}

type I18n = {
  locale: Locale;
  setLocale: (l: Locale) => Promise<void>;
  t: (key: MessageKey, vars?: Vars) => string;
  rich: (key: MessageKey, vars: Record<string, ReactNode>) => ReactNode;
  /** "Alt+Space" -> "Alt + Space" / "Alt + Espace". */
  shortcut: (accelerator: string) => string;
  /** BCP 47 tag for Intl formatters. */
  intl: string;
};

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale | null>(isTauri() ? null : "en");

  useEffect(() => {
    if (!isTauri()) return;
    api
      .getLocale()
      .then(setLocaleState)
      .catch(() => setLocaleState("en"));
  }, []);

  useEffect(() => {
    if (locale) document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(async (l: Locale) => {
    setLocaleState(l);
    if (isTauri()) await api.setLocale(l);
  }, []);

  const value = useMemo<I18n | null>(() => {
    if (!locale) return null;
    const dict = dictionaries[locale];
    const t = (key: MessageKey, vars?: Vars) => format(dict[key] ?? en[key], vars);
    return {
      locale,
      setLocale,
      t,
      rich: (key, vars) => formatRich(dict[key] ?? en[key], vars),
      shortcut: (acc) =>
        acc
          .split("+")
          .map((k) => {
            const key = k.trim();
            if (key === "Space") return t("key.space");
            if (key === "Shift") return t("key.shift");
            if (key === "CommandOrControl" || key === "Control") return "Ctrl";
            return key;
          })
          .join(" + "),
      intl: locale === "fr" ? "fr-FR" : "en-US",
    };
  }, [locale, setLocale]);

  // The window starts hidden, so waiting for the saved language avoids a flash of English.
  if (!value) return null;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
