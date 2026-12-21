"use strict";
/* The colour helpers of experiment/manosSettings, run on the colours of the Manos theme. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ctx = vm.createContext({
  ChromeUtils: { importESModule: () => ({ ExtensionCommon: { ExtensionAPI: class {} }, ExtensionSupport: {} }) },
  Services: {},
  console,
});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/experiment/manosSettings/implementation.js"), "utf8"), ctx);

test("parseRgb reads rgb() and rgba() in both syntaxes", () => {
  const rgb = s => JSON.stringify(ctx.parseRgb(s)); // arrays from the vm realm: compare by value
  assert.equal(rgb("rgb(30, 34, 53)"), "[30,34,53]");
  assert.equal(rgb("rgba(30,34,53,0.5)"), "[30,34,53]");
  assert.equal(rgb("rgb(30 34 53 / 50%)"), "[30,34,53]");
  assert.equal(ctx.parseRgb("red"), null);
});

test("isTransparent", () => {
  for (const c of ["transparent", "rgba(0, 0, 0, 0)", "rgba(10,10,10,0)", "", null]) assert.equal(ctx.isTransparent(c), true, String(c));
  for (const c of ["rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)"]) assert.equal(ctx.isTransparent(c), false, c);
});

test("the Manos sidebar: toolbar text on the navy sidebar is unreadable, the sidebar text is fine", () => {
  const navy = [0x1e, 0x22, 0x35];
  assert.ok(ctx.contrast([0x17, 0x18, 0x1c], navy) < 3, "toolbar text #17181c on #1e2235");
  assert.ok(ctx.contrast([0xe8, 0xea, 0xf2], navy) >= 4.5, "sidebar text #e8eaf2 on #1e2235");
});

test("contrast is symmetric and spans 1..21", () => {
  assert.equal(ctx.contrast([255, 255, 255], [255, 255, 255]), 1);
  assert.ok(Math.abs(ctx.contrast([0, 0, 0], [255, 255, 255]) - 21) < 0.01);
  assert.equal(ctx.contrast([10, 20, 30], [200, 210, 220]), ctx.contrast([200, 210, 220], [10, 20, 30]));
});

test("isDark tells the light and dark panels of the theme apart", () => {
  assert.equal(ctx.isDark("rgb(246, 247, 249)"), false);
  assert.equal(ctx.isDark("rgb(30, 34, 53)"), true);
});

test("light palette: dark text on a light panel", () => {
  const css = vm.runInContext("LIGHT_CSS", ctx); // a top-level const is not a property of the context
  const m = /--tbsr-bg: (#\w+);[\s\S]*--tbsr-text: (#\w+);/.exec(css);
  assert.ok(m, "LIGHT_CSS defines --tbsr-bg and --tbsr-text");
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  assert.ok(ctx.contrast(rgb(m[1]), rgb(m[2])) >= 7, "body text readable on the Settings background");
  assert.match(css, /--tbsr-side: color-mix\(in srgb, #17181c 5%, #f6f7f9\)/, "a light, neutral navigation colour");
});

test("sameRgb compares colours by value", () => {
  assert.equal(ctx.sameRgb([1, 2, 3], [1, 2, 3]), true);
  assert.equal(ctx.sameRgb([1, 2, 3], [1, 2, 4]), false);
  assert.equal(ctx.sameRgb(null, [1, 2, 3]), false);
});
