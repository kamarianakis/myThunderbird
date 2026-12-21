/* Manos Copy Link - background page.
 *
 * L (or the letter set in the options) copies Markdown links with the subject for the email on screen or the
 * selected emails; Shift+L copies just the links. The same two commands are in the message list's
 * right-click menu. The key hook, the clipboard and the short confirmation live in the experiment
 * (experiments/copyLink), because a WebExtension cannot bind a bare letter.
 */
"use strict";

const DEFAULTS = { key: "l" };
const MENU_LINK = "mcl-link";
const MENU_MARKDOWN = "mcl-markdown";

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

/** The emails L links to in a window: the one on screen, else what is selected in the message list. */
async function messagesInWindow(windowId) {
  const [tab] = await messenger.tabs.query({ windowId, active: true });
  if (!tab || !["mail", "messageDisplay"].includes(tab.type)) {
    return [];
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
    await messenger.copyLink.toast(windowId, text);
  } catch (e) {
    // The window may have closed.
  }
}

function shorten(text, max = 60) {
  const s = String(text || "(no subject)").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

async function copyLinks(windowId, messages, markdown) {
  const usable = messages.filter(m => m && m.headerMessageId);
  const lines = usable.map(m =>
    markdown ? ManosLink.markdownLink(m.subject, m.headerMessageId) : ManosLink.midLink(m.headerMessageId)
  );
  if (!lines.length) {
    await toast(windowId, "No email selected");
    return;
  }
  await messenger.copyLink.copyText(lines.join("\n"));
  const what = markdown ? "Markdown link" : "Link";
  await toast(
    windowId,
    lines.length === 1
      ? `${what} copied: ${shorten(usable[0].subject)}`
      : `${lines.length} ${markdown ? "Markdown links" : "links"} copied`
  );
}

async function applySettings() {
  let { key } = await messenger.storage.local.get(DEFAULTS);
  try {
    await messenger.copyLink.setKey(key);
  } catch (e) {
    console.warn(`Manos Copy Link: "${key}" is not a single letter, using L`, e);
    key = "l";
    await messenger.copyLink.setKey(key);
  }
  const letter = key.toUpperCase();
  await messenger.menus.update(MENU_MARKDOWN, { title: `Copy Markdown Link (${letter})` });
  await messenger.menus.update(MENU_LINK, { title: `Copy Link to Email (Shift+${letter})` });
}

messenger.menus.create({ id: MENU_MARKDOWN, title: "Copy Markdown Link (L)", contexts: ["message_list"] });
messenger.menus.create({ id: MENU_LINK, title: "Copy Link to Email (Shift+L)", contexts: ["message_list"] });

messenger.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_LINK && info.menuItemId !== MENU_MARKDOWN) {
    return;
  }
  try {
    await copyLinks(tab.windowId, await allMessages(info.selectedMessages), info.menuItemId === MENU_MARKDOWN);
  } catch (e) {
    console.error("Manos Copy Link: copying from the menu failed", e);
    await toast(tab.windowId, "Could not copy the link");
  }
});

// The letter on its own copies Markdown links; with Shift, just the links.
messenger.copyLink.onKey.addListener(async (windowId, shift) => {
  try {
    await copyLinks(windowId, await messagesInWindow(windowId), !shift);
  } catch (e) {
    console.error("Manos Copy Link: copying with the key failed", e);
    await toast(windowId, "Could not copy the link");
  }
});

messenger.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.key) {
    applySettings();
  }
});

applySettings();
