import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readIosBundleId } from "./ios-bundle-id.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(rel) {
  return readFileSync(path.join(root, rel), "utf8");
}

test("Info.plist declares export compliance and the ninelock URL scheme without ATS exceptions", () => {
  const plist = read("ios/App/App/Info.plist");
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.match(plist, /<key>CFBundleURLName<\/key>\s*<string>com\.yuvalpinchuk\.ninelock<\/string>/);
  assert.match(plist, /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>ninelock<\/string>/);
  assert.equal(plist.includes("NSAllowsArbitraryLoadsInWebContent"), false);
  assert.equal(plist.includes("NSExceptionAllowsInsecureHTTPLoads"), false);
});

test("PrivacyInfo.xcprivacy exists with UserDefaults reason CA92.1 and is bundled", () => {
  const privacy = read("ios/App/App/PrivacyInfo.xcprivacy");
  assert.match(privacy, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(privacy, /NSPrivacyAccessedAPICategoryUserDefaults/);
  assert.match(privacy, /<string>CA92\.1<\/string>/);
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /PrivacyInfo\.xcprivacy in Resources/);
  assert.match(pbx, /path = PrivacyInfo\.xcprivacy/);
});

test("App.entitlements registers applinks for nine-lock.fly.dev and is wired for code signing", () => {
  const entitlements = read("ios/App/App/App.entitlements");
  assert.match(entitlements, /com\.apple\.developer\.associated-domains/);
  assert.match(entitlements, /<string>applinks:nine-lock\.fly\.dev<\/string>/);
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  assert.match(pbx, /CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/);
});

test("shared App scheme and AppBundle.xcconfig exist for CI xcodebuild", () => {
  assert.equal(
    existsSync(path.join(root, "ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme")),
    true,
  );
  assert.equal(readIosBundleId(), "com.yuvalpinchuk.ninelock");
});

test("iOS workflows default to nine-lock.fly.dev and never hardcode onrender.com", () => {
  for (const rel of [".github/workflows/ios-simulator.yml", ".github/workflows/ios-testflight.yml"]) {
    const workflow = read(rel);
    assert.match(workflow, /https:\/\/nine-lock\.fly\.dev/);
    assert.equal(
      /VITE_GAME_SERVER_URL:.*onrender\.com|VITE_PUBLIC_GAME_URL:.*onrender\.com|'\s*https:\/\/[^']*onrender\.com|"\s*https:\/\/[^"]*onrender\.com/.test(
        workflow,
      ),
      false,
    );
    assert.match(workflow, /permissions:\s*\n\s*contents:\s*read/);
    assert.match(workflow, /persist-credentials:\s*false/);
  }
  const testflight = read(".github/workflows/ios-testflight.yml");
  assert.match(testflight, /workflow_dispatch/);
  assert.equal(/^\s*pull_request:/m.test(testflight), false);
  assert.equal(/^\s*push:/m.test(testflight), false);
  assert.match(testflight, /environment:\s*ios-testflight/);
  assert.match(testflight, /python3 scripts\/write-asc-api-key\.py/);
  assert.match(testflight, /if:\s*always\(\)/);
});
