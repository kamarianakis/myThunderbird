"use strict";

const accountEl = document.getElementById("account");
const folderEl = document.getElementById("folder");
const resultEl = document.getElementById("result");

(async () => {
  const accounts = await browser.accounts.list(false);
  for (const account of accounts) {
    if (account.type === "none" || account.type === "rss") {
      continue;
    }
    const option = document.createElement("option");
    option.value = account.id;
    option.textContent = `${account.name} (${account.type})`;
    accountEl.appendChild(option);
  }
})();

document.getElementById("go").addEventListener("click", async () => {
  const accountId = accountEl.value;
  const name = folderEl.value.trim();
  if (!accountId || !name) {
    return;
  }
  const label = accountEl.selectedOptions[0].textContent;
  if (!confirm(`Unsubscribe "${label}" from the folder "${name}"?\n\nThe folder itself is not deleted.`)) {
    return;
  }
  resultEl.textContent = "Working…";
  try {
    await browser.quickMove.unsubscribeFolder(accountId, name);
    resultEl.textContent =
      `Asked the server to unsubscribe from "${name}" on ${label}.\n` +
      "Quit and reopen Thunderbird, then check the account's folder list.";
  } catch (e) {
    resultEl.textContent = "Failed: " + (e.message || e);
  }
});

document.getElementById("showLog").addEventListener("click", async () => {
  const logEl = document.getElementById("log");
  try {
    const r = await browser.quickMove.getLog();
    logEl.textContent =
      `key hook registered ${r.registered} time(s); windows/frames hooked by the last registration: ${r.hooks}\n` +
      (r.lines.length ? r.lines.join("\n") : "(no lines yet: the experiment has not logged anything)");
  } catch (e) {
    logEl.textContent = "Could not read the log: " + (e.message || e);
  }
});
