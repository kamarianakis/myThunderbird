/* Manos - background page.
 * Starts every enabled module, restarts a module when its settings change, answers the options page.
 * The modules themselves live in modules/<id>/ and run in the parent process (experiment/manos).
 */
"use strict";

const { Settings } = Manos;

// Older add-ons whose features now live in Manos. If one is still enabled the same feature runs twice.
const SUPERSEDED = {
  "spark2-extras@local": "Spark 2 Extras",
  "manos-tags@local": "Manos Tags (standalone)",
  "quick-move@postbox-style.local": "Quick Move (standalone)",
};

let metas = [];
let current = null;
const state = {}; // module id -> "running" | "off" | "error: ..."
let queue = Promise.resolve(); // module start/stop is strictly sequential

function enqueue(job) {
  queue = queue.then(job).catch(e => console.error("Manos:", e));
  return queue;
}

async function startModule(meta, values) {
  if (!values.enabled) {
    state[meta.id] = "off";
    return;
  }
  console.info(`Manos: starting module ${meta.id}`);
  try {
    if (meta.parent !== false) {
      // Parent-process part (modules/<id>/parent.js).
      await browser.manos.start(meta.id, JSON.stringify(values));
    }
    if (meta.backgroundScripts?.length) {
      // WebExtension part (modules/<id>/background.js, see core/registry.js).
      const part = ManosBackground[meta.id];
      if (!part) {
        throw new Error(`modules/${meta.id}: no ManosBackground.${meta.id} was registered`);
      }
      await part.start(values);
    }
    state[meta.id] = "running";
    console.info(`Manos: module ${meta.id} is running`);
  } catch (e) {
    state[meta.id] = "error: " + (e?.message || e);
    console.error(`Manos: module ${meta.id} failed to start`, e);
    // Say so on screen: a module that is silently off looks like a Thunderbird bug (a bare M then toggles read/unread).
    browser.notifications
      .create(`manos-start-${meta.id}`, {
        type: "basic",
        title: "Manos: module failed to start",
        message: `${meta.title}: ${e?.message || e}`,
        iconUrl: browser.runtime.getURL("icons/icon.svg"),
      })
      .catch(() => {});
  }
}

async function stopModule(meta) {
  try {
    if (meta.backgroundScripts?.length) {
      await ManosBackground[meta.id]?.stop();
    }
  } catch (e) {
    console.error(`Manos: module ${meta.id} (background part) failed to stop`, e);
  }
  try {
    if (meta.parent !== false) {
      await browser.manos.stop(meta.id);
    }
  } catch (e) {
    console.error(`Manos: module ${meta.id} failed to stop`, e);
  }
  state[meta.id] = "off";
}

async function applySettingsPage(general) {
  try {
    if (general.settingsPage) {
      await browser.manosSettings.install(browser.runtime.getURL("options/options.html"), general.settingsLight);
    } else {
      await browser.manosSettings.uninstall();
    }
  } catch (e) {
    // The Settings entry is optional; the options page in the Add-ons Manager always works.
    console.error("Manos: Settings entry not available", e);
  }
}

async function supersededEnabled() {
  const out = [];
  for (const [id, name] of Object.entries(SUPERSEDED)) {
    try {
      const addon = await browser.management.get(id);
      if (addon.enabled) {
        out.push({ id, name });
      }
    } catch (e) {
      // not installed
    }
  }
  return out;
}

async function init() {
  metas = await Settings.loadMetas();
  current = await Settings.load(metas);
  for (const meta of metas) {
    await startModule(meta, current.modules[meta.id]);
  }
  await applySettingsPage(current.general);
}

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[Settings.KEY] || !metas.length) {
    return;
  }
  enqueue(async () => {
    const next = await Settings.load(metas);
    for (const meta of metas) {
      if (JSON.stringify(next.modules[meta.id]) !== JSON.stringify(current.modules[meta.id])) {
        await stopModule(meta);
        await startModule(meta, next.modules[meta.id]);
      }
    }
    if (
      next.general.settingsPage !== current.general.settingsPage ||
      next.general.settingsLight !== current.general.settingsLight
    ) {
      await applySettingsPage(next.general);
    }
    current = next;
  });
});

browser.runtime.onMessage.addListener(msg => {
  if (msg?.type === "manos:action") {
    // An action a module lists in its module.json, started from the options page.
    const meta = metas.find(m => m.id === msg.module);
    const action = meta?.actions?.find(a => a.name === msg.name);
    if (!action) {
      return Promise.resolve({ ok: false, error: "Unknown action" });
    }
    return browser.manos.action(meta.id, action.name, JSON.stringify(current.modules[meta.id])).then(
      result => ({ ok: true, result }),
      e => ({ ok: false, error: e?.message || String(e) })
    );
  }
  if (msg?.type === "manos:status") {
    return supersededEnabled().then(conflicts => ({
      version: browser.runtime.getManifest().version,
      state: { ...state },
      conflicts,
    }));
  }
  return undefined;
});

// Toolbar button and the command (Alt+L by default) both arrive here.
browser.browserAction.onClicked.addListener(() => {
  const values = current?.modules?.lightDark;
  if (!values?.enabled) {
    return;
  }
  browser.manos.action("lightDark", "toggle", JSON.stringify(values)).catch(e => {
    console.error("Manos: toggle failed", e);
    browser.notifications
      .create("manos-toggle", {
        type: "basic",
        title: "Manos: Light / Dark",
        message: `${e?.message || e}. Install the themes under Settings > Manos > Light / Dark.`,
        iconUrl: browser.runtime.getURL("icons/icon.svg"),
      })
      .catch(() => {});
  });
});

enqueue(init);
