import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readIosBundleId } from "./ios-bundle-id.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("ios bundle id is the single AppBundle.xcconfig value", () => {
  assert.equal(readIosBundleId(), "com.yuvalpinchuk.ninelock");
  const xcconfig = readFileSync(path.join(root, "ios/AppBundle.xcconfig"), "utf8");
  assert.equal(
    [...xcconfig.matchAll(/^PRODUCT_BUNDLE_IDENTIFIER\s*=/gm)].length,
    1,
  );
});

test("target build settings do not hardcode PRODUCT_BUNDLE_IDENTIFIER", () => {
  const pbx = readFileSync(path.join(root, "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
  assert.equal(/PRODUCT_BUNDLE_IDENTIFIER = /.test(pbx), false);
  assert.match(pbx, /AppBundle\.xcconfig/);
});
