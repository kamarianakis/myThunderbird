"use strict";
// Runs the real background scripts against a stubbed `messenger` and drives them like the message view does.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");
const STRINGS = JSON.parse(fs.readFileSync(path.join(SRC, "_locales/en/messages.json"), "utf8"));

function load({ glodaList = null, messages = [], displayed = null, settings = undefined } = {}) {
  const calls = [];
  const store = settings ? { settings } : {};
  let onMessage;
  const noEvent = { addListener() {} };
  const hdr = (id, extra = {}) => ({
    id, subject: "Plan", author: "Ann <ann@x.org>", recipients: ["Bob <bob@x.org>", "csd <csd@x.org>"], ccList: ["\"Carl, Jr.\" <carl@x.org>"], bccList: ["hidden@x.org"], date: new Date(id * 3600000),
    read: true, headerMessageId: `m${id}@x`, folder: { name: "INBOX", type: "inbox", accountId: "a1", path: "/INBOX" }, ...extra,
  });
  const all = messages.map(m => hdr(m.id, m));
  const messenger = {
    i18n: {
      // like Thunderbird: $NAME$ placeholders map to $1.. substitutions
      getMessage: (k, subs = []) => {
        const e = STRINGS[k];
        if (!e) return k;
        return e.message.replace(/\$(\w+)\$/g, (_, name) => {
          const content = e.placeholders?.[name.toLowerCase()]?.content ?? "";
          return content.replace(/\$(\d)/g, (__, n) => subs[n - 1] ?? "");
        });
      },
      getUILanguage: () => "en",
    },
    storage: { local: { get: async k => ({ [k]: store[k] }), set: async o => Object.assign(store, o) }, onChanged: noEvent },
    messages: {
      query: async () => ({ messages: all, id: null }),
      continueList: async () => ({ messages: [] }),
      get: async id => all.find(m => m.id === id),
      getFull: async () => ({ contentType: "text/plain", body: "hello", headers: { received: ["a", "b"], subject: ["Plan"] } }),
      listAttachments: async () => [],
      delete: async ids => { calls.push(["delete", ids]); },
      onUpdated: noEvent, onMoved: noEvent, onDeleted: noEvent, onCopied: noEvent, onNewMailReceived: noEvent,
    },
    messageDisplay: { onMessageDisplayed: noEvent, getDisplayedMessage: async () => displayed ?? all[0] },
    messageDisplayScripts: { register: async o => { calls.push(["register", o]); } },
    compose: { beginReply: async (id, type) => { calls.push(["reply", id, type]); } },
    runtime: {
      onMessage: { addListener: fn => { onMessage = fn; } },
      sendMessage: async () => { throw new Error("must not message other add-ons"); },
      openOptionsPage: async () => {},
    },
    conversationView: {
      selfTest: async () => null,
      startThreadHook: async () => { calls.push(["hook"]); },
      getOtherConversations: async () => null,
      setHeaderHidden: async (tab, hidden) => { calls.push(["header", tab, hidden]); },
      getReferences: async ids => Object.fromEntries(ids.map(id => [id, id > 1 ? [`m${id - 1}@x`] : []])),
      getGlodaConversation: async () => glodaList,
      getOfflineState: async ids => Object.fromEntries(ids.map(i => [i, true])),
      getThemeColors: async () => ({ dark: false, bg: "rgb(1, 2, 3)", fg: "rgb(0, 0, 0)", border: "rgb(9, 9, 9)", accent: "rgb(0, 0, 255)" }),
      getAllowedSenders: async () => [],
      getDisplayedMessage: async () => null,
      copyText: async () => true,
      allowSender: async () => true,
      fetchImage: async () => null,
      saveAttachment: async () => true,
      reveal: async () => {},
    },
  };
  const timers = [];
  const ctx = vm.createContext({
    messenger, console: { info() {}, warn() {}, error() {}, log() {} },
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearTimeout() {},
    Promise, Map, Set, Date, JSON, Math, Number, String, Array, Object, RegExp, Error, Intl,
  });
  for (const f of ["shared/selftest-bg.js", "settings.js", "conversation.js", "background.js"]) {
    vm.runInContext(fs.readFileSync(path.join(SRC, f), "utf8"), ctx, { filename: f });
  }
  const send = (msg, tabId = 7) => onMessage(msg, { tab: { id: tabId } });
  return { send, calls, store, timers, all };
}

const settle = () => new Promise(r => setImmediate(r));

test("startup registers the display script and the thread hook", async () => {
  const { calls } = load();
  await settle(); await settle();
  assert.ok(calls.some(c => c[0] === "register" && c[1].js[0].file === "content/view.js"));
  assert.ok(calls.some(c => c[0] === "hook"));
});

test("hello groups a reply chain found by search when Gloda does not answer", async () => {
  const { send, calls } = load({ messages: [{ id: 1 }, { id: 2 }, { id: 3 }] });
  await settle();
  const data = await send({ type: "hello" });
  assert.deepEqual(Array.from(data.messages.map(m => m.id)), [1, 2, 3]);
  assert.equal(data.selectedId, 1);
  assert.equal("ai" in data, false);
  assert.equal(data.theme.accent, "rgb(0, 0, 255)");
  assert.equal(data.strings.reply, "Reply");
  assert.ok(data.strings.messagesCountTemplate.includes("%N%"));
  assert.ok(calls.some(c => c[0] === "header" && c[2] === true), "default header gets hidden");
});

