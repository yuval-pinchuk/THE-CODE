/**
 * Digital Asset Links for Android App Links (https://the-code-fs7y.onrender.com).
 *
 * The upload-key fingerprint below matches the keystore used to upload Nine Lock.
 * Play App Signing re-signs the installed app with a different certificate, so
 * verified links for Play installs also need that fingerprint.
 *
 * Set PLAY_APP_SIGNING_SHA256 on the server to the SHA-256 from Play Console →
 * App integrity → App signing key certificate. Separate extra fingerprints with
 * commas. The route always includes the upload key as well. Changing the env
 * var takes effect on the next deploy (this process reads it at request time).
 */
export const ANDROID_PACKAGE = "com.yuvalpinchuk.ninelock";

/** Upload key. Do not remove this when adding the Play signing key. */
export const UPLOAD_KEY_SHA256 =
  "AB:BD:A4:30:28:FA:86:E8:2D:7F:78:DC:34:ED:26:12:35:02:0B:A7:1C:F7:57:77:62:A1:CD:62:CF:54:CC:06";

export function appLinkFingerprints(extraEnv = process.env.PLAY_APP_SIGNING_SHA256 ?? ""): string[] {
  const extras = extraEnv
    .split(/[,;\s]+/)
    .map((value) => value.trim().toUpperCase())
    .filter((value) => /^[0-9A-F]{2}(?::[0-9A-F]{2}){31}$/.test(value));
  return [...new Set([UPLOAD_KEY_SHA256, ...extras])];
}

export function assetLinksJson(extraEnv?: string) {
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: appLinkFingerprints(extraEnv),
      },
    },
  ];
}

/** True for Digital Asset Links and any other `/.well-known` URL. */
export function isWellKnownPath(urlPath: string): boolean {
  const pathOnly = urlPath.split("?")[0].replace(/\/+$/, "") || "/";
  return pathOnly === "/.well-known" || pathOnly.startsWith("/.well-known/");
}
