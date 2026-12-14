import React from "react";
import { useI18n } from "../i18n/I18nProvider";
import type { Locale } from "../i18n/locale";

export default function LanguagePicker() {
  const { locale, setLocale, t } = useI18n();
  function choose(next: Locale) {
    if (next !== locale) setLocale(next);
  }
  return (
    <div className="lang-picker" role="group" aria-label={t("language")}>
      <button type="button" aria-pressed={locale === "he"} onClick={() => choose("he")}>
        {t("langHe")}
      </button>
      <button type="button" aria-pressed={locale === "en"} onClick={() => choose("en")}>
        {t("langEn")}
      </button>
    </div>
  );
}