test("hello uses Gloda when it knows the conversation", async () => {
  const { send } = load({ glodaList: [{ id: 1, snippet: "first" }, { id: 2, snippet: "second" }], messages: [{ id: 1 }, { id: 2 }, { id: 3 }] });
  await settle();
  const data = await send({ type: "hello" });
  assert.deepEqual(Array.from(data.messages.map(m => m.id)).sort(), [1, 2]);
  assert.equal(data.messages.find(m => m.id === 2).snippet, "second");
});

test("a single message gives null, so the normal view stays", async () => {
  const { send, calls } = load({ messages: [{ id: 1, subject: "Alone" }] });
  await settle();
  assert.equal(await send({ type: "hello" }), null);
  assert.ok(calls.some(c => c[0] === "header" && c[2] === false), "header is shown again");
});

const junked = { folder: { name: "Junk", type: "junk", accountId: "a1", path: "/Junk" } };

test("a junked reply linked by References stays in the thread (search path)", async () => {
  const { send } = load({ messages: [{ id: 1 }, { id: 2, ...junked }] });
  await settle();
  const data = await send({ type: "hello" });
  assert.deepEqual(Array.from(data.messages.map(m => m.id)), [1, 2]);
  assert.equal(data.messages.find(m => m.id === 2).folderType, "junk");
});

test("with keepJunked off the junked reply is hidden again and a lone message keeps the standard view", async () => {
  const { send } = load({ messages: [{ id: 1 }, { id: 2, ...junked }], settings: { keepJunked: false } });
  await settle();
  assert.equal(await send({ type: "hello" }), null);
});

test("Gloda lists a member it cannot resolve (junked): the search takes over and finds it", async () => {
  const { send } = load({ glodaList: [{ id: 1, snippet: "a" }, { missing: true }], messages: [{ id: 1 }, { id: 2, ...junked }] });
  await settle();
  const data = await send({ type: "hello" });
  assert.deepEqual(Array.from(data.messages.map(m => m.id)), [1, 2]);
});

test("with keepJunked off Gloda's answer is used and unresolved members are ignored", async () => {
  const { send } = load({ glodaList: [{ id: 1, snippet: "a" }, { id: 2, snippet: "b" }, { missing: true }], messages: [{ id: 1 }, { id: 2 }], settings: { keepJunked: false } });
  await settle();
  const data = await send({ type: "hello" });
  assert.deepEqual(Array.from(data.messages.map(m => m.id)).sort(), [1, 2]);
  assert.equal(data.messages.find(m => m.id === 2).snippet, "b");
});

test("hello without a tab answers null", async () => {
  const { send } = load();
  await settle();
  assert.equal(await send({ type: "hello" }, undefined), null);
});

test("actions use numeric ids; anything else is refused", async () => {
  const { send, calls } = load({ messages: [{ id: 1 }, { id: 2 }] });
  await settle();
  assert.equal(await send({ type: "action", action: "reply", id: 2 }), true);
  assert.deepEqual(calls.find(c => c[0] === "reply").slice(1).map(String), ["2", "replyToSender"]);
  await assert.rejects(() => send({ type: "action", action: "reply", id: "m2@x\u0001a1:/INBOX" }));
});

test("the removed AI summary message is not handled", async () => {
  const { send } = load();
  await settle();
  assert.equal(send({ type: "summarize", ids: [1] }), undefined);
});

test("body loading goes through messages.getFull", async () => {
  const { send } = load({ messages: [{ id: 1 }] });
  await settle();
  const body = await send({ type: "body", id: 1 });
  assert.equal(body.text, "hello");
});

test("each message carries From, To, Cc and Bcc with names and addresses", async () => {
  const { send } = load({ messages: [{ id: 1 }, { id: 2 }] });
  await settle();
  const data = await send({ type: "hello" });
  const m = data.messages[0];
  assert.deepEqual(JSON.parse(JSON.stringify(m.fullAuthor)), { name: "Ann", email: "ann@x.org" });
  assert.deepEqual(JSON.parse(JSON.stringify(m.to)), [{ name: "Bob", email: "bob@x.org" }, { name: "csd", email: "csd@x.org" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(m.cc)), [{ name: "Carl, Jr.", email: "carl@x.org" }]);
  assert.deepEqual(JSON.parse(JSON.stringify(m.bcc)), [{ name: "hidden@x.org", email: "hidden@x.org" }]);
  assert.deepEqual(Array.from(m.recipients), ["Bob", "csd"]);
  assert.equal(data.strings.ccNamesTemplate, "cc %NAMES%");
});

test("headers message returns the raw header list", async () => {
  const { send } = load({ messages: [{ id: 1 }] });
  await settle();
  const list = await send({ type: "headers", id: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(list)), [["received", "a"], ["received", "b"], ["subject", "Plan"]]);
  await assert.rejects(() => send({ type: "headers", id: "nope" }));
});

test("the removed junk actions do nothing: no update, move or delete reaches Thunderbird", async () => {
  const { send, calls } = load({ messages: [{ id: 1 }, { id: 2 }] });
  await settle();
  const before = calls.length;
  for (const action of ["junk", "notJunk"]) await send({ type: "action", action, id: 1 });
  assert.equal(calls.length, before, "no call was made");
});
