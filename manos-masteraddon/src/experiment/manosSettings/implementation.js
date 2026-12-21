/* Manos - Settings entry (experiment API, parent process). OPTIONAL part of the add-on.
 *
 * Adds a "Manos" category to Thunderbird's Settings (about:preferences) that shows the add-on's options
 * page, and, when NovaBird's replacement navigation (#tbsr-nav) is present, a matching link in it.
 * If anything in here breaks after a Thunderbird or NovaBird update, the options page still works under
 * Add-ons Manager > Manos > Preferences; nothing else depends on this file.
 *
 * The way of hosting an add-on page inside about:preferences (a <browser> element in the extension
 * process) follows NovaBird-Extension's settingsRedesign experiment (MIT licence,
 * https://github.com/Novabird-Addons/NovaBird), rewritten for a single page.
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");

const LISTENER_ID = "manos-settings";
const MAIN = "chrome://messenger/content/messenger.xhtml";
const XHTML = "http://www.w3.org/1999/xhtml";
const PANE = "paneManos";
const ICON = "chrome://messenger/skin/icons/new/compact/settings.svg";

let cfg = null; // { addonId, pageUrl, forceLight }
let registered = false;
const perWindow = new Map(); // main window -> [undo functions]
const refreshers = new Set(); // functions that re-read colours; run when the theme changes
const reloading = new WeakSet(); // Settings documents already being reloaded after a theme change
const themeObserver = {
  observe() {
    for (const fn of [...refreshers]) {
      try {
        fn();
      } catch (e) {
        console.error("Manos settings: refresh", e);
      }
    }
  },
};

function el(doc, name, props = {}, ...kids) {
  const e = doc.createElementNS(XHTML, name);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}

function parseRgb(color) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(color || "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function isTransparent(color) {
  return !color || color === "transparent" || /rgba\([^)]*,\s*0\)$/.test(color);
}

function isDark(color) {
  const rgb = parseRgb(color);
  return rgb ? (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 < 0.5 : null;
}

function relLuminance([r, g, b]) {
  const f = v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio of two [r, g, b] colours. */
