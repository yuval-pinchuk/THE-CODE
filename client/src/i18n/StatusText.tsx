import React from "react";
import type { PublicRoomState } from "@shared/types";
import { RichText } from "./RichText";
import { shownPlayerName } from "../components/PlayerName";
import { useI18n } from "./I18nProvider";

/** Prefer messageCode so a language change rewrites the banner without a new snapshot. */
export default function StatusText({ state }: { state: PublicRoomState }) {
  const { t } = useI18n();
  if (state.messageCode === "waitReconnectNamed" && state.messageName) {
    return <RichText id="waitReconnectNamed" values={{ name: shownPlayerName(t, state.messageName) }} />;
  }
  if (state.messageCode === "waitReconnect") return <>{t("waitReconnect")}</>;
  if (state.messageCode === "waitRestart") return <>{t("waitRestart")}</>;
  if (state.messageCode === "spectatingCracked") return <>{t("spectatingCracked")}</>;
  return <>{state.message}</>;
}
