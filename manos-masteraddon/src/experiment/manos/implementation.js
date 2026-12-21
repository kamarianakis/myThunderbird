/* Manos - module host (experiment API, parent process).
 *
 * Each feature is a module: modules/<id>/parent.js assigns ManosModules.<id> = { start({ context, opts }), actions? }.
 * This file only loads those scripts, hands them the Thunderbird globals they use, and keeps the cleanup
 * callbacks a module registers (context.callOnClose) so a module can be stopped and restarted without
 * reloading the add-on.
 *
 * To add a module: create modules/<id>/{module.json,parent.js}; nothing in here changes.
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
var { MailE10SUtils } = ChromeUtils.importESModule("resource:///modules/MailE10SUtils.sys.mjs");
const { ExtensionError } = ExtensionUtils;

const MODULE_ID = /^[A-Za-z][A-Za-z0-9]*$/;

this.manos = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    if (this._teardown) {
      this._teardown(isAppShutdown);
    }
  }

  getAPI(context) {
    const host = "manos-" + context.extension.id.replace(/[^a-z0-9]+/gi, "-");
    const res = Services.io.getProtocolHandler("resource").QueryInterface(Ci.nsIResProtocolHandler);
    res.setSubstitution(host, context.extension.rootURI);

    // Globals the modules use (they were written for a top-level experiment script).
    const target = {
      ManosModules: {},
      ManosHost: { id: context.extension.id, rootURI: context.extension.rootURI },
      Services, Cc, Ci, Cu, ChromeUtils, MailServices, MailE10SUtils, ExtensionError, console,
    };
    const loaded = new Set();
    const running = new Map(); // id -> [cleanup objects]

    const getModule = id => {
      if (!MODULE_ID.test(id)) {
        throw new ExtensionError("Bad module id: " + id);
      }
      if (!loaded.has(id)) {
        Services.scriptloader.loadSubScriptWithOptions(`resource://${host}/modules/${id}/parent.js`, {
          target,
          ignoreCache: true,
        });
        loaded.add(id);
      }
      const mod = target.ManosModules[id];
      if (!mod) {
        throw new ExtensionError(`modules/${id}/parent.js did not define ManosModules.${id}`);
      }
      return mod;
    };

    const stopOne = async id => {
      const cleanups = running.get(id);
      if (!cleanups) {
        return;
      }
      running.delete(id);
      for (const c of cleanups.reverse()) {
        try {
          await c.close?.();
        } catch (e) {
          console.error(`Manos: cleanup of ${id} failed`, e);
        }
      }
    };

    this._teardown = async isAppShutdown => {
      if (!isAppShutdown) {
        for (const id of [...running.keys()]) {
          await stopOne(id);
        }
      }
      try {
        res.setSubstitution(host, null);
      } catch (e) {
        // already gone
      }
    };

    return {
      manos: {
        async start(moduleId, optionsJson) {
          await stopOne(moduleId); // never run a module twice
          const mod = getModule(moduleId);
          const cleanups = [];
          running.set(moduleId, cleanups);
          const ctx = { callOnClose: obj => cleanups.push(obj) };
          try {
            await mod.start({ context: ctx, opts: JSON.parse(optionsJson) });
          } catch (e) {
            await stopOne(moduleId); // undo whatever was hooked before the failure
            throw new ExtensionError(String(e?.message || e));
          }
        },

        async stop(moduleId) {
          await stopOne(moduleId);
        },

        async action(moduleId, name, optionsJson) {
          const fn = getModule(moduleId).actions?.[name];
          if (typeof fn !== "function") {
            throw new ExtensionError(`No action ${moduleId}.${name}`);
          }
          return fn({ opts: JSON.parse(optionsJson) });
        },
      },
    };
  }
};
