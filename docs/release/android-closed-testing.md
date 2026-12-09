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

## GitHub Actions: unsigned checks and manual signing

- **Android release** (`.github/workflows/android-release.yml`) runs PR checks and builds an unsigned bundle. It never reads signing secrets. Its `android-unsigned-aab` artifact is for verification, not for Play.
- **Android signing** (`.github/workflows/android-signing.yml`) is manual only. It builds without secrets, then runs a separate signing job after approval. The signing job downloads the unsigned bundle and does not check out the repository or run npm, Gradle, or project scripts. It signs and verifies the exact bundle, then retains only the signed AAB for seven days. It never uploads to Play.

Before storing any secrets:

1. Get the release code reviewed. Set or verify protection for `mobile/store-foundation`. GitHub requires the manual workflow file to exist on the default branch before it can be dispatched; don't merge the mobile stack into the default branch only to make a workflow appear.
2. In **Settings → Environments**, explicitly create `android-signing`. Under **Deployment branches and tags**, choose **Selected branches and tags** and add only the branch `mobile/store-foundation`; don't add tags or PR refs.
3. Add a required reviewer and disable administrative bypass. Use a separate trusted reviewer if enabling **Prevent self-review**; otherwise the account running the workflow must be able to approve it. Verify these controls on GitHub before entering any values. If the controls aren't available, keep the key local and sign locally instead.
4. Add the following secrets to **that environment only**, not to repository or organization secrets. Do not put the keystore or its Base64 value in source, messages, logs or build artifacts.

| Secret | Value |
| --- | --- |
| `RELEASE_PKCS12_BASE64` | Base64 of `the-code-upload.p12` (one line, entered privately) |
| `RELEASE_PKCS12_PASSWORD` | The PKCS12 password (used for both the store and key) |

The signing workflow expects the alias `upload`. It does not use the old repository-level `ANDROID_*` secrets listed in the original signing plan.

Run **Actions → Android signing → Run workflow**, choose `mobile/store-foundation`, and review the commit before approving the job. Download `android-signed-aab` after successful verification. A build artifact in this public repository is not a private delivery channel; the artifact contains no private key. Use a local signing flow if the signed binary must remain private. Use only the signed AAB for a manual Play submission, after separate approval.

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
- [ ] Privacy policy URL, public and linked from the listing (`docs/privacy-policy.md`; not deployed)
- [ ] Data safety form (`docs/play-data-safety-draft.md` is the working draft)
- [ ] Content rating questionnaire
- [ ] Target audience and whether the app is designed for children
- [ ] Closed-testing testers list (email list or Google Group)
- [ ] For a **new personal** Play account, production access needs at least **12 testers opted in for 14 continuous days**. Closed testing can start before that clock finishes. That rule is not a 20-tester requirement.

Internal testing can be used before closed testing. This repo does not submit either track.
