import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { en, type MessageKey, type Messages } from "./en";
import { fr } from "./fr";

export type Locale = "en" | "fr";

export const LOCALES: { code: Locale; label: string }[] = [
  { code: "en", label: "English" },
  { code: "fr", label: "Français" },
];

const dictionaries: Record<Locale, Messages> = { en, fr };

/** Sent by the backend to every window when the language changes. */
const LOCALE_CHANGED = "locale-changed";
/** Set by the backend in the windows it opens (alerts, card, bar): nothing to ask. */
const given = (window as { __VITY_LOCALE__?: Locale }).__VITY_LOCALE__;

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
  /** "3 min ago" / "il y a 3 min" from an ISO timestamp. */
  ago: (iso: string) => string;
  /** "1 page" / "4 pages". */
  pageCount: (n: number) => string;
  /** A failure from the backend, in words: an "error.*" key it sent is translated, anything else is quoted. */
  failure: (e: unknown) => string;
};

/** The backend names a refusal the user should read by its key here ("error.backupNewer"). */
const isErrorKey = (s: string): s is MessageKey => s.startsWith("error.") && s in en;

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale | null>(isTauri() ? (given ?? null) : "en");

  useEffect(() => {
    if (!isTauri()) return;
    if (!given) {
      api
        .getLocale()
        .then(setLocaleState)
        .catch(() => setLocaleState("en"));
    }
    // The alert window stays loaded between calls: it follows a change made elsewhere.
    const off = listen<Locale>(LOCALE_CHANGED, (e) => setLocaleState(e.payload));
    return () => {
      void off.then((f) => f());
    };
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
            if (key === "Super") return "Win";
            return key;
          })
          .join(" + "),
      intl: locale === "fr" ? "fr-FR" : "en-US",
      ago: (iso) => {
        const secs = (Date.parse(iso) - Date.now()) / 1000;
        const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
        for (const [unit, size] of UNITS) {
          if (Math.abs(secs) >= size) return rtf.format(Math.round(secs / size), unit);
        }
        return t("common.justNow");
      },
      pageCount: (n) => (n === 1 ? t("common.pagesOne") : t("common.pagesOther", { count: n })),
      failure: (e) => {
        const text = String(e);
        return isErrorKey(text) ? t(text) : t("common.failed", { error: text });
      },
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
