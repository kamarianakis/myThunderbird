/* The Things to-do for one or more emails, and the things:// link that opens Quick Entry with it. Loaded by the
 * background page (as ManosThings) and by the tests (as a CommonJS module). Needs ManosLink (link.js). */
"use strict";

(function (root) {
  const Link = root.ManosLink || (typeof require === "function" ? require("./link.js") : null);

  // Things cuts notes at 10,000 characters.
  const NOTES_MAX = 10000;

  // Reply and forward prefixes, also stacked ("Re: Fwd: …") or numbered ("Re[2]: …"): English, German, Nordic,
  // Dutch, and the Greek ones Outlook writes (ΑΠ, ΣΧΕΤ, ΠΡΘ).
  const PREFIX = /^\s*(?:(?:re|fw|fwd|aw|wg|sv|vs|antw|απ|σχετ|πρθ|προωθ\p{L}*)\s*(?:\[\d+\])?\s*[:：]\s*)+/iu;

  /** The subject without reply/forward prefixes and extra spaces, or "(no subject)". */
  function cleanSubject(subject) {
    const s = String(subject ?? "")
      .replace(/\s+/g, " ")
      .trim();
    return s.replace(PREFIX, "").trim() || s || "(no subject)";
  }

  /**
   * { title, notes } for the emails: the first email's subject as the title, and in the notes the Markdown link
   * that L (Manos Copy Link) copies, one per email. Things shows `[Subject](mid://…)` as a link, which opens the
   * email in Betterbird with the Betterbird Link Helper.
   */
  function todoFor(messages) {
    const usable = (messages || []).filter(m => m && m.headerMessageId);
    if (!usable.length) {
      return null;
    }
    const lines = usable.map(m => Link.markdownLink(m.subject, m.headerMessageId)).filter(Boolean);
    let notes = "";
    for (const line of lines) {
      const next = notes ? `${notes}\n${line}` : line;
      if (next.length > NOTES_MAX) {
        break;
      }
      notes = next;
    }
    return { title: cleanSubject(usable[0].subject), notes, count: usable.length };
  }

  /**
   * things:///add?title=…&notes=…&show-quick-entry=true. With show-quick-entry Things saves nothing: it opens
   * Quick Entry filled in and waits, so a When date, a deadline, tags or a list can be added before saving.
   * Things wants spaces as %20, not +, which encodeURIComponent gives.
   */
  function quickEntryUrl(todo) {
    const params = [`title=${encodeURIComponent(todo.title)}`];
    if (todo.notes) {
      params.push(`notes=${encodeURIComponent(todo.notes)}`);
    }
    params.push("show-quick-entry=true");
    return `things:///add?${params.join("&")}`;
  }

  const api = { cleanSubject, todoFor, quickEntryUrl, NOTES_MAX };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ManosThings = api;
  }
})(this);
