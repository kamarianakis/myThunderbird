/* Manos Things - experiment API.
 *
 * WebExtensions cannot bind a bare letter key (the `commands` API demands a modifier) and cannot open a link of
 * another app, so this privileged part listens for the shortcut in the mail windows and tells the background page,
 * hands things: links to macOS (keeping Betterbird in front), and shows short notes in the window. The key hook is Manos Copy Link's, which
 * follows Quick Move's (manos-masteraddon).
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
const { ExtensionError } = ExtensionUtils;

const WINDOW_TYPES = new Set(["mail:3pane", "mail:messageWindow"]);
const TAB_MODES = new Set(["mail3PaneTab", "mailMessageTab"]);
const TEXT_ELEMENTS = new Set(["input", "textarea", "select", "search-textbox"]);
const NS = "http://www.w3.org/1999/xhtml";
const TOAST_ID = "manosThingsToast";
const STYLE_ID = "manosThingsStyle";
const TOAST_CSS = `
#${TOAST_ID}{position:fixed;inset-inline:0;inset-block-end:28px;margin-inline:auto;inline-size:max-content;max-inline-size:80vw;
z-index:2147483001;box-sizing:border-box;padding:8px 14px;border-radius:10px;font:13px/1.35 system-ui,-apple-system,sans-serif;
background:#1d1f27;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.3);opacity:0;transition:opacity .15s;pointer-events:none;
white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#${TOAST_ID}.on{opacity:1}
`;

let shortcut = { key: "t", ctrl: false, alt: false, shift: true, meta: false };

const OPEN = "/usr/bin/open";

/**
 * `open -g <url>`: macOS hands the link to Things without bringing Things to the front. Things then shows Quick
 * Entry as a floating panel that takes the keyboard while Betterbird stays the active app, so after Save or Esc you
 * are back in Betterbird rather than in Things' main window. Resolves when `open` has handed the link over.
 */
function openInBackground(url) {
  return new Promise((resolve, reject) => {
    const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    file.initWithPath(OPEN);
    if (!file.exists()) {
      reject(new Error(`${OPEN} not found`));
      return;
    }
    const proc = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
    proc.init(file);
    // Arguments go straight to the program, not through a shell.
    proc.runAsync(["-g", url], 2, {
      observe(subject, topic) {
        if (topic === "process-finished" && proc.exitValue === 0) {
          resolve();
        } else {
          reject(new Error(`open -g: ${topic}, exit ${proc.exitValue}`));
        }
      },
    });
  });
}

function isEditable(target) {
  try {
    if (!target || target.nodeType !== 1) {
      return false;
    }
    return TEXT_ELEMENTS.has(target.localName) || !!target.isContentEditable;
  } catch (e) {
    return false;
  }
}

function showToast(win, text) {
  const doc = win.document;
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElementNS(NS, "style");
    style.id = STYLE_ID;
    style.textContent = TOAST_CSS;
    doc.documentElement.append(style);
  }
  let box = doc.getElementById(TOAST_ID);
  if (!box) {
    box = doc.createElementNS(NS, "div");
    box.id = TOAST_ID;
    box.setAttribute("role", "status");
    doc.documentElement.append(box);
  }
  box.textContent = text;
  win.clearTimeout(box.manosTimer);
  win.requestAnimationFrame(() => box.classList.add("on"));
  box.manosTimer = win.setTimeout(() => box.classList.remove("on"), 1800);
}

function removeToasts() {
  for (const type of WINDOW_TYPES) {
    for (const win of Services.wm.getEnumerator(type)) {
      try {
        win.document.getElementById(TOAST_ID)?.remove();
        win.document.getElementById(STYLE_ID)?.remove();
      } catch (e) {}
    }
  }
}

