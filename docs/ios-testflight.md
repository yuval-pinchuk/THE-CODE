# iOS TestFlight

`.github/workflows/ios-testflight.yml` runs only from **workflow_dispatch**. It does not run on a pull request or a push. Start it after Yuval approves a TestFlight upload. Opening this change does not run an upload.

## Bundle ID

`com.yuvalpinchuk.ninelock`

That string is the single `PRODUCT_BUNDLE_IDENTIFIER` in `ios/AppBundle.xcconfig`. Register it as an explicit App ID (not a wildcard) and create the App Store Connect app with that same ID. The Nine Lock change (Refs #14) sets `capacitor.config.ts` `appId` to this value. Display name and icons stay on that change.

## Secrets

Add these under Settings → Secrets and variables → Actions. If any one is missing, the workflow stops with an error before checkout, archive, or upload.

| Secret | Contents |
| --- | --- |
| `APP_STORE_CONNECT_API_KEY_P8_BASE64` | The `AuthKey_XXXX.p8` file, base64-encoded (`base64 -i AuthKey_XXXX.p8`). Line breaks from that command are removed before decoding. |
| `APP_STORE_CONNECT_API_KEY_ID` | Key ID (10 characters) |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer ID (UUID, Users and Access → Integrations) |
| `APPLE_TEAM_ID` | Team ID (10 characters, from Membership) |

The key role is **App Manager**. No certificate or provisioning profile goes in Secrets. Signing is automatic (`-allowProvisioningUpdates`) with this API key.

The workflow writes the `.p8` to `$RUNNER_TEMP/private_keys`, never prints the key, and deletes that directory in an `always()` step.

## What a manual run does

1. Check that all four secrets are set.
2. `npm ci`, build the mobile web bundle, `npx cap sync ios`.
3. Set the build number (`CURRENT_PROJECT_VERSION`, which is `CFBundleVersion`) to `github.run_number`. The marketing version stays the Xcode `MARKETING_VERSION`.
4. `xcodebuild archive` for a generic iOS device, with `-allowProvisioningUpdates`, `-authenticationKeyPath`, `-authenticationKeyID`, `-authenticationKeyIssuerID`, and `DEVELOPMENT_TEAM` from `APPLE_TEAM_ID`.
5. `xcodebuild -exportArchive` with an export options plist whose `method` is `app-store-connect`.
6. `xcrun altool --upload-app` using the same API key.

The job runs on `macos-latest`. A private repository bills macOS minutes at 10×; this repository is public. The unsigned Simulator job is separate (`.github/workflows/ios-simulator.yml`) and uses no secrets.
