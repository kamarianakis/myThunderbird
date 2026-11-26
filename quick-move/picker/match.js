/* Folder matching for Quick Move. Pure functions, no browser APIs, so it can
 * be unit tested with `deno test`.
 *
 * A folder entry looks like:
 *   { id, name, path: "Projects/2026", account: "Work", ... }
 * The query is split on spaces; every word must match somewhere (folder name,
 * parent path or account name). Accents and case are ignored (Greek too).
 */
(function (root) {
  "use strict";

  function norm(str) {
    let out = "";
    for (const ch of String(str)) {
      const n = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      out += n.length === 1 ? n : ch.toLowerCase().charAt(0) || ch;
    }
    return out;
  }

  function isWordStart(text, index) {
    return index === 0 || /[\s\-_./\\]/.test(text.charAt(index - 1));
  }

  // Indexes of a fuzzy subsequence match, or null.
  function subsequence(token, text) {
    const idx = [];
    let from = 0;
    for (const ch of token) {
      const at = text.indexOf(ch, from);
      if (at < 0) {
        return null;
      }
      idx.push(at);
      from = at + 1;
    }
    return idx;
  }

  function prepare(entry) {
    return {
      ...entry,
      nName: norm(entry.name),
      nPath: norm(entry.path || ""),
      nParent: norm((entry.path || "").split("/").slice(0, -1).join("/")),
      nAccount: norm(entry.account || ""),
    };
  }

  // Score of one token against one prepared entry; -1 when it does not match.
  function scoreToken(token, e) {
    let best = -1;
    const bump = s => {
      if (s > best) {
        best = s;
      }
    };

    if (e.nName === token) {
      bump(1000);
    }
    if (e.nName.startsWith(token)) {
      bump(800);
    }
    let at = e.nName.indexOf(token);
    while (at >= 0) {
      bump(isWordStart(e.nName, at) ? 600 : 400);
      at = e.nName.indexOf(token, at + 1);
    }

    // A typed path such as "projects/2026" matches the whole folder path.
    if (token.includes("/") && e.nPath.includes(token)) {
      bump(e.nPath.startsWith(token) ? 900 : 700);
    }

    if (e.nParent.includes(token)) {
      bump(isWordStart(e.nParent, e.nParent.indexOf(token)) ? 250 : 150);
    }
    if (e.nAccount.startsWith(token)) {
      bump(120);
    } else if (e.nAccount.includes(token)) {
      bump(80);
    }

    if (best < 0) {
      const sub = subsequence(token, e.nName);
      if (sub) {
        const span = sub[sub.length - 1] - sub[0] + 1;
        bump(Math.max(20, 100 - (span - token.length) * 8));
      } else if (subsequence(token, e.nParent)) {
        bump(30);
      } else if (token.includes("/") && subsequence(token, e.nPath)) {
        bump(40);
      }
    }
    return best;
  }

  // Positions in entry.name that should be highlighted for these tokens.
  function highlight(entry, tokens) {
    const nName = norm(entry.name);
    const marks = new Set();
    for (const token of tokens) {
      const at = nName.indexOf(token);
      if (at >= 0) {
        for (let i = 0; i < token.length; i++) {
          marks.add(at + i);
        }
      } else {
        const sub = subsequence(token, nName);
        if (sub) {
          sub.forEach(i => marks.add(i));
        }
      }
    }
    return marks;
  }

  /**
   * @param {Array} entries folder entries
   * @param {string} query what the user typed
   * @param {string[]} recentIds most recently used folder ids, newest first
   * @returns {Array<{entry, score, marks:Set<number>}>}
   */
  function search(entries, query, recentIds = []) {
    const tokens = norm(query).split(/\s+/).filter(Boolean);
    const recentRank = new Map(recentIds.map((id, i) => [id, i]));
    const prepared = entries.map(prepare);

    if (tokens.length === 0) {
      const recent = prepared
        .filter(e => recentRank.has(e.id))
        .sort((a, b) => recentRank.get(a.id) - recentRank.get(b.id));
      const rest = prepared.filter(e => !recentRank.has(e.id));
      return [...recent, ...rest].map(entry => ({
        entry,
        score: 0,
        marks: new Set(),
      }));
    }

    const results = [];
    for (const e of prepared) {
      let total = 0;
      let ok = true;
      for (const token of tokens) {
        const s = scoreToken(token, e);
        if (s < 0) {
          ok = false;
          break;
        }
        total += s;
      }
      if (!ok) {
        continue;
      }
      // Gentle tie-breakers: recently used first, then shallow/short paths.
      if (recentRank.has(e.id)) {
        total += Math.max(0, 60 - recentRank.get(e.id) * 3);
      }
      total -= Math.min(30, (e.path || "").length * 0.2);
      results.push({ entry: e, score: total, marks: highlight(e, tokens) });
    }
    results.sort(
      (a, b) =>
        b.score - a.score || a.entry.name.localeCompare(b.entry.name)
    );
    return results;
  }

  const api = { norm, search, scoreToken, prepare };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.QuickMoveMatch = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
