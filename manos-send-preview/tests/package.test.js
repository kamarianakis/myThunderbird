"use strict";
// Static checks of the package: files exist, every string key exists, options ids match the settings, API names match the schemas.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "src");
const read = f => fs.readFileSync(path.join(SRC, f), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const messages = JSON.parse(read("_locales/en/messages.json"));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const sources = walk(SRC).filter(f => /\.(js|html|css|json)$/.test(f) && !f.includes("_locales"));

test("manifest has our own id and a semver version", () => {
  assert.equal(manifest.browser_specific_settings.gecko.id, "manos-sendpreview@local");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("every file named in the manifest exists", () => {
  const files = [
    ...manifest.background.scripts,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.experiment_apis).flatMap(e => [e.schema, e.parent.script]),
  ];
  for (const f of files) assert.ok(fs.existsSync(path.join(SRC, f)), f);
});

test("the options page loads scripts that exist, in a working order", () => {
  const scripts = [...read("options/options.html").matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
  for (const s of scripts) assert.ok(fs.existsSync(path.join(SRC, "options", s)), s);
  const order = scripts.map(s => path.basename(s));
  assert.ok(order.indexOf("color.js") < order.indexOf("settings.js"), "settings.js needs color.js");
  assert.ok(order.indexOf("settings.js") < order.indexOf("options.js"), "options.js needs settings.js");
});

test("every string key used in code and html exists in the English file", () => {
  const used = new Set();
  for (const f of ["background.js", "options/options.js"]) for (const m of read(f).matchAll(/(?:i18n\.getMessage|i18n)\("(\w+)"/g)) used.add(m[1]);
  for (const m of read("options/options.html").matchAll(/data-i18n="(\w+)"/g)) used.add(m[1]);
  for (const key of used) assert.ok(messages[key], `missing string: ${key}`);
  assert.ok(messages.extName && messages.extDescription);
});

test("every settings key has an input on the options page (the form is built from them)", () => {
  const html = read("options/options.html");
  const defaults = read("settings.js").match(/SETTINGS_DEFAULTS = \{([\s\S]*?)\n\};/)[1];
  const keys = [...defaults.matchAll(/^\s{2}(\w+):/gm)].map(m => m[1]);
  assert.ok(keys.includes("delay") && keys.includes("previewEnabled") && keys.includes("previewDelay"));
  for (const k of keys) assert.match(html, new RegExp(`id="${k}"`), `no input #${k}`);
});

test("the background script only calls experiment functions that the schemas declare", () => {
  const bg = read("background.js");
  for (const [ns, file] of [["undoOverlay", "experiments/undoOverlay/schema.json"], ["attachPreview", "experiments/attachPreview/schema.json"]]) {
    const schema = JSON.parse(read(file));
    const declared = new Set(schema.flatMap(s => [...(s.functions || []), ...(s.events || [])].map(f => f.name)));
    const called = [...bg.matchAll(new RegExp(`messenger\\.${ns}\\.(\\w+)`, "g"))].map(m => m[1]);
    assert.ok(called.length, ns);
    for (const name of called) assert.ok(declared.has(name), `${ns}.${name} is not in the schema`);
  }
});

test("both experiments are implemented as the manifest says", () => {
  for (const [ns, e] of Object.entries(manifest.experiment_apis)) {
    assert.deepEqual(e.parent.paths, [[ns]]);
    assert.match(read(e.parent.script), ns === "attachPreview" ? /this\.attachPreview = / : /undoOverlay/);
  }
});

test("shared scripts the experiment loads at runtime are in the package", () => {
  for (const f of ["shared/theme.js", "shared/selftest.js", "shared/color.js", "shared/selftest-bg.js", "shared/selftest-ui.js"]) assert.ok(fs.existsSync(path.join(SRC, f)), f);
});

test("no NovaBird add-on is contacted and no NovaBird ids are reused", () => {
  for (const f of sources) {
    const text = fs.readFileSync(f, "utf8");
    // ids look like novabird-send@novabird or novabird-send-overlay; the name in prose (NOTICE, comments) is fine
    assert.ok(!/@novabird/i.test(text) && !/\bnovabird-[a-z]+/.test(text), `${path.relative(SRC, f)} mentions a NovaBird id`);
  }
});

test("the preview only ever loads mail or local file urls and never external content", () => {
  const impl = read("experiments/attachPreview/implementation.js");
  assert.match(impl, /const SAFE_URL = /);
  assert.ok(!/fetch\(|XMLHttpRequest/.test(impl));
});
