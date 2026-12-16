import React from "react";
import { useI18n } from "../i18n/I18nProvider";
import type { Locale } from "../i18n/locale";

/** Home and the lobby only. Hidden once a room leaves the lobby, so dir does not flip mid-round. */
export function languagePickerVisible(input: {
  guide: boolean;
  reconnecting: boolean;
  inRoom: boolean;
  phase: string | undefined;
}): boolean {
  if (input.guide || input.reconnecting) return false;
  if (!input.inRoom) return true;
  return input.phase === "lobby";
}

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
