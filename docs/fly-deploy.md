# Fly.io

The app **nine-lock** is live at **https://nine-lock.fly.dev**. Android preview and release builds point at it. This file does not create the Fly app or set secrets. A deploy still needs the Fly deploy workflow or `flyctl`. See issue #55.

## One host value

`PUBLIC_HOST` in `fly.toml` is the only host setting. The server sets `WEB_ORIGIN` to `https://PUBLIC_HOST` when `WEB_ORIGIN` is unset. Do not also set `WEB_ORIGIN` in `fly.toml`. To move hosts later, change `PUBLIC_HOST` (hostname only, no scheme).

CORS still allows the Capacitor origins `https://localhost` and `capacitor://localhost`, and the Render origin `https://the-code-fs7y.onrender.com` while that service stays up.

`android/gradle.properties` has the same host as `appLinkHost`, plus `legacyAppLinkHost` for the Render hostname. This branch has no `autoVerify` intent-filter (PR #54 adds one). That manifest should use the properties, not a hardcoded host:

```gradle
manifestPlaceholders = [
    appLinkHost: findProperty("appLinkHost") ?: "nine-lock.fly.dev",
    legacyAppLinkHost: findProperty("legacyAppLinkHost") ?: "the-code-fs7y.onrender.com",
]
```

```xml
<intent-filter android:autoVerify="true">
    <action android:name="android.intent.action.VIEW" />
    <category android:name="android.intent.category.DEFAULT" />
    <category android:name="android.intent.category.BROWSABLE" />
    <data android:scheme="https" android:host="${appLinkHost}" android:path="/" />
    <data android:scheme="https" android:host="${legacyAppLinkHost}" android:path="/" />
</intent-filter>
```

Invite links are `https://<host>/?room=1234` (`client/src/roomUrl.ts`), so the filter matches path `/`.

Android preview and the release AAB are **switched** to Fly. `VITE_GAME_SERVER_URL` and `VITE_PUBLIC_GAME_URL` in `.github/workflows/android-preview.yml` and the release job of `android-release.yml` default to `https://nine-lock.fly.dev`. Repository variables `GAME_SERVER_URL` and `PUBLIC_GAME_URL` override those defaults without a code change. The emulator smoke job still sets `VITE_GAME_SERVER_URL` to `http://10.0.2.2:3000` and starts a local server. It does not use Fly as its game server. Invite links in that smoke build use `https://nine-lock.fly.dev`.

## Create the app and set secrets

```bash
fly apps create nine-lock
fly scale count 1
```

Keep the machine count at 1. Rooms are in memory. Do not scale above 1 without sticky sessions and Redis. `auto_stop_machines` is `off` so the machine does not sleep. A deploy still restarts the process and drops rooms. The server does not drain sockets on SIGTERM.

```bash
fly secrets set \
  VAPID_PUBLIC_KEY=... \
  VAPID_PRIVATE_KEY=... \
  VAPID_SUBJECT=mailto:you@example.com \
  PLAY_APP_SIGNING_SHA256=... \
  APPLE_TEAM_ID=...
```

- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (optional `VAPID_SUBJECT`): `npx web-push generate-vapid-keys`. Without them, push keys change every restart.
- `PLAY_APP_SIGNING_SHA256`: Play signing cert fingerprint for Android App Links. This branch does not serve `/.well-known/assetlinks.json` yet (PR #54). Set the secret so it is there when that route ships.
- `APPLE_TEAM_ID`: Apple Team ID only, not the bundle id. `APPLE_BUNDLE_ID` defaults to `com.yuvalpinchuk.ninelock` (also in `fly.toml`). If `APPLE_TEAM_ID` is unset, the association file uses the placeholder `TEAMID` and Universal Links will not verify.
- `FLY_API_TOKEN`: GitHub Actions secret, an app-scoped deploy token. Not a Fly secret. If it is empty, the deploy job prints a notice and exits successfully. It does not deploy.
- Repository variable `FLY_AUTO_DEPLOY`: push to `main` deploys only when this is the string `true`. It is not set by this change. Merging the PR deploys nothing. `workflow_dispatch` can deploy the ref you run, still only when the token is set.

## First deploy

After the token exists: Actions → Fly deploy → Run workflow, on `main`.

Or from a logged-in machine: `flyctl deploy --remote-only`. This change does not run that.

## Later: custom domain

Not part of this setup. When you choose a domain, change `PUBLIC_HOST` to that hostname. Certificate and DNS come after that.

## Verify

```bash
curl -fsS https://nine-lock.fly.dev/health
curl -fsSI https://nine-lock.fly.dev/.well-known/apple-app-site-association
```

`/health` returns `{"ok":true}`.

`/.well-known/apple-app-site-association` is status 200, `content-type` includes `application/json`, no `Location` redirect, and `appIDs` is `<APPLE_TEAM_ID>.com.yuvalpinchuk.ninelock`. There is no `/apple-app-site-association` alias.

`/.well-known/assetlinks.json` is not on this branch. After PR #54, that path must return JSON, not the SPA page.

`room:ping` is not a socket event on this branch. Skip it. Socket.IO is the same port; open the site and join a room once the app is up.

## Rollback

`fly releases`, then `fly releases rollback <version>`. A rollback restarts the machine and drops in-memory rooms.

Android APK and AAB builds: set the repository variables `GAME_SERVER_URL` and `PUBLIC_GAME_URL` to `https://the-code-fs7y.onrender.com`. The next Android workflow run bakes that origin in. Clearing both variables returns the default `https://nine-lock.fly.dev`. The old names `ANDROID_PREVIEW_SERVER_URL` and `ANDROID_PREVIEW_PUBLIC_URL` are not read.

## Cost

One shared-cpu 512MB machine is about **$3.69/month** ([Fly pricing](https://fly.io/docs/about/pricing/), the figure cited in issue #55 on 2026-12-14). It stays on (`auto_stop_machines = "off"`), so it does not scale to zero. Re-check the pricing page before you rely on the number. Issue #55 also notes the Free plan's monthly credit and that going over the credit bills the whole month.
