/* Options page: builds one control per field of SPARK.fields and saves every change at once
 * (the background page applies it live). */
(async () => {
  const $ = id => document.getElementById(id);
  $("title").textContent = SPARK.title;
  $("description").textContent = SPARK.description;
  document.title = SPARK.title + " - preferences";
  const form = $("form");
  const status = $("status");
  const inputs = {};
  let accounts = [];
  let flash;
  const say = text => {
    status.textContent = text;
    clearTimeout(flash);
    flash = setTimeout(() => (status.textContent = ""), 1800);
  };
  const mk = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };

  if (SPARK.fields.some(f => f.type == "accounts")) {
    try {
      accounts = await browser.accounts.list(false);
    } catch (e) {}
  }

  const themeState = async (field, span) => {
    try {
      const id = inputs[field.key].value.trim();
      const addon = id && (await browser.management.get(id).catch(() => null));
      span.textContent = !id ? "" : addon ? "installed" + (addon.enabled ? " (active)" : "") : "not installed";
      span.className = "state " + (addon ? "ok" : "bad");
    } catch (e) {
      span.textContent = "";
    }
  };

  for (const f of SPARK.fields) {
    const wrap = mk("div", { className: "field" });
    let ctl;
    if (f.type == "checkbox") {
      ctl = mk("input", { type: "checkbox", id: "f_" + f.key });
      wrap.append(mk("label", { className: "row" }, ctl, f.label));
    } else {
      wrap.append(mk("label", { className: "top", htmlFor: "f_" + f.key, textContent: f.label }));
      if (f.type == "number") {
        ctl = mk("input", { type: "number", id: "f_" + f.key, min: f.min, max: f.max, step: 1 });
        wrap.append(ctl);
      } else if (f.type == "accounts") {
        ctl = mk("div", { id: "f_" + f.key });
        for (const a of accounts) {
          const cb = mk("input", { type: "checkbox", value: a.id });
          ctl.append(mk("label", { className: "acct" }, cb, a.name || a.id));
        }
        if (!accounts.length) {
          ctl.append(mk("em", { textContent: "No accounts found." }));
        }
        wrap.append(ctl);
      } else {
        ctl = mk("input", { type: "text", id: "f_" + f.key, maxLength: f.maxLength || 200 });
        if (f.pattern) {
          ctl.pattern = f.pattern;
        }
        wrap.append(ctl);
        if (f.type == "themeId") {
          const span = mk("span", { className: "state" });
          wrap.append(span);
          f._state = span;
        }
      }
    }
    if (f.help) {
      wrap.append(mk("p", { className: "help", textContent: f.help }));
    }
    inputs[f.key] = ctl;
    form.append(wrap);
  }

  const show = async prefs => {
    for (const f of SPARK.fields) {
      const c = inputs[f.key];
      const v = prefs[f.key];
      if (f.type == "checkbox") {
        c.checked = !!v;
      } else if (f.type == "accounts") {
        // "excluded" lists the accounts the feature must skip; the boxes show the ones it applies to.
        for (const cb of c.querySelectorAll("input")) {
          cb.checked = !v.includes(cb.value);
        }
      } else {
        c.value = v;
      }
      if (f._state) {
        themeState(f, f._state);
      }
    }
  };

  const read = () => {
    const p = {};
    for (const f of SPARK.fields) {
      const c = inputs[f.key];
      if (f.type == "checkbox") {
        p[f.key] = c.checked;
      } else if (f.type == "accounts") {
        p[f.key] = [...c.querySelectorAll("input")].filter(cb => !cb.checked).map(cb => cb.value);
      } else {
        p[f.key] = c.value;
      }
    }
    return p;
  };

  const save = async () => {
    // A field that fails its own validation is not saved (the red outline shows which).
    if (!form.checkValidity()) {
      return;
    }
    await SparkPrefs.save(read());
    for (const f of SPARK.fields) {
      if (f._state) {
        themeState(f, f._state);
      }
    }
    say("Saved");
  };

  form.addEventListener("change", save);
  form.addEventListener("submit", e => e.preventDefault());
  $("reset").addEventListener("click", async () => {
    await SparkPrefs.reset();
    await show(SparkPrefs.defaults());
    say("Defaults restored");
  });
  browser.storage.onChanged.addListener((ch, area) => {
    if (area == "local" && ch.prefs && document.activeElement?.closest("form") == null) {
      show(SparkPrefs.clean(ch.prefs.newValue));
    }
  });
  await show(await SparkPrefs.load());
})();
