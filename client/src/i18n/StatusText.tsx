import React from "react";
import type { PublicRoomState } from "@shared/types";
import { RichText } from "./RichText";
import { isComputerName } from "../components/PlayerName";
import { useI18n } from "./I18nProvider";

/** Prefer messageCode so a language change rewrites the banner without a new snapshot. */
export default function StatusText({ state }: { state: PublicRoomState }) {
  const { t } = useI18n();
  if (state.messageCode === "waitReconnectNamed" && state.messageName) {
    return isComputerName(state.messageName) ? (
      <>{t("waitReconnectBot")}</>
    ) : (
      <RichText id="waitReconnectNamed" values={{ name: state.messageName }} />
    );
  }
  if (state.messageCode === "waitReconnect") return <>{t("waitReconnect")}</>;
  if (state.messageCode === "waitRestart") return <>{t("waitRestart")}</>;
  if (state.messageCode === "spectatingCracked") return <>{t("spectatingCracked")}</>;
  return <>{state.message}</>;
}
