/* Link formats. Loaded by the background page (as ManosLink) and by the tests (as a CommonJS module). */
"use strict";

(function (root) {
  /**
   * A link to one email: `mid://` plus its Message-ID, percent-encoded.
   *
   * Betterbird's own "Copy Message Link" gives `mid:<id>`, and since a Message-ID looks like `something@host`,
   * apps such as Things take everything after `mid:` for an email address. The double slash and the encoded `@`
   * make every app see one link, and dots written as %2E keep apps from taking the end (`example.com`) for a
   * web address. The Betterbird Link Helper turns it back into `mid:<id>` for Betterbird.
   */
  function midLink(messageId) {
    const id = String(messageId ?? "")
      .trim()
      .replace(/^<(.*)>$/, "$1");
    if (!id) {
      return "";
    }
    // encodeURIComponent leaves ! ' ( ) * . alone; parentheses would end a Markdown link early, and a dot lets
    // apps see a web address in the host part.
    return (
      "mid://" +
      encodeURIComponent(id).replace(/[!'()*.]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())
    );
  }

  /** `[Subject](mid://…)`, for Obsidian and other Markdown apps. */
  function markdownLink(subject, messageId) {
    const link = midLink(messageId);
    if (!link) {
      return "";
    }
    const title =
      String(subject ?? "")
        .replace(/\s+/g, " ")
        .trim() || "(no subject)";
    return `[${title.replace(/[\\[\]]/g, "\\$&")}](${link})`;
  }

  const api = { midLink, markdownLink };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ManosLink = api;
  }
})(this);
