"use strict";
/* Quick Move's folder matcher: the tests of quick-move/test/match.test.js (Deno), run with node --test. */
const nodeTest = require("node:test");
const assert = require("node:assert/strict");
const require_ = require; // keep `require` usable below
const Deno = { test: (name, fn) => nodeTest(name, fn) };
const assertEquals = (a, b) => assert.deepEqual(a, b);
const assertOk = v => assert.ok(v);

const { search, norm } = require("../src/modules/quickMove/picker/match.js");

const folders = [
  { id: "w-inbox", name: "Inbox", path: "Inbox", account: "Work" },
  { id: "p-inbox", name: "Inbox", path: "Inbox", account: "Personal" },
  { id: "w-proj", name: "Projects", path: "Projects", account: "Work" },
  { id: "w-proj26", name: "2026", path: "Projects/2026", account: "Work" },
  { id: "p-arch", name: "Archive", path: "Archive", account: "Personal" },
  { id: "u-lec", name: "Διαλέξεις", path: "Μαθήματα/Διαλέξεις", account: "Uni" },
  { id: "u-grad", name: "Grading", path: "Courses/Grading", account: "Uni" },
];
const ids = (q, recent) => search(folders, q, recent).map(r => r.entry.id);

Deno.test("empty query lists recent first", () => {
  const r = ids("", ["p-arch", "w-proj"]);
  assertEquals(r.slice(0, 2), ["p-arch", "w-proj"]);
  assertEquals(r.length, folders.length);
});

Deno.test("prefix finds folders of every account", () => {
  const r = ids("inb");
  assertEquals(new Set(r), new Set(["w-inbox", "p-inbox"]));
});

Deno.test("account word narrows the match", () => {
  assertEquals(ids("pers inb"), ["p-inbox"]);
  assertEquals(ids("work inbox"), ["w-inbox"]);
});

Deno.test("name prefix beats subsequence", () => {
  assertEquals(ids("arc")[0], "p-arch");
});

Deno.test("fuzzy subsequence", () => {
  assertOk(ids("prj").includes("w-proj"));
  assertOk(!ids("zzz").length);
});

Deno.test("matches nested folder through its parent path", () => {
  assertEquals(ids("proj 2026")[0], "w-proj26");
});

Deno.test("accent and case insensitive (Greek)", () => {
  assertEquals(norm("Διαλέξεις"), "διαλεξεις");
  assertEquals(ids("ΔΙΑΛΕΞ")[0], "u-lec");
  assertEquals(ids("διαλεξ")[0], "u-lec");
});

Deno.test("recent folder wins a tie", () => {
  assertEquals(ids("inbox", ["p-inbox"])[0], "p-inbox");
  assertEquals(ids("inbox", ["w-inbox"])[0], "w-inbox");
});

Deno.test("highlight marks the typed letters", () => {
  const r = search(folders, "arc")[0];
  assertEquals([...r.marks].sort(), [0, 1, 2]);
});

Deno.test("a typed nested path finds the nested folder", () => {
  assertEquals(ids("projects/2026")[0], "w-proj26");
  assertEquals(ids("proj/2026")[0], "w-proj26");
  assertEquals(ids("courses/grad")[0], "u-grad");
});
