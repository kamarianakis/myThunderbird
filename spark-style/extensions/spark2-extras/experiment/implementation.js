/* Light/Dark Switch - experiment API.
 * Sets Thunderbird's own appearance prefs (not the macOS one):
 *   browser.theme.toolbar-theme / browser.theme.content-theme
 *   0 = dark, 1 = light, 2 = follow the system. */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { ExtensionUtils } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionUtils.sys.mjs"
);
const { ExtensionError } = ExtensionUtils;
var { MailE10SUtils } = ChromeUtils.importESModule(
  "resource:///modules/MailE10SUtils.sys.mjs"
);
var { MsgHdrToMimeMessage } = ChromeUtils.importESModule(
  "resource:///modules/gloda/MimeMessage.sys.mjs"
);
var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

function currentlyDark() {
  // The window's colour scheme already reflects the active theme.
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  return !!(win && win.matchMedia("(prefers-color-scheme: dark)").matches);
}

this.themeSwitch = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    return {
      themeSwitch: {
        async showFullMessagesInThreads() {
          // Clicking a thread shows every message as a card (newest first):
          // a header (sender, subject, To, date) and the real message below it
          // (HTML, images, links), in one scrolling column.
          const MAX_FULL = 40;
          const NS = "http://www.w3.org/1999/xhtml";
          const initials = name => {
            const parts = String(name || "?")
              .replace(/[<>"()]/g, " ")
              .trim()
              .split(/\s+/)
              .filter(Boolean);
            return (
              ((parts[0] || "?")[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")
            ).toUpperCase();
          };
          const friendlyDate = d => {
            try {
              const now = new Date();
              const sameDay = d.toDateString() == now.toDateString();
              const y = new Date(now);
              y.setDate(now.getDate() - 1);
              const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
              if (sameDay) {
                return "Today at " + time;
              }
              if (d.toDateString() == y.toDateString()) {
                return "Yesterday at " + time;
              }
              return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" }) + " at " + time;
            } catch (e) {
              return "";
            }
          };
          const clearConv = win => {
            try {
              const doc = win.browsingContext.embedderElement.ownerDocument;
              const conv = doc.getElementById("spConv");
              if (conv) {
                conv.__spIO?.disconnect();
                conv.replaceChildren();
                conv.hidden = true;
              }
              win.document.body.classList.remove("sp-conv");
            } catch (e) {}
          };
          const loadInto = (p, browser, hdr, card) => {
            const uri = hdr.folder.getUriForMsg(hdr);
            const service = MailServices.messageServiceFromURI(uri);
            MailE10SUtils.changeRemoteness(browser, null);
            const ds = browser.docShell;
            ds.allowAuth = false;
            ds.allowDNSPrefetch = false;
            const ALL = 0xfffff;
            ds.browsingContext.sandboxFlags = ALL & ~0x2 & ~0x10 & ~0x20000;

            let quoteDone = false;
            let refit = () => {};
            // Hide the quoted earlier message (the indented block with a line
            // on its left, i.e. a <blockquote>) behind a "See More" button.
            const setupQuote = d => {
              try {
                const tops = Array.from(d.querySelectorAll("blockquote")).filter(
                  b => !b.parentElement?.closest("blockquote")
                );
                // Quote blocks with nothing written between them are one
                // quote (Apple Mail puts the "On ... wrote:" line in a block of
                // its own). Quotes with real text between them are inline
                // answers: leave those visible.
                const between = (x, y) => {
                  const r = d.createRange();
                  r.setStartAfter(x);
                  r.setEndBefore(y);
                  return r.toString().trim();
                };
                let s = 0;
                if (tops.length > 1) {
                  s = tops.findIndex(
                    b =>
                      b.textContent.trim().length < 400 &&
                      /(wrote|schrieb|écrit|escribió|έγραψε|έγραψες)\s*:\s*$/i.test(b.textContent.trim())
                  );
                }
                if (s < 0 || !tops[s].textContent.trim()) {
                  return;
                }
                const nodes = [tops[s]];
                for (let j = s + 1; j < tops.length; j++) {
                  if (between(tops[j - 1], tops[j])) {
                    break;
                  }
                  nodes.push(tops[j]);
                }
                if (tops.length > 1 && nodes.length < 2) {
                  return;
                }
                let shown = false;
                const apply = () => {
                  for (const n of nodes) {
                    n.style.display = shown ? "" : "none";
                  }
                };
                apply();
                const btn = card.ownerDocument.createElementNS(NS, "button");
                btn.className = "sp-more";
                btn.textContent = "See More";
                btn.addEventListener("click", () => {
                  shown = !shown;
                  apply();
                  btn.textContent = shown ? "See Less" : "See More";
                  refit();
                });
                card.append(btn);
              } catch (e) {
                console.error("Spark 2 Extras: quote fold failed", e);
              }
            };
            const fit = () => {
              try {
                const d = browser.contentDocument;
                if (!d || !d.body) {
                  return;
                }
                if (d.head && !d.getElementById("spHideHdr")) {
                  const st = d.createElement("style");
                  st.id = "spHideHdr";
                  st.textContent =
                    ".moz-header-display,table.moz-main-header,.moz-text-html>table:first-child{display:none!important}" +
                    "html,body{margin:0;overflow:hidden!important;scrollbar-width:none!important}" +
                    ".moz-text-plain,.moz-text-flowed,pre.moz-text-plain,div.moz-text-flowed{font-family:-apple-system,'Helvetica Neue',Helvetica,sans-serif!important;font-size:14px!important;line-height:1.5}";
                  d.head.appendChild(st);
                }
                d.documentElement.style.setProperty("overflow", "hidden", "important");
                d.documentElement.style.setProperty("scrollbar-width", "none", "important");
                const complete = d.readyState == "complete";
                if (!quoteDone && complete && d.body.textContent.trim()) {
                  quoteDone = true;
                  setupQuote(d);
                }
                // The root element's own box = the content height (scrollHeight
                // would include the frame height and make the card grow).
                const h = Math.ceil(d.documentElement.getBoundingClientRect().height);
                const cur = parseInt(browser.style.height, 10) || 0;
                if (h > 0 && Math.abs(h - cur) > 1) {
                  browser.style.height = h + "px";
                }
                // Show the card only once it has its final size and fold.
                if (complete && h > 0) {
                  reveal();
                }
                if (!watching && complete && d.defaultView) {
                  // Late images/fonts change the height: follow them.
                  watching = true;
                  try {
                    new d.defaultView.ResizeObserver(() => fit()).observe(d.documentElement);
                  } catch (e) {}
                }
              } catch (e) {}
            };
            let watching = false;
            const reveal = () => card.classList.remove("sp-loading");
            refit = fit;
            browser.addEventListener("load", fit, true);
            // Safety net: a few extra checks, and never stay hidden for long.
            for (const t of [150, 500, 1500, 4000]) {
              p.setTimeout(() => {
                if (browser.isConnected) {
                  fit();
                }
              }, t);
            }
            p.setTimeout(reveal, 6000);
            service.loadMessage(uri, ds, p.top.msgWindow, null, false);
          };
          const showConv = (win, messages) => {
            const p = win.browsingContext.embedderElement?.ownerDocument?.defaultView;
            if (!p) {
              return;
            }
            const doc = p.document;
            const pane = doc.getElementById("messagePane");
            const multi = doc.getElementById("multiMessageBrowser");
            if (!pane || !multi) {
              return;
            }
            let conv = doc.getElementById("spConv");
            if (!conv) {
              conv = doc.createElementNS(NS, "div");
              conv.id = "spConv";
              pane.append(conv);
              // Follow the multi-message browser: when it is hidden (a single
              // message or another view is shown) the cards go away too.
              new p.MutationObserver(() => {
                if (multi.hidden) {
                  conv.hidden = true;
                  conv.replaceChildren();
                }
              }).observe(multi, { attributes: true, attributeFilter: ["hidden"] });
            }
            conv.replaceChildren();
            conv.hidden = false;
            win.document.body.classList.add("sp-conv");
            const headingH = win.document.getElementById("headingWrapper")?.getBoundingClientRect().height || 44;
            conv.style.top = multi.offsetTop + headingH + "px";
            const hdrs = Array.from(messages).slice(0, MAX_FULL).reverse();
            // Load the first few cards now, the rest when they get close to
            // the visible area.
            const EAGER = 3;
            let idx = 0;
            try {
              conv.__spIO?.disconnect();
            } catch (e) {}
            const lazy = new p.IntersectionObserver(
              entries => {
                for (const en of entries) {
                  if (en.isIntersecting) {
                    lazy.unobserve(en.target);
                    en.target.__spStart?.();
                  }
                }
              },
              { root: conv, rootMargin: "500px 0px" }
            );
            conv.__spIO = lazy;
            for (const hdr of hdrs) {
              const card = doc.createElementNS(NS, "section");
              card.className = "sp-card sp-loading";
              const head = doc.createElementNS(NS, "header");
              head.className = "sp-card-head";
              const author = hdr.mime2DecodedAuthor || "";
              const nameOnly = author.replace(/\s*<[^>]*>\s*$/, "").replace(/^"|"$/g, "") || author;
              const av = doc.createElementNS(NS, "div");
              av.className = "sp-avatar";
              av.textContent = initials(nameOnly);
              const meta = doc.createElementNS(NS, "div");
              meta.className = "sp-meta";
              const nm = doc.createElementNS(NS, "div");
              nm.className = "sp-name";
              nm.textContent = nameOnly;
              const sub = doc.createElementNS(NS, "div");
              sub.className = "sp-sub";
              sub.textContent = hdr.mime2DecodedSubject || "";
              const to = doc.createElementNS(NS, "div");
              to.className = "sp-to";
              to.textContent = "To: " + (hdr.mime2DecodedRecipients || "").replace(/\s*<[^>]*>/g, "");
              const toAll = doc.createElementNS(NS, "button");
              toAll.className = "sp-toall";
              toAll.textContent = "Show all";
              toAll.hidden = true;
              toAll.addEventListener("click", () => {
                const open = to.classList.toggle("sp-open");
                toAll.textContent = open ? "Show less" : "Show all";
              });
              meta.append(nm, sub, to, toAll);
              // Only offer "Show all" when the list needs more than 2 lines.
              const checkTo = () => {
                if (!to.classList.contains("sp-open")) {
                  toAll.hidden = !(to.scrollHeight > to.clientHeight + 2);
                }
              };
              p.setTimeout(checkTo, 50);
              p.setTimeout(checkTo, 600);
              p.setTimeout(checkTo, 2000);
              const dt = doc.createElementNS(NS, "div");
              dt.className = "sp-date";
              dt.textContent = friendlyDate(new Date(hdr.date / 1000));
              head.append(av, meta, dt);
              const browser = doc.createXULElement("browser");
              browser.setAttribute("type", "content");
              browser.setAttribute("remote", "false");
              browser.setAttribute("maychangeremoteness", "false");
              browser.setAttribute("disablesecurity", "true");
              browser.setAttribute("disablehistory", "true");
              browser.setAttribute("messagemanagergroup", "mail-message");
              browser.setAttribute("nodefaultsrc", "true");
              browser.className = "sp-body";
              browser.style.height = "120px";
              card.append(head, browser);
              conv.append(card);
              const start = () => {
                if (card.__spStarted) {
                  return;
                }
                card.__spStarted = true;
                try {
                  loadInto(p, browser, hdr, card);
                } catch (e) {
                  card.classList.remove("sp-loading");
                  console.error("Spark 2 Extras: message failed", e);
                }
              };
              card.__spStart = start;
              if (idx++ < EAGER) {
                start();
              } else {
                lazy.observe(card);
              }
            }
          };
          const patch = win => {
            try {
              const gms = win.gMessageSummary;
              if (!gms || gms.__spFull) {
                return;
              }
              gms.__spFull = true;
              const origSummarize = gms.summarize.bind(gms);
              gms.summarize = (aType, aMessages, ...rest) => {
                const r = origSummarize(aType, aMessages, ...rest);
                try {
                  if (aType == "thread") {
                    showConv(win, aMessages);
                  } else {
                    clearConv(win);
                  }
                } catch (e) {
                  console.error("Spark 2 Extras: conversation failed", e);
                }
                return r;
              };
              const origClear = gms.clear.bind(gms);
              gms.clear = () => {
                origClear();
                clearConv(win);
              };
            } catch (e) {}
          };
          const hooked = new WeakSet();
          const hook = win => {
            try {
              if (!win || hooked.has(win)) {
                return;
              }
              hooked.add(win);
              patch(win);
              win.addEventListener("DOMContentLoaded", () => patch(win), true);
              win.addEventListener("load", () => patch(win), true);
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
          context.callOnClose({
            close() {
              try {
                Services.obs.removeObserver(
                  observer,
                  "chrome-document-global-created"
                );
              } catch (e) {}
            },
          });
        },
        async expandThreadSummary() {
          // The thread summary only previews 300 characters per message.
          // Raise that so every message shows (nearly) its whole text.
          const LENGTH = 3000;
          const patch = win => {
            try {
              const sum = win.gMessageSummary?._summarizers;
              if (sum?.thread) {
                sum.thread.kSnippetLength = LENGTH;
              }
              if (sum?.multimessage) {
                sum.multimessage.kSnippetLength = LENGTH;
              }
            } catch (e) {}
          };
          const hooked = new WeakSet();
          const hook = win => {
            try {
              if (!win || hooked.has(win)) {
                return;
              }
              hooked.add(win);
              patch(win);
              win.addEventListener("DOMContentLoaded", () => patch(win), true);
              win.addEventListener("load", () => patch(win), true);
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
          context.callOnClose({
            close() {
              try {
                Services.obs.removeObserver(
                  observer,
                  "chrome-document-global-created"
                );
              } catch (e) {}
            },
          });
        },
        async trackSidebarWidth() {
          const update = win => {
            try {
              const tabmail = win.document.getElementById("tabmail");
              const about = tabmail?.currentAbout3Pane;
              // Where the message list starts = where the sidebar column ends.
              const pane =
                about?.document.getElementById("threadPane") ||
                about?.document.getElementById("folderPane");
              const browser = tabmail?.currentTabInfo?.chromeBrowser;
              if (!pane || !browser) {
                return;
              }
              const isList = pane.id == "threadPane";
              const right =
                browser.getBoundingClientRect().left +
                (isList
                  ? pane.getBoundingClientRect().left
                  : pane.getBoundingClientRect().right);
              if (right > 100) {
                win.document.documentElement.style.setProperty(
                  "--sp-sidebar-w",
                  Math.round(right) + "px"
                );
              }
            } catch (e) {}
          };
          const timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
          timer.initWithCallback(
            {
              notify() {
                for (const win of Services.wm.getEnumerator("mail:3pane")) {
                  update(win);
                }
              },
            },
            300,
            Ci.nsITimer.TYPE_REPEATING_SLACK
          );
          context.callOnClose({
            close() {
              timer.cancel();
            },
          });
        },
        async openInboxOnAccountClick() {
          // about:3pane fires "folderURIChanged" (detail = folder URI) every
          // time the selected folder changes. If it is an account root,
          // select that account's Inbox instead.
          const onFolder = event => {
            try {
              const win = event.currentTarget;
              const uri = event.detail;
              if (!uri || !win.location.href.startsWith("about:3pane")) {
                return;
              }
              const folder = MailServices.folderLookup.getFolderForURL(uri);
              if (!folder || !folder.isServer) {
                return;
              }
              const inbox = folder.getFolderWithFlags(Ci.nsMsgFolderFlags.Inbox);
              if (inbox) {
                win.displayFolder(inbox.URI);
              }
            } catch (e) {
              console.error("Spark 2 Extras: account to inbox failed", e);
            }
          };
          const hooked = new WeakSet();
          const refs = [];
          const hook = win => {
            try {
              if (!win || hooked.has(win)) {
                return;
              }
              win.addEventListener("folderURIChanged", onFolder);
              hooked.add(win);
              refs.push(new WeakRef(win));
            } catch (e) {}
          };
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
          context.callOnClose({
            close() {
              try {
                Services.obs.removeObserver(
                  observer,
                  "chrome-document-global-created"
                );
              } catch (e) {}
              for (const ref of refs) {
                try {
                  ref.deref()?.removeEventListener("folderURIChanged", onFolder);
                } catch (e) {}
              }
            },
          });
        },
        async tagPopup() {
          // Press T (list, message or thread selected): a small box with a
          // text field. Type a tag, pick from the existing ones (nested tags
          // are written Parent/Child), Enter applies it. Tags already on the
          // selection are shown as chips with an X.
          const NS = "http://www.w3.org/1999/xhtml";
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
              tags = tags.slice(0, 8);
              items = tags.map(t => ({ name: t.tag, color: t.color }));
              const exact = allTags().some(t => t.tag.toLowerCase() == ql);
              if (q && !exact) {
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
                console.error("Spark 2 Extras: tag failed", e);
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
                (event.key != "t" && event.key != "T")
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
              console.error("Spark 2 Extras: tag popup failed", e);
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
          context.callOnClose({
            close() {
              try {
                Services.obs.removeObserver(observer, "chrome-document-global-created");
              } catch (e) {}
              for (const ref of refs) {
                try {
                  ref.deref()?.removeEventListener("keydown", onKey, true);
                } catch (e) {}
              }
            },
          });
        },
        async detailsToggle() {
          // A small "Details" link in the message header. Thunderbird's
          // "Show all headers" (mail.show_headers = 2) dumps every raw header
          // (Received, X-Mozilla-Status ...) under the sender. Keep the normal
          // short view (1) and let this link switch to all headers and back.
          const NS = "http://www.w3.org/1999/xhtml";
          const PREF = "mail.show_headers";
          const hooked = new WeakSet();
          const setups = [];
          const label = () => (Services.prefs.getIntPref(PREF, 1) == 2 ? "Hide details" : "Details");
          const setup = win => {
            try {
              const doc = win.document;
              const row = doc.getElementById("headerSubjectSecurityContainer");
              if (!row || doc.getElementById("spDetails")) {
                return;
              }
              const style = doc.createElementNS(NS, "style");
              style.id = "spDetailsStyle";
              style.textContent = `
                #spDetails {
                  margin-inline-start: auto; flex: none; align-self: center;
                  background: none; border: none; padding: 2px 8px; border-radius: 6px;
                  font: inherit; font-size: 0.9rem; cursor: pointer;
                  color: light-dark(#1f7aff, #5aa2ff);
                }
                #spDetails:hover { background: light-dark(rgba(31,122,255,.1), rgba(90,162,255,.15)); }
              `;
              doc.documentElement.appendChild(style);
              const btn = doc.createElementNS(NS, "button");
              btn.id = "spDetails";
              btn.type = "button";
              btn.textContent = label();
              btn.addEventListener("click", () => {
                const on = Services.prefs.getIntPref(PREF, 1) == 2;
                Services.prefs.setIntPref(PREF, on ? 1 : 2);
              });
              row.appendChild(btn);
              const obs = {
                observe() {
                  try {
                    btn.textContent = label();
                  } catch (e) {}
                },
              };
              Services.prefs.addObserver(PREF, obs);
              const un = () => {
                try {
                  Services.prefs.removeObserver(PREF, obs);
                } catch (e) {}
              };
              win.addEventListener("unload", un, { once: true });
              setups.push(un);
            } catch (e) {
              console.error("Spark 2 Extras: details toggle failed", e);
            }
          };
          const hook = win => {
            try {
              if (!win || hooked.has(win)) {
                return;
              }
              hooked.add(win);
              if (win.document.readyState == "loading" || win.document.readyState == "uninitialized") {
                win.addEventListener("DOMContentLoaded", () => setup(win), { once: true });
              } else {
                setup(win);
              }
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
          for (const type of ["mail:3pane", "mail:messageWindow"]) {
            for (const win of Services.wm.getEnumerator(type)) {
              hookTree(win);
            }
          }
          context.callOnClose({
            close() {
              try {
                Services.obs.removeObserver(observer, "chrome-document-global-created");
              } catch (e) {}
              for (const un of setups) {
                un();
              }
            },
          });
        },
        async toggle() {
          // Two fixed themes (Spark 2 Light / Spark 2 Dark). Enabling one of
          // them changes Thunderbird only, never the macOS appearance.
          const { AddonManager } = ChromeUtils.importESModule(
            "resource://gre/modules/AddonManager.sys.mjs"
          );
          const dark = currentlyDark();
          const id = dark ? "spark2-light@local" : "spark2-dark@local";
          const addon = await AddonManager.getAddonByID(id);
          if (!addon) {
            throw new ExtensionError("Theme " + id + " is not installed");
          }
          await addon.enable();
          return dark ? "light" : "dark";
        },
      },
    };
  }
};
