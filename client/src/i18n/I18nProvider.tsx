import React, { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import type { MessageKey } from "../copy";
import { applyDocumentLocale, initialLocale, writeSavedLocale, type Locale } from "./locale";
import { translate } from "./translate";

export type Translate = (
  key: MessageKey,
  vars?: Record<string, string | number | null | undefined>,
) => string;

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translate;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => initial ?? initialLocale());
  useLayoutEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);
  const value = useMemo<I18nValue>(() => {
    return {
      locale,
      setLocale(next: Locale) {
        writeSavedLocale(next);
        setLocaleState(next);
      },
      t: (key, vars) => translate(locale, key, vars),
    };
  }, [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** English when a test renders a screen without the provider. */
export function useI18n(): I18nValue {
  return (
    useContext(I18nContext) ?? {
      locale: "en",
      setLocale: () => {},
      t: (key, vars) => translate("en", key, vars),
    }
  );
}
