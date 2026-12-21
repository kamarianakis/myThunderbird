/* Manos Event - background page.
 *
 * E (or the letter set in the options) opens Betterbird's New Event window for the email on screen, filled in:
 * the subject as title, a link back to the email and its text as description, and the date and time found by
 * dates.js (Greek and European formats). Shift+E does the same for a task. If dates.js finds nothing, the
 * experiment falls back to Betterbird's own (English) date detection. Selecting text in the email first limits
 * the search to that text. Both commands are also in the message list's right-click menu.
 */
"use strict";

const DEFAULTS = { key: "e", calendarId: "", description: "link", location: "link", dateOrder: "dmy" };
const MENU_EVENT = "mev-event";
const MENU_TASK = "mev-task";
const MAX_BODY = 4000;

async function allMessages(list) {
  if (!list) {
    return [];
  }
  if (Array.isArray(list)) {
    return list;
  }
  let messages = list.messages || [];
  let page = list;
  while (page.id) {
    page = await messenger.messages.continueList(page.id);
    messages = messages.concat(page.messages);
  }
  return messages;
}

/** The email the key acts on: the one on screen, else the first selected one. */
async function messageInWindow(windowId) {
  const [tab] = await messenger.tabs.query({ windowId, active: true });
  if (!tab || !["mail", "messageDisplay"].includes(tab.type)) {
    return null;
  }
  const shown = await allMessages(await messenger.messageDisplay.getDisplayedMessages(tab.id));
  if (shown.length === 1 || tab.type === "messageDisplay") {
    return shown[0] || null;
  }
  const selected = await allMessages(await messenger.mailTabs.getSelectedMessages(tab.id));
  return selected[0] || shown[0] || null;
}

/** The email's text, without HTML; links kept as "text (address)" (see text.js). */
async function bodyText(messageId) {
  return ManosText.bodyText(await messenger.messages.listInlineTextParts(messageId));
}

function isForwarded(subject) {
  return /^\s*(fw|fwd|πρθ|προωθ\w*)\s*:/i.test(subject || "");
}

/** "Name (address)" from "Name <address>". */
function sender(author) {
  const s = String(author || "").trim();
  const m = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(s);
  if (m) {
    return m[1].trim() ? `${m[1].trim()} (${m[2].trim()})` : m[2].trim();
  }
  return s;
}

