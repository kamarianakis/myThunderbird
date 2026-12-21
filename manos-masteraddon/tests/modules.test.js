"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");
const read = p => fs.readFileSync(path.join(SRC, p), "utf8");
const json = p => JSON.parse(read(p));
const dirs = fs.readdirSync(path.join(SRC, "modules"), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
const TYPES = ["bool", "int", "text", "choice"];

test("modules/index.json lists exactly the module folders, in tab order", () => {
  const index = json("modules/index.json");
  assert.deepEqual([...index].sort(), [...dirs].sort());
  const orders = index.map(id => json(`modules/${id}/module.json`).order);
  assert.deepEqual(orders, [...orders].sort((a, b) => a - b), "index.json must be sorted by module.json order (run build.py)");
  assert.equal(new Set(orders).size, orders.length, "module orders must be unique");
});

for (const id of dirs) {
  test(`module ${id}: module.json is consistent`, () => {
    const m = json(`modules/${id}/module.json`);
    assert.equal(m.id, id);
    assert.ok(m.title && m.description, "title and description are required");
    assert.equal(typeof m.defaults?.enabled, "boolean");
    const keys = new Set();
    for (const f of m.fields || []) {
      assert.ok(TYPES.includes(f.type), `${f.key}: type ${f.type}`);
      assert.ok(f.label, `${f.key}: label`);
      assert.ok(f.check === undefined || f.check === "addon", `${f.key}: unknown check`);
      assert.ok(!keys.has(f.key), `duplicate field ${f.key}`);
      keys.add(f.key);
      assert.ok(f.key in m.defaults, `${f.key}: missing default`);
      if (f.type === "int") {
        assert.ok(f.min <= f.max && m.defaults[f.key] >= f.min && m.defaults[f.key] <= f.max, `${f.key}: default outside range`);
      }
      if (f.type === "choice") {
        assert.ok(f.options.some(o => o[0] === m.defaults[f.key]), `${f.key}: default not among options`);
      }
      if (f.showIf) {
        for (const [k, v] of Object.entries(f.showIf)) {
          const dep = m.fields.find(x => x.key === k);
          assert.ok(dep?.type === "choice" && dep.options.some(o => o[0] === v), `${f.key}: showIf ${k}=${v} is not a choice option`);
        }
      }
    }
    for (const a of m.actions || []) {
      assert.ok(a.name && a.label, "an action needs name and label");
      assert.match(read(`modules/${id}/parent.js`), new RegExp(`async ${a.name}\\(`), `parent.js has no action ${a.name}()`);
    }
    for (const k of Object.keys(m.defaults)) {
      assert.ok(k === "enabled" || keys.has(k), `default ${k} has no field`);
    }
  });

  test(`module ${id}: its code parses and registers itself`, () => {
    const m = json(`modules/${id}/module.json`);
    assert.ok(m.parent !== false || (m.backgroundScripts || []).length, "a module needs a parent.js or a background script");
    if (m.parent !== false) {
      const code = read(`modules/${id}/parent.js`);
      new vm.Script(code, { filename: `${id}/parent.js` });
      assert.match(code, new RegExp(`ManosModules\\.${id}\\s*=`));
      assert.match(code, /async start\(\{ context, opts \}\)/);
    }
    for (const script of m.backgroundScripts || []) {
      assert.ok(fs.existsSync(path.join(SRC, script)), `missing ${script}`);
      new vm.Script(read(script), { filename: script });
    }
    if ((m.backgroundScripts || []).length) {
      const bg = read(`modules/${id}/background.js`);
      assert.match(bg, new RegExp(`ManosBackground\\.${id}\\s*=`));
      assert.match(bg, /return \{ start, stop \}/);
    }
    if (m.panel) {
      assert.ok(fs.existsSync(path.join(SRC, m.panel)), `missing panel ${m.panel}`);
    }
  });
}

test("manifest: permissions cover what the background page uses", () => {
  const m = json("manifest.json");
  const bg = read("background.js");
  for (const [api, perm] of [["browser.notifications", "notifications"], ["browser.management", "management"], ["browser.storage", "storage"]]) {
    if (bg.includes(api) || read("options/options.js").includes(api)) {
      assert.ok(m.permissions.includes(perm), `${api} needs the ${perm} permission`);
    }
  }
});

test("manifest.json contains everything the modules declare (run build.py after editing a module.json)", () => {
  const m = json("manifest.json");
  const scripts = m.background.scripts;
  assert.equal(scripts.at(-1), "background.js", "background.js must be last");
  assert.ok(scripts.indexOf("core/registry.js") > scripts.indexOf("core/settings.js"));
  let min = 0;
  for (const id of dirs) {
    const meta = json(`modules/${id}/module.json`);
    const frag = meta.manifest || {};
    for (const p of frag.permissions || []) assert.ok(m.permissions.includes(p), `${id}: permission ${p}`);
    for (const c of Object.keys(frag.commands || {})) assert.ok(m.commands[c], `${id}: command ${c}`);
    for (const a of Object.keys(frag.experiment_apis || {})) assert.deepEqual(m.experiment_apis[a], frag.experiment_apis[a], `${id}: experiment ${a}`);
    for (const k of ["message_display_action", "compose_action"]) if (frag[k]) assert.deepEqual(m[k], frag[k]);
    let last = -1;
    for (const s of meta.backgroundScripts || []) {
      const at = scripts.indexOf(s);
      assert.ok(at > last, `${id}: ${s} missing or out of order in background.scripts`);
      assert.ok(at < scripts.length - 1);
      last = at;
    }
    min = Math.max(min, meta.minVersion || 0);
  }
  assert.ok(parseInt(m.browser_specific_settings.gecko.strict_min_version) >= min);
});

test("manifest: every referenced file exists", () => {
  const m = json("manifest.json");
  assert.match(m.version, /^\d+\.\d+\.\d+$/);
  const files = [...m.background.scripts, m.options_ui.page, m.icons["48"], m.browser_action.default_icon];
  if (m.message_display_action) files.push(m.message_display_action.default_icon, m.message_display_action.default_popup);
  for (const api of Object.values(m.experiment_apis)) {
    files.push(api.schema, api.parent.script);
  }
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(SRC, f)), `missing ${f}`);
  }
  assert.ok(m.background.scripts.indexOf("core/settings.js") < m.background.scripts.indexOf("background.js"));
  for (const api of Object.values(m.experiment_apis)) {
    JSON.parse(read(api.schema));
    new vm.Script(read(api.parent.script));
  }
  for (const f of ["background.js", "core/settings.js", "core/registry.js", "options/options.js"]) {
    new vm.Script(read(f), { filename: f });
  }
});
