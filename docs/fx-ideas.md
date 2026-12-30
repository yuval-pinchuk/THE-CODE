# Nine Lock v74: better victory FX concepts (Prodmon, 2026-12-30)

Status: FINAL, approved by Yuval 30.12 12:08. Ready to code. Local only, no code, no PR. Source read: `/tmp/v73-src` @ 2dbb5e4 (main after #152).

## 0. Why the current FX feel weak (root cause)

- `.vfx-layer` is `z-index: 1` inside `.celebration-backdrop`; `.celebration-modal` is `z-index: 2` (`position: relative`). Every FX paints **behind** the dialog.
- At 360px the dialog is about 328px wide (backdrop padding 1rem each side) and roughly 330–380px tall, centered. That leaves only about 16px strips at the sides and a band above and below. Anything centered on the dialog is covered.
- **קונפטי זהב (600):** same theme particle shapes and same motion as Classic. The only changes are a gold/coral palette and 75 → 95 particles. On Obsidian Gold the theme particles are already gold, so there is almost no difference.
- **ברק טורקיז (950):** the pulse is 220px and the arc 260px, centered at (50%, 38%), which is inside the dialog. Only thin slivers can show past the dialog edges.
- **פתיחת כספת (1,800):** the 520px beam does reach past the dialog, so it reads better. Keep it as the reference for "visible around the dialog".

Design rule for every new FX: **it must live where the dialog is not, or on top of the dialog.** That means (a) before the dialog appears, on the board, (b) in the bands above and below the dialog and as a frame around it, or (c) on the dialog card itself in a layer above it with `pointer-events: none`.

Layering contract proposed for all new FX:
- `.vfx-front`: `position:absolute; inset:0; z-index:3; pointer-events:none`, a sibling after `.celebration-modal`. It holds only decorative strokes, sheens and coins, never a filled shape over text or buttons.
- Pre-dialog FX play on the play screen itself, under a transparent placeholder, before `SolveCelebration` mounts.

Timing contract: the coin reward must never be delayed in a way the player feels as lag. See the open question in §6.

---

## 1. Concepts

### C1. פתיחת המנעול / Lock Snap (pre-dialog takeover), recommended #1
**Look, frame by frame** (t = 0 is the moment the winning guess is accepted):
- 0–80ms: the board dims slightly (existing backdrop color at 20%). The 9 solved cells get a 2px ring in the theme accent.
- 80–330ms: a gold **shackle** (the Lock-Bot shackle shape, inline SVG, stroke 10px, `#e8c56e` with `#ffe56a` highlight) drops in from the top and settles over the 3×3 board (`translateY` + `scale`, ease-out).
- 330–420ms: the shackle's right leg **snaps open**: it rotates −28° around its left leg (`transform: rotate`), with a 6px upward kick.
- 420–640ms: a ring shockwave expands from the lock center across the board (`scale` 0.4 → 2.2, `opacity` 0.8 → 0). The 9 cells flip to gold in a diagonal sweep (top-right → bottom-left in RTL reading order), 12ms apart, each a 120ms `rotateY` 0 → 180° flip revealing a gold face.
- 560–650ms: the shackle and glow fade out (`opacity`).
- **650ms: `SolveCelebration` mounts** (today it mounts at 0). Behind it, the theme particles burst as in Classic, so the dialog moment still has life.
- **Tap to skip:** a tap/click anywhere during 0–650ms cancels the sequence and mounts the dialog immediately. The skip listener is `pointerdown` on a transparent full-screen layer, so the tap never reaches the board or a button.
- **Final (Yuval, 30.12 12:08):** total delay 650ms (not 1.25s), tap to skip, 300ms with reduced motion. Solver only; other players see the dialog as today.
**Relative to the dialog:** entirely **before** it. Nothing can be hidden, because the dialog isn't there yet. The board takeover is the "wow", and the dialog is the payoff.
**Distinct from Classic: 5/5.** Classic never touches the board and has no object or story. This is the brand moment: the lock opens.
**Price:** 1,800 (Legendary, ≥ 150 games). It is the flagship.
**Performance:** CSS/SVG only, no canvas for the hero. About 14 elements: 1 shackle SVG (2 paths), 1 ring, 9 cell overlays, 1 dim layer. Only `transform` and `opacity` animate. Cell gold faces are pre-painted pseudo-elements whose opacity is toggled, not background-color animation. Budget on mid-range Android: under 3ms per frame, no layout, no paint after the first frame. Total 650ms.
**Reduced motion:** no snap, flip or shockwave. A static open-shackle outline in gold sits over the board for 300ms and fades, then the dialog appears with the existing 300ms `--bt-vfx-reduced-glow`. Adds no delay beyond 300ms.
**Theme shapes (§1.5.1):** the shackle and ring use the theme accent (`--bt-cell-active-ring` / theme glow: teal, mint, cyan, champagne). The cell flip face uses the theme's light accent. The particle burst after the dialog keeps the theme shapes at 100%.

### C2. מסגרת בוערת וקרניים / Ignited Frame & Rays (frames the dialog), recommended #2
**Look, frame by frame** (t = 0 is dialog mount):
- 0–250ms: the dialog slides up as today.
- 200–700ms: a **light stroke runs around the dialog border**. Two SVG `rect` strokes with `pathLength=100` animate `stroke-dashoffset` from the top center outward to both sides and meet at the bottom. Color `#ffe56a` → `#f5c518`, stroke 3px, with a soft glow (a static `drop-shadow` filter, not animated).
- 450–1400ms: **12 rays** burst outward from behind the dialog edges, only in the directions that leave the dialog: upward fan, downward fan and the corners. Each ray is a thin tapered triangle, 90–160px long, `#f5c518` at 70%. They scale from 0.2 → 1 along their own axis and fade to 0.35, then rest.
- 1400–2200ms: the border stroke keeps a slow **glint** traveling around it once (dash offset), then settles as a 2px gold border while the dialog is held.

**Relative to the dialog:** **around** it. The stroke sits on the dialog edge (front layer, z-index 3, pointer-events none), and the rays start at the dialog edge and travel outward into the visible bands. Nothing important is behind the dialog.
**Distinct from Classic: 4/5.** Classic has a soft glow and particles. This has a drawn, moving outline and directional rays, readable even in a still screenshot.
**Price:** 950 (Rare, about 50 games). Replaces lightning at the same price.
**Performance:** CSS/SVG only. About 15 elements: 2 stroke rects, 12 rays, 1 glow. `transform`, `opacity` and `stroke-dashoffset` (dashoffset repaints a tiny stroke area only). No canvas. Under 2ms per frame.
**Reduced motion:** a static 2px gold border on the dialog plus 12 static rays at 35% opacity, fading in over 300ms. No traveling glint.
**Theme shapes:** rays are tinted by theme accent at the tips (teal, mint, cyan, champagne). Theme particles continue at 50% in the bands above and below the dialog, emitted from the dialog edges rather than the center, so they are not hidden.

### C3. רדיד זהב ומעוף מטבעות / Gold Foil & Coin Flight (on the dialog), recommended #3
**Look, frame by frame** (t = 0 is dialog mount):
- 0–250ms: the dialog slides up. Its card gets a subtle warm gold tint on the border (2px `#e8c56e`).
- 300–1100ms: a **foil sheen** sweeps diagonally across the dialog card: a 60px-wide skewed band of white/gold gradient at 35% opacity, moved with `translateX` from inline-start to inline-end (mirrored in RTL), clipped to the card by `overflow:hidden` on a decorative overlay. Text stays readable because the band is translucent.
- 700ms: the reward line "‎+20" pops (`scale` 1 → 1.25 → 1).
- 750–1500ms: **8–10 gold coins** (existing coin icon, 16px) burst from the reward line and fly on curved paths to the coin balance pill in the top bar, staggered 40ms. Each coin is one element with `translate` keyframes. If the balance pill isn't on screen (Daily/Weekend result), coins fly to the reward line's coin icon and vanish with a small pop.
- 1500–1700ms: the balance pill bumps (`scale` 1 → 1.12 → 1) as the last coin lands. The displayed balance is not changed by the FX; it already updated as today.

**Relative to the dialog:** **on** it and above it. The sheen is on the card, and the coins fly in the front layer above the dialog toward the top bar. Fully visible.
**Distinct from Classic: 4/5.** It connects the win to the coins earned, which no current FX does. Gold reads as premium.
**Price:** 600 (Rare entry). Replaces Gold Confetti at the same price.
**Performance:** CSS only. About 13 elements: 1 sheen, 1 tint border, 10 coins, 1 pill bump. Only `transform` and `opacity`. Coin paths use 3 keyframes each. Under 2ms per frame. Coin target position is measured once on mount (`getBoundingClientRect`), with no per-frame reads.
**Reduced motion:** no sheen sweep and no flying coins. The dialog shows a static gold border and a static foil highlight in the top corner, and the reward line gets the 300ms glow.
**Theme shapes:** the sheen is gold on every theme (gold is the FX identity). Theme particles play at 60% in the bands above and below the dialog, keeping their theme shapes.

### C4. גל הלם / Shockwave Pulse (screen-level)
**Look:** 0–120ms a white flash at 25% over the board; 120–600ms two concentric rings expand from the screen center past the edges (`scale` 0.2 → 3, `opacity` 0.9 → 0), stroke 6px in the theme accent; 120–420ms the whole play screen does a **scale punch** (1 → 1.025 → 0.99 → 1) like a camera hit; 600ms the dialog mounts and theme particles burst.
**Relative to the dialog:** starts **before** it (about 600ms) and the rings finish around the dialog edges.
**Distinct from Classic: 3/5.** Strong impact, but generic: many games use shockwaves, and it has no Nine Lock identity.
**Price:** 950.
**Performance:** CSS only, 4 elements, `transform`/`opacity`. The screen punch scales the app shell, which is cheap but can blur text for a few frames on low-end GPUs.
**Reduced motion:** one 300ms static glow, no punch.
**Theme shapes:** ring color from the theme accent; particles unchanged.
**Caution:** screen shake and flashes can bother motion-sensitive players. Keep the punch ≤ 2.5% and never flash more than once.

### C5. התנפצות הספרות / Digit Shatter (pre-dialog)
**Look:** 0–500ms the 9 solved digits crack; 500–1000ms each digit breaks into 4 shards that fly outward and fade, revealing a gold keyhole in the board center; 1000–1200ms the keyhole glows; 1200ms the dialog mounts.
**Relative to the dialog:** before it, so it is visible.
**Distinct from Classic: 4/5.** But it destroys the solved code at the exact moment the player wants to see it, and it overlaps C1 in timing and slot.
**Price:** 1,800.
**Performance:** CSS only, about 36 shard elements (9 × 4) plus the keyhole. Fine, but the heaviest of the set.
**Reduced motion:** static cracked-digit outlines for 300ms.
**Theme shapes:** shards take the theme tile color; keyhole uses the theme accent.
**Verdict:** backup only. Prefer C1 for the pre-dialog slot.

---

## 2. Ranking for v74

| Rank | Concept | Slot | Price | Why |
|---|---|---|---|---|
| 1 | C1 פתיחת המנעול / Lock Snap | before dialog | 1,800 | Biggest "wow", brand story, impossible to hide |
| 2 | C2 מסגרת בוערת וקרניים / Ignited Frame & Rays | around dialog | 950 | Direct fix for "hidden by the popup", clearly different in a still frame |
| 3 | C3 רדיד זהב ומעוף מטבעות / Gold Foil & Coin Flight | on dialog | 600 | Visible, ties win to coins, fixes "gold looks like regular" |
| 4 | C4 גל הלם / Shockwave | before/around | 950 | Good impact but generic |
| 5 | C5 התנפצות הספרות / Digit Shatter | before dialog | 1,800 | Hides the solved code; overlaps C1 |

Catalog after v74 (proposed): רגיל 0 · רדיד זהב ומעוף מטבעות 600 · מסגרת בוערת וקרניים 950 · פתיחת כספת 1,800 (unchanged) · פתיחת המנעול 1,800 as a **new** item, or swapped in for vault if Yuval wants only 3 paid FX. Recommendation: add Lock Snap as a 4th paid FX at 1,800 and keep Vault Unlock, since vault already reads well around the dialog.

## 3. Existing owners of Gold Confetti and Lightning

Options:
- **A. Auto-upgrade in place (same id).** `fx_gold_confetti` renders C3, `fx_lightning` renders C2. Names and descriptions in the shop change to the new ones. Ownership, equipped state and price paid stay. No migration of ids.
- **B. Grandfather + free swap.** Old FX stay available to owners, and owners get a one-time free swap to any new FX of equal or lower price.

**Recommendation: A, auto-upgrade in place.** Owners keep exactly what they own and get a strictly better effect at the same id and price, so nobody loses value. It needs no new UI, no swap flow and no refunds. Show a one-time, dismissible line in the Effects tab for owners: "האפקט שברשותך שודרג" / "Your effect was upgraded". If Yuval prefers to keep the old look available, use B, which is also fair but costs extra UI and QA.

Edge cases: a player who owns the FX but has another equipped keeps ownership of the upgraded id. Players who bought at the old price are not charged again. Shop preview cards and the top stage (shop-fx-preview spec) must show the new FX peak frames.

## 4. PlayScreen parity checklist (mandatory)
- **Post-guess medals popup:** unchanged. FX plays only on the win celebration/results, never on the per-guess medal popup.
- **Wrong-guess error feedback:** unchanged. No FX on wrong guesses.
- **Mobile back button:** unchanged. Back closes the celebration as today; any running FX stops on unmount (cancel animations, no leftover overlay).
- Applies the same way in room games, Vs Computer, Daily, Archive and Weekend results, and only for the viewer who solved (same rule as §1.5 of Wave 2). Spectators and losers keep Classic.

## 5. Exit / end-state matrix (cosmetic, no economy change)

| Mode | Win (viewer solved) | Loss / spectator | Continue | Restart | Early exit | Late exit |
|---|---|---|---|---|---|---|
| Multiplayer | equipped FX plays | Classic | FX stops when leaving celebration | FX stops | no FX | results FX only if viewer won |
| Vs Computer | equipped FX plays | Classic | n/a | FX stops | no FX | results FX if solved |
| Daily / Archive / Weekend | equipped FX on solved result | Classic | n/a | n/a | no FX | solved result FX |

Coin feedback: the reward line inside the dialog and the balance pill stay where they are today. C3 adds coin flight **to** the balance pill as decoration only.

## 6. Yuval's decisions (30.12 12:08, final)
- All 3 concepts approved: C1 Lock Snap (1,800), C2 Ignited Frame & Rays (950), C3 Gold Foil & Coins (600).
- Upgrade in place for existing owners on the same ids, with the one-time note "האפקט שודרג" (§ above).
- Lock Snap delay: **650ms** with tap to skip; 300ms with reduced motion.
- This file is now the final Ready-to-Code spec for Codemon. No PR from Prodmon.
