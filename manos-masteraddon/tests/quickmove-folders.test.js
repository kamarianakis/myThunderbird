"use strict";
/* Quick Move's folder loader: one broken folder or account must not hide the others. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const F = require(path.join(__dirname, "../src/modules/quickMove/picker/folders.js"));

const work = { id: "a1", name: "Work", type: "imap", rootFolder: { id: "a1:/", isRoot: true } };
const local = { id: "a2", name: "Local Folders", type: "none", rootFolder: { id: "a2:/", isRoot: true } };
const unified = { id: "a3", name: "Unified Folders", type: "none", rootFolder: { id: "unified:/", isRoot: true, isUnified: true } };
const feed = { id: "a4", name: "Feeds", type: "rss", rootFolder: { id: "a4:/", isRoot: true } };

function fakeBrowser({ accounts, listFolders, getSubFolders }) {
  const calls = [];
  globalThis.browser = {
    accounts: { list: async arg => { calls.push(["accounts.list", arg]); return accounts; } },
    quickMove: { listFolders: async id => { calls.push(["listFolders", id]); return listFolders(id); } },
    folders: { getSubFolders: async (id, deep) => { calls.push(["getSubFolders", id, deep]); return getSubFolders(id, deep); } },
  };
  return calls;
}

test("normal case: folders of every account, accounts that can get new folders", async () => {
  fakeBrowser({
    accounts: [work, local, unified, feed],
    listFolders: id => ({ folders: [{ id: id + ":/Inbox", name: "Inbox", path: "Inbox" }], skipped: [] }),
    getSubFolders: () => { throw new Error("must not be needed"); },
  });
  const r = await F.load();
  assert.deepEqual(r.entries.map(e => [e.account, e.path]), [["Work", "Inbox"], ["Local Folders", "Inbox"], ["Unified Folders", "Inbox"], ["Feeds", "Inbox"]]);
  assert.deepEqual(r.accounts.map(a => a.id), ["a1", "a2"], "no new folders in unified or rss accounts");
  assert.deepEqual(r.skipped, []);
});

test("accounts are listed without folder trees", async () => {
  const calls = fakeBrowser({ accounts: [work], listFolders: () => ({ folders: [], skipped: [] }), getSubFolders: () => [] });
  await F.load();
  assert.deepEqual(calls[0], ["accounts.list", false]);
});

test("a folder the privileged part cannot convert is reported, the others still appear", async () => {
  fakeBrowser({
    accounts: [work],
    listFolders: () => ({ folders: [{ id: "a1:/Inbox", name: "Inbox", path: "Inbox" }], skipped: [{ name: "All inboxes", error: "boom" }] }),
    getSubFolders: () => [],
  });
  const r = await F.load();
  assert.equal(r.entries.length, 1);
  assert.deepEqual(r.skipped, [{ account: "Work", name: "All inboxes", error: "boom" }]);
});

test("experiment call unavailable: falls back to Thunderbird's own tree and flattens it", async () => {
  fakeBrowser({
    accounts: [work],
    listFolders: () => { throw new Error("no such API"); },
    getSubFolders: () => [
      { id: "a1:/Inbox", name: "Inbox", path: "/Inbox", subFolders: [{ id: "a1:/Inbox/Sub", name: "Sub", path: "/Inbox/Sub" }] },
      { id: "a1:/V", name: "V", path: "/V", isVirtual: true },
      { id: "a1:/NoAdd", name: "NoAdd", path: "/NoAdd", capabilities: { canAddMessages: false } },
    ],
  });
  const r = await F.load();
  assert.deepEqual(r.entries.map(e => e.path), ["Inbox", "Inbox/Sub"]);
});

test("one account failing completely does not hide the other accounts", async () => {
  fakeBrowser({
    accounts: [work, local],
    listFolders: id => { if (id === "a1") throw new Error("api"); return { folders: [{ id: "a2:/X", name: "X", path: "X" }], skipped: [] }; },
    getSubFolders: () => { throw new Error("An unexpected error occurred"); },
  });
  const r = await F.load();
  assert.deepEqual(r.entries.map(e => e.account), ["Local Folders"]);
  assert.equal(r.skipped.length, 1);
  assert.equal(r.skipped[0].account, "Work");
  assert.match(r.skipped[0].error, /unexpected error/);
});

test("accounts.list(false) not supported: retries without the argument", async () => {
  let n = 0;
  globalThis.browser = {
    accounts: { list: async arg => { if (arg === false && n++ === 0) throw new Error("bad arg"); return [work]; } },
    quickMove: { listFolders: async () => ({ folders: [], skipped: [] }) },
    folders: { getSubFolders: async () => [] },
  };
  const r = await F.load();
  assert.equal(r.accounts.length, 1);
});
