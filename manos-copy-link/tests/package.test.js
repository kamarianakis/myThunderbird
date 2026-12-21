"use strict";
// Static checks of the package: files exist, and the experiment's schema, implementation and callers agree.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "src");
const read = f => fs.readFileSync(path.join(SRC, f), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const experiment = manifest.experiment_apis.copyLink;
const schema = JSON.parse(read(experiment.schema))[0];

test("manifest has our own id and a semver version", () => {
  assert.equal(manifest.browser_specific_settings.gecko.id, "manos-copylink@local");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("every file named in the manifest exists", () => {
  const files = [...manifest.background.scripts, manifest.options_ui.page, experiment.schema, experiment.parent.script];
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(SRC, f)), `missing ${f}`);
  }
});

test("the implementation provides every function and event of the schema", () => {
  const impl = read(experiment.parent.script);
  assert.match(impl, /var copyLink = class extends ExtensionCommon\.ExtensionAPI/);
  for (const f of schema.functions) {
    assert.match(impl, new RegExp(`async ${f.name}\\(`), `no ${f.name}() in the implementation`);
  }
  for (const e of schema.events) {
    assert.match(impl, new RegExp(`${e.name}: new ExtensionCommon\\.EventManager`), `no ${e.name} event`);
  }
});

test("the background page only calls what the schema declares", () => {
  const declared = new Set([...schema.functions, ...schema.events].map(x => x.name));
  const used = [...read("background.js").matchAll(/messenger\.copyLink\.(\w+)/g)].map(m => m[1]);
  assert.ok(used.length > 0);
  for (const name of used) {
    assert.ok(declared.has(name), `copyLink.${name} is not in the schema`);
  }
});

test("the options page has the key field its script uses", () => {
  assert.match(read("options/options.html"), /id="key"/);
  assert.match(read("options/options.html"), /src="options\.js"/);
});
