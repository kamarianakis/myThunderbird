/* Manos Copy Link - experiment API.
 *
 * WebExtensions cannot bind a bare letter key (the `commands` API demands a modifier), so this privileged part
 * listens for the trigger letter in the mail windows and tells the background page. It also writes the clipboard
 * and shows a short confirmation in the window. The key hook follows Quick Move's (manos-masteraddon).
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
const { ExtensionError } = ExtensionUtils;

const WINDOW_TYPES = new Set(["mail:3pane", "mail:messageWindow"]);
const TAB_MODES = new Set(["mail3PaneTab", "mailMessageTab"]);
const TEXT_ELEMENTS = new Set(["input", "textarea", "select", "search-textbox"]);
const NS = "http://www.w3.org/1999/xhtml";
const TOAST_ID = "manosCopyLinkToast";
const STYLE_ID = "manosCopyLinkStyle";
const TOAST_CSS = `
#${TOAST_ID}{position:fixed;inset-inline:0;inset-block-end:28px;margin-inline:auto;inline-size:max-content;max-inline-size:80vw;
z-index:2147483001;box-sizing:border-box;padding:8px 14px;border-radius:10px;font:13px/1.35 system-ui,-apple-system,sans-serif;
background:#1d1f27;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.3);opacity:0;transition:opacity .15s;pointer-events:none;
white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#${TOAST_ID}.on{opacity:1}
`;

let triggerKey = "l";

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

var copyLink = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (!isAppShutdown) {
      removeToasts();
    }
  }

  getAPI(context) {
    const extension = context.extension;

    return {
      copyLink: {
        async setKey(key) {
          const letter = String(key || "")
            .trim()
            .toLowerCase();
          if (!/^[a-z]$/.test(letter)) {
            throw new ExtensionError(`Not a single letter a to z: "${key}"`);
          }
          triggerKey = letter;
        },

        async copyText(text) {
          Cc["@mozilla.org/widget/clipboardhelper;1"]
            .getService(Ci.nsIClipboardHelper)
            .copyString(String(text));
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
          name: "copyLink.onKey",
          register(fire) {
            const hooked = new WeakSet();
            const refs = [];
            const handledEvents = new WeakSet();

            const handler = event => {
              try {
                if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing || handledEvents.has(event)) {
                  return;
                }
                // event.code is the physical key, so L also works with a Greek keyboard layout.
                const key = (event.key || "").toLowerCase();
                if (event.code !== `Key${triggerKey.toUpperCase()}` && key !== triggerKey) {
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
                  fire.async(wrapper.id, !!event.shiftKey);
                }
              } catch (e) {
                console.error("Manos Copy Link: key handler failed", e);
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
