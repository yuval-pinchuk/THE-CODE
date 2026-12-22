import type { MessageKey } from "./copy";
import type { QuickChatId } from "@shared/types";
import { QUICK_CHAT_IDS } from "@shared/types";

export const QUICK_CHAT_KEYS: Record<QuickChatId, MessageKey> = {
  good_luck: "chatQuickGoodLuck",
  nice: "chatQuickNice",
  close: "chatQuickClose",
  strong_hint: "chatQuickStrongHint",
  oh_no: "chatQuickOhNo",
  again: "chatQuickAgain",
};

export { QUICK_CHAT_IDS };
