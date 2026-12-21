"use strict";
// The background page, run against a stand-in `messenger` object.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");
const SENT = new Date(2026, 11, 21, 9, 0);

function load({ tab = { id: 1, type: "mail" }, shown = [], selected = [], parts = [], selection = "", stored = {}, result = { source: "found" }, fail = null } = {}) {
  const calls = { dialogs: [], toasts: [], keys: [], menus: {} };
  const listeners = {};
  const page = list => ({ id: null, messages: list });
  const messenger = {
    tabs: { query: async () => (tab ? [tab] : []) },
    messageDisplay: { getDisplayedMessages: async () => page(shown) },
    mailTabs: { getSelectedMessages: async () => page(selected) },
    messages: { continueList: async () => page([]), listInlineTextParts: async () => parts },
    storage: {
      local: { get: async defaults => ({ ...defaults, ...stored }) },
      onChanged: { addListener: fn => (listeners.storage = fn) },
    },
    menus: {
      create: item => (calls.menus[item.id] = item.title),
      update: async (id, { title }) => (calls.menus[id] = title),
      onClicked: { addListener: fn => (listeners.menu = fn) },
    },
    manosEvent: {
      setKey: async key => {
        if (!/^[a-z]$/.test(key)) {
          throw new Error("bad key");
        }
        calls.keys.push(key);
      },
      getSelectedText: async () => selection,
      openDialog: async (windowId, details) => {
        if (fail) {
          throw new Error(fail);
        }
        calls.dialogs.push(details);
        return result;
      },
      toast: async (windowId, text) => calls.toasts.push(text),
      onKey: { addListener: fn => (listeners.key = fn) },
    },
  };
  const context = vm.createContext({ messenger, console: { error() {}, warn() {} }, Date });
  for (const file of ["link.js", "dates.js", "text.js", "background.js"]) {
    vm.runInContext(fs.readFileSync(path.join(SRC, file), "utf8"), context, { filename: file });
  }
  return { calls, listeners };
}

const settle = () => new Promise(r => setTimeout(r, 0));
const mail = (subject, extra = {}) => ({ id: 42, subject, headerMessageId: "abc@host.gr", author: "Γιώργος <g@uoc.gr>", date: SENT, ...extra });

test("E opens an event with the date found in the subject and body", async () => {
  const { calls, listeners } = load({
    shown: [mail("Συνάντηση ομάδας")],
    parts: [{ contentType: "text/plain", content: "Γεια σας,\nτα λέμε την Τρίτη 29 Δεκεμβρίου στις 10:00." }],
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0];
  assert.equal(d.messageId, 42);
  assert.equal(d.isEvent, true);
  assert.deepEqual(JSON.parse(JSON.stringify(d.guess)), {
    start: { year: 2026, month: 12, day: 29, hour: 10, minute: 0 },
    end: null,
  });
  // By default the description is the subject and, on its own line, the link to the email (not Markdown:
  // calendar apps show [..](..) as plain characters, but make a link on its own line clickable).
  assert.equal(d.description, "Συνάντηση ομάδας\nmid://abc%40host%2Egr");
  assert.equal(d.marker, "mid://abc%40host%2Egr");
  // and the Location: subject and link on one line
  assert.equal(d.location, "Συνάντηση ομάδας — mid://abc%40host%2Egr");
  assert.deepEqual(calls.toasts, []);
});

test("Location: one line, < > as ‹ ›; empty when the option says so", async () => {
  const on = load({ shown: [mail("Re:  <Draft>\n agenda")] });
  await on.listeners.key(7, false);
  assert.equal(on.calls.dialogs[0].location, "Re: ‹Draft› agenda — mid://abc%40host%2Egr");
  const off = load({ shown: [mail("x")], stored: { location: "none" } });
  await off.listeners.key(7, false);
  assert.equal(off.calls.dialogs[0].location, "");
});

test("the short description keeps the subject as it is, except < > become ‹ ›", async () => {
  const { calls, listeners } = load({ shown: [mail("[EXT]  Meeting <draft> 29/12")] });
  await listeners.key(7, false);
  assert.equal(calls.dialogs[0].description, "[EXT] Meeting ‹draft› 29/12\nmid://abc%40host%2Egr");
});

test("full description: link, sender, date, what the date was found in, then the email's text", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Συνάντηση ομάδας")],
    parts: [{ contentType: "text/plain", content: "Γεια σας,\nτα λέμε την Τρίτη 29 Δεκεμβρίου στις 10:00." }],
  });
  await listeners.key(7, false);
  assert.equal(
    calls.dialogs[0].description.replace(/^Sent: Mon,? /m, "Sent: Mon "),
    "Open the email: mid://abc%40host%2Egr\n" +
      "From: Γιώργος (g@uoc.gr)\n" +
      "Sent: Mon 21 Dec 2026, 09:00\n" +
      "As written in the email: 29 Δεκεμβρίου στις 10:00\n\n" +
      "Message:\nΓεια σας,\nτα λέμε την Τρίτη 29 Δεκεμβρίου στις 10:00."
  );
});

