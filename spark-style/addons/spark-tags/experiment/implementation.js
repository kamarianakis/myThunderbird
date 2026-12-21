/* Spark Tags - experiment API (runs in Thunderbird's parent process).
 * start(opts) hooks the feature with the user's preferences, stop() removes everything it added.
 * The background page calls them again whenever a preference changes, so no restart is needed. */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

this.sparkTags = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    // Everything a feature hooks is registered here so stop() can undo it.
    let cleanups = [];
    const stopAll = () => {
      for (const fn of cleanups.splice(0).reverse()) {
        try {
          fn();
        } catch (e) {}
      }
    };
    const onStop = o => cleanups.push(() => o.close());
    context.callOnClose({ close: stopAll });
    return {
      sparkTags: {
        async start(opts) {
          stopAll();
          opts = opts || {};
          // Press T (list, message or thread selected): a small box with a
          // text field. Type a tag, pick from the existing ones (nested tags
          // are written Parent/Child), Enter applies it. Tags already on the
          // selection are shown as chips with an X.
          const NS = "http://www.w3.org/1999/xhtml";
          const TRIGGER = String(opts.key || "t").toLowerCase().slice(0, 1);
          const PALETTE = [
            "#e5484d", "#f76b15", "#ffb224", "#30a46c", "#12a594",
            "#0091ff", "#3e63dd", "#8e4ec6", "#d6409f", "#7d8187",
          ];
          const CSS = `
#spTagPop{position:fixed;inset:0;z-index:2147483000;display:flex;justify-content:center;align-items:flex-start;padding-top:15vh;background:rgba(10,12,24,.38)}
#spTagPop .spt-box{inline-size:min(580px,92vw);box-sizing:border-box;background:light-dark(#fff,#23263a);color:light-dark(#1d1f27,#e8eaf2);border:1px solid light-dark(#dde1ea,#3a3f5c);border-radius:14px;box-shadow:0 18px 60px rgba(0,0,0,.4);padding:14px 16px 11px;font-size:15px}
#spTagPop .spt-title{font-size:.82rem;color:light-dark(#6b7080,#9aa0b8);margin-block-end:9px}
#spTagPop .spt-chips{display:flex;flex-wrap:wrap;gap:6px;margin-block-end:9px}
#spTagPop .spt-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 5px 3px 9px;border-radius:999px;background:light-dark(#eef1f8,#323652);font-size:.9rem}
#spTagPop .spt-dot{inline-size:9px;block-size:9px;border-radius:50%;flex:none}
#spTagPop .spt-part{opacity:.6;font-size:.8rem}
#spTagPop .spt-x{border:none;background:transparent;color:inherit;opacity:.55;cursor:pointer;font-size:1.05rem;line-height:1;padding:0 4px;margin:0;min-width:0}
#spTagPop .spt-x:hover{opacity:1}
#spTagPop .spt-in{inline-size:100%;box-sizing:border-box;font-size:1.05rem;padding:9px 11px;border-radius:9px;border:1px solid light-dark(#cfd4e0,#454a69);background:light-dark(#f7f8fb,#1b1e2f);color:inherit;outline:none;margin:0}
#spTagPop .spt-in:focus{border-color:#4a7de8}
#spTagPop .spt-list{margin-block-start:6px;max-block-size:260px;overflow:auto}
#spTagPop .spt-row{display:flex;align-items:center;gap:9px;padding:6px 9px;border-radius:7px;cursor:pointer}
#spTagPop .spt-row.act{background:light-dark(#e6edfc,#34406a)}
#spTagPop .spt-new{opacity:.85;font-style:italic}
#spTagPop .spt-hint{font-size:.76rem;opacity:.55;margin-block-start:8px}
`;
          const normalise = s =>
            String(s || "")
              .split("/")
              .map(x => x.replace(/\s+/g, " ").trim())
              .filter(Boolean)
              .join("/");
          const allTags = () => MailServices.tags.getAllTags();
          const selected = win => {
            try {
              return Array.from(win.gDBView?.getSelectedMsgHdrs() || []);
            } catch (e) {
              return [];
            }
          };
          const keysOf = hdr =>
            (hdr.getStringProperty("keywords") || "").split(" ").filter(Boolean);
          const byFolder = hdrs => {
            const m = new Map();
            for (const h of hdrs) {
              if (!m.has(h.folder)) {
                m.set(h.folder, []);
              }
              m.get(h.folder).push(h);
            }
            return m;
          };
          const setTag = (hdrs, key, add) => {
            for (const [folder, msgs] of byFolder(hdrs)) {
              if (add) {
                folder.addKeywordsToMessages(msgs, key);
              } else {
                folder.removeKeywordsFromMessages(msgs, key);
              }
            }
          };
          const ensureTag = name => {
            const low = name.toLowerCase();
            const found = allTags().find(t => t.tag.toLowerCase() == low);
            if (found) {
              return found.key;
            }
            let h = 0;
            for (const c of name) {
              h = (h * 31 + c.charCodeAt(0)) >>> 0;
            }
            MailServices.tags.addTag(name, PALETTE[h % PALETTE.length], "");
            return MailServices.tags.getKeyForTag(name);
          };

          const openPopup = win => {
            const top = win.browsingContext.topChromeWindow;
            const doc = top.document;
            if (doc.getElementById("spTagPop")) {
              return;
            }
            const hdrs = selected(win);
            if (!hdrs.length) {
              return;
            }
            const prevFocus = win.document.activeElement;
            if (!doc.getElementById("spTagStyle")) {
              const st = doc.createElementNS(NS, "style");
              st.id = "spTagStyle";
              st.textContent = CSS;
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
            overlay.id = "spTagPop";
            const box = el("div", "spt-box");
            const title = el(
              "div",
              "spt-title",
              hdrs.length == 1 ? "Tags for this message" : `Tags for ${hdrs.length} messages`
            );
            const chips = el("div", "spt-chips");
            const input = el("input", "spt-in");
            input.type = "text";
            input.placeholder = "Add a tag…  (use / to nest, e.g. Work/Projects)";
            input.setAttribute("autocomplete", "off");
            input.spellcheck = false;
            const list = el("div", "spt-list");
            const hint = el(
              "div",
              "spt-hint",
              "↵ add   ↑↓ choose   Tab complete   Esc close"
            );
            box.append(title, chips, input, list, hint);
            overlay.append(box);
            doc.documentElement.append(overlay);

            const close = () => {
              overlay.remove();
              try {
                prevFocus?.focus();
              } catch (e) {}
            };
            const dot = color => {
              const d = el("span", "spt-dot");
              d.style.background = color || "#7d8187";
              return d;
            };
            const nameParts = (cls, name) => {
              const i = name.lastIndexOf("/");
              const frag = doc.createDocumentFragment();
              if (i >= 0) {
                frag.append(el("span", "spt-part", name.slice(0, i + 1)));
              }
              frag.append(doc.createTextNode(i >= 0 ? name.slice(i + 1) : name));
              return frag;
            };
            const counts = () => {
              const m = new Map();
              for (const h of hdrs) {
                for (const k of new Set(keysOf(h))) {
                  m.set(k, (m.get(k) || 0) + 1);
                }
              }
              return m;
            };
            const renderChips = () => {
              chips.replaceChildren();
              const c = counts();
              for (const t of allTags()) {
                const n = c.get(t.key);
                if (!n) {
                  continue;
                }
                const chip = el("span", "spt-chip");
                chip.append(dot(t.color), nameParts("", t.tag));
                if (n < hdrs.length) {
                  chip.append(el("span", "spt-part", `(${n}/${hdrs.length})`));
                }
                const x = el("button", "spt-x", "✕");
                x.title = "Remove this tag";
                x.addEventListener("click", ev => {
                  ev.preventDefault();
                  setTag(hdrs, t.key, false);
                  refresh();
                  input.focus();
                });
                chip.append(x);
                chips.append(chip);
              }
              chips.hidden = !chips.childElementCount;
            };
            let items = [];
            let active = -1;
            const renderList = () => {
              list.replaceChildren();
              const q = normalise(input.value);
              const ql = q.toLowerCase();
              const c = counts();
              let tags = allTags().filter(
                t => (c.get(t.key) || 0) < hdrs.length && (!ql || t.tag.toLowerCase().includes(ql))
              );
              tags.sort((a, b) => {
                const as = a.tag.toLowerCase().startsWith(ql) ? 0 : 1;
                const bs = b.tag.toLowerCase().startsWith(ql) ? 0 : 1;
                return as - bs || a.tag.localeCompare(b.tag);
              });
              tags = tags.slice(0, Math.max(1, Math.min(30, Number(opts.maxSuggestions) || 8)));
              items = tags.map(t => ({ name: t.tag, color: t.color }));
              const exact = allTags().some(t => t.tag.toLowerCase() == ql);
              if (q && !exact && opts.allowCreate !== false) {
                items.push({ name: q, create: true });
              }
              // Nothing typed: nothing highlighted (Enter just closes).
              // Otherwise highlight a prefix match, or "Create" if it is the
              // only choice.
              active = !ql
                ? -1
                : items.length && !items[0].create && items[0].name.toLowerCase().startsWith(ql)
                  ? 0
                  : items.length == 1 && items[0].create
                    ? 0
                    : -1;
              items.forEach((it, i) => {
                const row = el("div", "spt-row" + (i == active ? " act" : "") + (it.create ? " spt-new" : ""));
                if (it.create) {
                  row.append(dot("#4a7de8"), doc.createTextNode(`Create “${it.name}”`));
                } else {
                  row.append(dot(it.color), nameParts("", it.name));
                }
                row.addEventListener("mousedown", ev => {
                  ev.preventDefault();
                  choose(it);
                });
                list.append(row);
              });
            };
            const setActive = i => {
              if (!items.length) {
                return;
              }
              active = (i + items.length) % items.length;
              [...list.children].forEach((r, n) => r.classList.toggle("act", n == active));
              list.children[active]?.scrollIntoView({ block: "nearest" });
            };
            const refresh = () => {
              renderChips();
              renderList();
            };
            const choose = it => {
              const name = normalise(it.name);
              if (!name) {
                return;
              }
              try {
                const key = ensureTag(name);
                if (key) {
                  setTag(hdrs, key, true);
                }
              } catch (e) {
                console.error("Spark Tags: tag failed", e);
              }
              input.value = "";
              refresh();
              win.setTimeout?.(refresh, 300);
              input.focus();
            };
            input.addEventListener("input", renderList);
            input.addEventListener("keydown", ev => {
              ev.stopPropagation();
              if (ev.key == "Escape") {
                ev.preventDefault();
                close();
              } else if (ev.key == "ArrowDown") {
                ev.preventDefault();
                setActive(active + 1);
              } else if (ev.key == "ArrowUp") {
                ev.preventDefault();
                setActive(active < 0 ? items.length - 1 : active - 1);
              } else if (ev.key == "Tab") {
                if (active >= 0 && !items[active].create) {
                  ev.preventDefault();
                  input.value = items[active].name;
                  renderList();
                }
              } else if (ev.key == "Enter") {
                ev.preventDefault();
                const typed = normalise(input.value);
                if (active >= 0 && items[active]) {
                  choose(items[active]);
                } else if (typed) {
                  choose({ name: typed });
                } else {
                  close();
                }
              }
            });
            overlay.addEventListener("mousedown", ev => {
              if (ev.target == overlay) {
                close();
              }
            });
            refresh();
            input.focus();
          };

          const onKey = event => {
            try {
              if (
                event.defaultPrevented ||
                event.repeat ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                event.shiftKey ||
                event.key.toLowerCase() != TRIGGER
              ) {
                return;
              }
              const win = event.currentTarget;
              const edit = n =>
                n &&
                (n.isContentEditable ||
                  /^(input|textarea|select|search-textbox|html:input)$/i.test(n.localName || ""));
              if (edit(win.document.activeElement) || edit(event.originalTarget) || edit(event.target)) {
                return;
              }
              if (!win.gDBView || !selected(win).length) {
                return;
              }
              event.preventDefault();
              event.stopPropagation();
              openPopup(win);
            } catch (e) {
              console.error("Spark Tags: tag popup failed", e);
            }
          };
          const hooked = new WeakSet();
          const refs = [];
          const hook = win => {
            try {
              if (!win || hooked.has(win)) {
                return;
              }
              hooked.add(win);
              win.addEventListener("keydown", onKey, true);
              refs.push(new WeakRef(win));
            } catch (e) {}
          };
          const hookTree = (win, depth = 0) => {
            hook(win);
            if (depth > 4) {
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
              } catch (e) {}
            }
          };
          const observer = {
            observe(subject) {
              hook(subject);
            },
          };
          Services.obs.addObserver(observer, "chrome-document-global-created");
          for (const win of Services.wm.getEnumerator("mail:3pane")) {
            hookTree(win);
          }
          for (const win of Services.wm.getEnumerator("mail:messageWindow")) {
            hookTree(win);
          }
          onStop({
            close() {
              try {
                Services.obs.removeObserver(observer, "chrome-document-global-created");
              } catch (e) {}
              for (const ref of refs) {
                try {
                  const win = ref.deref();
                  win?.removeEventListener("keydown", onKey, true);
                  const top = win?.browsingContext?.topChromeWindow;
                  top?.document.getElementById("spTagPop")?.remove();
                  top?.document.getElementById("spTagStyle")?.remove();
                } catch (e) {}
              }
            },
          });
        },
        async stop() {
          stopAll();
        },
      },
    };
  }
};
