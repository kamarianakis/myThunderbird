/* Spark Account Inbox - experiment API (runs in Thunderbird's parent process).
 * start(opts) hooks the feature with the user's preferences, stop() removes everything it added.
 * The background page calls them again whenever a preference changes, so no restart is needed. */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { MailServices } = ChromeUtils.importESModule(
  "resource:///modules/MailServices.sys.mjs"
);

this.sparkAccountInbox = class extends ExtensionCommon.ExtensionAPI {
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
      sparkAccountInbox: {
        async start(opts) {
          stopAll();
          opts = opts || {};
          const excluded = new Set(Array.isArray(opts.excluded) ? opts.excluded : []);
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
              if (!folder || !folder.isServer || excluded.has(MailServices.accounts.findAccountForServer(folder.server)?.key)) {
                return;
              }
              const inbox = folder.getFolderWithFlags(Ci.nsMsgFolderFlags.Inbox);
              if (inbox) {
                win.displayFolder(inbox.URI);
              }
            } catch (e) {
              console.error("Spark Account Inbox: account to inbox failed", e);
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
          onStop({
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
        async stop() {
          stopAll();
        },
      },
    };
  }
};