var manosThings = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (!isAppShutdown) {
      removeToasts();
    }
  }

  getAPI(context) {
    const extension = context.extension;

    return {
      manosThings: {
        async setShortcut(value) {
          const letter = String(value?.key || "")
            .trim()
            .toLowerCase();
          if (!/^[a-z]$/.test(letter)) {
            throw new ExtensionError(`Not a single letter a to z: "${value?.key}"`);
          }
          shortcut = {
            key: letter,
            ctrl: !!value.ctrl,
            alt: !!value.alt,
            shift: !!value.shift,
            meta: !!value.meta,
          };
        },

        async openThings(url) {
          let uri;
          try {
            uri = Services.io.newURI(String(url));
          } catch (e) {
            throw new ExtensionError(`Not a link: ${url}`);
          }
          if (uri.scheme !== "things") {
            throw new ExtensionError(`Only things: links are opened, not ${uri.scheme}:`);
          }
          const service = Cc["@mozilla.org/uriloader/external-protocol-service;1"].getService(
            Ci.nsIExternalProtocolService
          );
          if (!service.externalProtocolHandlerExists("things")) {
            throw new ExtensionError("Things is not installed");
          }
          try {
            await openInBackground(String(url));
            return;
          } catch (e) {
            console.warn("Manos Things: open -g failed, opening Things in front instead", e);
          }
          // Fallback, which brings Things to the front: straight to the app macOS has for things: links, without
          // Betterbird's "open this link with…" dialog. The handler settings are changed on this copy only.
          try {
            const info = service.getProtocolHandlerInfo("things");
            info.alwaysAskBeforeHandling = false;
            info.preferredAction = Ci.nsIHandlerInfo.useSystemDefault;
            info.launchWithURI(uri);
          } catch (e) {
            console.warn("Manos Things: launchWithURI failed, trying loadURI", e);
            service.loadURI(uri, Services.scriptSecurityManager.getSystemPrincipal());
          }
        },

        async toast(windowId, text) {
          let win;
          try {
            win = extension.windowManager.get(windowId, context).window;
          } catch (e) {
            return;
          }
          showToast(win, String(text));
        },

        onKey: new ExtensionCommon.EventManager({
          context,
          name: "manosThings.onKey",
          register(fire) {
            const hooked = new WeakSet();
            const refs = [];
            const handledEvents = new WeakSet();

            const handler = event => {
              try {
                if (event.isComposing || handledEvents.has(event)) {
                  return;
                }
                if (
                  event.ctrlKey !== shortcut.ctrl ||
                  event.altKey !== shortcut.alt ||
                  event.shiftKey !== shortcut.shift ||
                  event.metaKey !== shortcut.meta
                ) {
                  return;
                }
                // event.code is the physical key, so T also works with a Greek keyboard layout and with Option
                // (which changes event.key).
                const key = (event.key || "").toLowerCase();
                if (event.code !== `Key${shortcut.key.toUpperCase()}` && key !== shortcut.key) {
                  return;
                }
                if (isEditable(event.composedTarget || event.target)) {
                  return;
                }
                const win = event.currentTarget;
                const top = win.browsingContext.topChromeWindow;
                const type = top.document.documentElement.getAttribute("windowtype");
                if (!WINDOW_TYPES.has(type)) {
                  return;
                }
                if (type === "mail:3pane") {
                  const mode = top.document.getElementById("tabmail")?.currentTabInfo?.mode?.name;
                  if (!TAB_MODES.has(mode)) {
                    return;
                  }
                }
                handledEvents.add(event);
                event.preventDefault();
                event.stopPropagation();
                if (event.repeat) {
                  return;
                }
                const wrapper = extension.windowManager.getWrapper(top);
                if (wrapper) {
                  fire.async(wrapper.id);
                }
              } catch (e) {
                console.error("Manos Things: key handler failed", e);
              }
            };

            const hook = win => {
              try {
                if (!win || hooked.has(win)) {
                  return;
                }
                win.addEventListener("keydown", handler, true);
                hooked.add(win);
                refs.push(new WeakRef(win));
              } catch (e) {
                // Window not hookable (dead, remote, ...).
              }
            };

            // Hook a window and every non-remote frame inside it: about:3pane and about:message live inside
            // browser elements, and key events do not cross document boundaries.
            const hookTree = (win, depth = 0) => {
              hook(win);
              if (depth > 3) {
                return;
              }
              let frames;
              try {
                frames = win.document.querySelectorAll("browser, iframe");
              } catch (e) {
                return;
              }
              for (const frame of frames) {
                try {
                  if (frame.contentWindow) {
                    hookTree(frame.contentWindow, depth + 1);
                  }
                } catch (e) {
                  // Remote browser, ignore.
                }
              }
            };

            // Every chrome document created from now on.
            const observer = {
              observe(subject) {
                hook(subject);
              },
            };
            Services.obs.addObserver(observer, "chrome-document-global-created");

            // Windows that already exist (add-on installed or enabled while they are open).
            for (const type of WINDOW_TYPES) {
              for (const win of Services.wm.getEnumerator(type)) {
                hookTree(win);
              }
            }

            return () => {
              try {
                Services.obs.removeObserver(observer, "chrome-document-global-created");
              } catch (e) {}
              for (const ref of refs) {
                try {
                  ref.deref()?.removeEventListener("keydown", handler, true);
                } catch (e) {}
              }
            };
          },
        }).api(),
      },
    };
  }
};
