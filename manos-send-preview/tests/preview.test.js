"use strict";
// Loads the real attachPreview experiment in a vm with stubbed Gecko globals and drives the parts that are pure logic:
// what counts as a previewable/safe attachment, how a conversation chip is resolved to an attachment (ported helpers).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");
const SOURCE = fs.readFileSync(path.join(SRC, "experiments/attachPreview/implementation.js"), "utf8");

function load({ mime = {}, glodaThrows = true } = {}) {
  const registered = [];
  class ExtensionAPI {}
  const modules = {
    "resource://gre/modules/ExtensionCommon.sys.mjs": { ExtensionCommon: { ExtensionAPI } },
    "resource:///modules/ExtensionSupport.sys.mjs": { ExtensionSupport: { registerWindowListener: (n, o) => registered.push(n), unregisterWindowListener() {} } },
    "resource:///modules/MailE10SUtils.sys.mjs": { MailE10SUtils: { loadURI() {} } },
    "resource://gre/modules/NetUtil.sys.mjs": { NetUtil: {} },
    "resource:///modules/gloda/MimeMessage.sys.mjs": {
      MsgHdrToMimeMessage: (hdr, _x, cb) => cb(hdr, { allUserAttachments: mime[hdr.messageKey] || [] }),
    },
    "resource:///modules/gloda/GlodaPublic.sys.mjs": {
      get Gloda() { if (glodaThrows) throw new Error("gloda off"); return {}; },
    },
  };
  const context = {
    console: { error() {}, log() {} },
    ChromeUtils: { importESModule: url => { if (!modules[url]) throw new Error("unexpected module " + url); return modules[url]; } },
    Services: { locale: { appLocaleAsBCP47: "en-US" } },
    setTimeout, clearTimeout,
  };
  vm.createContext(context);
  // test-only hook: reach the IIFE's private functions
  const src = SOURCE.replace("return API;\n})();", "this.__t = { previewKind, resolveTarget, findChipAttachment, SAFE_URL, stateOf, currentHdr, senderName, hdrAttachments };\nreturn API;\n})();");
  assert.notEqual(src, SOURCE, "hook point still exists");
  vm.runInContext(src, context, { filename: "attachPreview/implementation.js" });
  return { context, t: context.__t, registered };
}

const hdr = (key, author, folder = { URI: "mailbox://x/INBOX" }) => ({ messageKey: key, author, folder });

test("previewKind: PDFs and common images, never SVG", () => {
  const { t } = load();
  assert.equal(t.previewKind("Report.PDF", ""), "pdf");
  assert.equal(t.previewKind("noname", "application/pdf"), "pdf");
  assert.equal(t.previewKind("photo.JPG", ""), "img");
  assert.equal(t.previewKind("x", "image/webp"), "img");
  assert.equal(t.previewKind("logo.svg", "image/svg+xml"), null);
  assert.equal(t.previewKind("sheet.xlsx", ""), null);
});

test("SAFE_URL: mail and local file urls only", () => {
  const { t } = load();
  for (const ok of ["mailbox:///x?part=1.2", "imap://u@h/INBOX#5", "file:///Users/a/b.pdf", "ews-message://x", "graph://x"]) assert.ok(t.SAFE_URL.test(ok), ok);
  for (const bad of ["https://evil.example/a.pdf", "http://x", "file://host/share/a.pdf", "file:////host/a.pdf", "javascript:1", "data:text/html,x"]) assert.ok(!t.SAFE_URL.test(bad), bad);
});

test("resolveTarget: a conversation chip gives its name; the sa-row of the old NovaBird pane is gone", () => {
  const { t } = load();
  const chip = { firstChild: { textContent: "\u{1F4CE} plan.pdf" }, closest(sel) { return sel === ".nbc-card" ? card : this; } };
  const card = { querySelector: () => ({ textContent: " Ann <ann@x.org>" }) }; // address shown by the "always" option
  const hit = t.resolveTarget({}, { closest: sel => (sel === ".nbc-chip" ? chip : null) }, {});
  assert.equal(hit.el, chip);
  assert.equal(hit.name, "plan.pdf");
  assert.equal(typeof hit.lazy, "function");
  // a mail can carry any class names: .sa-row must not resolve any more, even in a system-principal document
  const row = { dataset: { pvUrl: "https://evil.example/x.pdf", pvName: "x.pdf" } };
  const doc = { nodePrincipal: { isSystemPrincipal: true }, getElementById: () => null };
  assert.equal(t.resolveTarget(doc, { closest: sel => (sel === ".sa-row" ? row : null) }, {}), null);
});

