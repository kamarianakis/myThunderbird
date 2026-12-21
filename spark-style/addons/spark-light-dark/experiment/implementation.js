/* Spark Light / Dark - experiment API (runs in Thunderbird's parent process).
 * toggle(lightId, darkId) enables the other one of two theme add-ons. It changes Thunderbird only,
 * never the macOS appearance. The two themes are separate add-ons (Spark 2 Light / Spark 2 Dark). */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs"
);
var { ExtensionUtils } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionUtils.sys.mjs"
);
const { ExtensionError } = ExtensionUtils;

function currentlyDark() {
  // The window's colour scheme already reflects the active theme.
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  return !!(win && win.matchMedia("(prefers-color-scheme: dark)").matches);
}

this.sparkLightDark = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    return {
      sparkLightDark: {
        async toggle(lightId, darkId) {
          const { AddonManager } = ChromeUtils.importESModule(
            "resource://gre/modules/AddonManager.sys.mjs"
          );
          const dark = currentlyDark();
          const id = dark ? lightId : darkId;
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
