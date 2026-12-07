# Mobile release: decision and acceptance gates

Status: Android-first native foundation / not ready for submission.

## Release scope: Android first

Decision (2026-12-07): prioritize Google Play to minimize launch cost. Retain
the existing iOS scaffold and shared code, but defer iOS builds, signing,
store registration, testing and submissions until a separate founder decision.
No Mac, Apple developer account or paid hosting purchase is required to create
a debug Android build.

The Android preview workflow builds on a standard Ubuntu GitHub-hosted runner
on PRs to main. It checks shared code, assembles a debug APK, runs Android unit
tests and builds an **unsigned** release AAB for validation. Neither artifact
is a production release. Download the APK from the successful Actions run
for private device testing. The preview targets the existing public game
origin by default; update repository variables ANDROID_PREVIEW_SERVER_URL
and ANDROID_PREVIEW_PUBLIC_URL to use a separate staging origin. The CI build
itself does not connect to that backend or deploy anything. No signing secrets
are required. Do not publish artifacts to Google Play automatically.

Android local builds (Windows, Android Studio): copy .env.example to
.env.mobile and set the public HTTPS origins, then run npm ci and
npm run mobile:sync:android. Open the android/ project with
npx cap open android; use Android Studio or gradlew.bat to build debug.


## ADR: preserve the existing game

Use Capacitor 8 with the React/TypeScript/Vite frontend bundled on each device
and the existing authoritative Node/Express/Socket.IO server. Do not use a
remote website URL as the native shell. Keep the browser game operational.
This avoids rewriting gameplay and keeps Android and web cross-play; iOS can follow later.
Use configurable HTTPS endpoints, not a hosting-provider URL in source code.
Current native wrapper targets Android API 36. Recheck Play requirements before release.

## P0: before store submission

- Choose/confirm public app name and permanent Android
  applicationId, developer account ownership, icon/splash art and support URL.
  The current PIN CODE / com.yuvalpinchuk.thecode are provisional.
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
