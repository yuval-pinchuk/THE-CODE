import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { defaultAvatar, itemsForSlot, type AvatarConfig } from "../shared/avatar";
import {
  colorTabEquippedLabel,
  isColorBodyInUse,
  isFinishInUse,
  mapShopTabId,
  orderedFinishItemsForColorTab,
} from "../client/src/shop/colorTab";
import {
  resolveShopHeroBadge,
  resolveShopHeroCta,
  resolveShopTileTap,
} from "../client/src/shop/shopHeroCta";

describe("color tab — finish merge helpers", () => {
  test("mapShopTabId maps finish → color and leaves others alone", () => {
    assert.equal(mapShopTabId("finish"), "color");
    assert.equal(mapShopTabId("color"), "color");
    assert.equal(mapShopTabId("hats"), "hats");
    assert.equal(mapShopTabId("effects"), "effects");
  });

  test("orderedFinishItemsForColorTab sorts by price then exclusives last", () => {
    const ordered = orderedFinishItemsForColorTab();
    assert.deepEqual(
      ordered.map((i) => i.id),
      [
        "finish_chrome",
        "finish_cyber",
        "finish_gold",
        "finish_diamond",
        "finish_obsidian_gold",
      ],
    );
    assert.deepEqual(
      ordered.map((i) => i.price),
      [150, 200, 950, 3500, 0],
    );
    assert.equal(ordered.at(-1)?.exclusive, true);
    assert.equal(orderedFinishItemsForColorTab(itemsForSlot("finish")).length, 5);
  });

  test("in-use selector: exactly one of color or finish", () => {
    const base = defaultAvatar();
    const withBody: AvatarConfig = { ...base, body: "body_orange", finish: null };
    assert.equal(isColorBodyInUse(withBody, "body_orange"), true);
    assert.equal(isColorBodyInUse(withBody, "body_teal"), false);
    assert.equal(isFinishInUse(withBody, "finish_gold"), false);

    const withFinish: AvatarConfig = { ...base, body: "body_orange", finish: "finish_gold" };
    assert.equal(isColorBodyInUse(withFinish, "body_orange"), false);
    assert.equal(isFinishInUse(withFinish, "finish_gold"), true);
    assert.equal(isFinishInUse(withFinish, "finish_chrome"), false);

    assert.equal(
      colorTabEquippedLabel(withFinish, "Orange", "Brushed Gold"),
      "Brushed Gold",
    );
    assert.equal(colorTabEquippedLabel(withBody, "Orange", null), "Orange");
  });
});

describe("shop hero CTA + tap reducer", () => {
  test("badge is hidden when idle and preview when trying", () => {
    assert.deepEqual(resolveShopHeroBadge(false, "Teal"), { kind: "hidden" });
    assert.deepEqual(resolveShopHeroBadge(true, "Teal"), {
      kind: "preview",
      equippedName: "Teal",
    });
  });

  test("CTA idle is in-use; unowned buyable / need coins / achievement", () => {
    assert.equal(resolveShopHeroCta({ mode: "idle" }).kind, "inUse");

    const buy = resolveShopHeroCta({
      mode: "accessory",
      exclusive: false,
      price: 150,
      coins: 500,
    });
    assert.equal(buy.kind, "buyEquip");
    assert.equal(buy.price, 150);
    assert.equal(buy.interactive, true);

    const need = resolveShopHeroCta({
      mode: "accessory",
      exclusive: false,
      price: 950,
      coins: 100,
    });
    assert.equal(need.kind, "needCoins");
    assert.equal(need.missing, 850);
    assert.equal(need.disabled, true);

    const ach = resolveShopHeroCta({
      mode: "accessory",
      exclusive: true,
      price: 0,
      coins: 9999,
      achievementName: "Legend",
    });
    assert.equal(ach.kind, "achievement");
    assert.equal(ach.interactive, false);

    const buyUse = resolveShopHeroCta({
      mode: "cosmetic",
      price: 400,
      coins: 400,
    });
    assert.equal(buyUse.kind, "buyUse");
  });

  test("tap action: equip now / preview / cancel / noop", () => {
    assert.equal(
      resolveShopTileTap({ isEquipped: true, canEquipNow: true, previewActive: false }),
      "noop",
    );
    assert.equal(
      resolveShopTileTap({ isEquipped: true, canEquipNow: true, previewActive: true }),
      "cancelPreview",
    );
    assert.equal(
      resolveShopTileTap({ isEquipped: false, canEquipNow: true, previewActive: false }),
      "equipNow",
    );
    assert.equal(
      resolveShopTileTap({ isEquipped: false, canEquipNow: false, previewActive: false }),
      "preview",
    );
  });
});
