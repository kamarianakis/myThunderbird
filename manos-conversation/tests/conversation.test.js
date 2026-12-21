"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/conversation.js");

const cand = (id, mid, refs = [], extra = {}) => ({ id, mid, refs, subjectKey: "s", date: id * 1000, folderType: "inbox", people: ["a@x"], ...extra });

test("normalizeSubject strips reply prefixes in several languages", () => {
  assert.equal(C.normalizeSubject("Re: AW: Fwd:  Hello   World"), "hello world");
  assert.equal(C.normalizeSubject("SV[2]: x"), "x");
  assert.equal(C.normalizeSubject(null), "");
});

test("parseIds extracts ids without angle brackets", () => {
  assert.deepEqual(Array.from(C.parseIds(["<a@b> <c@d>", "<e@f>"])), ["a@b", "c@d", "e@f"]);
  assert.deepEqual(Array.from(C.parseIds(undefined)), []);
});

test("addressesOf lowercases and finds bare and bracketed addresses", () => {
  assert.deepEqual([...C.addressesOf(["Ann <ANN@x.org>", "bob@y.org"])].sort(), ["ann@x.org", "bob@y.org"]);
});

test("groupConversation joins messages through References", () => {
  const list = [cand(1, "a"), cand(2, "b", ["a"]), cand(3, "c", ["b"]), cand(4, "z", [], { subjectKey: "other" })];
  const ids = C.groupConversation(3, list, { fallback: "off" }).map(c => c.id);
  assert.deepEqual(ids, [1, 2, 3]);
});

test("groupConversation falls back to the subject only when there is no chain", () => {
  const list = [cand(1, "a"), cand(2, "b"), cand(3, "c", [], { subjectKey: "other" })];
  assert.deepEqual(C.groupConversation(1, list, { fallback: "subject" }).map(c => c.id), [1, 2]);
  assert.deepEqual(C.groupConversation(1, list, { fallback: "off" }).map(c => c.id), [1]);
});

test("keepJunk keeps a junked message the References chain links, never a subject-only one, never the trash", () => {
  const junk = { folderType: "junk" };
  const list = [cand(1, "a"), cand(2, "b", ["a"], junk), cand(3, "c", [], { ...junk, subjectKey: "s" }), cand(4, "d", ["a"], { folderType: "trash" })];
  assert.deepEqual(C.groupConversation(1, list, { fallback: "off" }).map(c => c.id), [1], "default: junk hidden");
  assert.deepEqual(C.groupConversation(1, list, { fallback: "off", keepJunk: true }).map(c => c.id), [1, 2], "chain-linked junk kept, trash not");
  assert.deepEqual(C.groupConversation(1, list, { fallback: "subject", keepJunk: true }).map(c => c.id), [1, 2], "subject fallback never applies when a chain exists");
  const alone = [cand(1, "x"), cand(2, "y", [], junk)];
  assert.deepEqual(C.groupConversation(1, alone, { fallback: "subject", keepJunk: true }).map(c => c.id), [1], "same subject only: junk stays out");
});

test("keepJunk: the selected message is shown even when it is itself junked", () => {
  const list = [cand(1, "a", [], { folderType: "junk" }), cand(2, "b", ["a"])];
  assert.deepEqual(C.groupConversation(1, list, { fallback: "off" }).map(c => c.id), [1, 2]);
});

test("smart fallback respects the day window and shared people", () => {
  const day = 86400000;
  const list = [
    cand(1, "a", [], { date: 0 }),
    cand(2, "b", [], { date: 5 * day }),
    cand(3, "c", [], { date: 100 * day }),
    cand(4, "d", [], { date: 2 * day, people: ["stranger@x"] }),
  ];
  const ids = C.groupConversation(1, list, { fallback: "smart", fallbackDays: 30, fallbackPeople: true }).map(c => c.id);
  assert.deepEqual(ids, [1, 2]);
  const noPeople = C.groupConversation(1, list, { fallback: "smart", fallbackDays: 30, fallbackPeople: false }).map(c => c.id);
  assert.deepEqual(noPeople, [1, 4, 2]);
});

test("duplicate message-ids keep the selected copy and hide trash and junk", () => {
  const list = [
    cand(1, "a", [], { folderType: "inbox" }),
    cand(2, "a", [], { folderType: "trash" }),
    cand(3, "b", ["a"], { folderType: "junk" }),
    cand(4, "c", ["a"], { folderType: "archive" }),
  ];
  assert.deepEqual(C.groupConversation(1, list, { fallback: "off" }).map(c => c.id), [1, 4]);
  // a selected message in the trash is still shown
  assert.ok(C.groupConversation(3, list, { fallback: "off" }).some(c => c.id === 3));
});

test("unknown target gives an empty group", () => {
  assert.deepEqual(C.groupConversation(99, [cand(1, "a")]), []);
});

test("pickExpanded: latest, latestPrev, all, and unread always open", () => {
  const msgs = [1, 2, 3, 4].map(id => ({ id, read: true }));
  assert.deepEqual([...C.pickExpanded(msgs, "latest")], [4]);
  assert.deepEqual([...C.pickExpanded(msgs, "latestPrev")].sort(), [3, 4]);
  assert.equal(C.pickExpanded(msgs, "all").size, 4);
  msgs[0].read = false;
  assert.deepEqual([...C.pickExpanded(msgs, "latest")].sort(), [1, 4]);
  assert.equal(C.pickExpanded([], "all").size, 0);
});

test("dedupeByMid prefers the target, then non-trash", () => {
  const items = [
    { id: 1, mid: "a", folderType: "trash" },
    { id: 2, mid: "a", folderType: "inbox" },
    { id: 3, mid: "b", folderType: "inbox" },
  ];
  assert.deepEqual(C.dedupeByMid(items, 99).map(x => x.id), [2, 3]);
  assert.deepEqual(C.dedupeByMid(items, 1).map(x => x.id), [1, 3]);
});

test("selectIn moves the selection to another message of the same thread", () => {
  const entry = { selectedKey: 1, messages: [{ id: 1 }, { id: 2 }] };
  assert.equal(C.selectIn(entry, 2).selectedKey, 2);
  assert.equal(C.selectIn(entry, 1), entry);
  assert.equal(C.selectIn(entry, 7), entry);
  assert.equal(C.selectIn(null, 1), null);
});
