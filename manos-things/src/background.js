/* Manos Things - background page.
 *
 * Shift+T (or the shortcut set in the options) opens Things' Quick Entry filled in from the email on screen or the
 * selected emails: the subject as the title, the `[Subject](mid://…)` link in the notes. Quick Entry stays open, so
 * a deadline, When date, tags or list can be added before saving. The same command is in the message list's
 * right-click menu. The key hook, opening the things:// link and the short notes live in the experiment
 * (experiments/manosThings), because a WebExtension cannot bind a bare letter or open a link of another app.
 */
"use strict";

const DEFAULTS = { shortcut: ManosShortcut.DEFAULT };
const MENU_ADD = "mth-add";

/** Every message of a MessageList (following its pages), or the array an older API returns. */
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

/** The emails in a window: the one on screen, else what is selected in the message list. */
async function messagesInWindow(windowId) {
  const [tab] = await messenger.tabs.query({ windowId, active: true });
  if (!tab || !["mail", "messageDisplay"].includes(tab.type)) {
    return null;
  }
  const shown = await allMessages(await messenger.messageDisplay.getDisplayedMessages(tab.id));
  if (shown.length === 1 || tab.type === "messageDisplay") {
    return shown;
  }
  const selected = await allMessages(await messenger.mailTabs.getSelectedMessages(tab.id));
  return selected.length ? selected : shown;
}

async function toast(windowId, text) {
  try {
    await messenger.manosThings.toast(windowId, text);
  } catch (e) {
    // The window may have closed.
  }
}

async function addToThings(windowId, messages) {
  const todo = ManosThings.todoFor(messages);
  if (!todo) {
    await toast(windowId, "No email selected");
    return;
  }
  try {
    await messenger.manosThings.openThings(ManosThings.quickEntryUrl(todo));
  } catch (e) {
    console.error("Manos Things: opening Things failed", e);
    await toast(windowId, /not installed/i.test(e?.message) ? "Things is not installed" : "Could not open Things");
    return;
  }
  if (todo.count > 1) {
    await toast(windowId, `${todo.count} emails in one Things to-do`);
  }
}

async function applySettings() {
  const stored = await messenger.storage.local.get(DEFAULTS);
  let shortcut = ManosShortcut.normalize(stored.shortcut);
  if (!shortcut) {
    console.warn("Manos Things: the stored shortcut is not a letter, using Shift+T", stored.shortcut);
    shortcut = ManosShortcut.DEFAULT;
  }
  await messenger.manosThings.setShortcut(shortcut);
  await messenger.menus.update(MENU_ADD, { title: `Add to Things… (${ManosShortcut.format(shortcut)})` });
}

messenger.menus.create({ id: MENU_ADD, title: "Add to Things… (Shift+T)", contexts: ["message_list"] });

messenger.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ADD) {
    return;
  }
  try {
    await addToThings(tab.windowId, await allMessages(info.selectedMessages));
  } catch (e) {
    console.error("Manos Things: the menu command failed", e);
    await toast(tab.windowId, "Could not open Things");
  }
});

messenger.manosThings.onKey.addListener(async windowId => {
  try {
    const messages = await messagesInWindow(windowId);
    if (messages) {
      await addToThings(windowId, messages);
    }
  } catch (e) {
    console.error("Manos Things: the shortcut failed", e);
    await toast(windowId, "Could not open Things");
  }
});

messenger.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.shortcut) {
    applySettings();
  }
});

applySettings();
