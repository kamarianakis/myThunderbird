/* Quick Move - experiment API.
 *
 * WebExtensions cannot bind a bare letter key (the `commands` API demands a
 * modifier), so this privileged part listens for "M" in the mail windows and
 * tells the background script. It also expands messages to whole threads.
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { ExtensionUtils } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionUtils.sys.mjs"
);
const { ExtensionError } = ExtensionUtils;

// Diagnostics. An experiment's console does not reliably reach the process log and file writes can fail silently, so
// the lines are kept in memory (last 80) and read through quickMove.getLog(): Settings > Manos > Quick Move > Diagnostics.
const QM_LOG = [];
const QM_STATE = { registered: 0, hooked: 0 }; // how often the key hook was registered, windows/frames hooked by the last one
function qmLog(msg) {
  QM_LOG.push(`${new Date().toISOString().slice(11, 23)} ${msg}`);
  if (QM_LOG.length > 80) {
    QM_LOG.shift();
  }
  try {
    console.info(msg);
  } catch (e) {
    // no console
  }
}

const WINDOW_TYPES = new Set(["mail:3pane", "mail:messageWindow"]);
const TAB_MODES = new Set(["mail3PaneTab", "mailMessageTab"]);
const TEXT_ELEMENTS = new Set(["input", "textarea", "select", "search-textbox"]);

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

var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

/* ------------------------------------------------------------------ */
/* In-window picker (same look as the Spark 2 tag popup)               */
/* ------------------------------------------------------------------ */

const NS = "http://www.w3.org/1999/xhtml";
const OVERLAY_CSS = `
#qmPop{position:fixed;inset:0;z-index:2147483000;display:flex;justify-content:center;align-items:flex-start;padding-top:15vh;background:rgba(10,12,24,.38)}
#qmPop .qm-box{inline-size:min(620px,92vw);box-sizing:border-box;background:light-dark(#fff,#23263a);color:light-dark(#1d1f27,#e8eaf2);border:1px solid light-dark(#dde1ea,#3a3f5c);border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.4);padding:14px 16px 11px;font-size:15px}
#qmPop .qm-title{font-size:.82rem;color:light-dark(#6b7080,#9aa0b8);margin-block-end:9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#qmPop .qm-in{inline-size:100%;box-sizing:border-box;font-size:1.05rem;padding:9px 11px;border-radius:9px;border:1px solid light-dark(#cfd4e0,#454a69);background:light-dark(#f7f8fb,#1b1e2f);color:inherit;outline:none;margin:0}
#qmPop .qm-in:focus{border-color:#4a7de8}
#qmPop .qm-list{margin-block-start:6px;max-block-size:320px;overflow:auto}
#qmPop .qm-row{display:flex;align-items:center;gap:9px;padding:6px 9px;border-radius:7px;cursor:pointer}
#qmPop .qm-row.act{background:light-dark(#e6edfc,#34406a)}
#qmPop .qm-main{flex:1;min-inline-size:0}
#qmPop .qm-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#qmPop .qm-hit{color:#4a7de8;font-weight:700}
#qmPop .qm-path{font-size:.78rem;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#qmPop .qm-acct{flex:none;max-inline-size:38%;font-size:.76rem;padding:1px 9px;border-radius:999px;background:light-dark(#eef1f8,#323652);opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#qmPop .qm-new .qm-name{font-style:italic;opacity:.92}
#qmPop .qm-empty{padding:14px;text-align:center;opacity:.6}
#qmPop .qm-hint{font-size:.76rem;opacity:.55;margin-block-start:8px}
`;

// The matcher is plain JavaScript shared with the popup-window fallback. Load
// it by reading its source and running it in a sandbox (loadSubScript refuses
// moz-extension:// URLs).
const { NetUtil } = ChromeUtils.importESModule(
  "resource://gre/modules/NetUtil.sys.mjs"
);

function readText(url) {
  return new Promise((resolve, reject) => {
    NetUtil.asyncFetch(
      { uri: url, loadUsingSystemPrincipal: true },
      (stream, status) => {
        if (!Components.isSuccessCode(status)) {
          reject(new Error("could not read " + url + " (" + status + ")"));
          return;
        }
        try {
          resolve(
            NetUtil.readInputStreamToString(stream, stream.available(), {
              charset: "utf-8",
            })
          );
        } catch (e) {
          reject(e);
        }
      }
    );
  });
}

