/* Manos-Conversation (abgeleitet von NovaBird-Conversation 0.15.4.2, MIT) – reine Logik zum Gruppieren (ohne Browser-API, getestet mit node). */
"use strict";

const SUBJECT_PREFIX = /^\s*(re|aw|antw|wg|fw|fwd|sv|vs|tr|rv)(\[\d+\])?\s*:\s*/i;

function normalizeSubject(subject) {
  let text = String(subject ?? "").trim();
  for (;;) {
    const next = text.replace(SUBJECT_PREFIX, "");
    if (next === text) break;
    text = next;
  }
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

// Message-IDs aus References / In-Reply-To (Werte oder Liste von Werten), ohne spitze Klammern.
function parseIds(values) {
  const out = [];
  for (const value of [].concat(values ?? [])) {
    for (const m of String(value).matchAll(/<([^<>\s]+)>/g)) out.push(m[1]);
  }
  return out;
}

const SKIP_FOLDER_TYPES = ["trash", "junk"];

/*
 * candidates: [{ id, mid, refs: [mid…], subjectKey, date, folderType }]
 * Liefert die Kandidaten der Konversation von `targetId`, ohne Duplikate (gleiche Message-ID in mehreren Ordnern).
 */
const FALLBACK_DAYS = 30;

// E-Mail-Adressen aus "Name <a@b>" oder "a@b" (klein geschrieben)
function addressesOf(values) {
  const out = new Set();
  for (const value of [].concat(values ?? [])) {
    for (const m of String(value).matchAll(/[^\s<>,;"']+@[^\s<>,;"']+/g)) out.add(m[0].toLowerCase());
  }
  return out;
}

/*
 * keepJunk: Nachrichten im Spam-Ordner bleiben im Faden, wenn die Antwortkette (References) sie mit dem Faden verbindet; wer nur
 *           denselben Betreff hat, bleibt draußen. Papierkorb bleibt immer draußen.
 * fallback: off = nur Antwortketten, subject = ohne Kette alle mit gleichem Betreff (üblich),
 *           smart = wie subject, aber nur innerhalb von fallbackDays Tagen und (fallbackPeople) mit gemeinsamem Beteiligten.
 */
function groupConversation(targetId, candidates, { fallback = "subject", fallbackDays = FALLBACK_DAYS, fallbackPeople = true, keepJunk = false } = {}) {
  const target = candidates.find(c => c.id === targetId);
  if (!target) return [];

  const parent = new Map();
  const find = key => {
    if (!parent.has(key)) parent.set(key, key);
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(key) !== root) {
      const next = parent.get(key);
      parent.set(key, root);
      key = next;
    }
    return root;
  };
  const union = (a, b) => parent.set(find(a), find(b));

  for (const c of candidates) {
    find(c.mid);
    for (const ref of c.refs) union(c.mid, ref);
  }
  const root = find(target.mid);
  let group = candidates.filter(c => find(c.mid) === root);
  const chainIds = new Set(group.map(c => c.id)); // durch die Kette verbunden (vor dem Betreff-Ersatz)

  if (fallback !== "off" && new Set(group.map(c => c.mid)).size < 2 && target.subjectKey) {
    if (fallback === "smart") {
      const limit = fallbackDays * 86400000;
      const mine = new Set(target.people ?? []);
      group = candidates.filter(c => c.id === targetId || (
        c.subjectKey === target.subjectKey &&
        Math.abs(c.date - target.date) <= limit &&
        (!fallbackPeople || (c.people ?? []).some(a => mine.has(a)))));
    } else {
      group = candidates.filter(c => c.subjectKey === target.subjectKey);
    }
  }

  const byMid = new Map();
  const rank = c => (c.id === targetId ? 0 : SKIP_FOLDER_TYPES.includes(c.folderType) ? 2 : 1);
  for (const c of group) {
    const keptJunk = keepJunk && c.folderType === "junk" && chainIds.has(c.id);
    if (SKIP_FOLDER_TYPES.includes(c.folderType) && c.id !== targetId && !keptJunk) continue;
    const have = byMid.get(c.mid);
    if (!have || rank(c) < rank(have)) byMid.set(c.mid, c);
  }
  return [...byMid.values()].sort((a, b) => a.date - b.date || a.id - b.id);
}

/*
 * messages: aufsteigend nach Datum sortiert, mit .id und .read. Ungelesene sind immer aufgeklappt.
 * mode: latest = nur die neueste, latestPrev = neueste und die davor, all = alle.
 */
function pickExpanded(messages, mode) {
  const open = new Set();
  const n = messages.length;
  if (!n) return open;
  if (mode === "all") return new Set(messages.map(m => m.id));
  open.add(messages[n - 1].id);
  if (mode === "latestPrev" && n > 1) open.add(messages[n - 2].id);
  for (const m of messages) if (!m.read) open.add(m.id);
  return open;
}

// Gloda/Suche: eine Kopie je Message-ID (items: { id, mid, folderType }); die gewählte Nachricht zuerst, Papierkorb/Spam zuletzt
function dedupeByMid(items, targetId) {
  const best = new Map();
  const rank = r => (r.id === targetId ? 0 : SKIP_FOLDER_TYPES.includes(r.folderType) ? 2 : 1);
  for (const r of items) {
    const have = best.get(r.mid);
    if (!have || rank(r) < rank(have)) best.set(r.mid, r);
  }
  return items.filter(r => best.get(r.mid) === r);
}

/**
 * Zwischengespeicherte Konversation für eine andere Nachricht desselben Fadens: die Auswahl auf diese Nachricht setzen.
 * Der Speicher gilt für alle Nachrichten der Konversation; ohne das bliebe die zuerst gesuchte markiert und aufgeklappt
 * (Issue #6: Inhalt „klebt“ beim Wechsel innerhalb eines Fadens). Schlüssel der Ansicht sind Nachrichten-IDs; keyOf(id) darf für andere Schlüsselarten
 * einen Schlüssel zur Nachrichten-ID liefern (hier unbenutzt).
 */
function selectIn(entry, shownId, keyOf = () => null) {
  if (!entry || entry.selectedKey === shownId) return entry;
  const has = key => key != null && entry.messages.some(m => m.id === key);
  const key = has(shownId) ? shownId : keyOf(shownId);
  return has(key) && key !== entry.selectedKey ? { ...entry, selectedKey: key } : entry;
}

if (typeof module !== "undefined") {
  module.exports = { dedupeByMid, normalizeSubject, parseIds, addressesOf, groupConversation, pickExpanded, selectIn, SKIP_FOLDER_TYPES };
}
