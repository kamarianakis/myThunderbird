function currentlyDark() {
  // The window's colour scheme already reflects the active theme.
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  return !!(win && win.matchMedia("(prefers-color-scheme: dark)").matches);
}

/** Compare dotted version strings numerically: negative if a < b. */
function cmpVersion(a, b) {
  const x = String(a).split(".").map(Number);
  const y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) {
      return d;
    }
  }
  return 0;
}

/** Copy a file shipped inside the add-on (jar or unpacked) to a temporary file and return it. */
function extractBundled(path) {
  const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
  const tmp = FileUtils.getFile("TmpD", [path.split("/").pop()]);
  tmp.createUnique(Ci.nsIFile.NORMAL_FILE_TYPE, 0o600);
  const root = ManosHost.rootURI;
  if (root.schemeIs("jar")) {
    const jar = root.QueryInterface(Ci.nsIJARURI).JARFile.QueryInterface(Ci.nsIFileURL).file;
    const zip = Cc["@mozilla.org/libjar/zip-reader;1"].createInstance(Ci.nsIZipReader);
    zip.open(jar);
    try {
      zip.extract(path, tmp);
    } finally {
      zip.close();
    }
  } else {
    const src = root.QueryInterface(Ci.nsIFileURL).file.clone();
    for (const part of path.split("/")) {
      src.append(part);
    }
    tmp.remove(false);
    src.copyTo(tmp.parent, tmp.leafName);
  }
  return tmp;
}

/* Manos module "lightDark".
 * Adapted from Spark 2 Extras 1.10 (toggle). Swaps between two single-variant theme add-ons.
 *
 * Why not Thunderbird's appearance prefs: browser.theme.toolbar-theme / content-theme are only written
 * by the theme loader. A theme that has a dark variant gets it from the macOS appearance alone, and
 * nothing inside Thunderbird can force it. Two separate themes (Manos Light / Manos Dark) can be switched.
 *
 * Runs inside Thunderbird's parent process; loaded by experiment/manos/implementation.js.
 */
ManosModules.lightDark = {
  async start({ context, opts }) {
    // Nothing to hook: the toolbar button and the command (Alt+L by default) call actions.toggle.
    void context; void opts;
  },
  actions: {
    // Flip between light and dark. Returns "light" or "dark" (the look it switched to).
    async toggle({ opts }) {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const dark = currentlyDark();
      const id = dark ? opts.lightTheme : opts.darkTheme;
      const addon = await AddonManager.getAddonByID(id);
      if (!addon) {
        throw new Error("Theme " + id + " is not installed");
      }
      await addon.enable();
      return dark ? "light" : "dark";
    },

    // Install, or update to the bundled version, the two themes that ship inside Manos (themes/manos-light.xpi,
    // themes/manos-dark.xpi). Installing must not change the look: if Thunderbird switches to a new theme, the previous one is restored.
    async installThemes() {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const before = (await AddonManager.getAddonsByTypes(["theme"])).find(a => a.isActive);
      const done = [];
      for (const [id, file] of [["manos-light@local", "manos-light.xpi"], ["manos-dark@local", "manos-dark.xpi"]]) {
        const existing = await AddonManager.getAddonByID(id);
        const xpi = extractBundled("themes/" + file);
        try {
          const install = await AddonManager.getInstallForFile(xpi, "application/x-xpinstall");
          if (existing && cmpVersion(existing.version, install.version) >= 0) {
            done.push(`${id} (already up to date)`);
            continue;
          }
          await new Promise((resolve, reject) => {
            const fail = () => reject(new Error(`Installing ${id} failed (error ${install.error}). Is xpinstall.signatures.required set to false?`));
            install.addListener({
              onInstallEnded: () => resolve(),
              onInstallFailed: fail,
              onDownloadFailed: fail,
              onInstallCancelled: fail,
            });
            install.install();
          });
          done.push(existing ? `${id} (updated to ${install.version})` : id);
        } finally {
          try {
            xpi.remove(false);
          } catch (e) {
            // temporary file; the system cleans it up
          }
        }
      }
      if (before && !(await AddonManager.getAddonsByTypes(["theme"])).find(a => a.isActive && a.id === before.id)) {
        await before.enable();
      }
      return done;
    },
  },
};
