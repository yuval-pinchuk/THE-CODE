# Nine Lock

Mobile-first 1v1 code deduction game. Players hide a 3×3 grid using digits 1–9 once each, then take turns guessing rows/columns for gold & silver coins — or attempt a full-grid solve to win.

## Local development

```bash
npm install
npm run dev
```

- Client: http://localhost:5173  
- Server: http://localhost:3000 (Socket.IO; Vite proxies `/socket.io`)

Open two browser tabs, join the same 4-digit room code, and play.

## Production build

```bash
npm install
npm run build
npm start
```

Serves the Vite client and Socket.IO from one Node process on `PORT` (default 3000).

## Deploy on Render (free)

1. Push this repo to GitHub.
2. In Render: **New → Web Service** → connect the repo.
3. Settings:
   - **Build command:** `npm install && npm run build`
   - **Start command:** `npm start`
   - **Instance type:** Free
4. Deploy, then open the service URL on your phone.

Notes:

- Free instances spin down when idle; the first request after sleep can take ~30–60s.
- Rooms are in-memory only — they reset when the service restarts or sleeps.

## Join random game

From the home screen, **Join random game** asks for a player count (2–8 or Any) and a turn time (No limit, Quick ~30s, Normal ~1 min, Relaxed ~2 min, or Any). The server puts you in an open room with the same choices (Any matches everything) or creates one with you as manager. Once a room's player count is fixed, the manager can only start when that many players are connected. Turn time is fixed by matchmaking. Run `npm run smoke:match` against a fresh server to check the matching rules.

## Turn alerts (Web Push)

Players can tap **Turn alerts** to get a notification when it's their turn while they've left the app. The server pings them only when they're disconnected and it's their turn.

Set these environment variables on the server (e.g. Render → Environment) so keys stay the same across restarts:

- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: generate once with `npx web-push generate-vapid-keys`.
- `VAPID_SUBJECT` (optional): a `mailto:` address for your contact, e.g. `mailto:you@example.com`.

Without the keys the server still runs, but it uses temporary keys and logs a warning.

iPhone: turn alerts only work after **Share → Add to Home Screen** and opening the app from the Home Screen (iOS 16.4+).

## Native mobile apps (Android first)

The iOS and Android projects in this repository package the same game UI and
connect to the same Socket.IO backend as the browser. No remote webview
navigation is required. Use Node.js 22+ (24 recommended), a current Android
Studio / Android SDK 36. The iOS scaffold is retained but out of scope for the first launch.

1. Run `npm ci`.
2. Copy `.env.example` to `.env.mobile`, and set both public HTTPS origins:
   `VITE_GAME_SERVER_URL` (Socket.IO backend) and `VITE_PUBLIC_GAME_URL`
   (public game entry/invitation link). Android preview and release CI default
   both to `https://nine-lock.fly.dev`. Repository variables `GAME_SERVER_URL`
   and `PUBLIC_GAME_URL` override that. For a dev/test build they must point
   to a reachable test environment. Never put credentials in a VITE variable.
3. Run `npm run mobile:sync:android` to compile and sync Android only, then
   `npx cap open android` to open Android Studio.
4. Re-run sync after changing the web code; the copied web bundle is generated,
   not checked in.

The normal `npm run build` and `npm start` remain the web/server deployment
path. Native projects use a separate build directory. Native sharing,
clipboard, haptic feedback and foreground session recovery are integrated.
Browser Web Push remains available on the web; native turn alerts require a
separate FCM integration for Android and are not enabled yet. Links share a public
browser URL and room code; verified Android App Links are
a follow-up.

The applicationId is `com.yuvalpinchuk.ninelock` on Android and iOS. The display name is Nine Lock. Launcher icons, splash screens, and the Play Store icon are generated from `assets/icon-1024.png`.
Use [mobile release checklist](docs/mobile-release.md) and the [closed-testing runbook](docs/release/android-closed-testing.md) before signing or
submitting any release.

The Android preview GitHub Actions workflow produces a debug APK and an unsigned
AAB for build verification. The Android release workflow builds a Play AAB (signed only when keystore secrets exist) and does not upload it.
