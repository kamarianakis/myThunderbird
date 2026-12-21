/* Manos options page: one tab per module, generated from modules/<id>/module.json.
 * Adding a module needs no change here. Field types: bool, int, text, choice (see core/settings.js).
 * Settings are written to storage.local; the background page notices and restarts just that module.
 */
"use strict";

const S = Manos.Settings;
const $ = id => document.getElementById(id);

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) {
      continue;
    }
    if (k === "class") {
      e.className = v;
    } else if (k.startsWith("on")) {
      e.addEventListener(k.slice(2), v);
    } else if (k === "text") {
      e.textContent = v;
    } else {
      e.setAttribute(k, v === true ? "" : v);
    }
  }
  e.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return e;
}

let metas = [];
let settings = null;
let status = { version: "", state: {}, conflicts: [] };
let selected = "general";
let saveTimer = null;
let savedTimer = null;

try {
  selected = localStorage.getItem("manos.tab") || "general";
} catch (e) {
  // storage can be unavailable; the default tab is fine
}

function flashSaved() {
  const s = $("saved");
  if (!s) {
    return;
  }
  s.classList.add("show");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => s.classList.remove("show"), 1400);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await S.save(settings);
    flashSaved();
    setTimeout(refreshStatus, 700); // the background page restarts the module; show the result
  }, 250);
}

async function refreshStatus() {
  try {
    status = await browser.runtime.sendMessage({ type: "manos:status" });
  } catch (e) {
    // background not ready yet
  }
  renderTabs();
  if (selected === "general") {
    renderPanel();
  } else {
    updateStatusChip();
  }
}

function stateLabel(id) {
  const st = status.state?.[id];
  if (!st) {
    return ["unknown", ""];
  }
  if (st.startsWith("error")) {
    return [st, "error"];
  }
  return [st, st === "running" ? "running" : ""];
}

function updateStatusChip() {
  const chip = $("modstatus");
  if (!chip) {
    return;
  }
  const [text, cls] = stateLabel(selected);
  chip.textContent = text;
  chip.className = "status " + cls;
}

function renderTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren();
  const add = (id, label, dot) => {
    tabs.append(
      h(
        "button",
        {
          role: "tab",
          "aria-selected": String(id === selected),
          onclick: () => select(id),
        },
        label,
        dot ? h("span", { class: "dot " + dot, title: dot }) : null
      )
    );
  };
  add("general", "General");
  for (const meta of metas) {
    const st = status.state?.[meta.id] || "";
    add(meta.id, meta.title, st.startsWith("error") ? "err" : settings.modules[meta.id].enabled ? "on" : "");
  }
}

function select(id) {
  selected = id;
  try {
    localStorage.setItem("manos.tab", id);
  } catch (e) {
    // ignore
  }
  renderTabs();
  renderPanel();
}

function row(label, help, ...controls) {
  return h("div", { class: "row" }, h("div", {}, h("div", { class: "label", text: label }), help ? h("div", { class: "help", text: help }) : null), h("div", { class: "ctl" }, ...controls));
}

function toggle(checked, onchange, label) {
  const input = h("input", { type: "checkbox", role: "switch", "aria-label": label });
  input.checked = checked;
  input.addEventListener("change", () => onchange(input.checked));
  return h("label", { class: "switch" }, input, h("span"));
}

function fieldControl(meta, field, values) {
  const set = value => {
    const v = S.coerce(field, value, meta.defaults[field.key]);
    values[field.key] = v;
    scheduleSave();
    if (field.type === "choice") {
      renderPanel(); // fields can depend on a choice (showIf)
    }
    return v;
  };
  switch (field.type) {
    case "bool":
      return toggle(values[field.key], v => set(v), field.label);
    case "int": {
      const input = h("input", { type: "number", min: field.min, max: field.max, "aria-label": field.label });
      input.value = values[field.key];
      input.addEventListener("change", () => {
        input.value = set(input.value);
      });
      return input;
    }
    case "choice": {
      const select = h("select", { "aria-label": field.label }, ...field.options.map(([value, text]) => h("option", { value, text })));
      select.value = values[field.key];
      select.addEventListener("change", () => set(select.value));
      return select;
    }
    default: {
      const input = h("input", { type: "text", maxlength: field.maxlength, "aria-label": field.label });
      input.value = values[field.key];
      if (field.check === "addon") {
        // Show whether an add-on with this ID is installed (and enabled).
        const note = h("span", { class: "check" });
        input.style.width = "26ch";
        const check = async () => {
          const id = input.value.trim();
          try {
            const a = await browser.management.get(id);
            note.textContent = a.enabled ? "installed, active" : "installed";
            note.className = "check ok";
          } catch (e) {
            note.textContent = id ? "not installed" : "";
            note.className = "check bad";
          }
        };
        input.addEventListener("input", () => {
          set(input.value);
          check();
        });
        check();
        return h("span", { class: "ctl" }, input, note);
      }
      input.addEventListener("input", () => set(input.value));
      return input;
    }
  }
}

