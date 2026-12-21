/* An email's text for the event: HTML turned into plain text that keeps its links.
 *
 * Some emails have only an HTML part, and some put HTML (or styling) into their "plain text" part. bodyText()
 * picks the part to use and returns clean text: tags, styles and scripts removed, entities decoded, paragraphs
 * and line breaks kept, and every link written as "text (address)". Outlook Safe Links and Google redirect
 * links are unwrapped to the address they point to. Loaded by the background page (as ManosText) and by the
 * tests (as a CommonJS module).
 */
"use strict";

(function (root) {
  const NAMED = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
    ndash: "–", mdash: "—", hellip: "…", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“",
    rdquo: "”", bull: "•", middot: "·", euro: "€", copy: "©", reg: "®", trade: "™", deg: "°", times: "×",
    zwnj: "", zwj: "", shy: "",
  };

  function decodeEntities(text) {
    return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (all, code) => {
      if (code[0] === "#") {
        const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
      }
      const named = NAMED[code.toLowerCase()];
      return named === undefined ? all : named;
    });
  }

  /** The address a Safe Links or Google redirect link points to; any other link as it is. */
  function unwrapLink(url) {
    const u = String(url || "").trim();
    const m =
      /^https?:\/\/[a-z0-9.-]*safelinks\.protection\.outlook\.com\/.*?[?&]url=([^&\s]+)/i.exec(u) ||
      /^https?:\/\/(?:www\.)?google\.[a-z.]+\/url\?(?:.*?&)?q=([^&\s]+)/i.exec(u);
    if (m) {
      try {
        return decodeURIComponent(m[1]);
      } catch (e) {
        return u;
      }
    }
    return u;
  }

  function sameAddress(text, url) {
    const strip = s => s.toLowerCase().replace(/^(https?:\/\/|mailto:|tel:)/, "").replace(/\/$/, "");
    return strip(text) === strip(url);
  }

  /** A link as plain text: "text (address)", or just the address when the text is the address. */
  function linkText(text, href) {
    const label = text.replace(/\s+/g, " ").trim();
    const url = unwrapLink(decodeEntities(href || ""));
    if (!url || /^(#|javascript:)/i.test(url)) {
      return label;
    }
    const shown = url.replace(/^(mailto|tel):/i, "");
    if (!label || sameAddress(label, url)) {
      return shown;
    }
    return `${label} (${shown})`;
  }

  /** Whether a "plain text" part is really HTML. */
  function looksLikeHtml(text) {
    const tags = String(text).match(/<\/?(?:html|head|body|div|p|br|span|table|tr|td|a|img|font|b|i|u|strong|em|ul|ol|li|h[1-6]|style|meta)\b[^>]*>/gi);
    return !!tags && tags.length >= 2;
  }

  function htmlToText(html) {
    let s = String(html || "");
    s = s.replace(/<!--[\s\S]*?-->/g, "");
    s = s.replace(/<(head|style|script|title|xml)\b[\s\S]*?<\/\1\s*>/gi, "");
    // Links first, while their tags are still there.
    s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (all, attrs, inner) => {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const text = decodeEntities(inner.replace(/<[^>]+>/g, ""));
      return linkText(text, href ? href[1] ?? href[2] ?? href[3] : "");
    });
    s = s.replace(/<br\b[^>]*>/gi, "\n");
    s = s.replace(/<li\b[^>]*>/gi, "\n• ");
    // A <div> is a line (Gmail writes every line as one), a <p> a paragraph.
    s = s.replace(/<\/(p|tr|h[1-6]|table|ul|ol|blockquote|section|article|header|footer)\s*>/gi, "\n");
    s = s.replace(/<(p|div|h[1-6]|table|blockquote|hr)\b[^>]*>/gi, "\n");
    s = s.replace(/<\/t[dh]\s*>/gi, "  ");
    s = s.replace(/<[^>]+>/g, "");
    return tidy(decodeEntities(s));
  }

  /** Plain text tidied: "<https://…>" links unwrapped, spaces and blank lines evened out. */
  function cleanPlain(text) {
    return tidy(String(text || "").replace(/<((?:https?|mailto):[^>\s]+)>/gi, " $1"));
  }

  function tidy(text) {
    return String(text)
      .replace(/\r\n?/g, "\n")
      .replace(/[\u00a0\u2007\u202f]/g, " ")
      .replace(/[\u200b\u200c\u200d\u2060\ufeff\u00ad]/g, "")
      .replace(/https?:\/\/[a-z0-9.-]*safelinks\.protection\.outlook\.com\/\S+/gi, unwrapLink)
      .replace(/[ \t]+$/gm, "")
      .replace(/^[ \t]+(?=\S)/gm, m => (m.length > 4 ? "    " : m))
      .replace(/[ \t]{3,}/g, "  ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /**
   * The text to use from an email's inline parts ({contentType, content}): the plain text part, unless it is
   * really HTML or nearly empty next to the HTML part; otherwise the HTML part turned into text.
   */
  function bodyText(parts) {
    const plain = (parts || []).find(p => p.contentType === "text/plain");
    const html = (parts || []).find(p => p.contentType === "text/html");
    if (plain && looksLikeHtml(plain.content)) {
      return htmlToText(plain.content);
    }
    if (plain && (!html || plain.content.trim().length >= 40)) {
      return cleanPlain(plain.content);
    }
    return html ? htmlToText(html.content) : cleanPlain(plain ? plain.content : "");
  }

  const api = { bodyText, htmlToText, cleanPlain, unwrapLink, looksLikeHtml, decodeEntities };
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ManosText = api;
  }
})(this);
