"use strict";
// Static checks of the package: files exist, strings exist, API names match, no NovaBird add-on is contacted.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "..", "src");
const read = f => fs.readFileSync(path.join(SRC, f), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const messages = JSON.parse(read("_locales/en/messages.json"));
const schema = JSON.parse(read("experiments/conversationView/schema.json"));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const sources = walk(SRC).filter(f => /\.(js|html|css|json)$/.test(f) && !f.includes("_locales"));

test("manifest has our own id and version", () => {
  assert.equal(manifest.browser_specific_settings.gecko.id, "manos-conversation@local");
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("every file named in the manifest exists", () => {
  const files = [
    ...manifest.background.scripts,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    manifest.experiment_apis.conversationView.schema,
    manifest.experiment_apis.conversationView.parent.script,
    "content/view.js",
    "content/view.css",
  ];
  for (const f of files) assert.ok(fs.existsSync(path.join(SRC, f)), f);
});

test("the options page loads scripts that exist, in a working order", () => {
  const html = read("options/options.html");
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
  assert.ok(scripts.length >= 2);
  for (const s of scripts) assert.ok(fs.existsSync(path.join(SRC, "options", s)), s);
  assert.ok(scripts.some(s => s.includes("settings.js")), "options page needs settings.js for sanitizeSettings");
  for (const img of html.matchAll(/src="(img\/[^"]+)"/g)) assert.ok(fs.existsSync(path.join(SRC, "options", img[1])), img[1]);
});

test("every string the code asks for exists in the English locale", () => {
  const keys = new Set();
  for (const m of read("manifest.json").matchAll(/__MSG_(\w+)__/g)) keys.add(m[1]);
  for (const m of read("options/options.html").matchAll(/data-i18n="(\w+)"/g)) keys.add(m[1]);
  const bg = read("background.js");
  const list = bg.match(/const STRING_KEYS = \[([\s\S]*?)\];/)[1];
  for (const m of list.matchAll(/"(\w+)"/g)) keys.add(m[1]);
  for (const m of read("content/view.js").matchAll(/\bt\("(\w+)"\)/g)) keys.add(m[1]);
  for (const m of read("experiments/conversationView/implementation.js").matchAll(/feature: "(\w+)"/g)) keys.add("selfTest_" + m[1]);
  for (const k of ["selfTestTitle", "selfTestText", "selfTestHint", "optTitle"]) keys.add(k);
  // "<name>Template" strings are built by the background script from "<name>" (messagesCount, toNames)
  const missing = [...keys].filter(k => !k.endsWith("Template") && !(k in messages));
  assert.deepEqual(missing, []);
});

test("every option the page edits has an input and a default", () => {
  const { SETTINGS_DEFAULTS } = require("../src/settings.js");
  const html = read("options/options.html");
  const fields = JSON.parse(read("options/options.js").match(/const FIELDS = (\[[^\]]*\])/)[1]);
  for (const id of fields) {
    assert.ok(html.includes(`id="${id}"`), `no input #${id}`);
    assert.ok(id in SETTINGS_DEFAULTS, `no default for ${id}`);
  }
});

test("the background script only uses experiment functions that the schema declares and the experiment implements", () => {
  const declared = new Set(schema[0].functions.map(f => f.name));
  const impl = read("experiments/conversationView/implementation.js");
  const used = new Set();
  for (const f of ["background.js", "options/options.js"]) {
    for (const m of read(f).matchAll(/conversationView\.(\w+)\(/g)) used.add(m[1]);
  }
  for (const name of used) assert.ok(declared.has(name), `${name} not in schema`);
  for (const name of declared) assert.match(impl, new RegExp(`async ${name}\\(`), `${name} not implemented`);
});

test("messages from the view are all handled by the background script", () => {
  const view = read("content/view.js");
  const bg = read("background.js");
  const sent = new Set([...view.matchAll(/type: "(\w+)"/g)].map(m => m[1]));
  for (const type of sent) assert.match(bg, new RegExp(`case "${type}"`), `background does not handle "${type}"`);
});

test("it talks to no other add-on (NovaBird-DB and NovaBird-Extension hooks are gone)", () => {
  for (const f of sources) {
    const text = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(text, /@novabird/, f);
    assert.doesNotMatch(text, /runtime\.sendMessage\(\s*[A-Z_"']/, f + ": sendMessage to an extension id");
    assert.doesNotMatch(text, /onMessageExternal/, f);
  }
});

test("the page and the experiment use our own ids, not NovaBird's", () => {
  const impl = read("experiments/conversationView/implementation.js");
  assert.doesNotMatch(impl, /"novabird-/);
  assert.match(impl, /manos-conversation-style/);
});

test("the card background reads the tint setting from the view", () => {
  assert.match(read("content/view.css"), /var\(--nbc-tint-pct/);
  assert.match(read("content/view.js"), /--nbc-tint-pct/);
  assert.doesNotMatch(read("content/view.css"), /var\(--nbc-tint, Canvas\) 45%/);
});

test("every string the view asks for is delivered by the background script", () => {
  const view = read("content/view.js");
  const delivered = new Set(read("background.js").match(/const STRING_KEYS = \[([\s\S]*?)\];/)[1].match(/"\w+"/g).map(s => s.slice(1, -1)));
  for (const call of view.matchAll(/\bt\(([^()]*)\)/g)) {
    for (const word of call[1].matchAll(/"(\w+)"/g)) {
      const key = word[1];
      if (key.endsWith("Template")) continue;
      assert.ok(delivered.has(key), `view asks for "${key}" but the background does not send it`);
    }
  }
  for (const key of ["detFrom", "detTo", "detCc", "detBcc", "detDate", "detSubject", "detFolder", "details", "hideDetails", "allHeaders", "ccNames"]) {
    assert.ok(delivered.has(key), key);
  }
});

test("there is no Spam button, no junk action, and no permission to modify or move mail", () => {
  assert.ok(!/nbc-spam/.test(read("content/view.js") + read("content/view.css")));
  assert.ok(!/["']junk["']\s*:|case ["'](?:junk|notJunk)["']|junk\s*[:}]/.test(read("background.js")), "background has no junk action");
  assert.ok(!/messages\.(update|move)\b|accounts\.get/.test(read("background.js")));
  for (const p of ["messagesUpdate", "messagesMove", "accountsRead"]) assert.ok(!manifest.permissions.includes(p), p);
  for (const k of ["spam", "spamTip", "notSpam", "notSpamTip"]) assert.ok(!(k in messages), k);
});
