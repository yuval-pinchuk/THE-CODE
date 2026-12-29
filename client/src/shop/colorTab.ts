import { itemsForSlot, type AvatarConfig, type ShopItem } from "../../../shared/avatar";

/** Persisted / deep-link tab ids that should open Color after the Finish merge. */
export function mapShopTabId(tab: string): string {
  return tab === "finish" ? "color" : tab;
}

/** Finish items for the Color tab: ascending price, exclusives last. */
export function orderedFinishItemsForColorTab(
  items: readonly ShopItem[] = itemsForSlot("finish"),
): ShopItem[] {
  return [...items]
    .filter((item) => item.slot === "finish")
    .sort((a, b) => {
      const ae = a.exclusive ? 1 : 0;
      const be = b.exclusive ? 1 : 0;
      if (ae !== be) return ae - be;
      return a.price - b.price;
    });
}

/** Free color card is in use only when no finish replaces the body. */
export function isColorBodyInUse(avatar: AvatarConfig, bodyId: string): boolean {
  return avatar.finish == null && avatar.body === bodyId;
}

/** Finish card is in use when that finish id is equipped. */
export function isFinishInUse(avatar: AvatarConfig, finishId: string): boolean {
  return avatar.finish === finishId;
}

/** Hero "in use" label: finish name if set, otherwise color/body name. */
export function colorTabEquippedLabel(
  avatar: AvatarConfig,
  bodyName: string,
  finishName: string | null,
): string {
  if (avatar.finish && finishName) return finishName;
  return bodyName;
}
