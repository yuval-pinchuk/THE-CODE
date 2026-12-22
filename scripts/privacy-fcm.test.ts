/**
 * Privacy policy EN + HE FCM disclosure (issue #86 AC16).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.join(import.meta.dirname, "..");
const privacy = readFileSync(path.join(root, "docs/legal/privacy-policy.md"), "utf8");
const dataSafety = readFileSync(path.join(root, "docs/legal/play-data-safety-draft.md"), "utf8");

test("bilingual privacy header format is preserved for legal tests", () => {
  assert.match(privacy, /^# Nine Lock privacy policy \/ מדיניות הפרטיות של Nine Lock/m);
  assert.match(privacy, /\*\*Effective date:\*\* 15 December 2026/);
  assert.match(privacy, /\*\*תאריך תחולה:\*\* 15 בדצמבר 2026/);
  assert.match(privacy, /\*\*Publisher and data controller:\*\* Yuval Pinchuk/);
  assert.match(privacy, /^## English/m);
  assert.match(privacy, /^## עברית/m);
});

test("English privacy discloses FCM as a processor and token lifecycle", () => {
  assert.match(privacy, /Firebase Cloud Messaging \(Google\)/);
  assert.match(privacy, /FCM device token/);
  assert.match(privacy, /Encrypted in transit/i);
  assert.match(privacy, /not shared for ads/i);
  assert.match(privacy, /turn alerts off/i);
  assert.match(privacy, /leave the room/i);
  assert.match(privacy, /room ends/i);
  assert.doesNotMatch(privacy.split("## English")[1].split("## עברית")[0], /Android app does not use push/);
});

test("Hebrew privacy discloses FCM as a processor and token lifecycle", () => {
  const he = privacy.split("## עברית")[1];
  assert.match(he, /Firebase Cloud Messaging \(Google\)/);
  assert.match(he, /אסימון FCM/);
  assert.match(he, /מוצפן בתעבורה/);
  assert.match(he, /אינו משותף לפרסום|לא משותף לפרסום/);
  assert.match(he, /כשמכבים התראות|כבו התראות/);
  assert.match(he, /עוזבים את החדר/);
  assert.match(he, /החדר מסתיים|החדר נגמר|החדר מסתיים/);
  assert.doesNotMatch(he, /אפליקציית האנדרואיד לא משתמשת בהתראות דחיפה/);
});

test("Play data-safety draft mentions FCM device tokens", () => {
  assert.match(dataSafety, /FCM device token/);
  assert.match(dataSafety, /Firebase Cloud Messaging/);
  assert.doesNotMatch(dataSafety, /The Android app does not use push notifications/);
});