function renderModule(meta) {
  const values = settings.modules[meta.id];
  const [text, cls] = stateLabel(meta.id);
  const card = h("div", { class: "card" });
  card.append(
    row("Enabled", null, h("span", { id: "modstatus", class: "status " + cls, text }), toggle(values.enabled, v => {
      values.enabled = v;
      scheduleSave();
      renderTabs();
    }, "Enabled"))
  );
  for (const field of meta.fields || []) {
    if (field.showIf && Object.entries(field.showIf).some(([k, v]) => values[k] !== v)) {
      continue;
    }
    card.append(row(field.label, field.help, fieldControl(meta, field, values)));
  }
  const reset = h("button", {
    class: "btn",
    onclick: () => {
      settings.modules[meta.id] = S.moduleValues(meta, {});
      scheduleSave();
      renderPanel();
    },
  }, "Reset to defaults");
  const actions = (meta.actions || []).map(a => {
    const result = h("div", { class: "hint" });
    const button = h("button", {
      class: "btn",
      onclick: async () => {
        button.disabled = true;
        result.textContent = "Working…";
        const r = await browser.runtime.sendMessage({ type: "manos:action", module: meta.id, name: a.name });
        result.textContent = r?.ok ? "Done: " + (Array.isArray(r.result) ? r.result.join(", ") : "ok") : "Failed: " + (r?.error || "no answer");
        button.disabled = false;
        setTimeout(renderPanel, 1200); // re-run the installed / not installed checks
      },
    }, a.label);
    return h("div", { class: "card" }, row(a.label, a.help, button), h("div", { style: "padding: 0 0 10px" }, result));
  });
  $("panel").replaceChildren(
    h("h2", { text: meta.title }),
    h("p", { class: "desc", text: meta.description }),
    card,
    ...actions,
    h("div", { class: "btns" }, reset, h("span", { id: "saved", class: "saved", text: "Saved" })),
    meta.panel ? h("iframe", { class: "panel", src: browser.runtime.getURL(meta.panel), title: meta.title }) : null
  );
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderGeneral() {
  const panel = $("panel");
  const nodes = [h("h2", { text: "Manos" }), h("p", { class: "desc", text: `Version ${status.version || "?"}. Small personal Thunderbird tweaks, each one a module you can switch off. Pick a tab for its settings.` })];
  if (status.conflicts?.length) {
    nodes.push(h("div", { class: "notice" }, h("b", { text: "Old add-on still enabled: " }), status.conflicts.map(c => c.name).join(", "), ". Its features now live in Manos, so they run twice. Disable it under Add-ons and Themes."));
  }
  const table = h("table");
  for (const meta of metas) {
    const [text, cls] = stateLabel(meta.id);
    table.append(h("tr", {}, h("td", { text: meta.title }), h("td", { class: "small", text: meta.description }), h("td", {}, h("span", { class: "status " + cls, text }))));
  }
  nodes.push(h("div", { class: "card" }, table));

  const general = settings.general;
  nodes.push(
    h("div", { class: "card" },
      row("Keep Settings stock", "Settings, Account Settings and the Add-ons Manager (and this page) stay light and use the system font and size, whatever the theme and your font preferences are. Off: they follow the theme.", toggle(general.settingsLight, v => {
        general.settingsLight = v;
        scheduleSave();
      }, "Settings always light")),
      row("Show Manos in Settings", "Adds this page to Settings (and to NovaBird's navigation). This page also stays available under Add-ons and Themes.", toggle(general.settingsPage, v => {
        general.settingsPage = v;
        scheduleSave();
      }, "Show Manos in Settings")))
  );

  const file = h("input", { type: "file", accept: "application/json", hidden: true });
  file.addEventListener("change", async () => {
    try {
      const parsed = JSON.parse(await file.files[0].text());
      settings = S.resolve(parsed, metas);
      await S.save(settings);
      renderTabs();
      renderPanel();
    } catch (e) {
      alert("Could not import: " + e.message);
    }
  });
  nodes.push(h("div", { class: "btns" },
    h("button", { class: "btn", onclick: () => download("manos-settings.json", JSON.stringify(settings, null, 2)) }, "Export settings"),
    h("button", { class: "btn", onclick: () => file.click() }, "Import settings…"),
    h("button", { class: "btn", onclick: async () => {
      if (confirm("Reset every Manos setting to its default?")) {
        settings = S.resolve({}, metas);
        await S.save(settings);
        renderTabs();
        renderPanel();
      }
    } }, "Reset all"),
    file,
    h("span", { id: "saved", class: "saved", text: "Saved" })));
  nodes.push(h("p", { class: "hint", text: "Changes apply at once; no restart is needed." }));
  panel.replaceChildren(...nodes);
}

function renderPanel() {
  if (selected === "general") {
    renderGeneral();
    return;
  }
  const meta = metas.find(m => m.id === selected);
  if (meta) {
    renderModule(meta);
  } else {
    select("general");
  }
}

(async () => {
  metas = await S.loadMetas();
  settings = await S.load(metas);
  if (selected !== "general" && !metas.some(m => m.id === selected)) {
    selected = "general";
  }
  renderTabs();
  renderPanel();
  await refreshStatus();
})();
