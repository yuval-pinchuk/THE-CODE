# iOS TestFlight

`.github/workflows/ios-testflight.yml` runs only from **workflow_dispatch**. It
does not run on a pull request or a push. Start it after Apple Developer
approval and after the secrets below are in place. Opening a pull request that
adds this workflow does not upload a build.

Unsigned Simulator CI is separate: `.github/workflows/ios-simulator.yml`. It
uses no signing secrets.

## Bundle ID

`com.yuvalpinchuk.ninelock`

That string is the single `PRODUCT_BUNDLE_IDENTIFIER` in `ios/AppBundle.xcconfig`
(and matches `capacitor.config.ts` `appId`). Register it as an **explicit** App
ID (not a wildcard) and create the App Store Connect app with the same ID.

## After Apple Developer approval

Complete these steps once the paid Apple Developer membership is active:

1. **App ID + Associated Domains**  
   In Certificates, Identifiers & Profiles, open the App ID
   `com.yuvalpinchuk.ninelock` and enable **Associated Domains**. The app
   entitlements file ships `applinks:nine-lock.fly.dev`.

2. **App Store Connect app record**  
   Create the iOS app with bundle ID `com.yuvalpinchuk.ninelock`, name Nine Lock,
   and complete the minimum metadata Apple requires before the first build can
   process.

3. **GitHub Actions secrets** (repository or the protected `ios-testflight`
   environment):

| Secret | Contents |
| --- | --- |
| `APP_STORE_CONNECT_API_KEY_P8_BASE64` | The `AuthKey_XXXX.p8` file, base64-encoded (`base64 -i AuthKey_XXXX.p8`). Line breaks from that command are removed before decoding. |
| `APP_STORE_CONNECT_API_KEY_ID` | Key ID (10 characters) |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer ID (UUID, Users and Access → Integrations) |
| `APPLE_TEAM_ID` | Team ID (10 characters, from Membership) |

The key role is **App Manager**. No certificate or provisioning profile goes in
Secrets. Signing is automatic (`-allowProvisioningUpdates`) with this API key.

4. **Live AASA team ID**  
   Set the Fly secret `APPLE_TEAM_ID` on the production app so
   `https://nine-lock.fly.dev/.well-known/apple-app-site-association` advertises
   `TEAMID.com.yuvalpinchuk.ninelock`. Without that secret the server still
   serves a placeholder team id and Universal Links will not verify.

5. **Manual upload**  
   Run Actions → **iOS TestFlight** → **Run workflow** on `main` (or the release
   branch you intend to ship). The job fails immediately if any of the four
   secrets is missing.

The workflow writes the `.p8` to `$RUNNER_TEMP/private_keys`, never prints the
key, and deletes that directory in an `always()` step.

## What a manual run does

1. Check that all four secrets are set.
2. `npm ci`, build the mobile web bundle (defaults
   `VITE_GAME_SERVER_URL` / `VITE_PUBLIC_GAME_URL` to `https://nine-lock.fly.dev`),
   `npx cap sync ios`.
3. Set the build number (`CURRENT_PROJECT_VERSION` / `CFBundleVersion`) to
   `github.run_number`. Marketing version stays the Xcode `MARKETING_VERSION`.
4. `xcodebuild archive` for a generic iOS device with
   `-allowProvisioningUpdates` and the App Store Connect API key.
5. `xcodebuild -exportArchive` with `method` `app-store-connect`.
6. `xcrun altool --upload-app` using the same API key.

## Deferred: iOS push notifications

APNs / Capacitor Push Notifications for iOS are **not** configured in this
readiness pass. Android FCM remains separate. Enable APNs, the Push Notifications
capability, and related privacy disclosures in a later change after TestFlight
installs work.

## App Transport Security

`Info.plist` keeps ATS strict: it does **not** set
`NSAllowsArbitraryLoadsInWebContent` and does not add localhost HTTP exceptions.
The production game origin is HTTPS (`https://nine-lock.fly.dev`).
