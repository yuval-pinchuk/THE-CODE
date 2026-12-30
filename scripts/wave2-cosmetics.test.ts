/**
 * Wave 2 — board themes, victory FX particle matrix (AC 19–21), storage, stickers.
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Window } from "happy-dom";
import {
  COSMETIC_ITEMS,
  FX_IDS,
  FREE_STICKER_IDS,
  MAX_VICTORY_PARTICLES,
  PACK_STICKER_IDS,
  STICKER_IDS,
  STICKER_PACK_ID,
  THEME_IDS,
  THEME_PARTICLE_SPECS,
  VAULT_UNLOCK_PARTICLE_DELAY_MS,
  boardThemeAttrFor,
  cosmeticItem,
  isStickerId,
  resolveVictoryParticlePlan,
  stickerFallbackHe,
} from "../shared/cosmetics.ts";
import {
  ECONOMY_STORAGE_KEY,
  defaultEconomy,
  ownsCosmetic,
  purchaseCosmetic,
  resolveEquippedFxId,
  resolveEquippedThemeId,
  type EconomyState,
} from "../client/src/avatar/economy.ts";
import {
  loadEconomy,
  resetAvatarStorageForTests,
  saveEconomy,
} from "../client/src/avatar/storage.ts";
import {
  CHAT_STICKER_RATE_GAP_MS,
  isStickerId as chatIsStickerId,
} from "../shared/chat.ts";
import { sendChatMessage } from "../server/chat.ts";
import {
  clearRoomsForTests,
  getRoom,
  joinRoom,
} from "../server/rooms.ts";
import {
  migrateDirectMessagesStickers,
  openSocialDb,
  closeSocialDb,
  resetSocialDbForTests,
  getSocialDb,
  type SocialDb,
} from "../server/db/index.ts";
import { bootstrapAccount, findUserByToken, setHandle } from "../server/social/account.ts";
import { acceptFriendRequest, sendFriendRequest } from "../server/social/friends.ts";
import { resetDmRateLimitsForTests, sendDmText } from "../server/social/dms.ts";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const repoRoot = path.join(import.meta.dirname, "..");

function withDomStorage() {
  const win = new Window();
  (globalThis as { window?: unknown }).window = win;
  (globalThis as { localStorage?: Storage }).localStorage = win.localStorage;
  resetAvatarStorageForTests();
  win.localStorage.clear();
  return () => {
    win.localStorage.clear();
    resetAvatarStorageForTests();
  };
}

describe("Wave 2 cosmetics catalog", () => {
  test("4 themes, 5 FX, sticker pack 500, 6 stickers, 2 free", () => {
    assert.equal(THEME_IDS.length, 4);
    assert.equal(FX_IDS.length, 5);
    assert.equal(STICKER_IDS.length, 6);
    assert.equal(FREE_STICKER_IDS.length, 2);
    assert.equal(PACK_STICKER_IDS.length, 4);
    const pack = cosmeticItem(STICKER_PACK_ID);
    assert.ok(pack);
    assert.equal(pack!.price, 500);
    assert.equal(cosmeticItem("theme_vault")?.price, 750);
    assert.equal(cosmeticItem("theme_blueprint")?.price, 900);
    assert.equal(cosmeticItem("theme_obsidian")?.price, 2200);
    assert.equal(cosmeticItem("fx_gold_confetti")?.price, 600);
    assert.equal(cosmeticItem("fx_lightning")?.price, 950);
    assert.equal(cosmeticItem("fx_vault_unlock")?.price, 1800);
    assert.equal(cosmeticItem("fx_lock_open")?.price, 1800);
    assert.equal(boardThemeAttrFor("theme_classic"), null);
    assert.equal(boardThemeAttrFor("theme_vault"), "vault");
    assert.equal(COSMETIC_ITEMS.length, 10);
  });
});

describe("AC 19–21 theme-matched victory particles", () => {
  test("all 4 themes map to exact shape families, palettes, counts, durations ≤1600ms", () => {
    const expected: Record<string, { family: string; count: number; duration: number; palette: string[] }> = {
      theme_classic: {
        family: "classic_ribbons_dots",
        count: 75,
        duration: 1400,
        palette: ["#0b3d4a", "#f5c518", "#e85d3f", "#2db8a2", "#fff4d6"],
      },
      theme_vault: {
        family: "vault_sparks_streaks",
        count: 70,
        duration: 1450,
        palette: ["#5ce1cf", "#2db8a2", "#eef6f6", "#f5c518", "#1f6f66"],
      },
      theme_blueprint: {
        family: "blueprint_wireframes",
        count: 65,
        duration: 1500,
        palette: ["#7dd3fc", "#ffffff", "#38bdf8", "#bae6fd", "#f5c518"],
      },
      theme_obsidian: {
        family: "obsidian_stars_diamonds",
        count: 80,
        duration: 1600,
        palette: ["#e8c56e", "#ffe56a", "#c9a227", "#f6eedc", "#fff6d8"],
      },
    };
    for (const themeId of THEME_IDS) {
      const spec = THEME_PARTICLE_SPECS[themeId];
      const exp = expected[themeId];
      assert.equal(spec.shapeFamily, exp.family, themeId);
      assert.equal(spec.baseCount, exp.count, themeId);
      assert.ok(spec.durationMs <= 1600, themeId);
      assert.equal(spec.durationMs, exp.duration, themeId);
      assert.deepEqual([...spec.palette], exp.palette, themeId);
      const mixSum = Object.values(spec.shapeMix).reduce((a, b) => a + b, 0);
      assert.equal(mixSum, 100, `${themeId} mix`);
    }
  });

  test("all Theme × FX combinations satisfy composition matrix", () => {
    for (const themeId of THEME_IDS) {
      for (const fxId of FX_IDS) {
        const plan = resolveVictoryParticlePlan(themeId, fxId);
        assert.ok(plan.count <= MAX_VICTORY_PARTICLES, `${themeId}×${fxId} count ${plan.count}`);
        assert.equal(plan.shapeFamily, THEME_PARTICLE_SPECS[themeId].shapeFamily);
        assert.ok(plan.durationMs <= 1600);

        if (fxId === "fx_classic") {
          assert.equal(plan.count, THEME_PARTICLE_SPECS[themeId].baseCount);
          assert.deepEqual([...plan.palette], [...THEME_PARTICLE_SPECS[themeId].palette]);
          assert.equal(plan.startDelayMs, 0);
          assert.equal(plan.heroLayer, "none");
        }
        if (fxId === "fx_gold_confetti") {
          const expected = Math.round(THEME_PARTICLE_SPECS[themeId].baseCount * 0.6);
          assert.equal(plan.count, expected);
          assert.deepEqual([...plan.palette], [...THEME_PARTICLE_SPECS[themeId].palette]);
          assert.equal(plan.heroLayer, "foil");
          assert.equal(plan.startDelayMs, 0);
        }
        if (fxId === "fx_lightning") {
          const raw = Math.round(THEME_PARTICLE_SPECS[themeId].baseCount * 0.5);
          const expected = Math.min(40, Math.max(35, raw));
          assert.equal(plan.count, expected);
          assert.ok(plan.count >= 35 && plan.count <= 40, `ignited density ${plan.count}`);
          assert.equal(plan.startDelayMs, 0);
          assert.equal(plan.heroLayer, "ignited");
        }
        if (fxId === "fx_vault_unlock") {
          const raw = Math.round(THEME_PARTICLE_SPECS[themeId].baseCount * 0.55);
          const expected = Math.min(45, Math.max(40, raw));
          assert.equal(plan.count, expected);
          assert.ok(plan.count >= 40 && plan.count <= 45, `vault density ${plan.count}`);
          assert.equal(plan.startDelayMs, VAULT_UNLOCK_PARTICLE_DELAY_MS);
          assert.equal(plan.startDelayMs, 250);
          assert.equal(plan.heroLayer, "vault");
        }
        if (fxId === "fx_lock_open") {
          assert.equal(plan.count, THEME_PARTICLE_SPECS[themeId].baseCount);
          assert.deepEqual([...plan.palette], [...THEME_PARTICLE_SPECS[themeId].palette]);
          assert.equal(plan.heroLayer, "lock");
          assert.equal(plan.startDelayMs, 0);
        }
      }
    }
  });

  test("reduced-motion CSS provides .vfx-reduced-glow and skips canvas particles in component", () => {
    const tokens = readFileSync(path.join(repoRoot, "client/src/styles/tokens.css"), "utf8");
    assert.match(tokens, /\.vfx-reduced-glow/);
    assert.match(tokens, /--bt-vfx-reduced-glow/);
    assert.match(tokens, /prefers-reduced-motion:\s*reduce/);
    assert.match(tokens, /animation:\s*vfx-static 300ms ease-out both !important/);
    const globalCss = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
    assert.match(globalCss, /\*:not\(\.vfx-reduced-glow\)/);
    const src = readFileSync(path.join(repoRoot, "client/src/components/VictoryParticles.tsx"), "utf8");
    assert.match(src, /prefers-reduced-motion:\s*reduce/);
    assert.match(src, /vfx-reduced-glow/);
    assert.match(src, /setTimeout\(\(\) => setGlowVisible\(false\), 320\)/);
    // Canvas particles skipped under reduced motion (early return before rAF).
    assert.match(src, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/);
  });
});

describe("Wave 2 economy storage round-trip", () => {
  let cleanup: () => void;
  beforeEach(() => {
    cleanup = withDomStorage();
  });
  after(() => {
    cleanup?.();
  });

  test("persists all themes, FX, sticker_pack_1; tampered/unowned falls back to Classic", () => {
    let eco = defaultEconomy();
    eco = { ...eco, coins: 10_000 };
    for (const id of ["theme_vault", "theme_blueprint", "theme_obsidian", "fx_gold_confetti", "fx_lightning", "fx_vault_unlock", STICKER_PACK_ID]) {
      const bought = purchaseCosmetic(eco, id);
      assert.equal(bought.ok, true, id);
      eco = bought.economy;
    }
    assert.ok(eco.ownedItemIds.includes(STICKER_PACK_ID));
    assert.ok(saveEconomy(eco));
    const loaded = loadEconomy().value;
    assert.ok(loaded.ownedItemIds.includes("theme_vault"));
    assert.ok(loaded.ownedItemIds.includes(STICKER_PACK_ID));
    assert.equal(resolveEquippedThemeId(loaded), "theme_obsidian");
    assert.equal(resolveEquippedFxId(loaded), "fx_vault_unlock");

    // Tamper: equip unowned theme
    const tampered: EconomyState = {
      ...loaded,
      ownedItemIds: loaded.ownedItemIds.filter((id) => id !== "theme_obsidian"),
      equippedThemeId: "theme_obsidian",
      equippedFxId: "fx_vault_unlock",
    };
    assert.ok(saveEconomy(tampered));
    const fixed = loadEconomy().value;
    assert.equal(fixed.equippedThemeId, "theme_classic");
    // FX still owned
    assert.equal(fixed.equippedFxId, "fx_vault_unlock");
  });

  test("corrupt JSON and unknown equipped ids fall back safely; coins preserved", () => {
    (globalThis as { localStorage: Storage }).localStorage.setItem(
      ECONOMY_STORAGE_KEY,
      "{not-json",
    );
    const bad = loadEconomy().value;
    assert.equal(bad.equippedThemeId, "theme_classic");
    assert.equal(bad.equippedFxId, "fx_classic");

    (globalThis as { localStorage: Storage }).localStorage.setItem(
      ECONOMY_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        coins: 42,
        ownedItemIds: ["theme_vault", "not_a_real_item", STICKER_PACK_ID],
        equippedThemeId: "theme_nope",
        equippedFxId: "fx_nope",
        dailyVsComputerDate: null,
        dailyVsComputerEarned: 0,
        lastAwardedRoundId: null,
        lastAwardedCoins: null,
        lastAwardCapped: false,
        settledRoundIds: [],
      }),
    );
    const next = loadEconomy().value;
    assert.equal(next.coins, 42);
    assert.ok(next.ownedItemIds.includes("theme_vault"));
    assert.ok(next.ownedItemIds.includes(STICKER_PACK_ID));
    assert.ok(!next.ownedItemIds.includes("not_a_real_item"));
    assert.equal(next.equippedThemeId, "theme_classic");
    assert.equal(next.equippedFxId, "fx_classic");
    assert.equal(ownsCosmetic(next, "theme_classic"), true);
  });
});

describe("Wave 2 room chat stickers", () => {
  beforeEach(() => clearRoomsForTests());
  after(() => clearRoomsForTests());

  function room() {
    const a = joinRoom("8202", "Ada", "sock-a", undefined, undefined, "create");
    const b = joinRoom("8202", "Bea", "sock-b", undefined, undefined, "join");
    assert.ok(a.ok && b.ok);
    return { ada: a, bea: b, room: getRoom("8202")! };
  }

  test("sends allowlisted sticker with Hebrew fallback text", () => {
    const { ada, room: r } = room();
    const res = sendChatMessage(r, ada.playerId, {
      clientMsgId: "s1",
      stickerId: "sticker_gg",
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.message.stickerId, "sticker_gg");
    assert.equal(res.message.text, stickerFallbackHe("sticker_gg"));
  });

  test("rejects unknown stickerId with invalid_sticker", () => {
    const { ada, room: r } = room();
    const res = sendChatMessage(r, ada.playerId, {
      clientMsgId: "bad",
      stickerId: "sticker_nope" as never,
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "invalid_sticker");
    assert.equal(chatIsStickerId("sticker_nope"), false);
    assert.equal(isStickerId("sticker_cracked"), true);
  });

  test("sticker rate limit 2000ms → rate_limited", () => {
    const { ada, room: r } = room();
    const t0 = 10_000;
    const a = sendChatMessage(r, ada.playerId, { clientMsgId: "r1", stickerId: "sticker_gg" }, t0);
    assert.equal(a.ok, true);
    const b = sendChatMessage(
      r,
      ada.playerId,
      { clientMsgId: "r2", stickerId: "sticker_sweat" },
      t0 + CHAT_STICKER_RATE_GAP_MS - 1,
    );
    assert.equal(b.ok, false);
    if (!b.ok) assert.equal(b.code, "rate_limited");
    const c = sendChatMessage(
      r,
      ada.playerId,
      { clientMsgId: "r3", stickerId: "sticker_sweat" },
      t0 + CHAT_STICKER_RATE_GAP_MS,
    );
    // Still may hit general chat gap (1500) — at +2000 from first sticker and from lastSent, should pass.
    assert.equal(c.ok, true);
  });
});

describe("Wave 2 DM stickers + migration", () => {
  let dir: string;

  beforeEach(() => {
    resetDmRateLimitsForTests();
    dir = mkdtempSync(path.join(tmpdir(), "wave2-dm-"));
    resetSocialDbForTests(path.join(dir, "social.sqlite"));
  });

  after(() => {
    closeSocialDb({ unlink: true });
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  function pairFriends() {
    const db = getSocialDb();
    const a = bootstrapAccount(db, { displayName: "Ada" });
    const b = bootstrapAccount(db, { displayName: "Bea" });
    const userA = findUserByToken(db, a.deviceToken!)!;
    const userB = findUserByToken(db, b.deviceToken!)!;
    assert.equal(setHandle(db, userA, "ada_w2", Date.now()).ok, true);
    assert.equal(setHandle(db, userB, "bea_w2", Date.now()).ok, true);
    const a1 = findUserByToken(db, a.deviceToken!)!;
    const b1 = findUserByToken(db, b.deviceToken!)!;
    const req = sendFriendRequest(db, a1, { handle: "bea_w2" }, Date.now());
    assert.equal(req.ok, true);
    if (!req.ok) throw new Error("friend request failed");
    assert.equal(acceptFriendRequest(db, b1, req.friendshipId, Date.now()).ok, true);
    return {
      db,
      ada: findUserByToken(db, a.deviceToken!)!,
      bea: findUserByToken(db, b.deviceToken!)!,
    };
  }

  test("fresh DB schema allows sticker kind + sticker_id; integrity_check ok", () => {
    const db = getSocialDb();
    const sql = (
      db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='direct_messages'`).get() as {
        sql: string;
      }
    ).sql;
    assert.match(sql, /'sticker'/);
    const cols = db.prepare(`PRAGMA table_info(direct_messages)`).all() as { name: string }[];
    assert.ok(cols.some((c) => c.name === "sticker_id"));
    const integrity = db.pragma("integrity_check") as unknown;
    const ok =
      typeof integrity === "string"
        ? integrity
        : Array.isArray(integrity)
          ? (integrity[0] as { integrity_check?: string })?.integrity_check ??
            (integrity[0] as string)
          : String(integrity);
    assert.equal(ok, "ok");
  });

  test("legacy DB without sticker rebuilds idempotently and preserves rows/indexes", () => {
    const legacyPath = path.join(dir, "legacy.sqlite");
    const legacy = new Database(legacyPath);
    legacy.pragma("foreign_keys = ON");
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        handle TEXT,
        handle_lower TEXT,
        display_name TEXT,
        avatar_json TEXT,
        created_at INTEGER,
        updated_at INTEGER,
        deleted_at INTEGER
      );
      CREATE TABLE room_invites (
        id TEXT PRIMARY KEY,
        sender_id TEXT,
        recipient_id TEXT,
        room_code TEXT,
        status TEXT,
        created_at INTEGER,
        expires_at INTEGER,
        responded_at INTEGER
      );
      CREATE TABLE direct_messages (
        id TEXT PRIMARY KEY,
        sender_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'invite', 'system')),
        body TEXT,
        invite_id TEXT,
        client_msg_id TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        pair_a TEXT GENERATED ALWAYS AS (min(sender_id, recipient_id)) VIRTUAL,
        pair_b TEXT GENERATED ALWAYS AS (max(sender_id, recipient_id)) VIRTUAL,
        CHECK (sender_id <> recipient_id)
      );
      CREATE UNIQUE INDEX ux_dm_client_msg ON direct_messages(sender_id, client_msg_id) WHERE client_msg_id IS NOT NULL;
      CREATE INDEX ix_dm_thread ON direct_messages(pair_a, pair_b, created_at);
      INSERT INTO users(id, display_name, created_at, updated_at) VALUES ('u1','A',1,1),('u2','B',1,1);
      INSERT INTO direct_messages(id, sender_id, recipient_id, kind, body, client_msg_id, created_at, expires_at)
        VALUES ('m1','u1','u2','text','hello','c1',1000,9999999999999);
    `);
    migrateDirectMessagesStickers(legacy);
    migrateDirectMessagesStickers(legacy);
    const row = legacy.prepare(`SELECT * FROM direct_messages WHERE id='m1'`).get() as {
      body: string;
      sticker_id: string | null;
    };
    assert.equal(row.body, "hello");
    assert.equal(row.sticker_id, null);
    const sql = (
      legacy.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='direct_messages'`).get() as {
        sql: string;
      }
    ).sql;
    assert.match(sql, /'sticker'/);
    const idx = legacy
      .prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='direct_messages'`)
      .all() as { name: string }[];
    const names = idx.map((i) => i.name);
    assert.ok(names.includes("ux_dm_client_msg"));
    assert.ok(names.includes("ix_dm_thread"));
    const integrity = legacy.pragma("integrity_check") as unknown;
    const ok =
      typeof integrity === "string"
        ? integrity
        : Array.isArray(integrity)
          ? (integrity[0] as { integrity_check?: string })?.integrity_check ??
            (integrity[0] as string)
          : String(integrity);
    assert.equal(ok, "ok");
    legacy.close();
  });

  test("migration preserves abuse_reports.message_id (FK OFF rebuild)", () => {
    const legacyPath = path.join(dir, "legacy-abuse.sqlite");
    const legacy = new Database(legacyPath);
    legacy.pragma("foreign_keys = ON");
    legacy.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        handle TEXT,
        handle_lower TEXT,
        display_name TEXT,
        avatar_json TEXT,
        created_at INTEGER,
        updated_at INTEGER,
        deleted_at INTEGER
      );
      CREATE TABLE room_invites (
        id TEXT PRIMARY KEY,
        sender_id TEXT,
        recipient_id TEXT,
        room_code TEXT,
        status TEXT,
        created_at INTEGER,
        expires_at INTEGER,
        responded_at INTEGER
      );
      CREATE TABLE direct_messages (
        id TEXT PRIMARY KEY,
        sender_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'invite', 'system')),
        body TEXT,
        invite_id TEXT,
        client_msg_id TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        pair_a TEXT GENERATED ALWAYS AS (min(sender_id, recipient_id)) VIRTUAL,
        pair_b TEXT GENERATED ALWAYS AS (max(sender_id, recipient_id)) VIRTUAL,
        CHECK (sender_id <> recipient_id)
      );
      CREATE TABLE abuse_reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reported_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        message_id TEXT REFERENCES direct_messages(id) ON DELETE SET NULL,
        reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'offensive', 'other')),
        details TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL,
        CHECK (reporter_id <> reported_id)
      );
      INSERT INTO users(id, display_name, created_at, updated_at) VALUES ('u1','A',1,1),('u2','B',1,1);
      INSERT INTO direct_messages(id, sender_id, recipient_id, kind, body, client_msg_id, created_at, expires_at)
        VALUES ('m-abuse','u1','u2','text','report me','c-abuse',1000,9999999999999);
      INSERT INTO abuse_reports(id, reporter_id, reported_id, message_id, reason, status, created_at)
        VALUES ('r1','u2','u1','m-abuse','spam','open',2000);
    `);

    migrateDirectMessagesStickers(legacy);

    const report = legacy.prepare(`SELECT message_id FROM abuse_reports WHERE id='r1'`).get() as {
      message_id: string | null;
    };
    assert.equal(report.message_id, "m-abuse");
    const msg = legacy.prepare(`SELECT id FROM direct_messages WHERE id='m-abuse'`).get();
    assert.ok(msg);
    const violations = legacy.prepare("PRAGMA foreign_key_check").all();
    assert.equal(violations.length, 0);
    legacy.close();
  });

  test("DM sticker send, allowlist, 2s rate limit, reload persistence", () => {
    const { db, ada, bea } = pairFriends();
    const t0 = 50_000;
    const ok = sendDmText(
      db,
      ada,
      bea.id,
      { stickerId: "sticker_cracked", clientMsgId: "dm-s1" },
      t0,
    );
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.message.kind, "sticker");
    assert.equal(ok.message.stickerId, "sticker_cracked");
    assert.equal(ok.message.body, stickerFallbackHe("sticker_cracked"));

    const bad = sendDmText(db, ada, bea.id, { stickerId: "nope", clientMsgId: "dm-bad" }, t0 + 3000);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.code, "invalid_sticker");

    const limited = sendDmText(
      db,
      ada,
      bea.id,
      { stickerId: "sticker_gg", clientMsgId: "dm-s2" },
      t0 + 500,
    );
    assert.equal(limited.ok, false);
    if (!limited.ok) assert.equal(limited.code, "rate_limited");

    const again = sendDmText(
      db,
      ada,
      bea.id,
      { stickerId: "sticker_gg", clientMsgId: "dm-s3" },
      t0 + 2500,
    );
    assert.equal(again.ok, true);

    const stored = db
      .prepare(`SELECT kind, body, sticker_id FROM direct_messages WHERE client_msg_id='dm-s1'`)
      .get() as { kind: string; body: string; sticker_id: string };
    assert.equal(stored.kind, "sticker");
    assert.equal(stored.sticker_id, "sticker_cracked");
    assert.equal(stored.body, stickerFallbackHe("sticker_cracked"));
  });
});

describe("Wave 2 sticker assets on disk", () => {
  test("six locked webp files exist with expected sizes", () => {
    const dir = path.join(repoRoot, "client/public/avatars/stickers");
    const expected: Record<string, number> = {
      "sticker_gg.webp": 8144,
      "sticker_sweat.webp": 7392,
      "sticker_cracked.webp": 7642,
      "sticker_genius.webp": 7494,
      "sticker_mindblown.webp": 8752,
      "sticker_hurry.webp": 7202,
    };
    for (const [name, size] of Object.entries(expected)) {
      const file = path.join(dir, name);
      assert.ok(existsSync(file), name);
      assert.equal(statSync(file).size, size, name);
    }
  });
});

describe("Shop fixes 2026-12-29 — price, preview vs equip, FX loop", () => {
  const shopSource = readFileSync(path.join(repoRoot, "client/src/screens/AvatarShop.tsx"), "utf8");
  const fxMini = readFileSync(path.join(repoRoot, "client/src/components/FxMiniLoop.tsx"), "utf8");
  const tokens = readFileSync(path.join(repoRoot, "client/src/styles/tokens.css"), "utf8");
  const globalCss = readFileSync(path.join(repoRoot, "client/src/styles/global.css"), "utf8");
  const copyEn = readFileSync(path.join(repoRoot, "client/src/copy.ts"), "utf8");
  const copyHe = readFileSync(path.join(repoRoot, "client/src/i18n/he.ts"), "utf8");

  test("sticker pack shows price row and missing-coins copy (not avatarNotEnough)", () => {
    assert.match(shopSource, /sticker-price-row/);
    assert.match(shopSource, /stickerBuy/);
    assert.match(shopSource, /shopMissingCoins/);
    assert.match(shopSource, /stickerOwned/);
    assert.doesNotMatch(
      shopSource.slice(shopSource.indexOf("function StickerPackCard")),
      /avatarNotEnough/,
    );
    assert.match(copyEn, /stickerBuy:\s*"Buy · \{price\}"/);
    assert.match(copyHe, /stickerBuy:\s*"קנייה · \{price\}"/);
    assert.match(copyHe, /shopMissingCoins:\s*"חסרים \{n\} מטבעות"/);
    assert.match(globalCss, /\.sticker-price-row/);
    assert.match(globalCss, /background:\s*#e6e0d6/);
  });

  test("cosmetic cards use compact mini-board (no keys) and hide tier on card", () => {
    assert.match(shopSource, /compact\?: boolean/);
    assert.match(shopSource, /compact \? null/);
    assert.match(shopSource, /<MiniBoardPreview themeId=\{item\.id as ThemeId\} compact \/>/);
    assert.match(globalCss, /\.cosmetic-tile \.cosmetic-mini-keys \{\s*display:\s*none;/);
    assert.match(globalCss, /\.cosmetic-tile \.cosmetic-tier \{\s*display:\s*none;/);
    assert.match(globalCss, /\.cosmetic-tile-preview \{[\s\S]*overflow:\s*hidden/);
    assert.match(globalCss, /min-height:\s*196px/);
    assert.match(shopSource, /cosmetic-fx-desc/);
  });

  test("FX solve-moment loop is CSS-only with 3200ms cycle, visibility pause, no canvas/grid in cards", () => {
    const fxCode = fxMini.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const scene = readFileSync(path.join(repoRoot, "client/src/components/FxSolveScene.tsx"), "utf8");
    assert.match(fxMini, /FxSolveScene/);
    assert.doesNotMatch(fxCode, /<canvas|requestAnimationFrame|lottie|\.gif/i);
    assert.doesNotMatch(scene, /MiniBoardPreview|cosmetic-mini-board/);
    assert.match(tokens, /--fx-cycle:\s*3200ms/);
    assert.match(tokens, /@keyframes fx-sc-dlg/);
    assert.match(tokens, /animation-play-state:\s*paused/);
    assert.match(tokens, /prefers-reduced-motion:\s*reduce/);
    assert.match(shopSource, /IntersectionObserver/);
    assert.match(shopSource, /fx-paused/);
    assert.match(shopSource, /is-visible/);
    assert.match(shopSource, /FxMiniLoop/);
    assert.match(shopSource, /fx-stage/);
    assert.match(shopSource, /fxSolveCaption/);
    assert.doesNotMatch(shopSource, /cosmetic-fx-badge/);
    assert.match(shopSource, /FxMiniLoop fxId=\{item\.id as FxId\} themeId=\{equippedThemeId\}/);
    assert.doesNotMatch(shopSource, /cosmetic-fx-thumb/);
  });

  test("owned/free equip immediately; preview only for buy/coins/achievement; fixed shop hero", () => {
    assert.match(shopSource, /function onCosmeticTileTap/);
    assert.match(shopSource, /function onAccessoryTileTap/);
    assert.match(shopSource, /resolveShopTileTap/);
    assert.match(shopSource, /shop-hero/);
    assert.match(shopSource, /shopHeroInUse/);
    assert.doesNotMatch(shopSource, /equipAccessory/);
    assert.doesNotMatch(shopSource, /useCosmetic/);
    assert.doesNotMatch(shopSource, /avatar-back-current/);
    assert.doesNotMatch(shopSource, /avatarTabFinish/);
    assert.doesNotMatch(shopSource, /id: "finish"/);
    assert.match(shopSource, /chipPreviewInUse/);
    assert.match(shopSource, /COLOR_FINISH_ITEMS/);
    assert.doesNotMatch(globalCss, /\.avatar-back-current/);
    assert.match(globalCss, /\.shop-hero\s*\{/);
    assert.match(globalCss, /height:\s*344px/);
    assert.match(copyEn, /shopHeroInUse:\s*"✓ In use: \{name\}"/);
    assert.match(copyHe, /shopHeroInUse:\s*"✓ בשימוש: \{name\}"/);
    assert.match(copyEn, /shopBuyUse:\s*"Buy & use · \{price\}"/);
    assert.match(copyHe, /shopBuyUse:\s*"קנו והפעילו · \{price\}"/);
    assert.match(copyEn, /chipPreviewInUse:/);
    assert.match(copyHe, /chipPreviewInUse:/);
    assert.match(copyEn, /fxDescLightning:\s*"Burning frame and rays around the win dialog"/);
    assert.match(copyHe, /fxDescLightning:\s*"מסגרת בוערת וקרניים סביב חלון הניצחון"/);
    assert.match(copyEn, /fxLockOpen:\s*"Lock Snap"/);
    assert.match(copyHe, /fxLockOpen:\s*"פתיחת המנעול"/);
    assert.match(copyHe, /fxUpgraded:\s*"האפקט שודרג"/);
  });
});
