/* Preferences store shared by the background page and the options page.
 * Each add-on defines SPARK = { title, description, fields: [...] } in config.js (loaded first).
 * Values live in browser.storage.local under the key "prefs". A field is
 *   { key, type: "checkbox"|"number"|"text"|"themeId"|"accounts", label, help, default, ... }
 * number: min, max, step. text: pattern (regex source), maxLength. */
const SparkPrefs = {
  defaults() {
    const d = {};
    for (const f of SPARK.fields) {
      d[f.key] = f.default;
    }
    return d;
  },
  // Make any stored value valid: wrong types and out-of-range numbers fall back to the default/limits.
  clean(raw) {
    const out = this.defaults();
    raw = raw && typeof raw == "object" ? raw : {};
    for (const f of SPARK.fields) {
      const v = raw[f.key];
      if (v === undefined) {
        continue;
      }
      if (f.type == "checkbox") {
        out[f.key] = !!v;
      } else if (f.type == "number") {
        const n = Number(v);
        if (Number.isFinite(n)) {
          out[f.key] = Math.min(f.max ?? n, Math.max(f.min ?? n, Math.round(n)));
        }
      } else if (f.type == "accounts") {
        if (Array.isArray(v)) {
          out[f.key] = v.map(String);
        }
      } else if (typeof v == "string") {
        const s = v.trim().slice(0, f.maxLength || 200);
        if (!f.pattern || new RegExp(f.pattern).test(s)) {
          out[f.key] = s;
        }
      }
    }
    return out;
  },
  async load() {
    const { prefs } = await browser.storage.local.get("prefs");
    return this.clean(prefs);
  },
  async save(p) {
    await browser.storage.local.set({ prefs: this.clean(p) });
  },
  async reset() {
    await browser.storage.local.remove("prefs");
  },
  onChange(callback) {
    browser.storage.onChanged.addListener((changes, area) => {
      if (area == "local" && changes.prefs) {
        callback(this.clean(changes.prefs.newValue));
      }
    });
  },
};
