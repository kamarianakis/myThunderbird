/* Manos module "sidebarWidth".
 * Moved from Spark 2 Extras 1.10 (trackSidebarWidth). Publishes --sp-sidebar-w on the main window.
 * Runs inside Thunderbird's parent process; loaded by experiment/manos/implementation.js.
 * start({ context, opts }): context.callOnClose() registers cleanup that stop() runs.
 */
ManosModules.sidebarWidth = {
  async start({ context, opts }) {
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
            Math.max(100, Number(opts.intervalMs) || 300),
            Ci.nsITimer.TYPE_REPEATING_SLACK
          );
          context.callOnClose({
            close() {
              timer.cancel();
            },
          });
  },
};
