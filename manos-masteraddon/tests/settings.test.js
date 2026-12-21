"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/core/settings.js");

const tags = {
  id: "tags",
  defaults: { enabled: true, key: "t", maxSuggestions: 8, allowCreate: true },
  fields: [
    { key: "key", type: "text", maxlength: 1 },
    { key: "maxSuggestions", type: "int", min: 1, max: 20 },
    { key: "allowCreate", type: "bool" },
  ],
};
const mode = { id: "m", defaults: { enabled: true, mode: "a" }, fields: [{ key: "mode", type: "choice", options: [["a", "A"], ["b", "B"]] }] };

test("coerce: types, clamping, fallbacks", () => {
  assert.equal(S.coerce({ type: "bool" }, "yes", true), true);
  assert.equal(S.coerce({ type: "bool" }, false, true), false);
  assert.equal(S.coerce({ type: "int", min: 1, max: 20 }, "99", 8), 20);
  assert.equal(S.coerce({ type: "int", min: 1, max: 20 }, -5, 8), 1);
  assert.equal(S.coerce({ type: "int", min: 1, max: 20 }, "abc", 8), 8);
  assert.equal(S.coerce({ type: "int", min: 1, max: 20 }, "", 8), 8);
  assert.equal(S.coerce({ type: "int" }, 3.6, 0), 4);
  assert.equal(S.coerce({ type: "text", maxlength: 1 }, "xyz", "t"), "x");
  assert.equal(S.coerce({ type: "text" }, 5, "t"), "t");
  assert.equal(S.coerce(mode.fields[0], "b", "a"), "b");
  assert.equal(S.coerce(mode.fields[0], "zzz", "a"), "a");
  assert.equal(S.coerce({ type: "nope" }, 1, "d"), "d");
});

test("resolve: empty storage gives the defaults", () => {
  const r = S.resolve(undefined, [tags]);
  assert.deepEqual(r.modules.tags, { enabled: true, key: "t", maxSuggestions: 8, allowCreate: true });
  assert.equal(r.general.settingsPage, true);
  assert.equal(r.general.settingsLight, true);
  assert.equal(r.schemaVersion, S.SCHEMA_VERSION);
});

test("resolve: stored overrides win, bad values fall back, unknown keys and modules vanish", () => {
  const r = S.resolve({ modules: { tags: { enabled: false, key: "k", maxSuggestions: "zzz", extra: 1 }, gone: { enabled: true } } }, [tags]);
  assert.deepEqual(r.modules.tags, { enabled: false, key: "k", maxSuggestions: 8, allowCreate: true });
  assert.equal("gone" in r.modules, false);
});

test("upgrade: a field added in a later version appears with its default", () => {
  const old = { modules: { tags: { key: "q" } } };
  const newer = { ...tags, defaults: { ...tags.defaults, extra: "x" }, fields: [...tags.fields, { key: "extra", type: "text" }] };
  assert.equal(S.resolve(old, [newer]).modules.tags.extra, "x");
  assert.equal(S.resolve(old, [newer]).modules.tags.key, "q");
});

test("migrate: junk input is tolerated", () => {
  for (const junk of [null, 5, "s", [], { modules: 3, general: "x" }]) {
    const m = S.migrate(junk);
    assert.equal(m.schemaVersion, S.SCHEMA_VERSION);
    assert.equal(typeof m.modules, "object");
    assert.equal(typeof m.general, "object");
  }
});

test("resolve is idempotent", () => {
  const once = S.resolve({ modules: { tags: { key: "z" } } }, [tags, mode]);
  assert.deepEqual(S.resolve(once, [tags, mode]), once);
});

test("general flags: stored booleans win, anything else falls back to on", () => {
  assert.deepEqual(S.resolve({ general: { settingsPage: false, settingsLight: false } }, []).general, { settingsPage: false, settingsLight: false });
  assert.deepEqual(S.resolve({ general: { settingsPage: "no", settingsLight: 0 } }, []).general, { settingsPage: true, settingsLight: true });
});
