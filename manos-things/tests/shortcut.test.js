"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/shortcut.js");

const key = (code, mods = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

test("the default is Shift+T", () => {
  assert.equal(S.format(S.DEFAULT), "Shift+T");
});

test("names follow the Mac's order", () => {
  assert.equal(S.format({ key: "k", meta: true, shift: true, alt: true, ctrl: true }), "Control+Option+Shift+Command+K");
  assert.equal(S.format({ key: "d" }), "D");
});

test("normalize keeps one letter and plain true/false", () => {
  assert.deepEqual(S.normalize({ key: " T ", shift: 1 }), { key: "t", ctrl: false, alt: false, shift: true, meta: false });
  assert.equal(S.normalize({ key: "7" }), null);
  assert.equal(S.normalize({ key: "tt" }), null);
  assert.equal(S.normalize(null), null);
  assert.equal(S.format({ key: "" }), "");
});

test("a keydown gives the shortcut by physical key", () => {
  assert.deepEqual(S.fromEvent(key("KeyT", { shiftKey: true })), S.normalize({ key: "t", shift: true }));
  // Option changes event.key on a Mac; the code stays.
  assert.deepEqual(S.fromEvent({ ...key("KeyT", { altKey: true }), key: "†" }), S.normalize({ key: "t", alt: true }));
  assert.equal(S.fromEvent(key("ShiftLeft", { shiftKey: true })), null);
  assert.equal(S.fromEvent(key("Digit1")), null);
});

test("shortcuts of the other add-ons are reported", () => {
  assert.match(S.conflict({ key: "l" }), /Copy Link/);
  assert.match(S.conflict({ key: "e", shift: true }), /Event/);
  assert.match(S.conflict({ key: "t" }), /tag popup/);
  assert.equal(S.conflict(S.DEFAULT), "");
  assert.equal(S.conflict({ key: "l", meta: true }), "");
});

test("same compares every part", () => {
  assert.ok(S.same({ key: "T", shift: true }, S.DEFAULT));
  assert.ok(!S.same({ key: "t" }, S.DEFAULT));
  assert.ok(!S.same({ key: "x" }, null));
});
