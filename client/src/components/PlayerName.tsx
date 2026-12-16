import React from "react";
import { useI18n, type Translate } from "../i18n/I18nProvider";

/** The reserved bot name is translated. The stored name stays "Computer". */
export function isComputerName(name: string, bot = false): boolean {
  return bot || name === "Computer";
}

export function shownPlayerName(t: Translate, name: string, bot = false): string {
  return isComputerName(name, bot) ? t("computer") : name;
}

/** Player names stay in their own direction. The reserved bot name is translated. */
export default function PlayerName({ name, bot = false }: { name: string; bot?: boolean }) {
  const { t } = useI18n();
  return <bdi>{shownPlayerName(t, name, bot)}</bdi>;
}
