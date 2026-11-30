import { useEffect, useState, type ReactNode } from "react";
import { dict, I18nContext, type Locale } from "./i18n";

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("ar");
  useEffect(() => {
    // Blocked site data throws on access; keep the default language rather than crash.
    try {
      const saved = localStorage.getItem("pf-locale");
      if (saved === "en" || saved === "ar") setLocaleState(saved);
    } catch {
      // Language then lasts for this visit only.
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);
  const setLocale = (l: Locale) => {
    try {
      localStorage.setItem("pf-locale", l);
    } catch {
      // As above: switch for this visit even if it can't be remembered.
    }
    setLocaleState(l);
  };
  return (
    <I18nContext.Provider
      value={{
        locale,
        setLocale,
        t: (k) => dict[locale][k],
        l: (en, ar) => (locale === "ar" ? ar : en),
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}
