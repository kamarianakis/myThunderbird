"use strict";
// The link formats in src/link.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { midLink, markdownLink } = require("../src/link.js");

const ID = "AB1PR01MB1234567890ABCDEF1234@AB1PR01MB1234.eurprd01.prod.outlook.com";

test("midLink: mid:// plus the encoded Message-ID, so no app sees an email or web address", () => {
  const link = midLink(ID);
  assert.equal(link, "mid://" + ID.replace("@", "%40").replace(/\./g, "%2E"));
  assert.equal(link, "mid://AB1PR01MB1234567890ABCDEF1234%40AB1PR01MB1234%2Eeurprd01%2Eprod%2Eoutlook%2Ecom");
  assert.ok(!link.includes("@") && !link.includes("."));
});

test("midLink: angle brackets and spaces around the id are dropped", () => {
  assert.equal(midLink(` <${ID}> `), midLink(ID));
});

test("midLink: characters that end or confuse a link are encoded and decode back to the id", () => {
  const odd = "a+b/c=d$e!f'g(h)i*j~k@host.example";
  const link = midLink(odd);
  assert.match(link, /^mid:\/\/[A-Za-z0-9%_~-]+$/);
  assert.equal(decodeURIComponent(link.slice("mid://".length)), odd);
});

test("midLink: no id gives no link", () => {
  assert.equal(midLink(""), "");
  assert.equal(midLink(undefined), "");
  assert.equal(midLink("<>"), "");
});

test("markdownLink: [subject](link), whitespace collapsed", () => {
  assert.equal(markdownLink("  Re:   the\n plan ", ID), `[Re: the plan](${midLink(ID)})`);
});

test("markdownLink: brackets and backslashes in the subject are escaped", () => {
  assert.equal(markdownLink("[EXT] a\\b ]", "x@y"), `[\\[EXT\\] a\\\\b \\]](mid://x%40y)`);
});

test("markdownLink: an empty subject becomes (no subject); no id gives nothing", () => {
  assert.equal(markdownLink("", "x@y"), "[(no subject)](mid://x%40y)");
  assert.equal(markdownLink("Hello", ""), "");
});
