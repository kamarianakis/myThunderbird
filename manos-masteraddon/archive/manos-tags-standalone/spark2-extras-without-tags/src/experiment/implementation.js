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
