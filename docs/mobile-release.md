# Mobile release: decision and acceptance gates

Status: Android Play path remains primary; iOS is TestFlight-ready in-repo (unsigned Simulator CI + manual upload workflow). Signed archive/upload still waits on Apple Developer approval and ASC secrets.

## Release scope: Android first, iOS TestFlight-ready

Decision (2026-12-07): prioritize Google Play to minimize launch cost. The iOS
scaffold now includes Privacy Manifest, Associated Domains entitlements, the
`ninelock` URL scheme, shared `App` scheme, unsigned Simulator CI, and a manual
TestFlight upload workflow. Signed TestFlight uploads still require Apple
Developer approval, App Store Connect secrets, and a manual `workflow_dispatch`
— see `docs/ios-testflight.md`. No Mac is required for day-to-day Android work.

The Android preview workflow builds on a standard Ubuntu GitHub-hosted runner
on PRs to main. It checks shared code, assembles a debug APK, runs Android unit
tests and builds an **unsigned** release AAB for validation. Neither artifact
is a production release. Download the APK from the successful Actions run
for private device testing. Preview and release AAB builds default to
https://nine-lock.fly.dev. Repository variables GAME_SERVER_URL and
PUBLIC_GAME_URL override that origin without a code change. Set both to
https://the-code-fs7y.onrender.com to roll the client back to Render. The
emulator smoke job still uses the local server at http://10.0.2.2:3000.
The CI build itself does not connect to that backend or deploy anything. No
signing secrets are required. Do not publish artifacts to Google Play automatically.

Android local builds (Windows, Android Studio): copy .env.example to
.env.mobile and set the public HTTPS origins, then run npm ci and
npm run mobile:sync:android. Open the android/ project with
npx cap open android; use Android Studio or gradlew.bat to build debug.


## ADR: preserve the existing game

Use Capacitor 8 with the React/TypeScript/Vite frontend bundled on each device
and the existing authoritative Node/Express/Socket.IO server. Do not use a
remote website URL as the native shell. Keep the browser game operational.
This avoids rewriting gameplay and keeps Android, web, and iOS cross-play on the same server.
Use configurable HTTPS endpoints, not a hosting-provider URL in source code.
Current native wrapper targets Android API 36. Recheck Play requirements before release.

## Implementation Status (as of this branch)

### ✅ Completed
- **Release signing configuration**: Optional keystore signing reads `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`, or the same values from gitignored `android/keystore.properties`. The release build type uses that config only when it is complete, so a checkout without secrets still builds an unsigned bundle.
- **Version management**: versionCode and versionName derive from CI environment variables (ANDROID_VERSION_CODE, ANDROID_VERSION_NAME) with sensible defaults.
- **R8 minification and resource shrinking**: Enabled with Capacitor-specific ProGuard keep rules for WebView JavaScript bridge and plugin reflection.
- **Manifest hardening**: Set `allowBackup="false"`, `usesCleartextTraffic="false"`, `hardwareAccelerated="true"`, and `windowLayoutInDisplayCutoutMode="shortEdges"` for edge-to-edge support.
- **Android Back button behavior**: Custom native plugin (`BackButtonPlugin`) with JavaScript bridge. App confirms exit during active gameplay, navigates back through screens (leaves room before exiting), and handles reconnect screen cancellation.
- **Display cutouts and safe areas**: Edge-to-edge layout with `windowLayoutInDisplayCutoutMode` and CSS `env(safe-area-inset-*)` already present in global styles.
- **Connection status UI**: New `ConnectionStatus` banner displays offline state, reconnection attempts, and manual retry button when server is unreachable or connection fails.
- **CI signing support**: Pull requests build an unsigned AAB and do not read signing secrets. The manual Android signing workflow signs that bundle in a separate job gated by the `android-signing` environment, using `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. The signing job does not run Gradle. Nothing is uploaded to Play. See `docs/release/android-closed-testing.md`.
- **Store documentation**: Privacy policy (`docs/legal/privacy-policy.md`), terms (`docs/legal/terms-of-service.md`), Google Play Data Safety answers (`docs/legal/play-data-safety-draft.md`), and the Play Store launch checklist (`docs/play-store-checklist.md`).
- **iOS TestFlight readiness**: `Info.plist` export-compliance + `ninelock` URL scheme (ATS kept strict), `PrivacyInfo.xcprivacy`, Associated Domains entitlements for `applinks:nine-lock.fly.dev`, shared `App.xcscheme`, `ios/AppBundle.xcconfig`, unsigned Simulator workflow, and manual `ios-testflight` upload workflow. Post-approval steps: `docs/ios-testflight.md`. iOS push (APNs) remains deferred.

### 📋 Remaining P0 Tasks (Requires Founder Decisions)

- **App identity**: The public name is Nine Lock. Android `applicationId` and the iOS bundle id are `com.yuvalpinchuk.ninelock`.
- **Branding assets**: App icon and splash are generated from `assets/icon-1024.png` (Play icon: `android/app/src/main/ic_launcher-playstore.png`). Still needed: feature graphic (1024×500) and phone screenshots.
- **Developer account**: Register Google Play Developer account ($25 one-time fee, 1-7 day verification).
- **Privacy policy hosting**: Publish finalized privacy policy on a public URL (e.g., GitHub Pages, custom domain).
- **Support contact**: Establish official support email address and support page URL.
- **Production backend**: Set up reliable, always-on staging/production server with controlled domain and TLS. Current Render free tier sleeps after inactivity (poor UX). Options:
  - Upgrade Render to paid tier ($7-25/month)
  - Migrate to dedicated VPS or managed platform
  - Add persistent storage for room state recovery (optional but recommended)
  - Implement rate limiting and abuse prevention on server endpoints
- **Firebase Cloud Messaging (FCM)**: Set up FCM project, download `google-services.json`, configure VAPID keys for push notifications. Update Data Safety form if FCM is enabled.
- **HTTPS app links**: The server serves `/.well-known/assetlinks.json` for `com.yuvalpinchuk.ninelock`. The upload-key SHA-256 is always included. Play App Signing uses a different certificate: set `PLAY_APP_SIGNING_SHA256` on the server to that SHA-256 (comma-separate extras). The file is read per request, but it only reaches phones after a deploy. Until then, `https://the-code-fs7y.onrender.com/?room=1234` still opens the website. The app also accepts `ninelock://room/1234` without verification. Preview debug APKs are not signed with the upload key, so they will not auto-verify https links.
- **Device testing**: Test on real Android devices (various API levels, screen sizes, cutouts). Verify back button, offline behavior, reconnection, push notifications, haptics, sharing, clipboard.
- **Gameplay QA**: End-to-end testing across Android and web: private rooms, 2-8 player matchmaking, bot game, guess/solve, timed turns, notification opt-in, reconnect on background/foreground, network change, server restart.
- **Store listing content**: Write short description (≤80 chars), full description (≤4000 chars), select category, complete content rating questionnaire, finalize Data Safety form.
- **Beta testing**: For a new personal Play account, production access needs at least 12 opted-in testers for 14 continuous days. See `docs/release/android-closed-testing.md`.
- **Security and moderation**: Audit multiplayer name handling, room-code guessing, session identity, socket payload validation, rate limits, Web Push endpoint validation. Plan abuse reporting and moderation (current manager kick is not sufficient for public release).

