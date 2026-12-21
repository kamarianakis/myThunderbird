"use strict";
// Static checks of the package: files exist, and the experiment's schema, implementation and callers agree.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "src");
const read = f => fs.readFileSync(path.join(SRC, f), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const experiment = manifest.experiment_apis.manosEvent;
const schema = JSON.parse(read(experiment.schema))[0];
const declared = new Set([...schema.functions, ...schema.events].map(x => x.name));

test("manifest has our own id and a semver version", () => {
  assert.equal(manifest.browser_specific_settings.gecko.id, "manos-event@local");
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
  assert.match(impl, /var manosEvent = class extends ExtensionCommon\.ExtensionAPI/);
  for (const f of schema.functions) {
    assert.match(impl, new RegExp(`async ${f.name}\\(`), `no ${f.name}() in the implementation`);
  }
  for (const e of schema.events) {
    assert.match(impl, new RegExp(`${e.name}: new ExtensionCommon\\.EventManager`), `no ${e.name} event`);
  }
});

test("the event gets no URL property: Google's CalDAV server answers 500 to one", () => {
  assert.doesNotMatch(read(experiment.parent.script), /setProperty\(\s*["']URL["']/);
});

test("times marked utc are turned into the default time zone before they go on the event", () => {
  const impl = read(experiment.parent.script);
  assert.match(impl, /function fromUtc\(cal, f\)/);
  assert.match(impl, /getInTimezone\(cal\.dtz\.defaultTimezone\)/);
  assert.match(impl, /start: fromUtc\(cal, guess\.start\), end: fromUtc\(cal, guess\.end\)/);
});

test("a Google calendar gets the event's description saved again as plain text", () => {
  const impl = read(experiment.parent.script);
  assert.match(impl, /watchForPlainText\(details\.marker\)/);
  assert.match(impl, /getPropertyParameter\("DESCRIPTION", "ALTREP"\)/);
  assert.match(impl, /plain\.descriptionText = text/);
  assert.match(impl, /addCalendarObserver\(calendarObserver\)/);
  assert.match(impl, /removeCalendarObserver\(calendarObserver\)/);
  assert.ok(schema.functions.find(f => f.name === "openDialog").parameters[1].properties.marker);
});

test("the Location from the background page goes on the event", () => {
  assert.match(read(experiment.parent.script), /item\.setProperty\("LOCATION", details\.location\)/);
  assert.ok(schema.functions.find(f => f.name === "openDialog").parameters[1].properties.location);
});

test("the background and options pages only call what the schema declares", () => {
  for (const file of ["background.js", "options/options.js"]) {
    for (const [, name] of read(file).matchAll(/messenger\.manosEvent\.(\w+)/g)) {
      assert.ok(declared.has(name), `${file}: manosEvent.${name} is not in the schema`);
    }
  }
});

test("the options page has a field for every setting its script saves", () => {
  const html = read("options/options.html");
  for (const id of ["key", "calendarId", "dateOrder", "description", "location"]) {
    assert.match(html, new RegExp(`id="${id}"`), `no #${id}`);
  }
  assert.match(html, /src="options\.js"/);
});

test("background and options use the same defaults", () => {
  const defaults = file => read(file).match(/const DEFAULTS = (\{[^}]+\})/)[1];
  assert.equal(defaults("background.js"), defaults("options/options.js"));
});
