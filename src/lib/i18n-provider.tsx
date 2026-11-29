import { useEffect, useState, type ReactNode } from "react";
import { dict, I18nContext, type Locale } from "./i18n";

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("ar");
  useEffect(() => {
    const saved = localStorage.getItem("pf-locale");
    if (saved === "en" || saved === "ar") setLocaleState(saved);
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);
  const setLocale = (l: Locale) => {
    localStorage.setItem("pf-locale", l);
    setLocaleState(l);
  };
  return (
    <I18nContext.Provider value={{ locale, setLocale, t: (k) => dict[locale][k] }}>
      {children}
    </I18nContext.Provider>
  );
}