## P0: before store submission (original checklist preserved below for reference)

- Public app name is Nine Lock. Android applicationId and the iOS bundle id
  are `com.yuvalpinchuk.ninelock`. Developer account ownership, feature graphic,
  screenshots, and support URL are still open.
  Icon and splash art are generated from `assets/icon-1024.png`.
- Set up and verify a reliable, always-on staging/production server with a
  controlled domain and TLS. Current Render config uses a free service and
  room state is in a process-local Map. Start with one instance; plan graceful
  deployments and persistent room recovery (timers, bot turns, reconnect grace,
  notes and secret grids). Do not add horizontal replicas until shared state
  and Socket.IO routing are designed and tested. Do not expose secrets.
- Audit public multiplayer name handling, abuse prevention, reporting/blocking
  and moderation appropriate to store policies; review room-code guessing,
  session identity, socket payload validation, rate limits and Web Push
  endpoint validation. Do not consider existing manager kick a full report
  or moderation system. Review data retention, logs, privacy disclosures,
  and security before launch.
- Plan native push using FCM (Android), authenticated token
  registration/removal, turn deduplication and opt-in; retain web push behavior.
  Native push disabled until configured and tested. No notification keys in Git.
- Configure verified HTTPS app links on the release domain (assetlinks.json)
  and handle cold/warm links without losing an active room.
- Test Android back navigation, display cutouts and edge-to-edge layout, keyboard,
  sharing, clipboard, haptics, branded assets, offline/error messages, screen
  rotations and accessibility on real devices. Ensure server-side bot play is
  clearly online-only unless offline play is separately implemented.
- Test gameplay across Android and web: private rooms, 2–8-player
  matchmaking, bot game, guess/solve, timed turns, notification opt-in, reconnect
  on background/foreground, network change and server restart.
- Create an accurate privacy policy and accessible support page; assess all
  SDKs, fonts/network calls, local identifiers, player names, logs and push
  tokens; prepare Google Data safety, age/content ratings and reviewer instructions.
  Use the actual build behavior, not assumptions.
- Produce signed Android AAB with target SDK 36 or current required level. Store credentials only in approved secret storage.
  Release tracks: Android internal then closed testing.
  Confirm current store requirements and official review acceptance before
  public release. For a newly created personal Google Play account, plan at
  least 12 opted-in testers for 14 continuous days and production access review.

## Deployment boundary

The store binaries and backend releases are separate. Current Render can be
used as a development endpoint only after owner approves live testing; the
native build itself does not require a deployment or a provider migration.
No production merge/deployment, account registration, signing, billing or
public release without the owner's approval. Rollback: leave main unchanged;
release server/client updates compatibly and retain prior known-good binaries.

Official references (recheck before release):
- https://capacitorjs.com/docs/v8/getting-started
- https://capacitorjs.com/docs/v8/android/setting-target-sdk
- https://support.google.com/googleplay/android-developer/answer/11926878
- https://support.google.com/googleplay/android-developer/answer/14151465

### QA follow-up: session protocol and deployment origins
- The server issues a room-scoped 256-bit session token in the join/match/bot
  acknowledgement only. Public player IDs remain necessary for gameplay UI,
  but are not credentials. Rejoin uses the token and revokes the old socket's
  room access. Old ID-only saved sessions cannot be restored safely; players
  must explicitly join again. Update mobile clients and server together.
- Kick invalidates the removed seat's token; unauthenticated clients can still
  create a new identity/name. This is not a durable account-level ban.
- Render blueprint sets WEB_ORIGIN; RENDER_EXTERNAL_URL is a fallback. Verify
  the actual production environment before deployment; no configuration change
  was made to the live service.
- Run `npm test` after installing dependencies. Tests start an isolated local
  server, never the production backend. Device UI and release signing still
  require independent QA.
