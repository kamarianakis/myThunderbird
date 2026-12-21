/* Manos module "accountInbox".
 * Moved unchanged from Spark 2 Extras 1.10 (openInboxOnAccountClick).
 * Runs inside Thunderbird's parent process; loaded by experiment/manos/implementation.js.
 * start({ context, opts }): context.callOnClose() registers cleanup that stop() runs.
 */
ManosModules.accountInbox = {
  async start({ context, opts }) {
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
};
