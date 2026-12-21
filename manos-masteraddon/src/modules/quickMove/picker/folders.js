/* Folder list for Quick Move's pickers (the in-window overlay is fed by background.js, the popup window by picker.js).
 *
 * Thunderbird's folder API converts a whole account tree in one call: one folder it cannot convert (for example a
 * virtual folder another add-on created) makes the call throw the generic "An unexpected error occurred" and no folder
 * is offered at all. So the privileged part (experiment: quickMove.listFolders) walks the tree one folder at a time,
 * skips the ones that fail and reports them; Thunderbird's own call is only the fallback.
 *
 * load() resolves to { entries, accounts, skipped }:
 *   entries   [{ id, name, path, account, accountId }]   folders a message can be moved to
 *   accounts  [{ id, name, type, rootFolderId }]          accounts a new folder can be created in
 *   skipped   [{ account, name, error }]                  what could not be read
 */
(function (root) {
  "use strict";

  /** Fallback only: flatten the tree returned by folders.getSubFolders(). */
  function flattenTree(folders, out) {
    for (const f of folders || []) {
      if (!f.isVirtual && !f.isUnified && !f.isTag && !f.isRoot) {
        const noAdd = f.capabilities && f.capabilities.canAddMessages === false;
        if (!noAdd) {
          out.push({ id: f.id, name: f.name, path: (f.path || "").replace(/^\//, "") || f.name });
        }
      }
      flattenTree(f.subFolders, out);
    }
  }

  function canCreateIn(account) {
    const r = account.rootFolder;
    return account.type !== "rss" && account.type !== "nntp" && !r.isUnified && !r.isVirtual && !r.isTag;
  }

  async function listAccounts() {
    try {
      return await browser.accounts.list(false); // no folder trees: they are read below, per account
    } catch (e) {
      return browser.accounts.list();
    }
  }

  async function load() {
    const entries = [];
    const accounts = [];
    const skipped = [];
    for (const account of await listAccounts()) {
      if (!account.rootFolder) {
        continue;
      }
      let folders = null;
      try {
        const result = await browser.quickMove.listFolders(account.id);
        folders = result.folders;
        for (const s of result.skipped || []) {
          skipped.push({ account: account.name, name: s.name, error: s.error });
        }
      } catch (e) {
        // experiment call unavailable or failed: use Thunderbird's own call
      }
      if (!folders) {
        try {
          folders = [];
          flattenTree(await browser.folders.getSubFolders(account.rootFolder.id, true), folders);
        } catch (e) {
          skipped.push({ account: account.name, name: "(all folders)", error: String(e?.message || e) });
          continue;
        }
      }
      for (const f of folders) {
        entries.push({ id: f.id, name: f.name, path: f.path, account: account.name, accountId: account.id });
      }
      if (canCreateIn(account)) {
        accounts.push({ id: account.id, name: account.name, type: account.type, rootFolderId: account.rootFolder.id });
      }
    }
    return { entries, accounts, skipped };
  }

  const api = { load, flattenTree };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.QuickMoveFolders = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
