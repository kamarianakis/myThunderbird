"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { SETTINGS_DEFAULTS, sanitizeSettings } = require("../src/settings.js");

test("defaults survive a round trip", () => {
  assert.deepEqual(sanitizeSettings(null), sanitizeSettings(sanitizeSettings(null)));
  for (const key of Object.keys(sanitizeSettings(null))) assert.ok(key in SETTINGS_DEFAULTS, key);
  for (const key of Object.keys(SETTINGS_DEFAULTS)) assert.ok(key in sanitizeSettings(null), key);
});

test("numbers are clamped and bad values fall back", () => {
  const s = sanitizeSettings({ maxHeight: 500, rowLines: -3, fallbackDays: "abc", openMs: 99999, fadeMs: 1000, autoOpenDelay: 1 });
  assert.equal(s.maxHeight, 90);
  assert.equal(s.rowLines, 1);
  assert.equal(s.fallbackDays, SETTINGS_DEFAULTS.fallbackDays);
  assert.equal(s.openMs, 1000);
  assert.equal(s.fadeMs, 250);
  assert.equal(s.autoOpenDelay, 50);
});

test("choices accept only known values", () => {
  assert.equal(sanitizeSettings({ style: "neon" }).style, "soft");
  assert.equal(sanitizeSettings({ style: "thread" }).style, "thread");
  assert.equal(sanitizeSettings({ expand: "all" }).expand, "all");
});

test("engine: the removed NovaBird-DB value falls back to auto", () => {
  assert.equal(sanitizeSettings({ engine: "db" }).engine, "auto");
  assert.equal(sanitizeSettings({ engine: "gloda" }).engine, "gloda");
  assert.equal(sanitizeSettings({ engine: "query" }).engine, "query");
  assert.equal("limit" in sanitizeSettings({ limit: 5000 }), false);
});

test("old subjectFallback=false still means no fallback", () => {
  assert.equal(sanitizeSettings({ subjectFallback: false }).fallback, "off");
  assert.equal(sanitizeSettings({ fallback: "smart", subjectFallback: false }).fallback, "smart");
});

test("booleans ignore non-boolean values", () => {
  assert.equal(sanitizeSettings({ pin: "no" }).pin, true);
  assert.equal(sanitizeSettings({ pin: false }).pin, false);
});

test("tint is clamped to 0-60 and defaults to a soft 15", () => {
  assert.equal(sanitizeSettings(null).tint, 15);
  assert.equal(sanitizeSettings({ tint: 200 }).tint, 60);
  assert.equal(sanitizeSettings({ tint: -5 }).tint, 0);
  assert.equal(sanitizeSettings({ tint: "x" }).tint, 15);
});

test("header-information settings have safe defaults and limits", () => {
  const d = sanitizeSettings(null);
  assert.equal(d.hdrTo, "always");
  assert.equal(d.hdrCc, true);
  assert.equal(d.hdrNames, 3);
  assert.equal(d.hdrEmail, "hover");
  assert.equal(d.hdrDetails, true);
  assert.equal(d.hdrDetailsOpen, false);
  assert.equal(sanitizeSettings({ hdrNames: 99 }).hdrNames, 10);
  assert.equal(sanitizeSettings({ hdrNames: 0 }).hdrNames, 1);
  assert.equal(sanitizeSettings({ hdrTo: "x", hdrEmail: "x" }).hdrTo, "always");
  assert.equal(sanitizeSettings({ hdrEmail: "always" }).hdrEmail, "always");
});

test("keepJunked defaults on and only takes booleans", () => {
  assert.equal(sanitizeSettings(null).keepJunked, true);
  assert.equal(sanitizeSettings({ keepJunked: false }).keepJunked, false);
  assert.equal(sanitizeSettings({ keepJunked: "no" }).keepJunked, true);
});