test("full description: description: no angle brackets (Google reads it as HTML), no signature, plain sender", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("x", { author: '"Arthur" <a@b.ac.uk>' })],
    parts: [{ contentType: "text/plain", content: "If a < b and c > d.\n\nArthur\n-- \nDr Arthur\nPhone 123" }],
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0].description;
  assert.match(d, /\nFrom: Arthur \(a@b\.ac\.uk\)\n/);
  assert.match(d, /\nMessage:\nIf a ‹ b and c › d\.\n\nArthur$/);
  assert.doesNotMatch(d, /[<>]|Phone/);
});

test("full description: a time with a time zone goes over in UTC, and the description keeps what the email said", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Webinar")],
    parts: [{ contentType: "text/plain", content: "Join us on 29/12/2026 at 15:00 CET." }],
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0];
  assert.deepEqual(JSON.parse(JSON.stringify(d.guess.start)), { year: 2026, month: 12, day: 29, hour: 14, minute: 0, utc: true });
  assert.match(d.description, /\nAs written in the email: 29\/12\/2026 at 15:00 CET\n/);
});

test("full description: the email's '3pm (UK time)' is quoted with its parentheses closed", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Meeting")],
    parts: [{ contentType: "text/plain", content: "It seems Wednesday\n13th January at 3pm (UK time) works best." }],
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0];
  assert.match(d.description, /\nAs written in the email: 13th January at 3pm \(UK time\)\n/);
  assert.deepEqual(JSON.parse(JSON.stringify(d.guess.start)), { year: 2027, month: 1, day: 13, hour: 15, minute: 0, utc: true });
});

test("Shift+E opens a task", async () => {
  const { calls, listeners } = load({ shown: [mail("Παράδοση εργασίας 15/1")] });
  await listeners.key(7, true);
  assert.equal(calls.dialogs[0].isEvent, false);
  assert.equal(calls.dialogs[0].guess.start.day, 15);
});

test("selected text is searched instead of the whole email", async () => {
  const { calls, listeners } = load({
    shown: [mail("Πρόγραμμα 28/12")],
    parts: [{ contentType: "text/plain", content: "Ομιλίες 28/12 και 30/12" }],
    selection: "30/12 στις 17:00",
  });
  await listeners.key(7, false);
  assert.equal(calls.dialogs[0].guess.start.day, 30);
  assert.equal(calls.dialogs[0].selection, "30/12 στις 17:00");
});

test("full description: quoted replies are not searched and not put in the description", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Re: συνάντηση")],
    parts: [{ contentType: "text/plain", content: "Εντάξει.\n\nOn Mon, Dec 21, 2026 at 8:00 AM X <x@y.gr> wrote:\n> 24/12 στις 10:00" }],
  });
  await listeners.key(7, false);
  assert.equal(calls.dialogs[0].guess, null);
  assert.doesNotMatch(calls.dialogs[0].description, /24\/12/);
});

test("full description: control characters are taken out of the description", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Event")],
    parts: [{ contentType: "text/plain", content: "Line one\r\nLine\u0000 two\u000C\u001B end\ttab" }],
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0].description;
  assert.match(d, /Line one\nLine two end\ttab$/);
  assert.doesNotMatch(d, /[\u0000-\u0008\u000B\u000C\u000E-\u001F\r]/);
});

