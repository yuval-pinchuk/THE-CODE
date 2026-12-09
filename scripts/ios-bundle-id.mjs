/**
 * Read the iOS bundle id from its single Xcode setting.
 * `node scripts/ios-bundle-id.mjs` prints it.
 * `node scripts/ios-bundle-id.mjs --prepare` also removes any
 * PRODUCT_BUNDLE_IDENTIFIER line that `cap sync` copied into the pbxproj
 * from capacitor.config.ts, so the xcconfig stays the only setting.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const xcconfigPath = fileURLToPath(new URL("../ios/AppBundle.xcconfig", import.meta.url));
const pbxPath = fileURLToPath(new URL("../ios/App/App.xcodeproj/project.pbxproj", import.meta.url));

export function readIosBundleId() {
  const text = readFileSync(xcconfigPath, "utf8");
  const matches = [...text.matchAll(/^PRODUCT_BUNDLE_IDENTIFIER\s*=\s*(\S+)\s*$/gm)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one PRODUCT_BUNDLE_IDENTIFIER in ios/AppBundle.xcconfig, found ${matches.length}`);
  }
  const id = matches[0][1];
  if (!/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9-]*)+$/.test(id)) {
    throw new Error("PRODUCT_BUNDLE_IDENTIFIER is not a reverse-DNS id");
  }
  return id;
}

export function stripCopiedBundleId() {
  const text = readFileSync(pbxPath, "utf8");
  const next = text.replace(/^[ \t]*PRODUCT_BUNDLE_IDENTIFIER = [^;]+;\r?\n/gm, "");
  if (next !== text) writeFileSync(pbxPath, next);
  return next !== text;
}

const command = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (command) {
  if (process.argv.includes("--prepare")) stripCopiedBundleId();
  process.stdout.write(`${readIosBundleId()}\n`);
}
