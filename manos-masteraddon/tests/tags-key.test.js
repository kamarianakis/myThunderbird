"use strict";
// The tag popup opens on its letter alone: not with Shift, Ctrl, Cmd or Alt, and not while typing in a text field.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");

/** Starts the tags module against one stand-in mail window and returns its keydown handler. */
async function start(opts = { key: "t" }) {
  let handler = null;
  const win = {
    gDBView: { getSelectedMsgHdrs: () => [{ getStringProperty: () => "" }] },
    document: { activeElement: null, querySelectorAll: () => [] },
    addEventListener: (type, fn) => {
      if (type === "keydown") {
        handler = fn;
      }
    },
  };
  const ctx = vm.createContext({
    ManosModules: {},
    MailServices: { tags: { getAllTags: () => [] } },
    Services: {
      obs: { addObserver() {}, removeObserver() {} },
      wm: { getEnumerator: type => (type === "mail:3pane" ? [win] : []) },
    },
    WeakRef,
    // openPopup needs a real window; it fails in the stand-in after the key was taken, which is all these tests need.
    console: { error() {}, warn() {}, info() {}, log() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(SRC, "modules/tags/parent.js"), "utf8"), ctx, { filename: "parent.js" });
  await ctx.ManosModules.tags.start({ context: { callOnClose() {} }, opts });
  assert.ok(handler, "the module hooks keydown on the mail window");
  return (key, mods = {}) => {
    let taken = false;
    handler({
      key,
      ...mods,
      currentTarget: win,
      target: null,
      originalTarget: null,
      preventDefault: () => (taken = true),
      stopPropagation() {},
    });
    return taken;
  };
}

test("T on its own opens the tag popup (also with Caps Lock)", async () => {
  const press = await start();
  assert.equal(press("t"), true);
  assert.equal(press("T"), true);
});

test("Shift+T does not open the tag popup", async () => {
  const press = await start();
  assert.equal(press("T", { shiftKey: true }), false);
});

test("T with Ctrl, Cmd or Alt, or another letter, is left alone", async () => {
  const press = await start();
  assert.equal(press("t", { ctrlKey: true }), false);
  assert.equal(press("t", { metaKey: true }), false);
  assert.equal(press("t", { altKey: true }), false);
  assert.equal(press("m"), false);
});

test("the key set in the settings is used, and Shift still does nothing", async () => {
  const press = await start({ key: "g" });
  assert.equal(press("t"), false);
  assert.equal(press("g"), true);
  assert.equal(press("G", { shiftKey: true }), false);
});
