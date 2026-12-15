import React from "react";
import { useI18n } from "../i18n/I18nProvider";

/** Player names stay in their own direction. The reserved bot name is translated. */
export default function PlayerName({ name, bot = false }: { name: string; bot?: boolean }) {
  const { t } = useI18n();
  const shown = bot || name === "Computer" ? t("computer") : name;
  return <bdi>{shown}</bdi>;
}
