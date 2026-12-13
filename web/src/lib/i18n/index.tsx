import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { en } from "./en";
import { tr } from "./tr";
import { LOCALES, type Dictionary, type Locale } from "./types";
import { vi } from "./vi";
import { zh } from "./zh";

export { LOCALES, type Dictionary, type Locale };

const STORAGE_KEY = "ausd.lang";

const DICTIONARIES: Record<Locale, Dictionary> = { en, zh, vi, tr };

function isLocale(v: string | null): v is Locale {
  return v === "en" || v === "zh" || v === "vi" || v === "tr";
}

export function fmt(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
}

interface I18nCtx {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: Dictionary;
  fmt: typeof fmt;
}

const I18nContext = createContext<I18nCtx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    // Always default to English unless user explicitly chose a language previously.
    return isLocale(saved) ? saved : "en";
  });

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, l);
    }
  }, []);

  const t = DICTIONARIES[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = t.meta.title;
  }, [locale, t.meta.title]);

  return <I18nContext.Provider value={{ locale, setLocale, t, fmt }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nCtx {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n outside I18nProvider");
  return ctx;
}
