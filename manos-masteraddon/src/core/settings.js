/* Manos settings store.
 * Shared by the background page and the options page (and unit-tested under Node).
 *
 * Stored shape (browser.storage.local["manos.settings"]):
 *   { schemaVersion: 1, general: { settingsPage: true, settingsLight: true }, modules: { <id>: { enabled, ...fields } } }
 *
 * Upgrade-proofing:
 *  - Values are always resolved against the module.json files: a field missing from storage gets its
 *    default, a value of the wrong type or outside its range falls back to the default, keys that no
 *    module declares any more are dropped on the next save. A new version can add or remove fields
 *    without a migration.
 *  - A real format change bumps SCHEMA_VERSION and adds a step in migrate().
 */
"use strict";

(function (root) {
  const KEY = "manos.settings";
  const SCHEMA_VERSION = 1;

  function coerce(field, value, fallback) {
    switch (field.type) {
      case "bool":
        return typeof value === "boolean" ? value : fallback;
      case "int": {
        const n = Math.round(Number(value));
        if (value === "" || value === null || !Number.isFinite(n)) {
          return fallback;
        }
        return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, n));
      }
      case "text":
        if (typeof value !== "string") {
          return fallback;
        }
        return field.maxlength ? value.slice(0, field.maxlength) : value;
      case "choice":
        return (field.options || []).some(o => o[0] === value) ? value : fallback;
      default:
        return fallback;
    }
  }

  /** Values of one module: stored overrides on top of module.json defaults, type-checked. */
  function moduleValues(meta, stored) {
    const defaults = meta.defaults || {};
    const out = {
      enabled: typeof stored?.enabled === "boolean" ? stored.enabled : defaults.enabled !== false,
    };
    for (const field of meta.fields || []) {
      out[field.key] = coerce(field, stored?.[field.key], defaults[field.key]);
    }
    return out;
  }

  /** Bring whatever is in storage to the current schema. Add `if (version < N)` steps here. */
  function migrate(stored) {
    const s = stored && typeof stored === "object" ? stored : {};
    // version < 1: nothing was ever written, nothing to convert.
    return {
      schemaVersion: SCHEMA_VERSION,
      general: s.general && typeof s.general === "object" ? s.general : {},
      modules: s.modules && typeof s.modules === "object" ? s.modules : {},
    };
  }

  /** Complete, validated settings for every known module. */
  function resolve(stored, metas) {
    const m = migrate(stored);
    const modules = {};
    for (const meta of metas) {
      modules[meta.id] = moduleValues(meta, m.modules[meta.id]);
    }
    const flag = (key, fallback) => (typeof m.general[key] === "boolean" ? m.general[key] : fallback);
    return {
      schemaVersion: SCHEMA_VERSION,
      general: { settingsPage: flag("settingsPage", true), settingsLight: flag("settingsLight", true) },
      modules,
    };
  }

  /** modules/index.json + every module.json, in tab order. Works in any extension page. */
  async function loadMetas() {
    const get = async path => (await fetch(browser.runtime.getURL(path))).json();
    const ids = await get("modules/index.json");
    return Promise.all(ids.map(id => get(`modules/${id}/module.json`)));
  }

  async function load(metas) {
    const res = await browser.storage.local.get(KEY);
    return resolve(res[KEY], metas);
  }

  async function save(settings) {
    await browser.storage.local.set({ [KEY]: settings });
  }

  const api = { KEY, SCHEMA_VERSION, coerce, moduleValues, migrate, resolve, loadMetas, load, save };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    (root.Manos = root.Manos || {}).Settings = api;
  }
})(typeof self !== "undefined" ? self : globalThis);
