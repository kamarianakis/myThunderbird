/* Spark Thread Messages - experiment API (runs in Thunderbird's parent process).
 * start(opts) hooks the feature with the user's preferences, stop() removes everything it added.
 * The background page calls them again whenever a preference changes, so no restart is needed. */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { MailE10SUtils } = ChromeUtils.importESModule(
  "resource:///modules/MailE10SUtils.sys.mjs"
);
var { MsgHdrToMimeMessage } = ChromeUtils.importESModule(
  "resource:///modules/gloda/MimeMessage.sys.mjs"
);
var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

this.sparkThreadMessages = class extends ExtensionCommon.ExtensionAPI {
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
      sparkThreadMessages: {
        async start(opts) {
          stopAll();
          opts = opts || {};
          // Clicking a thread shows every message as a card (newest first):
          // a header (sender, subject, To, date) and the real message below it
          // (HTML, images, links), in one scrolling column.
          const MAX_FULL = Math.max(1, Math.min(200, Number(opts.maxMessages) || 40));
          const COLLAPSE_QUOTES = opts.collapseQuotes !== false;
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
                console.error("Spark Thread Messages: quote fold failed", e);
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
                  if (COLLAPSE_QUOTES) {
                    setupQuote(d);
                  }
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
            const EAGER = Math.max(1, Math.min(20, Number(opts.eagerLoad) || 3));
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
                  console.error("Spark Thread Messages: message failed", e);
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
          let stopped = false;
          const patched = [];
          const patch = win => {
            try {
              const gms = win.gMessageSummary;
              if (stopped || !gms || gms.__spFull) {
                return;
              }
              gms.__spFull = true;
              gms.__spOrig = { summarize: gms.summarize, clear: gms.clear };
              patched.push(new WeakRef(win));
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
                  console.error("Spark Thread Messages: conversation failed", e);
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
          onStop({
            close() {
              stopped = true;
              try {
                Services.obs.removeObserver(
                  observer,
                  "chrome-document-global-created"
                );
              } catch (e) {}
              // Put Thunderbird's own thread summary back.
              for (const ref of patched) {
                try {
                  const win = ref.deref();
                  const gms = win?.gMessageSummary;
                  if (gms?.__spOrig) {
                    gms.summarize = gms.__spOrig.summarize;
                    gms.clear = gms.__spOrig.clear;
                    delete gms.__spOrig;
                    delete gms.__spFull;
                    clearConv(win);
                  }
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
