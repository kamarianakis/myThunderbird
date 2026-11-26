// Toggle the Quick Filter "Unread" button for the current mail tab.
const active = new Map(); // tabId -> boolean
async function toggle(tab) {
  const id = tab && tab.id;
  const next = !active.get(id);
  active.set(id, next);
  await browser.mailTabs.setQuickFilter(id, { show: next, unread: next });
}
browser.browserAction.onClicked.addListener(toggle);
browser.tabs.onRemoved.addListener((id) => active.delete(id));
