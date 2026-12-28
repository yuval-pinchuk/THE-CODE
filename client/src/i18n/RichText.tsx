import React, { Fragment } from "react";
import type { MessageKey } from "../copy";
import { useI18n } from "./I18nProvider";
import { translate } from "./translate";
import type { Locale } from "./locale";

const LTR = new Set([
  "n",
  "w",
  "count",
  "max",
  "min",
  "seconds",
  "gold",
  "silver",
  "code",
  "connected",
  "needed",
  "place",
  "digit",
  "digits",
  "label",
  "cell",
  "step",
  "total",
  "clock",
  "t",
  "time",
  "g",
  "date",
  "rank",
  "handle",
  "cap",
  "utc",
  "price",
]);

type Vars = Record<string, string | number | null | undefined>;

/** Names go in <bdi>. Digits, codes, and line labels stay LTR. */
export function RichText({ id, values }: { id: MessageKey; values?: Vars }) {
  const { locale } = useI18n();
  return <>{renderParts(locale, id, values)}</>;
}

function shown(values: Vars | undefined, key: string): string {
  const raw = values?.[key];
  return raw == null ? "" : String(raw);
}

export function renderParts(locale: Locale, id: MessageKey, values?: Vars) {
  const template = translate(locale, id);
  const parts = template.split(/(\{[a-zA-Z]+\}\/\{[a-zA-Z]+\}|\{[a-zA-Z]+\})/g);
  return parts.map((part, index) => {
    const ratio = /^\{([a-zA-Z]+)\}\/\{([a-zA-Z]+)\}$/.exec(part);
    if (ratio) {
      return (
        <bdi key={index} dir="ltr">
          {`${shown(values, ratio[1])}/${shown(values, ratio[2])}`}
        </bdi>
      );
    }
    const match = /^\{([a-zA-Z]+)\}$/.exec(part);
    if (!match) return <Fragment key={index}>{part}</Fragment>;
    const key = match[1];
    const text = shown(values, key);
    if (LTR.has(key) || /^\d[\d:./]*$/.test(text)) {
      return (
        <bdi key={index} dir="ltr">
          {text}
        </bdi>
      );
    }
    return <bdi key={index}>{text}</bdi>;
  });
}
