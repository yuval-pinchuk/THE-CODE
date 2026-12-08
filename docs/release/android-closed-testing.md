# Android closed testing

The signed App Bundle pipeline needs to be usable before **15 December 2026**. The Play closed-testing track itself is targeted by **31 December 2026**. Nothing in this repository uploads to Play, creates a developer account, or spends money.

`applicationId` is **`com.yuvalpinchuk.thecode`**. It is final and cannot be changed after the first upload. `targetSdk` is **36**, which is what Play requires for new apps as of 31 August 2026 (and it also meets the older API 35 floor). `versionCode` defaults to the GitHub Actions run number. `versionName` is the tag without a leading `v`, or `1.0.<run number>` on a manual run.

## Create the upload keystore

Run this on a machine you control. `keytool` asks for the store password and the key password. Use the **same password both times**: the default PKCS12 store does not keep a separate key password, and a mismatch makes `bundleRelease` fail. Do not put the password in the command, in git, or in a screenshot.

```bash
keytool -genkeypair -v \
  -keystore upload-keystore.jks \
  -alias upload \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -storetype PKCS12 \
  -dname "CN=PIN CODE, OU=Android, O=Yuval Pinchuk, C=IL"
```

Keep the `.jks` file and both passwords somewhere outside the repository (a password manager and an offline copy). Losing the upload key does not by itself block updates once Play App Signing is on, but replacing it is a Play Console support step. `*.jks`, `*.keystore`, and `keystore.properties` are gitignored.

For a local signed bundle, copy `android/keystore.properties.example` to `android/keystore.properties` and point `storeFile` at the keystore (relative to `android/` unless absolute). If that file or the environment variables are incomplete, `bundleRelease` stays unsigned.

## GitHub Actions secrets

Repository secrets, not variables. Do not add them from CI.

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of `upload-keystore.jks` (one line) |
| `ANDROID_KEYSTORE_PASSWORD` | Store password |
| `ANDROID_KEY_ALIAS` | `upload`, unless you chose another alias |
| `ANDROID_KEY_PASSWORD` | Same password as the store for a PKCS12 keystore |

```bash
# Linux
base64 -w 0 upload-keystore.jks

# macOS
base64 -i upload-keystore.jks | tr -d '\n'
```

The workflow is `.github/workflows/android-release.yml`.

- **Run workflow** (Actions → Android release) or push any git tag.
- Pull requests into `mobile/store-foundation` build the same unsigned path so CI can prove `bundleRelease` without secrets.
- It builds the web app, runs `cap sync`, then `bundleRelease`. `versionCode` is the workflow run number unless the manual input overrides it.
- If all four secrets are missing, the job says **UNSIGNED** in the log, the step summary, and `SIGNING.txt` inside the `android-release-aab` artifact. That AAB cannot be uploaded to Play.
- If only some secrets are set, the job fails instead of producing a silently unsigned file.
- If all four are set, the artifact is signed with the upload key. Download it and upload it yourself. The workflow never talks to Play.

## Play App Signing

When the app is created in Play Console, enroll in **Play App Signing**. Google holds the app signing key. The keystore above is only the **upload key**. Play re-signs the published download with Google's key. Keep the upload key private. Do not commit it, and do not enable a CI step that uploads the bundle.

## Emulator smoke

The same workflow runs a matrix on a free GitHub-hosted Ubuntu runner (no GCP):

- API **24** (`default` / `x86_64`), the minSdk image
- API **35** (`google_apis` / `x86_64`). If that system image fails to download, change the matrix entry to API **36** / `google_apis` / `x86_64`.

It installs the **debug** APK (always debug-signed, so it does not need the upload key) and checks:

1. Launch shows the home screen and does not crash.
2. Creating a room, then Android Back, opens “Leave this game?”. Back dismisses it and Cancel stays in the lobby. OK returns home.
3. A VS Computer game reaches the board. Android Back opens the leave-app confirm dialog.
4. Back dismisses that dialog. Cancel stays in the game. OK leaves the app. Relaunch restores the saved game; Leave room returns home.
5. Android Back on the home screen leaves the app.
6. With airplane mode on and the local server stopped, relaunch shows the offline banner instead of crashing.

Screenshots and the full logcat are uploaded per API level:

- `android-smoke-api-24-screenshots` and `android-smoke-api-24-logcat`
- `android-smoke-api-35-screenshots` and `android-smoke-api-35-logcat`

The debug APK is the one under test because an unsigned release APK will not install. The release AAB is the other job. The smoke build is the only build allowed to call `http://10.0.2.2:3000`. Release sync still requires a bare HTTPS origin and keeps `usesCleartextTraffic="false"`.

The API 24 emulator image ships the old system WebView (Chrome 52). It stops on `Uncaught SyntaxError: Unexpected token` before the home screen renders, because that WebView cannot parse the Capacitor bridge. Real API 24 phones get WebView updates from Play. The API 24 job still uploads its screenshot and logcat, and that known image failure does not fail the workflow. The API 35 job is the one that must pass.

## Closed-testing checklist

- [ ] Play Console developer account (handled separately from this repository)
- [ ] App listing: name, short and full description, 512×512 icon, 1024×500 feature graphic, phone screenshots
- [ ] Privacy policy URL, public and linked from the listing (draft: `docs/privacy-policy-draft.md`)
- [ ] Data safety form (`docs/play-data-safety-draft.md` is the working draft)
- [ ] Content rating questionnaire
- [ ] Target audience and whether the app is designed for children
- [ ] Closed-testing testers list (email list or Google Group)
- [ ] For a **new personal** Play account, production access needs at least **12 testers opted in for 14 continuous days**. Closed testing can start before that clock finishes. That rule is not a 20-tester requirement.

Internal testing can be used before closed testing. This repo does not submit either track.
