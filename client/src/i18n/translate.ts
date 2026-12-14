import { copy, type MessageKey } from "../copy";
import { hebrew } from "./he";
import type { Locale } from "./locale";

const tables: Record<Locale, Record<MessageKey, string>> = {
  en: copy,
  he: hebrew,
};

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
  return text;
}

export function isMessageKey(value: string): value is MessageKey {
  return Object.prototype.hasOwnProperty.call(copy, value);
}
