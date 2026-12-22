import React from "react";
import { useI18n, type Translate } from "../i18n/I18nProvider";
import { bareHandle } from "../social/displayName";

/** The reserved bot name is translated. The stored name stays "Computer". */
export function isComputerName(name: string, bot = false): boolean {
  return bot || name === "Computer";
}

export function shownPlayerName(t: Translate, name: string, bot = false): string {
  if (isComputerName(name, bot)) return t("computer");
  // Bare identity only — never show "@@handle" when a handle was stored with @.
  return bareHandle(name) || name.trim();
}

/** Player names stay in their own direction. The reserved bot name is translated. */
export default function PlayerName({ name, bot = false }: { name: string; bot?: boolean }) {
  const { t } = useI18n();
  return <bdi>{shownPlayerName(t, name, bot)}</bdi>;
}
