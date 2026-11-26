"use strict";

const accountEl = document.getElementById("account");
const folderEl = document.getElementById("folder");
const resultEl = document.getElementById("result");

(async () => {
  const accounts = await browser.accounts.list();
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
