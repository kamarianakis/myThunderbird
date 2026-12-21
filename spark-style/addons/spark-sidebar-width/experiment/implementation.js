/* Spark Sidebar Width - experiment API (runs in Thunderbird's parent process).
 * start(opts) hooks the feature with the user's preferences, stop() removes everything it added.
 * The background page calls them again whenever a preference changes, so no restart is needed. */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);

this.sparkSidebarWidth = class extends ExtensionCommon.ExtensionAPI {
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
      sparkSidebarWidth: {
        async start(opts) {
          stopAll();
          opts = opts || {};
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
            Math.max(100, Math.min(5000, Number(opts.intervalMs) || 300)),
            Ci.nsITimer.TYPE_REPEATING_SLACK
          );
          onStop({
            close() {
              timer.cancel();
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
