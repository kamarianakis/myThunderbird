"use strict";
// The HTML-to-text cleaner in src/text.js.
const test = require("node:test");
const assert = require("node:assert/strict");
const { bodyText, htmlToText, cleanPlain, unwrapLink, looksLikeHtml, decodeEntities } = require("../src/text.js");

test("tags, styles and scripts go; paragraphs and line breaks stay", () => {
  const html = `<html><head><style>p{color:red}</style><title>x</title></head><body>
    <p>Αγαπητοί συνάδελφοι,</p><p>Η ημερίδα θα γίνει <b>29/12</b> στις <span style="x">10:00</span>.<br>Ευχαριστώ</p>
    <script>alert(1)</script><!-- comment --></body></html>`;
  assert.equal(htmlToText(html), "Αγαπητοί συνάδελφοι,\n\nΗ ημερίδα θα γίνει 29/12 στις 10:00.\nΕυχαριστώ");
});

test("links stay, as text (address)", () => {
  assert.equal(htmlToText('Register <a href="https://forms.example.org/x?a=1&amp;b=2">here</a>.'), "Register here (https://forms.example.org/x?a=1&b=2).");
  assert.equal(htmlToText("<a href='https://zoom.us/j/123'>https://zoom.us/j/123</a>"), "https://zoom.us/j/123");
  assert.equal(htmlToText('<a href="mailto:info@uoc.gr">info@uoc.gr</a>'), "info@uoc.gr");
  assert.equal(htmlToText('<a href="mailto:info@uoc.gr">write to us</a>'), "write to us (info@uoc.gr)");
  assert.equal(htmlToText('<a href="#top">Back</a> <a href="javascript:void(0)">menu</a>'), "Back menu");
  assert.equal(htmlToText('<a href="https://x.org"><img src="logo.png"></a>'), "https://x.org");
});

test("Outlook Safe Links and Google redirects are unwrapped", () => {
  const safe = "https://eur02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fteams.microsoft.com%2Fl%2Fmeetup-join%2F19%253a&data=05%7C02&sdata=abc&reserved=0";
  assert.equal(unwrapLink(safe), "https://teams.microsoft.com/l/meetup-join/19%3a");
  assert.equal(htmlToText(`<a href="${safe.replace(/&/g, "&amp;")}">Join</a>`), "Join (https://teams.microsoft.com/l/meetup-join/19%3a)");
  assert.equal(cleanPlain(`Join: ${safe}`), "Join: https://teams.microsoft.com/l/meetup-join/19%3a");
  assert.equal(unwrapLink("https://www.google.com/url?q=https://example.org/a&sa=D"), "https://example.org/a");
  assert.equal(unwrapLink("https://example.org/a"), "https://example.org/a");
});

test("Gmail's one-<div>-per-line stays single-spaced; an empty line stays one empty line", () => {
  assert.equal(htmlToText("<div>Γεια σας,</div><div>η συνάντηση είναι 29/12.</div><div><br></div><div>Μάνος</div>"),
    "Γεια σας,\nη συνάντηση είναι 29/12.\n\nΜάνος");
});

test("lists and tables become lines", () => {
  assert.equal(htmlToText("<ul><li>Ένα</li><li>Δύο</li></ul>"), "• Ένα\n• Δύο");
  assert.equal(htmlToText("<table><tr><td>Ημερομηνία</td><td>29/12</td></tr><tr><td>Ώρα</td><td>10:00</td></tr></table>"), "Ημερομηνία  29/12\nΏρα  10:00");
});

test("entities are decoded", () => {
  assert.equal(decodeEntities("a&nbsp;&amp;&nbsp;b &lt;tag&gt; &#8364; &#x20AC; &euro; &unknown;"), "a & b <tag> € € € &unknown;");
});

test("plain text: <https://…> links unwrapped, spaces tidied", () => {
  assert.equal(cleanPlain("Click here <https://example.org/x>\r\n\r\n\r\n\r\nBye   \u00a0"), "Click here  https://example.org/x\n\nBye");
});

test("bodyText: plain text first; HTML when the plain part is HTML, nearly empty, or missing", () => {
  const html = { contentType: "text/html", content: "<p>Hello <a href='https://x.org'>site</a></p>" };
  assert.equal(bodyText([{ contentType: "text/plain", content: "A real plain text version of the email, long enough." }, html]),
    "A real plain text version of the email, long enough.");
  assert.equal(bodyText([{ contentType: "text/plain", content: "<div>Hi</div><div>there</div>" }]), "Hi\nthere");
  assert.equal(bodyText([{ contentType: "text/plain", content: "See HTML" }, html]), "Hello site (https://x.org)");
  assert.equal(bodyText([html]), "Hello site (https://x.org)");
  assert.equal(bodyText([]), "");
});

test("looksLikeHtml: real markup, not a stray < in text", () => {
  assert.ok(looksLikeHtml("<div>x</div>"));
  assert.ok(!looksLikeHtml("if a < b and c > d, see <https://x.org>"));
});