test("full description: HTML-only emails: no tags in the description, links kept, dates found", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Event")],
    parts: [{ contentType: "text/html", content: '<html><head><style>p{margin:0}</style></head><body><p>On <b>30/12/2026</b> at 18:00</p><p>Join <a href="https://zoom.us/j/1">here</a></p></body></html>' }],
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0];
  assert.deepEqual(JSON.parse(JSON.stringify(d.guess.start)), { year: 2026, month: 12, day: 30, hour: 18, minute: 0 });
  assert.match(d.description, /\n\nMessage:\nOn 30\/12\/2026 at 18:00\n\nJoin here \(https:\/\/zoom\.us\/j\/1\)$/);
});

test("full description: a 'plain text' part that is really HTML is cleaned too", async () => {
  const { calls, listeners } = load({
    stored: { description: "full" },
    shown: [mail("Event")],
    parts: [{ contentType: "text/plain", content: '<div style="font-family:Arial">Seminar 29/12</div><div><a href="https://uoc.gr/x">Details</a></div>' }],
  });
  await listeners.key(7, false);
  assert.match(calls.dialogs[0].description, /\n\nMessage:\nSeminar 29\/12\nDetails \(https:\/\/uoc\.gr\/x\)$/);
});

test("settings: calendar and date order; the short description has no email text", async () => {
  const { calls, listeners } = load({
    shown: [mail("05/01/2027")],
    parts: [{ contentType: "text/plain", content: "Body text" }],
    stored: { calendarId: "cal-1", dateOrder: "mdy" },
  });
  await listeners.key(7, false);
  const d = calls.dialogs[0];
  assert.equal(d.calendarId, "cal-1");
  assert.equal(d.guess.start.month, 5);
  assert.equal(d.description, "05/01/2027\nmid://abc%40host%2Egr");
});

test("no date found: the window still opens, with a note", async () => {
  const { calls, listeners } = load({ shown: [mail("Ευχαριστώ")], result: { source: "none" } });
  await listeners.key(7, false);
  assert.equal(calls.dialogs.length, 1);
  assert.deepEqual(calls.toasts, ["No date found in the email: set it in the window"]);
});

test("a calendar that is gone is reported", async () => {
  const { calls, listeners } = load({ shown: [mail("29/12")], result: { source: "found", calendarMissing: true } });
  await listeners.key(7, false);
  assert.match(calls.toasts[0], /gone or read-only/);
});

test("no email: nothing opens, a note instead", async () => {
  const { calls, listeners } = load();
  await listeners.key(7, false);
  assert.deepEqual(calls.dialogs, []);
  assert.deepEqual(calls.toasts, ["No email selected"]);
});

test("other tabs (calendar, address book) are ignored", async () => {
  const { calls, listeners } = load({ tab: { id: 3, type: "calendar" }, shown: [mail("29/12")] });
  await listeners.key(7, false);
  assert.deepEqual(calls.dialogs, []);
});

test("an error from the event window is shown, not swallowed", async () => {
  const { calls, listeners } = load({ shown: [mail("29/12")], fail: "The calendar is not available in this window" });
  await assert.doesNotReject(listeners.key(7, true));
  assert.deepEqual(calls.toasts, ["Could not open the task: The calendar is not available in this window"]);
});

test("the right-click menu opens an event or a task for the clicked email", async () => {
  const { calls, listeners } = load();
  await listeners.menu({ menuItemId: "mev-task", selectedMessages: { id: null, messages: [mail("Προθεσμία 10/1")] } }, { windowId: 4 });
  assert.equal(calls.dialogs[0].isEvent, false);
  assert.equal(calls.dialogs[0].guess.start.month, 1);
});

test("the stored key is applied and shown in the menu titles; a broken one falls back to E", async () => {
  const ok = load({ stored: { key: "k" } });
  await settle();
  assert.deepEqual(ok.calls.keys, ["k"]);
  assert.equal(ok.calls.menus["mev-event"], "New Event from Email (K)");
  assert.equal(ok.calls.menus["mev-task"], "New Task from Email (Shift+K)");
  const bad = load({ stored: { key: "7" } });
  await settle();
  assert.deepEqual(bad.calls.keys, ["e"]);
});
