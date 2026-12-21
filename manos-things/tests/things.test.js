"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { cleanSubject, todoFor, quickEntryUrl, NOTES_MAX } = require("../src/things.js");

const msg = (subject, id) => ({ subject, headerMessageId: id });

test("reply and forward prefixes come off the title", () => {
  assert.equal(cleanSubject("Re: Budget"), "Budget");
  assert.equal(cleanSubject("RE: Fwd: FW:  Budget  2027"), "Budget 2027");
  assert.equal(cleanSubject("Re[2]: Budget"), "Budget");
  assert.equal(cleanSubject("AW: WG: Termin"), "Termin");
  assert.equal(cleanSubject("ΑΠ: ΣΧΕΤ: Συνάντηση"), "Συνάντηση");
  assert.equal(cleanSubject("ΠΡΘ: Πρόσκληση"), "Πρόσκληση");
  assert.equal(cleanSubject("απ: Συνάντηση"), "Συνάντηση");
});

test("words that only start like a prefix stay", () => {
  assert.equal(cleanSubject("Report: Q4"), "Report: Q4");
  assert.equal(cleanSubject("Review of the paper"), "Review of the paper");
  assert.equal(cleanSubject("Svensson: hello"), "Svensson: hello");
});

test("an empty subject or one that is only a prefix", () => {
  assert.equal(cleanSubject(""), "(no subject)");
  assert.equal(cleanSubject(undefined), "(no subject)");
  assert.equal(cleanSubject("Re:"), "Re:");
});

test("one email: cleaned subject as title, L's Markdown link as notes", () => {
  assert.deepEqual(todoFor([msg("Re: Budget", "<a.b@host.example>")]), {
    title: "Budget",
    notes: "[Re: Budget](mid://a%2Eb%40host%2Eexample)",
    count: 1,
  });
});

test("several emails: the first subject, every link in the notes", () => {
  const todo = todoFor([msg("One", "1@x"), msg("Two", "2@x"), { subject: "no id" }]);
  assert.equal(todo.title, "One");
  assert.equal(todo.notes, "[One](mid://1%40x)\n[Two](mid://2%40x)");
  assert.equal(todo.count, 2);
});

test("no usable email gives no to-do", () => {
  assert.equal(todoFor([]), null);
  assert.equal(todoFor([{ subject: "x" }]), null);
  assert.equal(todoFor(null), null);
});

test("the notes stay within Things' 10,000 characters", () => {
  const many = Array.from({ length: 400 }, (_, i) => msg("A long subject line ".repeat(3), `${i}@x`));
  const todo = todoFor(many);
  assert.ok(todo.notes.length <= NOTES_MAX);
  assert.ok(todo.notes.endsWith(")"));
});

test("the Quick Entry link encodes everything and asks for the panel", () => {
  const url = quickEntryUrl({ title: "Budget & plan", notes: "[Budget](mid://a%40b)" });
  assert.equal(
    url,
    "things:///add?title=Budget%20%26%20plan&notes=%5BBudget%5D(mid%3A%2F%2Fa%2540b)&show-quick-entry=true"
  );
  const params = new URL(url).searchParams;
  assert.equal(params.get("title"), "Budget & plan");
  assert.equal(params.get("notes"), "[Budget](mid://a%40b)");
  assert.equal(params.get("show-quick-entry"), "true");
});

test("no notes, no notes parameter", () => {
  assert.equal(quickEntryUrl({ title: "x" }), "things:///add?title=x&show-quick-entry=true");
});