/** "Mon 21 Dec 2026, 19:04" */
function when(date) {
  return new Date(date).toLocaleString("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

/** The text up to a standard signature line ("-- "). */
function withoutSignature(text) {
  const i = text.search(/\n-- ?\n/);
  return i >= 0 ? text.slice(0, i) : text;
}

/**
 * The description. By default only the subject and, on its own line, the link to the email:
 *
 *   Subject
 *   mid://…
 *
 * Short, because Fantastical 2 shows no notes at all when they are long. Not Markdown ("[Subject](mid://…)"):
 * calendar apps show that as plain characters, while a link on its own line is made clickable by Google
 * Calendar, Fantastical and Apple Calendar.
 *
 * With the "full" option: a few labelled lines, then the email's text.
 *
 *   Open the email: mid://…
 *   From: Name (address)
 *   Sent: Mon 21 Dec 2026, 19:04
 *   As written in the email: 13th January at 3pm (UK time)
 *
 *   Message:
 *   …
 *
 * Google reads a description as HTML, where "<" and ">" would make text vanish, so they become ‹ and ›.
 */
/**
 * The Location: "Subject — mid://…", on one line. Fantastical and Google show the location right in the event,
 * where a long description may not show at all.
 */
function locationText(message) {
  const subject = String(message.subject || "").replace(/\s+/g, " ").trim() || "(no subject)";
  return `${subject} — ${ManosLink.midLink(message.headerMessageId)}`.replace(/</g, "‹").replace(/>/g, "›");
}

function describe(message, body, style, found) {
  if (style !== "full") {
    const subject = String(message.subject || "").replace(/\s+/g, " ").trim() || "(no subject)";
    return `${subject}\n${ManosLink.midLink(message.headerMessageId)}`.replace(/</g, "‹").replace(/>/g, "›");
  }
  const lines = [`Open the email: ${ManosLink.midLink(message.headerMessageId)}`];
  if (message.author) {
    lines.push(`From: ${sender(message.author)}`);
  }
  if (message.date) {
    lines.push(`Sent: ${when(message.date)}`);
  }
  if (found && found.text) {
    // What the date was found from; the event window shows it converted to the user's own time zone.
    lines.push(`As written in the email: ${found.text}`);
  }
  let text = lines.join("\n");
  let b = withoutSignature(String(body || "").replace(/\r\n?/g, "\n"))
    // Control characters are not allowed in calendar text, and a server may refuse the event over them.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (b.length > MAX_BODY) {
    b = b.slice(0, MAX_BODY).trimEnd() + " …";
  }
  if (b) {
    text += "\n\nMessage:\n" + b;
  }
  return text.replace(/</g, "‹").replace(/>/g, "›");
}

async function toast(windowId, text) {
  try {
    await messenger.manosEvent.toast(windowId, text);
  } catch (e) {
    // The window may have closed.
  }
}

async function newItem(windowId, message, isEvent) {
  if (!message) {
    await toast(windowId, "No email selected");
    return;
  }
  const opts = await messenger.storage.local.get(DEFAULTS);
  let selection = "";
  try {
    selection = (await messenger.manosEvent.getSelectedText(windowId)) || "";
  } catch (e) {
    // No message pane in this window.
  }
  let body = "";
  try {
    body = await bodyText(message.id);
  } catch (e) {
    console.warn("Manos Event: could not read the email's text", e);
  }
  const now = message.date ? new Date(message.date) : new Date();
  const clean = ManosDates.stripQuoted(body, { forwarded: isForwarded(message.subject) });
  const found = selection.trim()
    ? ManosDates.guess(selection, { now, order: opts.dateOrder })
    : ManosDates.guess(`${message.subject || ""}\n${clean}`, { now, order: opts.dateOrder });

  const result = await messenger.manosEvent.openDialog(windowId, {
    messageId: message.id,
    isEvent,
    calendarId: opts.calendarId || "",
    description: describe(message, clean, opts.description, found),
    location: opts.location === "none" ? "" : locationText(message),
    text: clean,
    selection,
    marker: ManosLink.midLink(message.headerMessageId),
    guess: found ? { start: found.start, end: found.end } : null,
  });
  if (result && result.calendarMissing) {
    await toast(windowId, "The calendar set in Manos Event's options is gone or read-only: using the selected one");
  } else if (result && result.source === "none") {
    await toast(windowId, "No date found in the email: set it in the window");
  }
}

async function run(windowId, message, isEvent) {
  try {
    await newItem(windowId, message, isEvent);
  } catch (e) {
    console.error("Manos Event failed", e);
    await toast(windowId, `Could not open the ${isEvent ? "event" : "task"}: ${e.message || e}`);
  }
}

async function applySettings() {
  let { key } = await messenger.storage.local.get(DEFAULTS);
  try {
    await messenger.manosEvent.setKey(key);
  } catch (e) {
    console.warn(`Manos Event: "${key}" is not a single letter, using E`, e);
    key = "e";
    await messenger.manosEvent.setKey(key);
  }
  const letter = key.toUpperCase();
  await messenger.menus.update(MENU_EVENT, { title: `New Event from Email (${letter})` });
  await messenger.menus.update(MENU_TASK, { title: `New Task from Email (Shift+${letter})` });
}

messenger.menus.create({ id: MENU_EVENT, title: "New Event from Email (E)", contexts: ["message_list"] });
messenger.menus.create({ id: MENU_TASK, title: "New Task from Email (Shift+E)", contexts: ["message_list"] });

messenger.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_EVENT && info.menuItemId !== MENU_TASK) {
    return;
  }
  const [message] = await allMessages(info.selectedMessages);
  await run(tab.windowId, message || null, info.menuItemId === MENU_EVENT);
});

messenger.manosEvent.onKey.addListener(async (windowId, task) => {
  let message = null;
  try {
    message = await messageInWindow(windowId);
  } catch (e) {
    console.error("Manos Event: could not find the email", e);
  }
  await run(windowId, message, !task);
});

messenger.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.key) {
    applySettings();
  }
});

applySettings();
