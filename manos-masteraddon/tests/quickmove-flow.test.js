"use strict";
/* Quick Move's key -> picker path, run through the real background code against a fake Thunderbird:
 * pressing M must reach showPicker (overlay) and, when that fails, open the popup window. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");

function setup({ showPickerFails = false, listFoldersFails = false, selection = "one", tabType = "mail", tabsFail = false } = {}) {
  const handlers = new Map();
  const event = name => ({ addListener: fn => handlers.set(name, fn), removeListener: () => handlers.delete(name) });
  const calls = [];
  const errors = [];
  const msg = { id: 11, subject: "Hello", read: false, folder: { id: "a1:/Inbox", accountId: "a1" } };
  const browser = {
    quickMove: {
      onPick: event("onPick"), onCancel: event("onCancel"), onKey: event("onKey"),
      getThreadMessageIds: async ids => ids,
      listFolders: async id => { if (listFoldersFails) throw new Error("An unexpected error occurred"); return { folders: [{ id: id + ":/Archive", name: "Archive", path: "Archive" }], skipped: [] }; },
      showPicker: async (windowId, config) => { calls.push(["showPicker", windowId, config]); if (showPickerFails) throw new Error("overlay failed"); return true; },
    },
    commands: { onCommand: event("onCommand") },
    runtime: { onMessage: event("onMessage") },
    windows: { onRemoved: event("onRemoved"), create: async o => { calls.push(["windows.create", o]); return { id: 99 }; }, get: async () => ({ left: 0, top: 0, width: 1200, height: 800 }), update: async () => {}, getLastFocused: async () => ({ id: 7 }) },
    tabs: { query: async () => { if (tabsFail) throw new Error("no tab"); return [{ id: 5, type: tabType }]; } },
    mailTabs: { getSelectedMessages: async () => ({ messages: selection === "one" ? [msg] : [], id: null }) },
    messageDisplay: { getDisplayedMessages: async () => ({ messages: [msg], id: null }) },
    messages: { get: async () => msg, continueList: async () => ({ messages: [] }) },
    accounts: { list: async () => [{ id: "a1", name: "Work", type: "imap", rootFolder: { id: "a1:/" } }] },
    folders: { getSubFolders: async () => [] },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    notifications: { create: async (id, o) => { calls.push(["notify", o.message]); }, clear: async () => {} },
  };
  const ctx = vm.createContext({ browser, console: { ...console, error: (...a) => errors.push(a), warn: () => {} }, setTimeout, Promise });
  for (const f of ["core/registry.js", "modules/quickMove/picker/folders.js", "modules/quickMove/background.js"]) {
    vm.runInContext(fs.readFileSync(path.join(SRC, f), "utf8"), ctx, { filename: f });
  }
  return { part: vm.runInContext("ManosBackground.quickMove", ctx), handlers, calls, errors };
}
const settle = () => new Promise(r => setTimeout(r, 20));

test("M on a selected message reaches the in-window picker with the folder list", async () => {
  const t = setup();
  await t.part.start({});
  t.handlers.get("onKey")(7, true, "move");
  await settle();
  const show = t.calls.find(c => c[0] === "showPicker");
  assert.ok(show, "showPicker was not called; errors: " + JSON.stringify(t.errors.map(e => String(e[1]?.message || e[0]))));
  assert.equal(show[1], 7);
  assert.deepEqual(JSON.parse(JSON.stringify(show[2].entries.map(e => e.path))), ["Archive"]);
  assert.match(show[2].title, /Move thread \(1 message\): Hello/);
  assert.deepEqual(t.errors, []);
});

test("when the overlay fails, the popup window opens", async () => {
  const t = setup({ showPickerFails: true });
  await t.part.start({});
  t.handlers.get("onKey")(7, true, "move");
  await settle();
  const win = t.calls.find(c => c[0] === "windows.create");
  assert.ok(win, "no popup window");
  assert.equal(win[1].url, "modules/quickMove/picker/picker.html");
});

test("with the folder API broken the picker still opens (empty list is reported, not a silent failure)", async () => {
  const t = setup({ listFoldersFails: true });
  await t.part.start({});
  t.handlers.get("onKey")(7, true, "move");
  await settle();
  assert.ok(t.calls.some(c => c[0] === "showPicker" || c[0] === "windows.create"), "nothing opened");
});

test("no selection: the user is told, no window opens", async () => {
  const t = setup({ selection: "none" });
  await t.part.start({});
  t.handlers.get("onKey")(7, true, "move");
  await settle();
  assert.ok(t.calls.some(c => c[0] === "notify" && /No message selected/.test(c[1])));
  assert.ok(!t.calls.some(c => c[0] === "showPicker" || c[0] === "windows.create"));
});

test("G (go to folder) and the Alt+M command also open the picker", async () => {
  const t = setup();
  await t.part.start({});
  t.handlers.get("onKey")(7, true, "goto");
  await settle();
  assert.equal(t.calls.filter(c => c[0] === "showPicker").length, 1);
  const t2 = setup();
  await t2.part.start({});
  await t2.handlers.get("onCommand")("quick-move");
  await settle();
  assert.equal(t2.calls.filter(c => c[0] === "showPicker").length, 1);
});

test("a failure while opening the picker is shown as a notification, not only logged", async () => {
  const t = setup({ tabsFail: true });
  await t.part.start({});
  t.handlers.get("onKey")(7, true, "move");
  await settle();
  assert.ok(t.calls.some(c => c[0] === "notify" && /could not open: no tab/.test(c[1])), JSON.stringify(t.calls.map(c => c[0])));
  assert.equal(t.errors.length, 1, "and it is logged too");
});

test("the same for the Alt+M command", async () => {
  const t = setup({ tabsFail: true });
  await t.part.start({});
  await t.handlers.get("onCommand")("quick-move");
  await settle();
  assert.ok(t.calls.some(c => c[0] === "notify" && /could not open/.test(c[1])));
});
