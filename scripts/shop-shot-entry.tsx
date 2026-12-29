import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "../client/src/i18n/I18nProvider";
import { AvatarProvider } from "../client/src/avatar/AvatarContext";
import AvatarShop from "../client/src/screens/AvatarShop";
import "../client/src/styles/global.css";
import "../client/src/styles/tokens.css";

type TabId =
  | "color"
  | "face"
  | "hats"
  | "glasses"
  | "finish"
  | "side"
  | "tools"
  | "themes"
  | "effects"
  | "stickers";

const params = new URLSearchParams(location.search);
const tab = (params.get("tab") || "stickers") as TabId;
const coins = Number(params.get("coins") || "325");
const owned = (params.get("owned") || "").split(",").filter(Boolean);
const equipTheme = params.get("theme") || "theme_classic";
const equipFx = params.get("fx") || "fx_classic";
const preview = params.get("preview");
const locale = (params.get("lang") || "he") as "he" | "en";
const hat = params.get("hat");
const finish = params.get("finish");

localStorage.setItem(
  "ofiny_economy_v1",
  JSON.stringify({
    v: 1,
    coins,
    ownedItemIds: owned,
    equippedThemeId: equipTheme,
    equippedFxId: equipFx,
    dailyVsComputerDate: null,
    dailyVsComputerEarned: 0,
    lastAwardedRoundId: null,
    lastAwardedCoins: null,
    lastAwardCapped: false,
    settledRoundIds: [],
  }),
);
localStorage.setItem(
  "ofiny_avatar_v1",
  JSON.stringify({
    v: 1,
    body: "body_orange",
    face: "face_wink",
    hat: hat || null,
    finish: finish || null,
  }),
);
localStorage.setItem("ninelock_locale", locale);
document.documentElement.lang = locale;
document.documentElement.dir = locale === "he" ? "rtl" : "ltr";

createRoot(document.getElementById("host")!).render(
  createElement(
    I18nProvider,
    { initial: locale },
    createElement(
      AvatarProvider,
      null,
      createElement(AvatarShop, {
        playerName: "יובל",
        onClose: () => {},
        initialTab: tab,
      }),
    ),
  ),
);

setTimeout(() => {
  if (preview) {
    const el = document.querySelector(`[data-item="${preview}"]`) as HTMLElement | null;
    el?.click();
  }
  (window as unknown as { __SHOT_READY__?: boolean }).__SHOT_READY__ = true;
}, 250);
