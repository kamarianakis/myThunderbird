/* The shortcut: one letter with any of Control, Option, Shift and Command. Loaded by the background page and the
 * options page (as ManosShortcut) and by the tests (as a CommonJS module). */
"use strict";

(function (root) {
  const DEFAULT = Object.freeze({ key: "t", ctrl: false, alt: false, shift: true, meta: false });

  // Keys the other Manos add-ons (and Betterbird's archive key) already use. Both would run, so the options page
  // warns about them.
  const TAKEN = [
    [{ key: "a" }, "Betterbird's Archive"],
    [{ key: "e" }, "Manos Event (new event)"],
    [{ key: "e", shift: true }, "Manos Event (new task)"],
    [{ key: "l" }, "Manos Copy Link (Markdown link)"],
    [{ key: "l", shift: true }, "Manos Copy Link (link)"],
    [{ key: "l", alt: true }, "the light/dark toggle"],
    [{ key: "m" }, "Quick Move"],
    [{ key: "m", shift: true }, "Quick Move"],
    [{ key: "t" }, "the tag popup"],
  ];

  /** A clean shortcut object, or null when there is no single letter a to z. */
  function normalize(shortcut) {
    const key = String(shortcut?.key ?? "")
      .trim()
      .toLowerCase();
    if (!/^[a-z]$/.test(key)) {
      return null;
    }
    return { key, ctrl: !!shortcut.ctrl, alt: !!shortcut.alt, shift: !!shortcut.shift, meta: !!shortcut.meta };
  }

  function same(a, b) {
    const x = normalize(a);
    const y = normalize(b);
    return !!x && !!y && ["key", "ctrl", "alt", "shift", "meta"].every(k => x[k] === y[k]);
  }

  /** "Shift+T", "Control+Option+T": the Mac names, in the Mac's order (⌃ ⌥ ⇧ ⌘). */
  function format(shortcut) {
    const s = normalize(shortcut);
    if (!s) {
      return "";
    }
    const parts = [];
    if (s.ctrl) parts.push("Control");
    if (s.alt) parts.push("Option");
    if (s.shift) parts.push("Shift");
    if (s.meta) parts.push("Command");
    parts.push(s.key.toUpperCase());
    return parts.join("+");
  }

  /**
   * The shortcut a keydown event makes, or null when its key is not a letter (a lone modifier, Tab, a digit).
   * Uses the physical key (event.code), so it works with a Greek layout and with Option, which changes event.key.
   */
  function fromEvent(event) {
    const m = /^Key([A-Z])$/.exec(event?.code || "");
    if (!m) {
      return null;
    }
    return normalize({
      key: m[1],
      ctrl: event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      meta: event.metaKey,
    });
  }

  /** What else uses this shortcut, or "". */
  function conflict(shortcut) {
    const hit = TAKEN.find(([taken]) => same(taken, shortcut));
    return hit ? hit[1] : "";
  }

  const api = { DEFAULT, normalize, same, format, fromEvent, conflict };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ManosShortcut = api;
  }
})(this);
