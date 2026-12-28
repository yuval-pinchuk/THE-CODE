import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const script = path.join(root, "scripts/write-asc-api-key.py");
const pem = [
  "-----BEGIN PRIVATE KEY-----",
  "MIIE-not-a-real-key-just-a-decode-fixture",
  "-----END PRIVATE KEY-----",
  "",
].join("\n");

function wrap(encoded) {
  return encoded.replace(/(.{76})/g, "$1\n");
}

function run(encoded) {
  const dir = mkdtempSync(path.join(tmpdir(), "asc-key-"));
  const dest = path.join(dir, "AuthKey_TESTKEY.p8");
  const result = spawnSync("python3", [script], {
    env: {
      ...process.env,
      APP_STORE_CONNECT_API_KEY_P8_BASE64: encoded,
      KEY_PATH: dest,
    },
    encoding: "utf8",
  });
  let written = null;
  try {
    written = readFileSync(dest);
  } catch {
    written = null;
  }
  rmSync(dir, { recursive: true, force: true });
  return { ...result, written };
}

test("wrapped base64 from base64 -i decodes to the pem", () => {
  const encoded = wrap(Buffer.from(pem).toString("base64"));
  assert.match(encoded, /\n/);
  const result = run(encoded);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
  assert.equal(result.written.toString("utf8"), pem);
});

test("a single line and surrounding whitespace decode the same way", () => {
  const encoded = ` \n${Buffer.from(pem).toString("base64")}\r\n `;
  const result = run(encoded);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  assert.equal(result.written.toString("utf8"), pem);
});

test("invalid base64 fails without echoing the secret", () => {
  const secret = "not base64 ***";
  const result = run(secret);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "APP_STORE_CONNECT_API_KEY_P8_BASE64 is not valid base64.\n");
  assert.equal(result.stderr.includes(secret), false);
  assert.equal(result.written, null);
});

test("base64 that is not a private key is rejected", () => {
  const result = run(Buffer.from("hello").toString("base64"));
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /did not decode to a PEM private key/);
  assert.equal(result.written, null);
});

test("the TestFlight workflow decodes through the script and does not print the key", () => {
  const workflow = readFileSync(path.join(root, ".github/workflows/ios-testflight.yml"), "utf8");
  assert.match(workflow, /python3 scripts\/write-asc-api-key.py/);
  assert.equal(workflow.includes("b64decode"), false);
  assert.equal(/echo[^\n]*APP_STORE_CONNECT_API_KEY_P8/.test(workflow), false);
  assert.equal(/printf[^\n]*APP_STORE_CONNECT_API_KEY_P8/.test(workflow), false);
});
