"use strict";
/* Quick Move's privileged part: listFolders() reads one folder at a time and survives a folder that cannot be converted. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const VIRTUAL = 1;
function api({ folders, convert, root: rootOverride }) {
  class ExtensionAPI {}
  class ExtensionError extends Error {}
  const root = rootOverride ?? { descendants: folders };
  const ctx = vm.createContext({
    ChromeUtils: {
      importESModule: url => {
        if (url.includes("ExtensionCommon")) return { ExtensionCommon: { ExtensionAPI, EventManager: class { api() { return {}; } } } };
        if (url.includes("ExtensionUtils")) return { ExtensionUtils: { ExtensionError } };
        if (url.includes("MailServices")) return { MailServices: { accounts: { getAccount: id => (id === "a1" ? { key: "a1", incomingServer: { rootFolder: root } } : null) } } };
        if (url.includes("NetUtil")) return { NetUtil: {} };
        throw new Error("unexpected import " + url);
      },
    },
    Ci: { nsMsgFolderFlags: { Virtual: VIRTUAL } },
    Cu: {}, Services: {}, Components: {}, console,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../src/modules/quickMove/experiment/implementation.js"), "utf8"), ctx);
  const extension = { folderManager: { convert }, getURL: p => p };
  return new ctx.quickMove().getAPI({ extension }).quickMove;
}

const folder = (name, extra = {}) => ({ name, getFlag: f => !!(extra.flags & f), canFileMessages: extra.canFile ?? true });
const conv = (f, accountKey) => ({ id: `${accountKey}:/${f.name}`, name: f.name, path: `/${f.name}`, isRoot: false });

test("lists real folders with API-style ids and paths without the leading slash", async () => {
  const q = api({ folders: [folder("Inbox"), folder("Archive")], convert: conv });
  const r = await q.listFolders("a1");
  assert.deepEqual(JSON.parse(JSON.stringify(r)), {
    folders: [{ id: "a1:/Inbox", name: "Inbox", path: "Inbox" }, { id: "a1:/Archive", name: "Archive", path: "Archive" }],
    skipped: [],
  });
});

test("a folder that cannot be converted is skipped and reported, the rest is kept", async () => {
  const q = api({
    folders: [folder("Inbox"), folder("Suchergebnisse"), folder("Sent")],
    convert: (f, k) => { if (f.name === "Suchergebnisse") throw new Error("An unexpected error occurred"); return conv(f, k); },
  });
  const r = JSON.parse(JSON.stringify(await q.listFolders("a1")));
  assert.deepEqual(r.folders.map(f => f.name), ["Inbox", "Sent"]);
  assert.deepEqual(r.skipped, [{ name: "Suchergebnisse", error: "An unexpected error occurred" }]);
});

test("virtual folders, folders that cannot take messages, and unified / tag / root nodes are left out", async () => {
  const q = api({
    folders: [folder("Real"), folder("All inboxes", { flags: VIRTUAL }), folder("NoSelect", { canFile: false }), folder("Tagged"), folder("Uni"), folder("Root")],
    convert: (f, k) => ({ ...conv(f, k), isTag: f.name === "Tagged", isUnified: f.name === "Uni", isRoot: f.name === "Root" }),
  });
  const r = JSON.parse(JSON.stringify(await q.listFolders("a1")));
  assert.deepEqual(r.folders.map(f => f.name), ["Real"]);
  assert.deepEqual(r.skipped, []);
});

test("an unknown account is a clear error", async () => {
  await assert.rejects(api({ folders: [], convert: conv }).listFolders("nope"), /Unknown account nope/);
});

test("a tree that cannot be read at all is reported, not thrown", async () => {
  const root = { get descendants() { throw new Error("tree broken"); } };
  const r = JSON.parse(JSON.stringify(await api({ root, convert: conv }).listFolders("a1")));
  assert.deepEqual(r, { folders: [], skipped: [{ name: "(folder list)", error: "tree broken" }] });
});

test("getLog returns the diagnostic lines and the hook state", async () => {
  const q = api({ folders: [], convert: conv });
  const r = JSON.parse(JSON.stringify(await q.getLog()));
  assert.ok(Array.isArray(r.lines));
  assert.ok(r.lines.some(l => /experiment API loaded/.test(l)), JSON.stringify(r.lines));
  assert.equal(r.registered, 0);
});
