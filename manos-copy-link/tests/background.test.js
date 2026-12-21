"use strict";
// The background page, run against a stand-in `messenger` object.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");

function load({ tab, shown = [], selected = [], stored = {} } = {}) {
  const calls = { copied: [], toasts: [], keys: [], menus: {} };
  const listeners = {};
  const page = list => ({ id: null, messages: list });
  const messenger = {
    tabs: { query: async () => (tab ? [tab] : []) },
    messageDisplay: { getDisplayedMessages: async () => page(shown) },
    mailTabs: { getSelectedMessages: async () => page(selected) },
    messages: { continueList: async () => page([]) },
    storage: {
      local: { get: async defaults => ({ ...defaults, ...stored }) },
      onChanged: { addListener: fn => (listeners.storage = fn) },
    },
    menus: {
      create: item => (calls.menus[item.id] = item.title),
      update: async (id, { title }) => (calls.menus[id] = title),
      onClicked: { addListener: fn => (listeners.menu = fn) },
    },
    copyLink: {
      setKey: async key => {
        if (!/^[a-z]$/.test(key)) {
          throw new Error("bad key");
        }
        calls.keys.push(key);
      },
      copyText: async text => calls.copied.push(text),
      toast: async (windowId, text) => calls.toasts.push(text),
      onKey: { addListener: fn => (listeners.key = fn) },
    },
  };
  const context = vm.createContext({ messenger, console: { error() {}, warn() {} } });
  for (const file of ["link.js", "background.js"]) {
    vm.runInContext(fs.readFileSync(path.join(SRC, file), "utf8"), context, { filename: file });
  }
  return { calls, listeners };
}

const settle = () => new Promise(r => setTimeout(r, 0));
const msg = (subject, id) => ({ subject, headerMessageId: id });

test("Shift+L copies the link of the email on screen", async () => {
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" }, shown: [msg("Hello", "a@b")] });
  await listeners.key(7, true);
  assert.deepEqual(calls.copied, ["mid://a%40b"]);
  assert.match(calls.toasts[0], /^Link copied: Hello$/);
});

test("L copies a Markdown link", async () => {
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" }, shown: [msg("Hello", "a@b")] });
  await listeners.key(7, false);
  assert.deepEqual(calls.copied, ["[Hello](mid://a%40b)"]);
});

test("several selected emails give one link per line", async () => {
  const two = [msg("One", "1@x"), msg("Two", "2@x")];
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" }, shown: two, selected: two });
  await listeners.key(7, true);
  assert.deepEqual(calls.copied, ["mid://1%40x\nmid://2%40x"]);
  assert.equal(calls.toasts[0], "2 links copied");
});

test("in a message tab or window, the displayed email is used", async () => {
  const { calls, listeners } = load({ tab: { id: 2, type: "messageDisplay" }, shown: [msg("Shown", "s@x")] });
  await listeners.key(7, true);
  assert.deepEqual(calls.copied, ["mid://s%40x"]);
});

test("nothing selected: nothing copied, a note instead", async () => {
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" } });
  await listeners.key(7, true);
  assert.deepEqual(calls.copied, []);
  assert.deepEqual(calls.toasts, ["No email selected"]);
});

test("other tabs (calendar, address book) are ignored", async () => {
  const { calls, listeners } = load({ tab: { id: 3, type: "calendar" }, shown: [msg("x", "x@y")] });
  await listeners.key(7, true);
  assert.deepEqual(calls.copied, []);
});

test("the right-click menu copies the clicked selection", async () => {
  const { calls, listeners } = load();
  await listeners.menu({ menuItemId: "mcl-markdown", selectedMessages: { id: null, messages: [msg("M", "m@x")] } }, { windowId: 4 });
  assert.deepEqual(calls.copied, ["[M](mid://m%40x)"]);
});

test("the stored key is applied and shown in the menu titles", async () => {
  const { calls } = load({ stored: { key: "k" } });
  await settle();
  assert.deepEqual(calls.keys, ["k"]);
  assert.equal(calls.menus["mcl-link"], "Copy Link to Email (Shift+K)");
  assert.equal(calls.menus["mcl-markdown"], "Copy Markdown Link (K)");
});

test("a broken stored key falls back to L", async () => {
  const { calls } = load({ stored: { key: "7" } });
  await settle();
  assert.deepEqual(calls.keys, ["l"]);
});
