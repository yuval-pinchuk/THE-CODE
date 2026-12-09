import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readIosBundleId } from "./ios-bundle-id.mjs";

const root = path.resolve(import.meta.dirname, "..");

function filesContaining(id) {
  const hits = [];
  const skipDir = new Set(["node_modules", "dist", ".git", "DerivedData", "ios-smoke-artifacts", "build"]);
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      if (skipDir.has(name)) continue;
      const full = path.join(dir, name);
      const info = statSync(full);
      if (info.isDirectory()) {
        walk(full);
        continue;
      }
      if (!info.isFile() || info.size > 1_000_000) continue;
      if (/\.(png|jpg|jpeg|webp|gif|pdf|zip)$/i.test(name)) continue;
      const text = readFileSync(full);
      if (text.includes(0)) continue;
      if (text.includes(Buffer.from(id))) hits.push(path.relative(root, full));
    }
  }
  walk(root);
  return hits.sort();
}

test("the iOS bundle id lives in one Xcode setting", () => {
  const id = readIosBundleId();
  const pbx = readFileSync(path.join(root, "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
  assert.equal(pbx.includes("PRODUCT_BUNDLE_IDENTIFIER"), false);
  // Android and capacitor.config.ts use the same id after the Nine Lock change.
  // The iOS project, iOS scripts, and workflows still have one Xcode setting.
  const allowed = new Set(["ios/AppBundle.xcconfig"]);
  const extra = filesContaining(id).filter((file) =>
    (file.startsWith("ios/") || file.startsWith(".github/workflows/") || file.startsWith("scripts/ios-"))
    && !allowed.has(file)
  );
  assert.deepEqual(extra, []);
  const doc = path.join(root, "docs/ios-testflight.md");
  if (existsSync(doc)) {
    assert.ok(readFileSync(doc, "utf8").includes(id));
  }
});

test("Info.plist opts out of export compliance and lists no permission strings", () => {
  const plist = readFileSync(path.join(root, "ios/App/App/Info.plist"), "utf8");
  assert.match(plist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.equal(plist.includes("UsageDescription"), false);
  assert.match(plist, /\$\(PRODUCT_BUNDLE_IDENTIFIER\)/);
});

test("safe area insets stay in the shared web shell", () => {
  const html = readFileSync(path.join(root, "client/index.html"), "utf8");
  const css = readFileSync(path.join(root, "client/src/styles/global.css"), "utf8");
  assert.match(html, /viewport-fit=cover/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-right/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /env\(safe-area-inset-left/);
});
