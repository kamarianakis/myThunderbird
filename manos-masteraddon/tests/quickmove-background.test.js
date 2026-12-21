"use strict";
/* Quick Move's background part, loaded the way the add-on loads it (core/registry.js, then folders.js, then background.js)
 * against a fake `browser`: start() must register its listeners, stop() must remove every one of them. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");

function load() {
  const registered = new Map(); // event name -> Set of listeners
  const event = name => ({
    addListener: fn => (registered.get(name) ?? registered.set(name, new Set()).get(name)).add(fn),
    removeListener: fn => registered.get(name)?.delete(fn),
  });
  const browser = {
    quickMove: { onPick: event("onPick"), onCancel: event("onCancel"), onKey: event("onKey") },
    commands: { onCommand: event("onCommand") },
    runtime: { onMessage: event("onMessage") },
    windows: { onRemoved: event("onRemoved") },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    notifications: { create: async () => {}, clear: async () => {} },
  };
  const ctx = vm.createContext({ browser, console, setTimeout, Promise });
  for (const f of ["core/registry.js", "modules/quickMove/picker/folders.js", "modules/quickMove/background.js"]) {
    vm.runInContext(fs.readFileSync(path.join(SRC, f), "utf8"), ctx, { filename: f });
  }
  return { ctx, registered, part: vm.runInContext("ManosBackground.quickMove", ctx) };
}

const count = registered => [...registered.values()].reduce((n, s) => n + s.size, 0);

test("registers itself and exposes start/stop", () => {
  const { part } = load();
  assert.equal(typeof part.start, "function");
  assert.equal(typeof part.stop, "function");
});

test("start adds the six listeners, stop removes all of them", async () => {
  const { part, registered } = load();
  await part.start({});
  assert.equal(count(registered), 6);
  for (const name of ["onPick", "onCancel", "onKey", "onCommand", "onMessage", "onRemoved"]) {
    assert.equal(registered.get(name)?.size, 1, name);
  }
  await part.stop();
  assert.equal(count(registered), 0);
});

test("switching off and on again does not stack listeners", async () => {
  const { part, registered } = load();
  await part.start({});
  await part.stop();
  await part.start({});
  assert.equal(count(registered), 6);
});

test("the message handler answers its own messages and ignores everything else", async () => {
  const { part, registered } = load();
  await part.start({});
  const [handler] = registered.get("onMessage");
  assert.equal(await handler({ type: "getContext" }), null, "nothing pending yet");
  assert.equal(handler({ type: "manos:status" }), undefined, "Manos's own messages are not Quick Move's business");
  assert.equal(handler(undefined), undefined);
});

test("it does not leak its helpers into the page's global scope", () => {
  const { ctx } = load();
  for (const name of ["loadFolderEntries", "openPicker", "runJob", "takeAndRun", "notify", "pending"]) {
    assert.equal(vm.runInContext(`typeof ${name}`, ctx), "undefined", name);
  }
});
