"use strict";
// The background page, run against a stand-in `messenger` object.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");

function load({ tab, shown = [], selected = [], stored = {}, openError = null } = {}) {
  const calls = { opened: [], toasts: [], shortcuts: [], menus: {} };
  // Objects made inside the vm context have another Object prototype: copy them into this realm.
  const plain = x => JSON.parse(JSON.stringify(x));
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
    manosThings: {
      setShortcut: async shortcut => calls.shortcuts.push(plain(shortcut)),
      openThings: async url => {
        if (openError) {
          throw new Error(openError);
        }
        calls.opened.push(url);
      },
      toast: async (windowId, text) => calls.toasts.push(text),
      onKey: { addListener: fn => (listeners.key = fn) },
    },
  };
  const context = vm.createContext({ messenger, console: { error() {}, warn() {} } });
  for (const file of require(path.join(SRC, "manifest.json")).background.scripts) {
    vm.runInContext(fs.readFileSync(path.join(SRC, file), "utf8"), context, { filename: file });
  }
  return { calls, listeners };
}

const settle = () => new Promise(r => setTimeout(r, 0));
const msg = (subject, id) => ({ subject, headerMessageId: id });
const params = url => new URL(url).searchParams;

test("the shortcut opens Quick Entry for the email on screen", async () => {
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" }, shown: [msg("Re: Hello", "a@b")] });
  await listeners.key(7);
  assert.equal(calls.opened.length, 1);
  const p = params(calls.opened[0]);
  assert.equal(p.get("title"), "Hello");
  assert.equal(p.get("notes"), "[Re: Hello](mid://a%40b)");
  assert.equal(p.get("show-quick-entry"), "true");
  assert.deepEqual(calls.toasts, []);
});

test("several selected emails: one to-do with every link, and a note", async () => {
  const two = [msg("One", "1@x"), msg("Two", "2@x")];
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" }, shown: two, selected: two });
  await listeners.key(7);
  assert.equal(params(calls.opened[0]).get("notes"), "[One](mid://1%40x)\n[Two](mid://2%40x)");
  assert.deepEqual(calls.toasts, ["2 emails in one Things to-do"]);
});

test("in a message tab or window, the displayed email is used", async () => {
  const { calls, listeners } = load({ tab: { id: 2, type: "messageDisplay" }, shown: [msg("Shown", "s@x")] });
  await listeners.key(7);
  assert.equal(params(calls.opened[0]).get("title"), "Shown");
});

test("nothing selected: Things stays closed, a note instead", async () => {
  const { calls, listeners } = load({ tab: { id: 1, type: "mail" } });
  await listeners.key(7);
  assert.deepEqual(calls.opened, []);
  assert.deepEqual(calls.toasts, ["No email selected"]);
});

test("other tabs (calendar, address book) are ignored", async () => {
  const { calls, listeners } = load({ tab: { id: 3, type: "calendar" }, shown: [msg("x", "x@y")] });
  await listeners.key(7);
  assert.deepEqual(calls.opened, []);
  assert.deepEqual(calls.toasts, []);
});

test("Things missing or failing gives a note", async () => {
  const missing = load({ tab: { id: 1, type: "mail" }, shown: [msg("x", "x@y")], openError: "Things is not installed" });
  await missing.listeners.key(7);
  assert.deepEqual(missing.calls.toasts, ["Things is not installed"]);
  const broken = load({ tab: { id: 1, type: "mail" }, shown: [msg("x", "x@y")], openError: "boom" });
  await broken.listeners.key(7);
  assert.deepEqual(broken.calls.toasts, ["Could not open Things"]);
});

test("the right-click menu uses the clicked selection", async () => {
  const { calls, listeners } = load();
  await listeners.menu({ menuItemId: "mth-add", selectedMessages: { id: null, messages: [msg("M", "m@x")] } }, { windowId: 4 });
  assert.equal(params(calls.opened[0]).get("title"), "M");
});

test("other menu items are left alone", async () => {
  const { calls, listeners } = load();
  await listeners.menu({ menuItemId: "something-else", selectedMessages: [msg("M", "m@x")] }, { windowId: 4 });
  assert.deepEqual(calls.opened, []);
});

test("the default shortcut is Shift+T, shown in the menu", async () => {
  const { calls } = load();
  await settle();
  assert.deepEqual(calls.shortcuts, [{ key: "t", ctrl: false, alt: false, shift: true, meta: false }]);
  assert.equal(calls.menus["mth-add"], "Add to Things… (Shift+T)");
});

test("a stored shortcut is applied and shown in the menu", async () => {
  const { calls } = load({ stored: { shortcut: { key: "d", ctrl: true, alt: true } } });
  await settle();
  assert.deepEqual(calls.shortcuts, [{ key: "d", ctrl: true, alt: true, shift: false, meta: false }]);
  assert.equal(calls.menus["mth-add"], "Add to Things… (Control+Option+D)");
});

test("a broken stored shortcut falls back to Shift+T", async () => {
  const { calls } = load({ stored: { shortcut: { key: "7" } } });
  await settle();
  assert.equal(calls.shortcuts[0].key, "t");
  assert.equal(calls.shortcuts[0].shift, true);
});

test("changing the shortcut in the options applies it at once", async () => {
  const stored = { shortcut: { key: "t", shift: true } };
  const { calls, listeners } = load({ stored });
  await settle();
  stored.shortcut = { key: "g", meta: true };
  listeners.storage({ shortcut: { newValue: stored.shortcut } }, "local");
  await settle();
  assert.equal(calls.shortcuts.at(-1).key, "g");
  assert.equal(calls.menus["mth-add"], "Add to Things… (Command+G)");
});
