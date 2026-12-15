import { copy, type MessageKey } from "../copy";
import { hebrew } from "./he";
import type { Locale } from "./locale";

const tables: Record<Locale, Record<MessageKey, string>> = {
  en: copy,
  he: hebrew,
};

/** Keeps "2/8" from painting as "8/2" inside Hebrew. */
const LRI = "\u2066";
const PDI = "\u2069";

export function isolateRatios(text: string): string {
  return text.replace(/(\d[\d:.]*)\/(\d[\d:.]*)/g, `${LRI}$1/$2${PDI}`);
}

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number | null | undefined>,
): string {
  let text = tables[locale][key] ?? copy[key];
  if (!vars) return text;
  for (const [name, value] of Object.entries(vars)) {
    text = text.replaceAll(`{${name}}`, value == null ? "" : String(value));
  }
  if (locale === "he") text = isolateRatios(text);
  return text;
}

export function isMessageKey(value: string): value is MessageKey {
  return Object.prototype.hasOwnProperty.call(copy, value);
}
