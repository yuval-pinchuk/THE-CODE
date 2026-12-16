import type { Locale } from "./i18n/locale";
import { translate } from "./i18n/translate";

/** Miss once, otherwise only the counts that are above zero. */
export function formatGuessResult(gold: number, silver: number, locale: Locale): string {
  if (gold <= 0 && silver <= 0) return translate(locale, "miss");
  const parts: string[] = [];
  if (gold > 0) parts.push(translate(locale, "goldCount", { gold }));
  if (silver > 0) parts.push(translate(locale, "silverCount", { silver }));
  return parts.join(" · ");
}