test("resolveTarget: attachment list item and the collapsed single attachment", () => {
  const { t } = load();
  const att = { url: "mailbox:///m?part=1.2", name: "a.pdf", contentType: "application/pdf" };
  const item = { attachment: att };
  const doc = { getElementById: id => (id === "attachmentList" ? { children: [item], firstElementChild: item } : null) };
  const viaItem = t.resolveTarget(doc, { closest: sel => (sel === "#attachmentList > richlistitem" ? item : null) }, {});
  assert.deepEqual({ url: viaItem.url, name: viaItem.name }, { url: att.url, name: "a.pdf" });
  const label = {};
  const viaLabel = t.resolveTarget(doc, { closest: sel => (sel.startsWith("#attachmentName") ? label : null) }, {});
  assert.equal(viaLabel.el, label);
  assert.equal(viaLabel.url, att.url);
  const deleted = { attachment: { ...att, isDeleted: true } };
  assert.equal(t.resolveTarget(doc, { closest: sel => (sel === "#attachmentList > richlistitem" ? deleted : null) }, {}), null);
});

test("findChipAttachment: same file name in two messages -> the one from the card's sender", async () => {
  const mine = hdr(1, "Ann <ann@x.org>");
  const other = hdr(2, "Bob <bob@x.org>");
  const { t, context } = load({
    mime: {
      1: [{ name: "plan.pdf", contentType: "application/pdf", url: "mailbox:///1?part=1.2" }],
      2: [{ name: "plan.pdf", contentType: "application/pdf", url: "mailbox:///2?part=1.2" }],
    },
  });
  mine.folder.msgDatabase = other.folder.msgDatabase = {
    getThreadContainingMsgHdr: () => ({ numChildren: 2, getChildHdrAt: i => [mine, other][i] }),
  };
  const win = {
    document: { getElementById: () => ({ currentAbout3Pane: { gDBView: { numSelected: 1, hdrForFirstSelectedMessage: mine } } }) },
    setTimeout, clearTimeout,
  };
  const forBob = await t.findChipAttachment(win, "plan.pdf", "Bob");
  assert.equal(forBob.url, "mailbox:///2?part=1.2");
  const forAnn = await t.findChipAttachment(win, "plan.pdf", "Ann");
  assert.equal(forAnn.url, "mailbox:///1?part=1.2");
  assert.equal(await t.findChipAttachment(win, "missing.pdf", "Ann"), null);
  assert.equal(await t.findChipAttachment(win, "", "Ann"), null);
});

test("currentHdr falls back to the last selected message when nothing is selected", () => {
  const { t } = load();
  const first = hdr(7, "Ann");
  let selected = first;
  const win = {
    document: { getElementById: () => ({ currentAbout3Pane: { gDBView: selected ? { numSelected: 1, hdrForFirstSelectedMessage: selected } : { numSelected: 0 } } }) },
  };
  assert.equal(t.currentHdr(win), first);
  selected = null;
  assert.equal(t.currentHdr(win), first, "conversation tab keeps the last message");
});

test("senderName strips the address and quotes", () => {
  const { t } = load();
  assert.equal(t.senderName({ author: "\"Ann Lee\" <a@x.org>" }), "Ann Lee");
  assert.equal(t.senderName({ mime2DecodedAuthor: "Bob <b@x.org>", author: "x" }), "Bob");
  assert.equal(t.senderName({ author: "c@x.org" }), "c@x.org");
});

test("the API exposes setEnabled and setDelay, and only starts hooking windows once enabled", async () => {
  const { context, registered } = load();
  const API = context.attachPreview;
  const api = new API().getAPI().attachPreview;
  await api.setDelay(250);
  await api.setDelay("junk"); // falls back to 400 inside; must not throw
  assert.equal(registered.length, 0, "nothing hooked before setEnabled(true)");
  await api.setEnabled(false);
  assert.equal(registered.length, 0);
  await api.setEnabled(true);
  assert.deepEqual(registered, ["manos-preview"]);
  await api.setEnabled(true);
  assert.equal(registered.length, 1, "started once");
});

test("chip -> attachment end to end, also when the card shows the sender's address", async () => {
  const mine = hdr(1, "Ann <ann@x.org>");
  const other = hdr(2, "Bob <bob@x.org>");
  const { t } = load({
    mime: {
      1: [{ name: "plan.pdf", contentType: "application/pdf", url: "mailbox:///1?part=1.2" }],
      2: [{ name: "plan.pdf", contentType: "application/pdf", url: "mailbox:///2?part=1.2" }],
    },
  });
  mine.folder.msgDatabase = { getThreadContainingMsgHdr: () => ({ numChildren: 2, getChildHdrAt: i => [mine, other][i] }) };
  const win = {
    document: { getElementById: () => ({ currentAbout3Pane: { gDBView: { numSelected: 1, hdrForFirstSelectedMessage: mine } } }) },
    setTimeout, clearTimeout,
  };
  const card = { querySelector: () => ({ textContent: "Bob <bob@x.org>" }) };
  const chip = { firstChild: { textContent: "\u{1F4CE} plan.pdf" }, closest: sel => (sel === ".nbc-card" ? card : null) };
  const hit = t.resolveTarget({}, { closest: sel => (sel === ".nbc-chip" ? chip : null) }, win);
  assert.equal((await hit.lazy()).url, "mailbox:///2?part=1.2");
});