function contrast(a, b) {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Resolve any CSS colour (hex, named, color-mix ...) to [r, g, b] through a throw-away element. */
function toRgb(doc, value) {
  if (!value) {
    return null;
  }
  const probe = el(doc, "span", { style: `color: ${value}; position: absolute; visibility: hidden` });
  (doc.body || doc.documentElement).append(probe);
  const rgb = parseRgb(doc.defaultView.getComputedStyle(probe).color);
  probe.remove();
  return rgb;
}

// Pinned look for Settings-like pages: light, system font and size, NovaBird's colours (--tbsr-*) from the Manos Light palette.
// So neither the theme nor font preferences (mail.uifontsize, font.*) change how they look. `font: message-box` is the
// operating system's UI font at its own size; !important beats the inline font-size Thunderbird sets from mail.uifontsize.
// :root x4 beats NovaBird's own :root x3 whatever the order of the style elements. --tbsr-side is NovaBird's own formula
// for custom colours (text 5% over background), so the navigation is light too and the theme's sidebar colour never shows.
const PINNED_PAGES = ["about:preferences", "about:accountsettings", "about:addons"];
const LIGHT_CSS = `
:root:root:root:root {
  color-scheme: light;
  font: message-box !important;
  --tbsr-bg: #f6f7f9;
  --tbsr-side: color-mix(in srgb, #17181c 5%, #f6f7f9);
  --tbsr-panel: color-mix(in srgb, #f6f7f9 35%, white);
  --tbsr-text: #17181c;
  --tbsr-muted: color-mix(in srgb, #17181c 62%, #f6f7f9);
  --tbsr-line: #e1e4ea;
  --tbsr-accent: #1f7aff;
  --tbsr-accent-bg: color-mix(in srgb, #1f7aff 15%, color-mix(in srgb, #f6f7f9 35%, white));
  --tbsr-accent-text: color-mix(in srgb, #1f7aff 78%, black);
  --tbsr-hover: color-mix(in srgb, #17181c 8%, transparent);
  --tbsr-switch-off: color-mix(in srgb, #17181c 30%, #f6f7f9);
}
`;

const CSS = `
#manosPane { padding-block-end: 24px; }
#manosPane .manos-host browser { display: block; width: 100%; min-height: 560px; border: 0; background: transparent; }
`;

/** Show an add-on page in its own <browser> (add-on pages run in the extension process; an iframe cannot load them). */
async function loadOptionsBrowser(doc, host, addonId, url) {
  const win = doc.defaultView;
  const { E10SUtils } = ChromeUtils.importESModule("resource://gre/modules/E10SUtils.sys.mjs");
  const { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
  const policy = WebExtensionPolicy.getByID(addonId);
  const browser = doc.createXULElement("browser");
  for (const [k, v] of Object.entries({
    type: "content",
    disableglobalhistory: "true",
    messagemanagergroup: "webext-browsers",
    transparent: "true",
    forcemessagemanager: "true",
    initialBrowsingContextGroupId: String(policy.browsingContextGroupId),
  })) {
    browser.setAttribute(k, v);
  }
  Object.defineProperty(browser, "autoCompletePopup", {
    enumerable: true,
    configurable: true,
    get() {
      return this.browsingContext.topChromeWindow.document.getElementById("PopupAutoComplete");
    },
  });
  const once = (target, type, capture) => new Promise(resolve => target.addEventListener(type, resolve, { once: true, capture }));
  const remoteType = ChromeUtils.predictRemoteTypeForURI(url, {
    window: win,
    preferredRemoteType: E10SUtils.EXTENSION_REMOTE_TYPE,
  });
  let ready;
  if (remoteType !== E10SUtils.NOT_REMOTE) {
    browser.setAttribute("remote", "true");
    browser.setAttribute("remoteType", remoteType);
    ready = once(browser, "XULFrameLoaderCreated");
  } else {
    ready = once(browser, "load", true);
  }
  host.append(browser);
  browser.clientTop; // apply bindings now
  await ready;
  if (!browser.messageManager) {
    return browser;
  }
  ExtensionParent.apiManager.emit("extension-browser-inserted", browser);
  const mm = browser.messageManager;
  mm.addMessageListener("Extension:BrowserResized", {
    receiveMessage({ data }) {
      browser.style.height = `${Math.max(data.height, 560)}px`;
    },
  });
  mm.loadFrameScript("chrome://extensions/content/ext-browser-content.js", false, true);
  mm.sendAsyncMessage("Extension:InitBrowser", { fixedWidth: true, isInline: true });
  const load = () =>
    browser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
  if (browser.isConnectedAndReady) {
    load();
  } else {
    await once(doc, "DOMContentLoaded");
    load();
  }
  return browser;
}

/** Standard Thunderbird sidebar: a "Manos" category and its pane. */
function setupCategory(doc, undo) {
  const cats = doc.getElementById("categories");
  const deck = doc.getElementById("paneDeck");
  if (!cats || !deck || doc.getElementById("manosPane")) {
    return;
  }
  const win = doc.defaultView;
  if (typeof win.register_module == "function") {
    // The page only knows registered categories; with no template element (id = category name) init() stays empty.
    win.register_module(PANE, { init() {} });
  }
  const item = doc.createXULElement("richlistitem");
  item.id = "category-manos";
  item.className = "category";
  item.setAttribute("value", PANE);
  item.setAttribute("align", "center");
  const name = doc.createXULElement("label");
  name.className = "category-name";
  name.setAttribute("flex", "1");
  name.textContent = "Manos";
  item.append(name);
  cats.append(item);

  const host = el(doc, "div", { className: "manos-host" });
  const pane = el(doc, "div", { id: "manosPane" }, el(doc, "h1", { textContent: "Manos" }), host);
  pane.setAttribute("data-category", PANE);
  pane.hidden = true;
  deck.append(pane);

  const style = el(doc, "style", { textContent: CSS });
  (doc.head || doc.documentElement).append(style);

  let page = null;
  // The colour the page will sit on: NovaBird's panel colour if it defines one, otherwise the first solid
  // background above the pane.
  const surround = () => {
    const probe = el(doc, "span", { style: "background: var(--tbsr-panel, transparent); position: absolute; visibility: hidden" });
    pane.append(probe);
    let c = win.getComputedStyle(probe).backgroundColor;
    probe.remove();
    if (!isTransparent(c)) {
      return c;
    }
    for (let n = pane; n; n = n.parentElement) {
      c = win.getComputedStyle(n).backgroundColor;
      if (!isTransparent(c)) {
        return c;
      }
    }
    return null;
  };
  const applyScheme = () => {
    try {
      if (!page?.browsingContext) {
        return;
      }
      const dark = cfg.forceLight ? false : isDark(surround()) ?? win.matchMedia("(prefers-color-scheme: dark)").matches;
      page.browsingContext.prefersColorSchemeOverride = dark ? "dark" : "light";
    } catch (e) {
      console.error("Manos settings: colour scheme", e);
    }
  };
  const refresh = () => {
    applyScheme();
    win.setTimeout(applyScheme, 400); // the theme's colours settle a moment after the notification
  };
  refreshers.add(refresh);
  loadOptionsBrowser(doc, host, cfg.addonId, cfg.pageUrl).then(
    b => {
      page = b;
      applyScheme();
    },
    e => {
      host.append(el(doc, "p", { textContent: "Could not load the Manos settings: " + e }));
      console.error("Manos settings:", e);
    }
  );
  doc.addEventListener("paneSelected", applyScheme);
  undo.push(() => {
    refreshers.delete(refresh);
    doc.removeEventListener("paneSelected", applyScheme);
    item.remove();
    pane.remove();
    style.remove();
  });
}

function sameRgb(a, b) {
  return !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/**
 * NovaBird computes its Settings colours (--tbsr-*) once, when the page loads, and does not refresh them
 * when the theme changes. Open Settings while flipping light/dark and the page keeps the old theme's
 * colours (light panel, faint icons, dark labels on dark cards). When they no longer match the theme,
 * reload the tab (NovaBird then reads the new colours) and go back to the section that was open.
 */
function reloadIfStale(doc) {
  const win = doc.defaultView;
  const main = Services.wm.getMostRecentWindow("mail:3pane");
  if (!main || !doc.documentElement || reloading.has(doc)) {
    return;
  }
  const have = toRgb(doc, win.getComputedStyle(doc.documentElement).getPropertyValue("--tbsr-bg").trim());
  const want = toRgb(doc, main.getComputedStyle(main.document.documentElement).getPropertyValue("--toolbar-bgcolor").trim());
  if (!have || !want || sameRgb(have, want)) {
    return;
  }
  const pane = doc.getElementById("categories")?.value || doc.getElementById("categories")?.selectedItem?.value;
  reloading.add(doc);
  win.addEventListener(
    "load",
    () => {
      if (pane && pane !== "paneGeneral") {
        win.setTimeout(() => win.gotoPref?.(pane), 300);
      }
    },
    { once: true }
  );
  doc.location.reload();
}

/**
 * NovaBird's navigation takes its background from the theme's sidebar colour and its text from the toolbar
 * text colour. A theme with a dark sidebar and a light toolbar (Manos / Spark 2) ends up with dark text on
 * dark blue. When the contrast is poor, use the theme's sidebar text colour for the navigation instead.
 */
function fixNavContrast(doc, nav) {
  const win = doc.defaultView;
  const main = Services.wm.getMostRecentWindow("mail:3pane");
  if (!main) {
    return;
  }
  for (const v of ["--tbsr-text", "--tbsr-muted", "--tbsr-hover"]) {
    nav.style.removeProperty(v); // measure NovaBird's own result
  }
  const root = main.getComputedStyle(main.document.documentElement);
  const navStyle = win.getComputedStyle(nav);
  const bg = isTransparent(navStyle.backgroundColor)
    ? toRgb(doc, root.getPropertyValue("--sidebar-background-color").trim())
    : parseRgb(navStyle.backgroundColor);
  const label = nav.querySelector("a span:last-child") || nav;
  const text = parseRgb(win.getComputedStyle(label).color);
  if (!bg || !text || contrast(text, bg) >= 3) {
    return;
  }
  const side = toRgb(doc, root.getPropertyValue("--sidebar-text-color").trim());
  const fix = side && contrast(side, bg) >= 4.5 ? side : relLuminance(bg) < 0.4 ? [232, 234, 240] : [23, 24, 28];
  const css = `rgb(${fix.join(",")})`;
  nav.style.setProperty("--tbsr-text", css);
  nav.style.setProperty("--tbsr-muted", `color-mix(in srgb, ${css} 62%, rgb(${bg.join(",")}))`);
  nav.style.setProperty("--tbsr-hover", `color-mix(in srgb, ${css} 10%, transparent)`);
}

/** NovaBird replaces the sidebar with its own navigation (#tbsr-nav): add a Manos link there too. */
function setupNovaBirdLink(doc, undo) {
  const win = doc.defaultView;
  const add = () => {
    const nav = doc.getElementById("tbsr-nav");
    if (!nav || nav.querySelector("a[data-manos]")) {
      return;
    }
    const a = el(
      doc,
      "a",
      { href: "#", role: "link" },
      el(doc, "span", { className: "ic" }, el(doc, "img", { src: ICON, alt: "" })),
      el(doc, "span", { textContent: "Manos" })
    );
    a.dataset.pane = PANE;
    a.dataset.manos = "1";
    a.addEventListener("click", e => {
      e.preventDefault();
      win.gotoPref(PANE);
    });
    fixNavContrast(doc, nav);
    const after = nav.querySelector('a[data-pane="paneNovaBird"]');
    const sep = nav.querySelector("hr");
    if (after) {
      after.after(a);
    } else if (sep) {
      nav.insertBefore(a, sep);
    } else {
      nav.append(a);
    }
  };
  add();
  const observer = new win.MutationObserver(add);
  observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
  const refreshNav = () => {
    const nav = doc.getElementById("tbsr-nav");
    if (nav) {
      fixNavContrast(doc, nav);
      win.setTimeout(() => {
        fixNavContrast(doc, nav);
        if (!cfg?.forceLight) {
          reloadIfStale(doc);
        }
      }, 400);
    }
  };
  refreshers.add(refreshNav);
  undo.push(() => {
    refreshers.delete(refreshNav);
    observer.disconnect();
    const nav = doc.getElementById("tbsr-nav");
    for (const v of ["--tbsr-text", "--tbsr-muted", "--tbsr-hover"]) {
      nav?.style.removeProperty(v);
    }
    for (const a of doc.querySelectorAll("a[data-manos]")) {
      a.remove();
    }
  });
}

/** Keep a Settings document in the light look: light scheme, NovaBird colours from the Manos Light palette. */
function setupLight(doc, undo) {
  const win = doc.defaultView;
  const style = el(doc, "style", { id: "manosPinned", textContent: LIGHT_CSS });
  (doc.head || doc.documentElement).append(style);
  const set = () => {
    try {
      win.browsingContext.prefersColorSchemeOverride = "light";
    } catch (e) {
      console.error("Manos settings: light scheme", e);
    }
  };
  set();
  const refresh = () => {
    set();
    win.setTimeout(set, 400); // a theme change can reset it
  };
  refreshers.add(refresh);
  undo.push(() => {
    refreshers.delete(refresh);
    style.remove();
    try {
      win.browsingContext.prefersColorSchemeOverride = "none";
    } catch (e) {
      // window already gone
    }
  });
}

function injectNav(doc, undo) {
  const href = doc?.location?.href || "";
  if (!cfg || !PINNED_PAGES.some(p => href.startsWith(p))) {
    return;
  }
  try {
    if (cfg.forceLight && !doc.getElementById("manosPinned")) {
      setupLight(doc, undo);
    }
    if (!href.startsWith("about:preferences")) {
      return;
    }
    setupCategory(doc, undo);
    setupNovaBirdLink(doc, undo);
  } catch (e) {
    console.error("Manos settings:", e);
  }
}

function setupWindow(win) {
  const undo = [];
  const tm = win.document.getElementById("tabmail");
  if (!tm) {
    return;
  }
  const onLoad = event => injectNav(event.target, undo);
  const monitor = {
    monitorName: LISTENER_ID,
    onTabTitleChanged() {},
    onTabClosing() {},
    onTabPersist() {},
    onTabRestored() {},
    onTabSwitched() {},
    onTabOpened(tab) {
      tab.browser?.addEventListener("DOMContentLoaded", onLoad, true);
    },
  };
  tm.registerTabMonitor(monitor);
  for (const tab of tm.tabInfo) {
    if (tab.browser) {
      tab.browser.addEventListener("DOMContentLoaded", onLoad, true);
      if (tab.browser.contentDocument?.readyState == "complete") {
        injectNav(tab.browser.contentDocument, undo);
      }
    }
  }
  undo.push(() => {
    tm.unregisterTabMonitor(monitor);
    for (const tab of tm.tabInfo) {
      tab.browser?.removeEventListener("DOMContentLoaded", onLoad, true);
    }
  });
  perWindow.set(win, undo);
}

function teardown() {
  try {
    Services.obs.removeObserver(themeObserver, "lightweight-theme-styling-update");
  } catch (e) {
    // not registered
  }
  refreshers.clear();
  if (registered) {
    ExtensionSupport.unregisterWindowListener(LISTENER_ID);
    registered = false;
  }
  for (const undo of perWindow.values()) {
    for (const fn of undo.reverse()) {
      try {
        fn();
      } catch (e) {
        console.error("Manos settings: undo", e);
      }
    }
  }
  perWindow.clear();
}

this.manosSettings = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (!isAppShutdown) {
      teardown();
    }
  }

  getAPI(context) {
    return {
      manosSettings: {
        async install(pageUrl, forceLight) {
          teardown(); // idempotent: rebuild with the current page URL and look
          cfg = { addonId: context.extension.id, pageUrl, forceLight: forceLight !== false };
          Services.obs.addObserver(themeObserver, "lightweight-theme-styling-update");
          ExtensionSupport.registerWindowListener(LISTENER_ID, {
            chromeURLs: [MAIN],
            onLoadWindow(win) {
              setupWindow(win);
            },
          });
          registered = true;
        },
        async uninstall() {
          teardown();
          cfg = null;
        },
      },
    };
  }
};