let matcherPromise = null;
function getMatcher(extension) {
  if (!matcherPromise) {
    matcherPromise = (async () => {
      const text = await readText(extension.getURL("modules/quickMove/picker/match.js"));
      const sandbox = Cu.Sandbox(
        Services.scriptSecurityManager.getSystemPrincipal(),
        { sandboxName: "QuickMoveMatch" }
      );
      Cu.evalInSandbox(text, sandbox);
      if (!sandbox.QuickMoveMatch) {
        throw new Error("matcher did not load");
      }
      return sandbox.QuickMoveMatch;
    })();
    matcherPromise.catch(() => {
      matcherPromise = null;
    });
  }
  return matcherPromise;
}

function deepActiveElement(doc) {
  let el = doc.activeElement;
  try {
    while (el && el.contentDocument && el.contentDocument.activeElement) {
      el = el.contentDocument.activeElement;
    }
  } catch (e) {}
  return el;
}

// Returns false if a picker is already open in this window.
async function openOverlay(top, config, onPick, onCancel, extension) {
  const doc = top.document;
  if (doc.getElementById("qmPop")) {
    return false;
  }
  const match = await getMatcher(extension);
  if (doc.getElementById("qmPop")) {
    return false;
  }
  const hide = new Set(config.hide || []);
  const entries = (config.entries || []).filter(e => !hide.has(e.id));
  const recent = config.recent || [];
  const prevFocus = deepActiveElement(doc);

  if (!doc.getElementById("qmStyle")) {
    const st = doc.createElementNS(NS, "style");
    st.id = "qmStyle";
    st.textContent = OVERLAY_CSS;
    doc.documentElement.append(st);
  }
  const el = (tag, cls, text) => {
    const e = doc.createElementNS(NS, tag);
    if (cls) {
      e.className = cls;
    }
    if (text != null) {
      e.textContent = text;
    }
    return e;
  };

  const overlay = el("div");
  overlay.id = "qmPop";
  const box = el("div", "qm-box");
  const title = el("div", "qm-title", config.title || "");
  const input = el("input", "qm-in");
  input.type = "text";
  input.placeholder = config.placeholder || "Type a folder name (any account)…";
  input.setAttribute("autocomplete", "off");
  input.spellcheck = false;
  const list = el("div", "qm-list");
  const hint = el("div", "qm-hint", config.hint || "");
  box.append(title, input, list, hint);
  overlay.append(box);
  doc.documentElement.append(overlay);

  const close = () => {
    overlay.remove();
    try {
      prevFocus?.focus();
    } catch (e) {}
  };

  const allEntries = config.entries || [];
  const accounts = config.accounts || [];
  let rows = [];
  let active = 0;

  const nameWithHits = (name, marks) => {
    const frag = doc.createDocumentFragment();
    let run = "";
    let hit = false;
    const flush = () => {
      if (!run) {
        return;
      }
      frag.append(hit ? el("span", "qm-hit", run) : doc.createTextNode(run));
      run = "";
    };
    for (let i = 0; i < name.length; i++) {
      const m = marks.has(i);
      if (m !== hit) {
        flush();
        hit = m;
      }
      run += name[i];
    }
    flush();
    return frag;
  };

  // "Work / Projects//2026 " -> "Work/Projects/2026"
  const normalisePath = s =>
    String(s || "")
      .split("/")
      .map(x => x.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("/");

  // One "create" row per account that does not already have this exact path.
  // Accounts of the best matches come first, then recently used ones.
  const createRows = (query, results) => {
    const path = normalisePath(query);
    if (!path || !accounts.length) {
      return [];
    }
    const segments = path.split("/");
    const order = [];
    const add = id => {
      if (id && !order.includes(id)) {
        order.push(id);
      }
    };
    results.forEach(r => add(r.entry.accountId));
    recent.forEach(rid => add((allEntries.find(e => e.id === rid) || {}).accountId));
    accounts.forEach(a => add(a.id));

    const out = [];
    for (const id of order) {
      const account = accounts.find(a => a.id === id);
      if (!account) {
        continue;
      }
      const paths = new Set(
        allEntries.filter(e => e.accountId === id).map(e => e.path.toLowerCase())
      );
      if (paths.has(path.toLowerCase())) {
        continue; // this account already has it
      }
      let existing = 0;
      while (
        existing < segments.length - 1 &&
        paths.has(segments.slice(0, existing + 1).join("/").toLowerCase())
      ) {
        existing++;
      }
      const desc = existing
        ? `new: ${segments.slice(existing).join("/")}  inside  ${segments.slice(0, existing).join("/")}`
        : segments.length > 1
          ? "new folders at the top level of the account"
          : "new top-level folder";
      out.push({ type: "create", account, path, desc, existing });
    }
    // Accounts that already contain part of the typed path come first
    // (stable sort: ties keep the relevance/recency order above).
    return out
      .map((row, index) => ({ row, index }))
      .sort((a, b) => b.row.existing - a.row.existing || a.index - b.index)
      .map(x => x.row);
  };

  const render = () => {
    list.replaceChildren();
    const results = match.search(entries, input.value, recent).slice(0, 60);
    rows = results.map(r => ({ type: "folder", r }));
    rows.push(...createRows(input.value, results));
    active = rows.length ? 0 : -1;
    if (!rows.length) {
      list.append(el("div", "qm-empty", "No matching folder"));
      return;
    }
    rows.forEach((row, i) => {
      const div = el(
        "div",
        "qm-row" + (i == active ? " act" : "") + (row.type == "create" ? " qm-new" : "")
      );
      const main = el("div", "qm-main");
      const name = el("div", "qm-name");
      if (row.type == "create") {
        name.textContent = `+ Create “${row.path}”`;
        main.append(name, el("div", "qm-path", row.desc));
        div.append(main, el("span", "qm-acct", row.account.name));
      } else {
        const r = row.r;
        name.append(nameWithHits(r.entry.name, r.marks));
        main.append(name);
        if (r.entry.path && r.entry.path !== r.entry.name) {
          main.append(el("div", "qm-path", r.entry.path));
        }
        div.append(main, el("span", "qm-acct", r.entry.account));
      }
      div.addEventListener("mousedown", ev => {
        ev.preventDefault();
        choose(i);
      });
      list.append(div);
    });
  };

  const setActive = i => {
    if (!rows.length) {
      return;
    }
    active = (i + rows.length) % rows.length;
    [...list.children].forEach((r, n) => r.classList.toggle("act", n == active));
    list.children[active]?.scrollIntoView({ block: "nearest" });
  };

  const choose = i => {
    const row = rows[i];
    if (!row) {
      return;
    }
    close();
    try {
      if (row.type == "create") {
        onPick({
          id: row.account.rootFolderId,
          path: row.path,
          account: row.account.name,
          accountId: row.account.id,
          accountType: row.account.type,
          create: true,
        });
      } else {
        onPick(row.r.entry);
      }
    } catch (e) {
      console.error("Quick Move: pick failed", e);
    }
  };

  const cancel = () => {
    close();
    try {
      onCancel();
    } catch (e) {}
  };

  input.addEventListener("input", render);
  input.addEventListener("keydown", ev => {
    ev.stopPropagation();
    if (ev.isComposing) {
      return;
    }
    const ctrl = ev.ctrlKey && !ev.metaKey && !ev.altKey;
    if (ev.key == "Escape") {
      ev.preventDefault();
      cancel();
    } else if (ev.key == "ArrowDown" || (ctrl && (ev.key == "n" || ev.key == "j"))) {
      ev.preventDefault();
      setActive(active + 1);
    } else if (ev.key == "ArrowUp" || (ctrl && (ev.key == "p" || ev.key == "k"))) {
      ev.preventDefault();
      setActive(active - 1);
    } else if (ev.key == "Tab") {
      ev.preventDefault();
      if (ev.shiftKey) {
        setActive(active - 1);
      } else if (active >= 0 && rows[active].type == "folder") {
        input.value = rows[active].r.entry.name;
        render();
      }
    } else if (ev.key == "Enter") {
      ev.preventDefault();
      if (ev.metaKey || ev.ctrlKey) {
        // Cmd/Ctrl+Enter: create the typed folder in the first suggested account.
        const i = rows.findIndex(r => r.type == "create");
        if (i >= 0) {
          choose(i);
        }
      } else {
        choose(active);
      }
    }
  });
  overlay.addEventListener("mousedown", ev => {
    if (ev.target == overlay) {
      cancel();
    }
  });

  render();
  input.focus();
  return true;
}

var quickMove = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const extension = context.extension;
    qmLog(`Quick Move: experiment API loaded for ${extension.id}`);
    const pickListeners = new Set();
    const cancelListeners = new Set();

    return {
      quickMove: {
        onKey: new ExtensionCommon.EventManager({
          context,
          name: "quickMove.onKey",
          register(fire) {
            const hooked = new WeakSet();
            const refs = [];
            const handledEvents = new WeakSet();

            const handler = event => {
              try {
                if (
                  event.ctrlKey ||
                  event.altKey ||
                  event.metaKey ||
                  event.isComposing ||
                  handledEvents.has(event)
                ) {
                  return;
                }
                const key = (event.key || "").toLowerCase();
                let action = null;
                if (event.code === "KeyM" || key === "m") {
                  action = "move";
                } else if (event.code === "KeyC" || key === "c") {
                  action = "copy";
                } else if (event.code === "KeyG" || key === "g") {
                  action = "goto";
                } else if (event.code === "KeyZ" || key === "z") {
                  action = "undo";
                }
                if (!action) {
                  return;
                }
                if (isEditable(event.composedTarget || event.target)) {
                  qmLog(`Quick Move: '${key}' ignored, typing in a text field (${(event.composedTarget || event.target)?.localName})`);
                  return;
                }

                const win = event.currentTarget;
                const top = win.browsingContext.topChromeWindow;
                const type = top.document.documentElement.getAttribute(
                  "windowtype"
                );
                if (!WINDOW_TYPES.has(type)) {
                  qmLog(`Quick Move: '${key}' ignored, window type ${type}`);
                  return;
                }
                if (type === "mail:3pane") {
                  const mode = top.document.getElementById("tabmail")
                    ?.currentTabInfo?.mode?.name;
                  if (!TAB_MODES.has(mode)) {
                    qmLog(`Quick Move: '${key}' ignored, tab mode ${mode}`);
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
                  qmLog(`Quick Move: '${key}' -> ${action} in window ${wrapper.id}`);
                  fire.async(wrapper.id, !event.shiftKey, action);
                } else {
                  qmLog(`Quick Move: '${key}' ignored, the add-on has no window object for this window`);
                }
              } catch (e) {
                console.error("Quick Move key handler failed", e);
              }
            };

            let hookCount = 0;
            const hook = win => {
              try {
                if (!win || hooked.has(win)) {
                  return;
                }
                win.addEventListener("keydown", handler, true);
                hooked.add(win);
                refs.push(new WeakRef(win));
                hookCount++;
              } catch (e) {
                // Window not hookable (dead, remote, ...).
              }
            };

            // Hook a window and every non-remote frame inside it
            // (about:3pane and about:message live inside browser elements,
            // and key events do not cross document boundaries).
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

            // Windows that already exist (add-on installed/enabled while open).
            for (const type of WINDOW_TYPES) {
              for (const win of Services.wm.getEnumerator(type)) {
                hookTree(win);
              }
            }
            QM_STATE.registered++;
            QM_STATE.hooked = hookCount;
            qmLog(`Quick Move: key hook registered, ${hookCount} window/frame(s) hooked now`);

            return () => {
              qmLog("Quick Move: key hook removed");
              try {
                Services.obs.removeObserver(
                  observer,
                  "chrome-document-global-created"
                );
              } catch (e) {}
              for (const ref of refs) {
                try {
                  ref.deref()?.removeEventListener("keydown", handler, true);
                } catch (e) {}
              }
            };
          },
        }).api(),

        onPick: new ExtensionCommon.EventManager({
          context,
          name: "quickMove.onPick",
          register(fire) {
            pickListeners.add(fire);
            return () => pickListeners.delete(fire);
          },
        }).api(),

        onCancel: new ExtensionCommon.EventManager({
          context,
          name: "quickMove.onCancel",
          register(fire) {
            cancelListeners.add(fire);
            return () => cancelListeners.delete(fire);
          },
        }).api(),

        // Shows the in-window picker. Resolves to false if one is already open.
        async showPicker(windowId, config) {
          const wrapper = extension.windowManager.get(windowId, context);
          const top = wrapper && wrapper.window;
          if (!top) {
            throw new ExtensionError("Window not found: " + windowId);
          }
          return await openOverlay(
            top,
            config,
            entry => {
              for (const fire of pickListeners) {
                fire.async(
                  entry.id,
                  `${entry.account} › ${entry.path}`,
                  entry.accountId,
                  entry.create ? entry.path : "",
                  entry.accountType || ""
                );
              }
            },
            () => {
              for (const fire of cancelListeners) {
                fire.async();
              }
            },
            extension
          );
        },

        // The diagnostic lines kept in memory (what the key hook did and why a key was ignored).
        async getLog() {
          return { lines: [...QM_LOG], hooks: QM_STATE.hooked, registered: QM_STATE.registered };
        },

        // The folders of one account, read one folder at a time. Thunderbird's folders.getSubFolders() converts a whole
        // tree in one go and throws for all of it if a single folder cannot be converted; here such a folder is skipped
        // and reported instead. Virtual, unified, tag and root folders and folders that cannot take messages are left out.
        async listFolders(accountId) {
          const account = MailServices.accounts.getAccount(accountId);
          if (!account || !account.incomingServer) {
            throw new ExtensionError("Unknown account " + accountId);
          }
          const folders = [];
          const skipped = [];
          let all = [];
          try {
            all = account.incomingServer.rootFolder.descendants;
          } catch (e) {
            return { folders, skipped: [{ name: "(folder list)", error: String(e?.message || e) }] };
          }
          for (const folder of all) {
            try {
              if (folder.getFlag(Ci.nsMsgFolderFlags.Virtual) || folder.canFileMessages === false) {
                continue;
              }
              const c = extension.folderManager.convert(folder, account.key);
              if (!c || c.isVirtual || c.isUnified || c.isTag || c.isRoot) {
                continue;
              }
              folders.push({ id: c.id, name: c.name, path: (c.path || "").replace(/^\//, "") || c.name });
            } catch (e) {
              skipped.push({ name: folder.name || "?", error: String(e?.message || e) });
            }
          }
          return { folders, skipped };
        },

        // Same call the Subscribe... dialog makes when you untick a folder.
        // It only changes the subscription; the folder itself is not deleted.
        async unsubscribeFolder(accountId, path) {
          const account = MailServices.accounts.getAccount(accountId);
          if (!account || !account.incomingServer) {
            throw new ExtensionError("Unknown account " + accountId);
          }
          const server = account.incomingServer;
          if (!(server instanceof Ci.nsISubscribableServer)) {
            throw new ExtensionError("This account does not support subscriptions");
          }
          const subscribable = server.QueryInterface(Ci.nsISubscribableServer);
          subscribable.unsubscribe(path);
          subscribable.commitSubscribeChanges();
        },

        async getThreadMessageIds(messageIds) {
          const result = new Set(messageIds);
          for (const id of messageIds) {
            try {
              const hdr = extension.messageManager.get(id);
              if (!hdr) {
                continue;
              }
              const thread = hdr.folder.msgDatabase.getThreadContainingMsgHdr(
                hdr
              );
              if (!thread) {
                continue;
              }
              for (let i = 0; i < thread.numChildren; i++) {
                const child = thread.getChildHdrAt(i);
                const converted = child && extension.messageManager.convert(child);
                if (converted) {
                  result.add(converted.id);
                }
              }
            } catch (e) {
              // Keep at least the message itself.
            }
          }
          return [...result];
        },
      },
    };
  }
};
