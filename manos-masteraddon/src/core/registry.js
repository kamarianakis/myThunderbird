/* Where module background parts register themselves.
 *
 * A module that needs the WebExtension APIs (not only Thunderbird's parent process) ships modules/<id>/background.js,
 * listed in its module.json under "backgroundScripts". That file assigns an object to ManosBackground.<id>:
 *
 *   ManosBackground.<id> = (() => {
 *     ...private state and helpers (this is a closure; nothing leaks into the page's global scope)...
 *     return { async start(opts) { ...add listeners... }, async stop() { ...remove them... } };
 *   })();
 *
 * background.js calls start(opts) with the module's settings when it is enabled and stop() when it is switched off
 * or its settings change, exactly as it does for the parent-process part (parent.js).
 */
"use strict";

var ManosBackground = {};
