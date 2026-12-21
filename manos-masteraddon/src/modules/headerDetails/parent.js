/* Manos module "headerDetails".
 * Moved unchanged from Spark 2 Extras 1.10 (detailsToggle).
 * Runs inside Thunderbird's parent process; loaded by experiment/manos/implementation.js.
 * start({ context, opts }): context.callOnClose() registers cleanup that stop() runs.
 */
ManosModules.headerDetails = {
  async start({ context, opts }) {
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
};
