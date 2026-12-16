# Android closed testing

Play closed testing depends on account verification and the store listing. A build or passing CI check does not start Play's tester opt-in clock. Nothing in this repository uploads to Play, creates a developer account, or spends money.

`applicationId` is **`com.yuvalpinchuk.ninelock`**. It is final and cannot be changed after the first upload. `targetSdk` is **36**, which is what Play requires for new apps as of 31 August 2026 (and it also meets the older API 35 floor). `versionCode` is the manual Android signing workflow's run number, or the manual input. A re-run keeps that number. The preview workflow pins `versionCode` 1 and is not a Play upload, so the two workflows do not share or decrease version codes. `versionName` is `1.0.<run number>` unless supplied manually.

## Create the upload keystore

Run this on a machine you control. `keytool` asks for the store password and the key password. Use the **same password both times**: the default PKCS12 store does not keep a separate key password, and a mismatch makes `bundleRelease` fail. Do not put the password in the command, in git, or in a screenshot.

```bash
keytool -genkeypair -v \
  -keystore the-code-upload.p12 \
  -alias upload \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -storetype PKCS12 \
  -dname "CN=Nine Lock, OU=Android, O=Yuval Pinchuk, C=IL"
```

Keep the `.p12` file and its password somewhere outside the repository (a password manager and an offline copy). Losing the upload key does not by itself block updates once Play App Signing is on, but replacing it is a Play Console support step. `*.jks`, `*.p12`, `*.keystore`, and `keystore.properties` are gitignored.

For a local signed bundle, copy `android/keystore.properties.example` to `android/keystore.properties` and point `storeFile` at the keystore (relative to `android/` unless absolute). If that file or the environment variables are incomplete, `bundleRelease` stays unsigned.

## GitHub Actions: unsigned build, then upload-key signing

- **Android release** (`.github/workflows/android-release.yml`) runs on pull requests and builds an unsigned AAB. That job never reads signing secrets. The artifact is `android-unsigned-aab`. Fork and untrusted pull requests cannot sign, because this workflow does not request the signing secrets at all.
- **Android signing** (`.github/workflows/android-signing.yml`) is manual only, and only when the ref is `mobile/store-foundation`. It calls the release workflow to build the unsigned bundle (`skip_emulator: true`, no secrets passed into that call), then signs in a separate job. The signing job sets `environment: android-signing`. It does not check out the repository or run npm, Gradle, or project scripts. It keeps the signed AAB for seven days.

Neither workflow uploads to Google Play. Only the environment-gated signing job reads these Action secrets (issue #30). They are not `RELEASE_PKCS12_*`, and the Gradle job never sees them:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of `the-code-upload.p12` (one line, entered privately) |
| `ANDROID_KEYSTORE_PASSWORD` | PKCS12 store password |
| `ANDROID_KEY_ALIAS` | Key alias (`upload` if you used the command above) |
| `ANDROID_KEY_PASSWORD` | Key password. For PKCS12 this is the same as the store password. If it differs, signing retries with the store password and does not print either value. |

Do not put the keystore or its Base64 value in source, messages, logs, or build artifacts. The signed artifact contains the public certificate only, not the private key. A build artifact in this public repository is not a private delivery channel. Use a local signing flow if the signed binary must remain private.

Create the `android-signing` environment before the first manual run. Limit it to the branch `mobile/store-foundation` and require a reviewer. A pull request must not be used to sign when that environment is missing, waiting for approval, or does not have the secrets. GitHub also requires the manual workflow file to exist on the default branch before it can be dispatched. Don't merge the mobile stack into the default branch only to make that workflow appear. After a successful manual run, download `android-signed-aab` and use it only for a manual Play submission, after separate approval.

## Play App Signing

When the app is created in Play Console, enroll in **Play App Signing**. Google holds the app signing key. The keystore above is only the **upload key**. Play re-signs the published download with Google's key. Keep the upload key private. Do not commit it, and do not enable a CI step that uploads the bundle.

## Emulator smoke

The same workflow runs a matrix on a free GitHub-hosted Ubuntu runner (no GCP):

- API **24** stock (`default` / `x86_64`). This image's WebView is Chrome 52. The job expects the Hebrew update screen (`01-webview-update`) and a Play button for Android System WebView, not a crash and not the home screen.
- API **24** Play (`google_apis_playstore` / `x86`; there is no x86_64 Play image for API 24). This is the real-user image. It runs the full smoke. API 35 remains the required pass if that image cannot boot.
- API **35** (`google_apis` / `x86_64`). If that system image fails to download, change the matrix entry to API **36** / `google_apis` / `x86_64`. This is the run that must pass.

It installs the **debug** APK (always debug-signed, so it does not need the upload key) and checks:

1. Launch shows the home screen and does not crash.
2. Creating a room, then Android Back, opens “Leave this game?”. Back dismisses it and Cancel stays in the lobby. OK returns home.
3. A VS Computer game reaches the board. Android Back opens the leave-app confirm dialog.
4. Back dismisses that dialog. Cancel stays in the game. OK leaves the app. Relaunch restores the saved game; Leave room returns home.
5. Android Back on the home screen leaves the app.
6. With airplane mode on and the local server stopped, relaunch shows the offline banner instead of crashing.

Screenshots and the full logcat are uploaded per run:

- `android-smoke-api-24-stock-screenshots` and `android-smoke-api-24-stock-logcat`
- `android-smoke-api-24-playstore-screenshots` and `android-smoke-api-24-playstore-logcat`
- `android-smoke-api-35-screenshots` and `android-smoke-api-35-logcat`

The debug APK is the one under test because an unsigned release APK will not install. The release AAB is the other job. The smoke build is the only build allowed to call `http://10.0.2.2:3000`. Release sync still requires a bare HTTPS origin and keeps `usesCleartextTraffic="false"`.

`client/public/webview-guard.js` runs before the Vite bundle. If the Chrome major version is below 87 (the Vite module target), it removes the module scripts and shows a Hebrew message with a button to the Android System WebView listing on Play. Production CORS allows the release WebView origin `https://localhost`, which is Capacitor's default `androidScheme`, plus `WEB_ORIGIN` and `RENDER_EXTERNAL_URL`. `http://localhost` and the dev ports are added only when `ALLOW_LOCALHOST_ORIGINS=1` or `ANDROID_EMULATOR_SMOKE=1`.

## Closed-testing checklist

- [ ] Play Console developer account (handled separately from this repository)
- [ ] App listing: name, short and full description, 512×512 icon, 1024×500 feature graphic, phone screenshots
- [ ] Privacy policy URL, public and linked from the listing (https://nine-lock.fly.dev/privacy, source `docs/legal/privacy-policy.md`)
- [ ] Data safety form (`docs/legal/play-data-safety-draft.md` is the working draft)
- [ ] Content rating questionnaire
- [ ] Target audience and whether the app is designed for children
- [ ] Closed-testing testers list (email list or Google Group)
- [ ] For a **new personal** Play account, production access needs at least **12 testers opted in for 14 continuous days**. Closed testing can start before that clock finishes. That rule is not a 20-tester requirement.

Internal testing can be used before closed testing. This repo does not submit either track.
