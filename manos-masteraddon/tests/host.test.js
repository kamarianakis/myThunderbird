"use strict";
/* Runs the real module host (experiment/manos/implementation.js) and the real lightDark and sidebarWidth
 * modules against stand-ins for Thunderbird's globals: start/stop bookkeeping, cleanup order,
 * "never run twice", module actions, bad input. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "src");

function makeHost(overrides = {}) {
  const log = [];
  const prefs = {};
  const timers = [];
  const win = { matchMedia: () => ({ matches: overrides.dark ?? false }) };
  const themes = new Map((overrides.installed ?? []).map(id => [id, overrides.installedVersion ?? "1.0"]));
  let active = overrides.activeTheme ?? null;
  const addon = id => ({ id, version: themes.get(id), get isActive() { return active === id; }, enable: async () => { active = id; log.push(["enable", id]); } });
  const IDS = { "manos-light.xpi": "manos-light@local", "manos-dark.xpi": "manos-dark@local" };
  const AddonManager = {
    getAddonByID: async id => (themes.has(id) ? addon(id) : null),
    getAddonsByTypes: async () => [...themes.keys()].map(addon),
    getInstallForFile: async file => {
      const listeners = [];
      return {
        error: -1,
        version: overrides.bundledVersion ?? "1.0",
        addListener: l => listeners.push(l),
        install() {
          if (overrides.installFails) return listeners.forEach(l => l.onInstallFailed());
          themes.set(IDS[file.leafName], overrides.bundledVersion ?? "1.0");
          log.push(["installed", IDS[file.leafName]]);
          if (overrides.autoEnable) active = IDS[file.leafName]; // Thunderbird switched to the new theme by itself
          listeners.forEach(l => l.onInstallEnded());
        },
      };
    },
  };
  class ExtensionAPI {}
  class ExtensionError extends Error {}
  const stubs = {
    ChromeUtils: {
      importESModule: url => {
        if (url.includes("ExtensionCommon")) return { ExtensionCommon: { ExtensionAPI } };
        if (url.includes("ExtensionUtils")) return { ExtensionUtils: { ExtensionError } };
        if (url.includes("MailServices")) return { MailServices: {} };
        if (url.includes("MailE10SUtils")) return { MailE10SUtils: {} };
        if (url.includes("FileUtils")) return { FileUtils: { getFile: (dir, parts) => ({ createUnique() {}, remove() {}, parent: {}, leafName: parts[0] }) } };
        if (url.includes("AddonManager")) return { AddonManager };
        throw new Error("unexpected import " + url);
      },
    },
    Services: {
      io: { getProtocolHandler: () => ({ QueryInterface: () => ({ setSubstitution: (h, u) => log.push(["subst", h, u]) }) }) },
      scriptloader: {
        loadSubScriptWithOptions: (url, { target }) => {
          const m = /^resource:\/\/[^/]+\/(.+)$/.exec(url);
          assert.ok(m, "resource URL expected: " + url);
          vm.runInContext(fs.readFileSync(path.join(SRC, m[1]), "utf8"), vm.createContext(target), { filename: m[1] });
        },
      },
      wm: { getMostRecentWindow: () => win, getEnumerator: () => [][Symbol.iterator]() },
      prefs: { setIntPref: (k, v) => (prefs[k] = v) },
    },
    Cc: {
      "@mozilla.org/timer;1": {
        createInstance: () => {
          const t = { cancelled: false, initWithCallback(cb, ms) { this.ms = ms; this.cb = cb; }, cancel() { this.cancelled = true; log.push("timer cancelled"); } };
          timers.push(t);
          return t;
        },
      },
    },
    Ci: { nsIResProtocolHandler: {}, nsITimer: { TYPE_REPEATING_SLACK: 1 }, nsIFile: { NORMAL_FILE_TYPE: 0 }, nsIJARURI: {}, nsIFileURL: {} },
    Cu: {},
    console,
  };
  const ctx = vm.createContext({ ...stubs });
  vm.runInContext(fs.readFileSync(path.join(SRC, "experiment/manos/implementation.js"), "utf8"), ctx, { filename: "implementation.js" });
  const api = new ctx.manos();
  const rootURI = { spec: "x", schemeIs: s => s === "file", QueryInterface: () => ({ file: { clone: () => ({ append() {}, copyTo: () => log.push("copied") }) } }) };
  const manos = api.getAPI({ extension: { id: "manos@local", rootURI } }).manos;
  return { manos, api, log, prefs, timers, active: () => active };
}

const opts = o => JSON.stringify(o);

test("start/stop runs the module's cleanup, once", async () => {
  const h = makeHost();
  await h.manos.start("sidebarWidth", opts({ enabled: true, intervalMs: 500 }));
  assert.equal(h.timers.length, 1);
  assert.equal(h.timers[0].ms, 500, "intervalMs setting reaches the module");
  await h.manos.stop("sidebarWidth");
  assert.equal(h.timers[0].cancelled, true);
  await h.manos.stop("sidebarWidth"); // no-op
  assert.equal(h.log.filter(l => l === "timer cancelled").length, 1);
});

test("starting a running module restarts it instead of doubling it", async () => {
  const h = makeHost();
  await h.manos.start("sidebarWidth", opts({ intervalMs: 300 }));
  await h.manos.start("sidebarWidth", opts({ intervalMs: 900 }));
  assert.equal(h.timers.length, 2);
  assert.equal(h.timers[0].cancelled, true, "first instance is cleaned up");
  assert.equal(h.timers[1].cancelled, false);
  assert.equal(h.timers[1].ms, 900);
});

test("default interval applies when the setting is missing", async () => {
  const h = makeHost();
  await h.manos.start("sidebarWidth", opts({}));
  assert.equal(h.timers[0].ms, 300);
});

test("lightDark action: light look enables the dark theme and the other way round", async () => {
  const o = { lightTheme: "manos-light@local", darkTheme: "manos-dark@local" };
  let h = makeHost({ dark: false, installed: ["manos-light@local", "manos-dark@local"] });
  assert.equal(await h.manos.action("lightDark", "toggle", opts(o)), "dark");
  assert.deepEqual(h.log.at(-1), ["enable", "manos-dark@local"]);
  h = makeHost({ dark: true, installed: ["manos-light@local", "manos-dark@local"] });
  assert.equal(await h.manos.action("lightDark", "toggle", opts(o)), "light");
  assert.deepEqual(h.log.at(-1), ["enable", "manos-light@local"]);
});

test("lightDark action: a missing theme gives a clear error and changes nothing", async () => {
  const h = makeHost({ dark: false, installed: [] });
  await assert.rejects(h.manos.action("lightDark", "toggle", opts({ lightTheme: "a@x", darkTheme: "b@x" })), /b@x is not installed/);
  assert.equal(h.log.some(l => l[0] === "enable"), false);
});

test("installThemes installs both themes and leaves the active theme alone", async () => {
  const h = makeHost({ installed: ["spark2-light@local"], activeTheme: "spark2-light@local" });
  assert.deepEqual(Array.from(await h.manos.action("lightDark", "installThemes", opts({}))), ["manos-light@local", "manos-dark@local"]);
  assert.deepEqual(h.log.filter(l => l[0] === "installed"), [["installed", "manos-light@local"], ["installed", "manos-dark@local"]]);
  assert.equal(h.active(), "spark2-light@local");
});

test("installThemes puts the previous theme back if Thunderbird auto-enabled a new one", async () => {
  const h = makeHost({ installed: ["spark2-light@local"], activeTheme: "spark2-light@local", autoEnable: true });
  await h.manos.action("lightDark", "installThemes", opts({}));
  assert.equal(h.active(), "spark2-light@local");
  assert.ok(h.log.some(l => l[0] === "enable" && l[1] === "spark2-light@local"));
});

test("installThemes leaves an up-to-date theme alone", async () => {
  const h = makeHost({ installed: ["manos-light@local"], activeTheme: "manos-light@local" });
  const done = Array.from(await h.manos.action("lightDark", "installThemes", opts({})));
  assert.match(done[0], /manos-light@local \(already up to date\)/);
  assert.equal(done[1], "manos-dark@local");
  assert.equal(h.log.filter(l => l[0] === "installed").length, 1);
});

test("installThemes updates an older installed theme and keeps it active", async () => {
  const h = makeHost({ installed: ["manos-light@local", "manos-dark@local"], installedVersion: "1.0", bundledVersion: "1.1", activeTheme: "manos-light@local" });
  const done = Array.from(await h.manos.action("lightDark", "installThemes", opts({})));
  assert.deepEqual(done, ["manos-light@local (updated to 1.1)", "manos-dark@local (updated to 1.1)"]);
  assert.equal(h.active(), "manos-light@local");
});

test("installThemes never downgrades a newer installed theme", async () => {
  const h = makeHost({ installed: ["manos-light@local"], installedVersion: "1.2", bundledVersion: "1.1", activeTheme: "manos-light@local" });
  const done = Array.from(await h.manos.action("lightDark", "installThemes", opts({})));
  assert.match(done[0], /already up to date/);
});

test("installThemes reports a failed install with a hint", async () => {
  const h = makeHost({ installFails: true });
  await assert.rejects(h.manos.action("lightDark", "installThemes", opts({})), /Installing manos-light@local failed.*signatures/);
});

test("bad module id, unknown module and unknown action are rejected", async () => {
  const h = makeHost();
  await assert.rejects(h.manos.start("../evil", "{}"), /Bad module id/);
  await assert.rejects(h.manos.start("nope", "{}"));
  await assert.rejects(h.manos.action("lightDark", "nope", "{}"), /No action/);
});

test("shutdown stops everything and removes the resource mapping", async () => {
  const h = makeHost();
  await h.manos.start("sidebarWidth", opts({}));
  await h.api._teardown(false);
  assert.equal(h.timers[0].cancelled, true);
  assert.deepEqual(h.log.at(-1).slice(0, 1), ["subst"]);
  assert.equal(h.log.at(-1)[2], null);
});
