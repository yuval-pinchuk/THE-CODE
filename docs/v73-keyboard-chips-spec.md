# Spec: v73 keyboard across the app + selected line chip in every board theme

Status: Ready-to-Code draft for Opsmon. Based on `main` 06f5a2d (PR #150 merged). No code changed.
Goal: v73 goes to Closed Testing before the Production submission. Two v72 device bugs: (1) opening the keyboard squeezes the content into a strip at the top with a big empty teal area down to the keyboard; (2) in dark board themes you can't see which line chip (A B C X Y Z) is selected in "המהלך שלך".

Out of scope: redesigning any screen, new copy, iOS-specific keyboard work (the iOS layout must not regress), and chip sizes or positions.

---

## Part 1: Keyboard across the whole app

### What the screenshots show (measured, 1080×2340 px)
| Screenshot | App content ends at | Keyboard top | Empty teal band |
|---|---|---|---|
| v72 DM chat | y=473 | y=1407 | 934 px |
| v72 Settings, gift code | y=473 | y=1407 | 934 px |
| WhatsApp reference | composer sits right on the keyboard | y=1407 | none |

The keyboard is 2340 − 1407 = 933 px tall. 1407 − 933 = 474, which matches where the content ends (473). So the keyboard height is being taken away **twice**. The empty band is exactly #0B3D4A, the native window background (`nav_bar`), not a web background. That means the **WebView itself** is too short.

### Root cause
1. `android/app/src/main/AndroidManifest.xml`: `android:windowSoftInputMode="adjustResize"`. The window/content is resized to sit above the keyboard.
2. `MainActivity.applySystemBarInsets` (`MainActivity.java`, the `applySystemBarInsets` method) also sets the WebView's **bottom margin to `ime.bottom`**, with the comment "Edge-to-edge ignores adjustResize". On the v72 device, adjustResize is **not** ignored, so the IME height is subtracted twice. The comment is wrong for this device.
3. The WebView is black (`INTRO_FRAME`) and its parent is `nav_bar` #0B3D4A, so the missing part shows as teal.
4. Settings has no JS keyboard code, yet it breaks in exactly the same way. That confirms the cause is native, not CSS.
5. The web layer adds a second risk. `useKeyboardInset` (`client/src/keyboardInset.ts`) sets `--kb-inset` and `--vv-height` from `visualViewport`. These drive `padding-bottom: var(--kb-inset)` on `.chat-scrim` (global.css:3288) and `.dm-sheet-scrim` (5170), and the sheet `max-height` uses `--vv-height` (3300–3306, 3817). On Android WebView the visual viewport can shrink when the IME opens even though the WebView was already resized. If that happens, the sheets shrink a second time.
6. Not involved: `capacitor.config.ts` has no Keyboard plugin (the plugin isn't installed). `viewport-fit=cover` is set, with no `interactive-widget`. `html`/`body`/`#root` use `min-height: 100%`, and `.app-shell` uses `min-height: 100dvh`. Edge-to-edge comes from `setDecorFitsSystemWindows(false)` with `shortEdges` cutout mode, and the system-bar padding itself is correct.

### Decision: one native resize, and the web layout fills 100% of the WebView
The WebView is sized once, natively, to the area above the keyboard. Every web layout then fills the WebView with `height: 100%` / `inset: 0`. On the native Android app the web layer adds **no** keyboard inset.
Why: it works the same on every screen, including ones with no keyboard code (Settings). It behaves like WhatsApp, where the window simply gets shorter. It doesn't depend on JS timing. And `--kb-inset` stays available for mobile web and iOS Safari, where the browser overlays the keyboard instead of resizing.

### Exact changes
**Native (Android)**
- Keep `windowSoftInputMode="adjustResize"`. Do not switch to `adjustPan`: panning would hide the header.
- In `MainActivity.applySystemBarInsets`, apply the IME only for the part the window has not already given up:
  ```java
  View root = getWindow().getDecorView();
  int rootH = root.getHeight();
  int parentH = ((View) webView.getParent()).getHeight();
  int alreadyResized = Math.max(0, rootH - parentH - bars.top - bars.bottom /* system bars the parent may already exclude */);
  int imeExtra = Math.max(0, ime.bottom - alreadyResized);
  int bottom = Math.max(bars.bottom, imeExtra > 0 ? imeExtra : bars.bottom);
  ```
  Codemon may use an equivalent measurement, for example the visible display frame from `getWindowVisibleDisplayFrame`. The requirement is the invariant below, not this exact code.
  **Invariant:** while the IME is shown, the WebView's bottom edge in window coordinates is within 1 dp of the IME top. While it is hidden, the WebView's bottom edge is at the nav-bar top, as today.
- Keep consuming the insets (returning NONE) as today, so the web `env(safe-area-inset-*)` values don't change.
- Update the wrong comment.
- The margin must follow the IME animation frame by frame, or jump once without a visible intermediate state where the WebView is too short.

**Web (native Android only)**
- Add a root flag, for example `html.native-android` (set when `Capacitor.getPlatform() === "android"`).
- Under that flag, `useKeyboardInset` sets `--kb-inset: 0px` and `--vv-height` = the layout height (`window.innerHeight`). `data-kb-open` may still be computed, because it only collapses the quick chips.
- Result: `.chat-scrim` and `.dm-sheet-scrim` get no extra bottom padding, and sheet max-heights are bounded by the WebView, which already ends at the keyboard.
- Mobile web and iOS keep the current `visualViewport` logic unchanged.
- `SettingsScreen.tsx:613` calls `scrollIntoView({block:"center"})` on focus. Keep it, but it must not scroll the page so far that the Settings header leaves the screen. Use `block: "nearest"` if it does.

### Every text input (grep of `<input`, `<textarea`, `contentEditable`; hidden, radio, checkbox and range inputs excluded)
| # | Surface | File:line | Container | Keyboard open: expected behavior |
|---|---|---|---|---|
| 1 | Home: join room code | `client/src/screens/Lobby.tsx:472` | Full screen (scrollable `.app-shell`) | The field and its Join button are fully visible above the keyboard. The page scrolls just enough to show them. The header may scroll away. |
| 2 | Find game: name | `client/src/screens/FindGame.tsx:68` | Full screen | The name field and the primary button below it are visible above the keyboard. |
| 3 | Vs Computer setup: name | `client/src/screens/VsSetup.tsx:73` | Full screen | Same as #2. If the field is autofocused on entry, the layout is already correct when the keyboard appears. |
| 4 | Choose/edit @handle | `client/src/social/HandleModal.tsx:180` | Modal (`.modal-backdrop` bottom-aligned, `.modal` max-height 90dvh) | The modal sits on the keyboard with the input, the status line and the Save button visible. If 90dvh is taller than the space above the keyboard, the modal shrinks to fit and scrolls inside. |
| 5 | Friends: search / add by handle | `client/src/social/FriendsSheet.tsx:271` | Bottom sheet (full height, `.social-friends-sheet`) | The search row stays at the top and the results list fills down to the keyboard and scrolls. |
| 6 | Room chat composer | `client/src/components/RoomChat.tsx:542` | Bottom sheet (`.chat-scrim`/`.chat-sheet`) | The sheet fills the space from its top down to the keyboard. The composer is pinned right above the keyboard. The latest messages are visible above the composer. Quick chips may collapse (`data-kb-open`). |
| 7 | Friend DM composer | `client/src/social/DmSheet.tsx:593` | Full-height sheet (`.dm-sheet`) | The DM header stays at the top. The message list fills the middle and is scrolled to the latest message. The composer is pinned right above the keyboard. No teal gap. |
| 8 | Report player: details | `client/src/social/ReportModal.tsx:117` | Sheet (`.dm-report-sheet`) | The textarea and the Send button are visible above the keyboard. The sheet scrolls inside if needed. |
| 9 | Settings: gift code | `client/src/components/SettingsScreen.tsx:593` | Full screen (`.settings-screen`); not shown in the mid-game sheet | The Settings content fills down to the keyboard. The gift field, the "מימוש / Redeem" button and the message line are visible right above the keyboard. The Settings header stays visible if it fits. |
| 10 | Settings: restore with recovery code | `client/src/components/SettingsScreen.tsx:734` | Full screen | Same as #9: the field and its restore button are visible above the keyboard. |

There is no separate feedback form and no other search field.

### Shared rules for all 10
- **Fill:** the content or sheet background reaches the top of the keyboard. There is no band of window background between them, and the gap is at most 1 dp.
- **Focused field:** fully visible, with at least 8 px between it and the keyboard.
- **Chat (#6, #7):** if the list was at the bottom before the keyboard opened, it stays at the latest message. If the player had scrolled up to read older messages, the scroll position is kept.
- **Keyboard close:** the layout returns to its full height with no leftover gap or jump. Sheets go back to their previous height (room chat about 60%). The scroll position is kept.
- **Send in chat:** the keyboard stays open and the composer stays in place.
- **Rotation with the keyboard open:** the layout is recomputed for the new size. The focused field stays visible and there is no gap. The activity uses `configChanges`, so the WebView is not recreated.
- **Hardware/gesture Back with the keyboard open:** the first Back closes the keyboard only. The screen, sheet or modal stays open and the typed text is kept. The next Back does what it does today. This is Android's default, and the existing `App.addListener("backButton")` (`useBackButton.ts`) must not also close the sheet on that first press.
- **RTL:** in Hebrew the layout is mirrored, but the vertical behavior is identical. Codes and handles stay `dir="ltr"` as today.
- **Gesture vs 3-button navigation:** both behave the same. The composer sits on the keyboard, and the nav-bar padding is not added twice while the keyboard is open.
- **Notch/cutout:** the top inset stays as today. Nothing goes under the status bar or cutout when the keyboard opens.
- **Small screens:** works at 320×568, 360×740/800 and 412×915, and in landscape.

### Acceptance criteria Yuval can check on the phone
1. DM chat: tap the message field. The DM fills the screen down to the keyboard, the composer sits right above the keyboard, the latest messages are visible, and there is no teal gap.
2. Settings gift code: tap the field. Settings fills down to the keyboard, and the field and "מימוש" are visible right above it, with no teal gap.
3. Settings recovery code: same as 2.
4. Home room code: tap the code field. The field and the Join button are visible above the keyboard.
5. Find game name: the field and the button below it are visible above the keyboard.
6. Vs Computer name: same as 5.
7. Handle modal: the input and Save are visible above the keyboard, and the modal isn't cut off.
8. Friends search: the search field stays visible and the results scroll down to the keyboard.
9. Room chat: the composer sits right above the keyboard and the latest messages are visible.
10. Report details: the textarea and Send are visible above the keyboard.
11. Back while typing: the first Back closes only the keyboard, the screen stays open, and the text is kept.
12. Close the keyboard: every screen returns to full height with no leftover gap.
13. Rotate while typing (if rotation is enabled): no gap, and the field stays visible.
14. Repeat 1 and 2 with 3-button navigation and with gesture navigation, and in Hebrew and English. The result is the same.
15. Compare with WhatsApp on the same phone: the composer position matches.

---

## Part 2: Selected line chip in "המהלך שלך"

### Root cause
`.chip.selected` (global.css:888) sets `background: var(--navy)` (#0b3d4a) and white text. `tokens.css` loads **after** `global.css` (`main.tsx:7-8`), and `[data-board-theme] .chip` (tokens.css:156) sets `background: var(--bt-chip-bg); color: var(--bt-chip-fg)`. Both selectors have the same specificity (0,2,0), so the later rule wins and **the selected chip is painted exactly like an unselected one** in vault, blueprint and obsidian. The chips also have no `aria-pressed`. There are 4 board themes: classic (no attribute), vault, blueprint and obsidian (`shared/cosmetics.ts:171`).

The same `.chip.selected` is used by the digit chips in the coin-marks modal (`HistoryCoinMarksModal.tsx:106-125`), so the fix applies there too.

### Selected state, every theme (existing tokens only)
- `[data-board-theme] .line-picker .chip.selected, [data-board-theme] .coin-marks-digits .chip.selected { background: var(--bt-toggle-active-bg); color: var(--bt-toggle-active-fg); }` plus a 2px ring: `box-shadow: 0 0 0 2px var(--bt-toggle-active-bg)` (or `outline: 2px solid`).
- Unselected chips get a transparent 2px ring (`box-shadow: 0 0 0 2px transparent`) so selecting one doesn't change its size.
- `font-weight: 900` when selected (800 unselected). This is the third, non-color cue.
- Classic keeps its current look (navy fill, white text) and adds the same 2px navy ring and weight 900.
- Markup: each line chip gets `aria-pressed={selected}`. The chips are independent toggle buttons, so `aria-pressed` fits better than `aria-checked`.
- **Disabled** (line blocked, `disabled={disabled || lineBlocked(...)}`): keep the current look. A disabled chip is never selected. Add `opacity: 0.55` only if it has no disabled style today, and keep it distinguishable from unselected.
- **Focus-visible**, distinct from selected: `outline: 3px solid <focus>`, `outline-offset: 3px`. The 3px gap shows the panel color between the chip and the outline, so focus never looks like the selected ring.
  - classic: #0b3d4a
  - vault: `--bt-ink` #eef6f6
  - blueprint: `--bt-ink` #f2f8ff
  - obsidian: `--bt-ink` #f6eedc
  - Today `:where(.digit-chip, .chip.selected):focus-visible` uses a white outline, which disappears on the light selected fills of the dark themes. Override it per theme.

### Contrast (computed from the token hex values; translucent colors composited over what is behind them)
| Theme | Panel bg | Unselected chip bg | Selected bg / ring | Selected text | Selected vs unselected | Selected vs panel | Text on selected | Focus vs panel |
|---|---|---|---|---|---|---|---|---|
| Classic | #fff8ef | #e4ebe1 (teal 12% on panel) | #0b3d4a | #ffffff | 9.70 | 11.19 | 11.79 | 11.19 |
| Vault | #18242c | #1e3a40 | #5ce1cf | #0b2a2e | 7.57 | 9.89 | 9.48 | 14.42 (`--bt-ink`) |
| Blueprint | #0f2744 | #13315a | #7dd3fc | #0f2744 | 7.80 | 9.04 | 9.04 | 15.06 (`--bt-ink`) |
| Obsidian | #1a1917 | #1e1b16 | #e8c56e | #121214 | 10.33 | 10.58 | 11.26 | 15.21 (`--bt-ink`) |
| Today, dark themes | | | same as unselected | | **1.00** (navy, if it applied: vault 1.03, blueprint 1.10, obsidian 1.46) | | | |

Every theme meets the targets: at least 3:1 for the selected fill/ring against both the unselected chip and the panel, and at least 4.5:1 for text on the selected chip. The selected fill is the theme's own toggle-active color, the same one the history line filter already uses for its selected state (tokens.css:229-231).

---

## QA: Given/When/Then
**Keyboard**
1. Given the Android app on a device, when I open a DM and tap the composer, then the DM sheet's bottom edge is at the keyboard top (within 1 dp), the composer is visible, and the latest message is visible.
2. Given Settings, when I tap the gift-code field, then the Settings background reaches the keyboard and the field and Redeem are visible.
3. Given any of the 10 inputs, when the keyboard opens, then no #0B3D4A band appears between the content and the keyboard.
4. Given the keyboard is open in a sheet, when I press Back once, then only the keyboard closes. When I press Back again, then the sheet closes.
5. Given the keyboard is open, when I close it with the keyboard's own hide button, then the layout returns to full height with no gap.
6. Given room chat or DM scrolled to the bottom, when the keyboard opens, then the latest message is still visible. Given I had scrolled up, then my position is kept.
7. Given mobile web in Chrome Android, when the keyboard opens in a DM, then the behavior is no worse than v72 (the `visualViewport` path is unchanged).
8. Given Hebrew RTL, and separately 3-button navigation, when the keyboard opens, then criteria 1–3 still hold.

**Chips**
9. Given each of vault, blueprint and obsidian, when I select line X, then the X chip has the theme's accent fill, a 2px ring and heavier text, and it is clearly different from A B C Y Z.
10. Given classic, when I select a line, then the chip is navy with white text as today, plus the 2px ring.
11. Given a keyboard/D-pad or TalkBack, when focus lands on a chip, then a 3px outline with a visible gap appears, different from the selected style. TalkBack announces selected/not selected (`aria-pressed`).
12. Given a blocked line, then its chip is disabled and never shown as selected.
13. Given the coin-marks modal on a dark theme, when I pick a digit, then the selected digit chip is clearly marked.

## Pre-PR checks (Codemon, before opening the PR)
1. **Emulator, IME shown:** open the DM composer, then run `adb shell dumpsys input_method | grep -E "mInputShown|mImeWindowVis"` and confirm `mInputShown=true`. Run `adb shell dumpsys window windows | grep -E "ime|InsetsSource"` to read the IME top. Screenshot and confirm the WebView/content reaches the keyboard. Repeat for Settings gift code.
2. Same screenshots at **360** and **412** widths (`adb shell wm size 1080x2340` / `1440x3120` with matching density, or two AVDs), in Hebrew and English.
3. `adb shell dumpsys window | grep mCurrentFocus` plus Back: the first Back hides the IME (`mInputShown=false`) and the DM stays open.
4. Board themes: screenshots of "המהלך שלך" with X selected in classic, vault, blueprint and obsidian, plus the computed contrast table in the PR description.
5. `npm run test:qa` passes, including `keyboard-inset`, `ime-visibility`, `room-chat` and `board-theme-contrast`. Add assertions that `--kb-inset` is 0 on native Android and that the selected chip differs from the unselected chip in each theme.

## Test notes
Real phone: acceptance criteria 1–15 (emulator for the Pre-PR checks). Harness: chip contrast and aria. iOS/TestFlight smoke: DM and Settings with the keyboard, to confirm no regression.

## Open questions for Yuval
1. Room chat sheet height with the keyboard open: fill all the space down to the keyboard (recommended, same as DM and WhatsApp), or keep about 60%?
2. None other. The chip colors reuse each theme's existing accent.
