/* Manos module "quickMove" - background part.
 * Moved from Quick Move 1.6.0 (github.com/kamarianakis/myThunderbird, quick-move/background.js). Changes: wrapped in a
 * closure with start()/stop() (see core/registry.js), folder list through picker/folders.js, popup URL, and a
 * notification when some folders cannot be read.
 */
ManosBackground.quickMove = (() => {
"use strict";

const MAX_RECENT = 20;
const MAX_HISTORY = 30;
const MAX_ITEMS_PER_ENTRY = 300;
const CONCURRENCY = 3; // simultaneous cross-account transfers
const STATUS_NOTIFICATION = "quick-move-status";

const VERBS = {
  move: { title: "Move", past: "Moved", ing: "Moving" },
  copy: { title: "Copy", past: "Copied", ing: "Copying" },
  goto: { title: "Go to folder", past: "", ing: "Opening" },
};

let pending = null; // what the open picker is going to act on
let pickerWindowId = null;

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

async function collectMessages(list) {
  const out = [];
  let page = list;
  while (page) {
    out.push(...page.messages);
    page = page.id ? await browser.messages.continueList(page.id) : null;
  }
  return out;
}

async function getSelection(tab) {
  if (tab.type === "mail") {
    return collectMessages(await browser.mailTabs.getSelectedMessages(tab.id));
  }
  if (tab.type === "messageDisplay") {
    return collectMessages(
      await browser.messageDisplay.getDisplayedMessages(tab.id)
    );
  }
  return [];
}

async function notify(message, id) {
  try {
    await browser.notifications.create(id, {
      type: "basic",
      title: "Quick Move",
      message,
    });
  } catch (e) {
    console.warn("notification failed", e);
  }
}

function describeError(e) {
  const text = String(e?.message || e);
  const code = /status: (\d+)/.exec(text);
  if (code) {
    const hex = "0x" + (Number(code[1]) >>> 0).toString(16).toUpperCase();
    return `${text} [${hex}${hex === "0x80004005" ? ", generic failure: the server or a message was not accepted" : ""}]`;
  }
  return text;
}

const label = info => `"${info.subject || "(no subject)"}"`;

async function runPool(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      await fn(items[index], index);
    }
  });
  await Promise.all(workers);
}

async function rememberFolder(folderId) {
  const { recent = [] } = await browser.storage.local.get("recent");
  const next = [folderId, ...recent.filter(id => id !== folderId)];
  await browser.storage.local.set({ recent: next.slice(0, MAX_RECENT) });
}

/* ------------------------------------------------------------------ */
/* History (what the toolbar button and Z key work from)                */
/* ------------------------------------------------------------------ */

let historyChain = Promise.resolve();
function withHistory(fn) {
  const run = historyChain.then(async () => {
    const { history = [] } = await browser.storage.local.get("history");
    const result = await fn(history);
    await browser.storage.local.set({ history: history.slice(0, MAX_HISTORY) });
    return result;
  });
  historyChain = run.catch(() => {});
  return run;
}

const addHistory = entry => withHistory(h => { h.unshift(entry); });
const patchHistory = (id, patch) =>
  withHistory(h => {
    const entry = h.find(e => e.id === id);
    if (entry) {
      Object.assign(entry, patch);
    }
  });
const getHistory = () => withHistory(h => [...h]);

/* ------------------------------------------------------------------ */
/* Folder list for the picker                                           */
/* ------------------------------------------------------------------ */

function flattenFolders(folders, account, out) {
  for (const f of folders || []) {
    if (!f.isVirtual && !f.isUnified && !f.isTag && !f.isRoot) {
      const noAdd = f.capabilities && f.capabilities.canAddMessages === false;
      if (!noAdd) {
        out.push({
          id: f.id,
          name: f.name,
          path: (f.path || "").replace(/^\//, "") || f.name,
          account: account.name,
          accountId: account.id,
        });
      }
    }
    flattenFolders(f.subFolders, account, out);
  }
}

let lastSkippedNote = "";
async function loadFolderEntries() {
  const { entries, accounts, skipped } = await QuickMoveFolders.load();
  if (skipped.length) {
    console.warn("Quick Move: some folders could not be read", skipped);
    const names = skipped.slice(0, 3).map(s => `${s.account}: ${s.name}`).join(", ");
    if (names !== lastSkippedNote) {
      lastSkippedNote = names;
      notify(
        `Quick Move: ${skipped.length} folder(s) could not be read and are not listed (${names}${skipped.length > 3 ? ", …" : ""}). Details are in the Browser Console.`,
        STATUS_NOTIFICATION
      );
    }
  }
  return { entries, accounts };
}

function overlayConfig(job, entries, accounts, recent) {
  const n = `${job.count} message${job.count === 1 ? "" : "s"}`;
  const verb = job.mode === "copy" ? "Copy" : "Move";
  const enter = job.mode === "goto" ? "open folder" : job.mode === "copy" ? "copy" : "move";
  return {
    mode: job.mode,
    title:
      job.mode === "goto"
        ? "Go to folder"
        : `${job.threadMode ? `${verb} thread (${n})` : `${verb} ${n}`}: ${job.subject}`,
    placeholder:
      job.mode === "goto"
        ? "Type a folder name to open it…"
        : "Type a folder name (any account)…",
    hint: `↵ ${enter}   ↑↓ choose   Tab complete   ⌘↵ new folder   Esc close`,
    entries,
    accounts,
    recent,
    hide: job.mode !== "goto" && job.sourceFolderIds.length === 1 ? job.sourceFolderIds : [],
  };
}

/* ------------------------------------------------------------------ */
/* Opening the picker                                                   */
/* ------------------------------------------------------------------ */

async function openPicker(windowId, threadMode = true, mode = "move") {
  // Already open? Just bring it to the front.
  if (pickerWindowId !== null) {
    try {
      await browser.windows.update(pickerWindowId, { focused: true });
      return;
    } catch (e) {
      pickerWindowId = null;
    }
  }

  const [tab] = await browser.tabs.query({ active: true, windowId });
  if (!tab) {
    return;
  }

  if (mode === "goto") {
    pending = { mode, tabId: tab.id, tabType: tab.type, count: 0, sourceFolderIds: [] };
  } else {
    const selected = await getSelection(tab);
    if (selected.length === 0) {
      await notify("No message selected.");
      return;
    }

    let ids = selected.map(m => m.id);
    const selectedCount = ids.length;
    if (threadMode) {
      ids = await browser.quickMove.getThreadMessageIds(ids);
    }

    // Source folders, so the picker can hide the folder you are already in.
    const sourceFolderIds = new Set(selected.map(m => m.folder?.id));
    if (ids.length > selectedCount && ids.length <= 300) {
      for (const id of ids) {
        try {
          sourceFolderIds.add((await browser.messages.get(id)).folder?.id);
        } catch (e) {}
      }
    }
    sourceFolderIds.delete(undefined);

    pending = {
      mode,
      messageIds: ids,
      count: ids.length,
      threadMode,
      subject: selected[0].subject || "(no subject)",
      sourceFolderIds: [...sourceFolderIds],
      sourceAccountId: selected[0].folder?.accountId,
    };
  }

  // Preferred: an overlay inside the mail window (same style as the tag popup).
  try {
    const { entries, accounts } = await loadFolderEntries();
    const { recent = [] } = await browser.storage.local.get("recent");
    await browser.quickMove.showPicker(windowId, overlayConfig(pending, entries, accounts, recent));
    return;
  } catch (e) {
    console.warn("Quick Move: overlay failed, using a popup window instead", e);
  }

  // Fallback: a separate popup window.
  const width = 620;
  const height = 480;
  let left, top;
  try {
    const parent = await browser.windows.get(windowId);
    left = Math.round(parent.left + (parent.width - width) / 2);
    top = Math.round(parent.top + Math.min(120, (parent.height - height) / 2));
  } catch (e) {}

  const win = await browser.windows.create({
    url: "modules/quickMove/picker/picker.html",
    type: "popup",
    width,
    height,
    left,
    top,
    allowScriptsToClose: true,
  });
  pickerWindowId = win.id;
}

/* ------------------------------------------------------------------ */
/* Creating folders                                                     */
/* ------------------------------------------------------------------ */

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Creates "A/B/C" under rootId, reusing the parts that already exist.
// Returns the id of the last folder and whether anything was created.
async function ensureFolderPath(rootId, path) {
  let parentId = rootId;
  let created = false;
  for (const part of path.split("/").filter(Boolean)) {
    const kids = await browser.folders.getSubFolders(parentId, false);
    let next = kids.find(k => k.name.toLowerCase() === part.toLowerCase());
    if (!next) {
      next = await browser.folders.create(parentId, part);
      created = true;
    }
    parentId = next.id;
  }
  return { folderId: parentId, created };
}

/* ------------------------------------------------------------------ */
/* Transfers                                                            */
/* ------------------------------------------------------------------ */

// op is "move" or "copy".
async function transferIds(op, ids, folderId) {
  try {
    await browser.messages[op](ids, folderId, { isUserAction: true });
  } catch (e) {
    // Older Thunderbird versions do not know the options argument.
    if (/option|isUserAction/i.test(String(e.message))) {
      await browser.messages[op](ids, folderId);
    } else {
      throw e;
    }
  }
}

// Same-account move/copy: Thunderbird's own operation (undoable with Cmd+Z).
// If the batch fails, retry message by message.
async function transferSameAccount(op, infos, folderId) {
  const result = { done: [], failures: [] };
  if (infos.length === 0) {
    return result;
  }
  try {
    await transferIds(op, infos.map(i => i.id), folderId);
    result.done = infos;
    return result;
  } catch (batchError) {
    console.error("Quick Move batch failed", batchError);
    if (infos.length === 1) {
      result.failures.push(`${label(infos[0])}: ${describeError(batchError)}`);
      return result;
    }
  }
  for (const info of infos) {
    try {
      await transferIds(op, [info.id], folderId);
      result.done.push(info);
    } catch (e) {
      console.error("Quick Move: could not transfer", info.subject, e);
      result.failures.push(`${label(info)}: ${describeError(e)}`);
    }
  }
  return result;
}

// Some servers (Office 365 in particular) refuse an IMAP upload that carries
// custom keywords (tags, junk markers). Try with all properties, then with
// only read/flagged, then with nothing, and set read/flagged afterwards.
async function importWithFallbacks(file, folderId, info) {
  const attempts = [
    { read: info.read, flagged: info.flagged, tags: info.tags },
    { read: info.read, flagged: info.flagged },
    undefined,
  ];
  let lastError;
  for (const props of attempts) {
    try {
      const header = props
        ? await browser.messages.import(file, folderId, props)
        : await browser.messages.import(file, folderId);
      if (!props && header) {
        await browser.messages
          .update(header.id, { read: info.read, flagged: info.flagged })
          .catch(() => {});
      }
      return header;
    } catch (e) {
      lastError = e;
      if (/already contains|Message-ID/i.test(String(e.message))) {
        throw e;
      }
      console.warn("Quick Move: import attempt failed, trying simpler", props, e);
    }
  }
  throw lastError;
}

// Cross-account transfer done by hand, because the built-in copy between two
// IMAP servers is fragile: download the raw message, import it into the
// destination and, for a move, then send the original to its Trash.
async function transferAcrossAccounts(op, infos, folderId) {
  const result = { done: [], failures: [], kept: [] };
  await runPool(infos, CONCURRENCY, async info => {
    let step = "download";
    try {
      const file = await browser.messages.getRaw(info.id, { data_format: "File" });
      step = "upload";
      try {
        await importWithFallbacks(file, folderId, info);
      } catch (e) {
        if (!/already contains|Message-ID/i.test(String(e.message))) {
          throw e; // otherwise an earlier attempt already copied it
        }
      }
    } catch (e) {
      console.error(`Quick Move: step "${step}" failed`, info.subject, e);
      result.failures.push(`${label(info)} (failed at: ${step}): ${describeError(e)}`);
      return;
    }
    // From here the copy exists in the destination.
    result.done.push(info);
    if (op === "move") {
      try {
        await browser.messages.delete([info.id], { deletePermanently: false });
      } catch (e) {
        console.error("Quick Move: could not remove the original", info.subject, e);
        info.keptReason = describeError(e);
        result.kept.push(info);
      }
    }
  });
  return result;
}

const toItem = (info, cross, kept = false) => ({
  h: info.headerMessageId,
  subject: info.subject || "(no subject)",
  srcFolderId: info.folder?.id,
  srcAccountId: info.folder?.accountId,
  cross,
  kept,
});

// Runs after the picker has closed. Reports through a notification and the
// history, never through the picker.
async function runJob(job, folderId, folderLabel, destAccountId, createPath, accountType) {
  const { mode, messageIds } = job;
  const v = VERBS[mode];

  if (createPath) {
    try {
      const made = await ensureFolderPath(folderId, createPath);
      folderId = made.folderId;
      if (made.created && accountType && accountType !== "none") {
        await sleep(2000); // let the server finish creating the folder
      }
    } catch (e) {
      console.error("Quick Move: could not create folder", createPath, e);
      notify(`Could not create "${createPath}": ${describeError(e)}`, STATUS_NOTIFICATION);
      return;
    }
  }

  const same = [];
  const cross = [];
  for (const id of messageIds) {
    try {
      const info = await browser.messages.get(id);
      (info.folder?.accountId === destAccountId ? same : cross).push(info);
    } catch (e) {
      // Gone already (for example moved by an earlier attempt).
    }
  }

  const entry = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    time: Date.now(),
    mode,
    destFolderId: folderId,
    destLabel: folderLabel,
    status: "running",
    items: [],
    problems: [],
    undone: false,
  };
  await addHistory(entry);
  rememberFolder(folderId).catch(() => {});

  if (cross.length > 0) {
    notify(
      `${v.ing} ${same.length + cross.length} message${same.length + cross.length === 1 ? "" : "s"} to ${folderLabel} in the background…`,
      STATUS_NOTIFICATION
    );
  }

  const a = await transferSameAccount(mode, same, folderId);
  const b = await transferAcrossAccounts(mode, cross, folderId);

  const keptSet = new Set(b.kept.map(i => i.id));
  const items = [
    ...a.done.map(i => toItem(i, false)),
    ...b.done.map(i => toItem(i, true, keptSet.has(i.id))),
  ].slice(0, MAX_ITEMS_PER_ENTRY);
  const done = a.done.length + b.done.length;
  const problems = [
    ...a.failures,
    ...b.failures,
    ...b.kept.map(
      i => `${label(i)}: copied, but the original could not be removed, so it exists in both places (${i.keptReason})`
    ),
  ];

  const total = messageIds.length;
  const status =
    problems.length === 0 ? "done" : done > 0 ? "partial" : "failed";
  await patchHistory(entry.id, { status, items, problems, total, done });

  if (problems.length === 0) {
    // Same-account moves are quick and visible; only announce slow ones.
    if (cross.length > 0) {
      let text = `${v.past} ${done} message${done === 1 ? "" : "s"} to ${folderLabel}.`;
      if (mode === "move") {
        text += " Originals are in the source account's Trash.";
      }
      text += " Press Z to undo.";
      notify(text, STATUS_NOTIFICATION);
    }
  } else {
    notify(
      `${v.past} ${done} of ${total} to ${folderLabel}; ${problems.length} problem${problems.length === 1 ? "" : "s"}. ` +
        "Open the Quick Move toolbar button for details.\n" +
        problems[0].slice(0, 160),
      STATUS_NOTIFICATION
    );
  }
}

async function doGoto(job, folderId, createPath) {
  const { tabId, tabType } = job;
  try {
    if (createPath) {
      folderId = (await ensureFolderPath(folderId, createPath)).folderId;
    }
    if (tabType === "mail") {
      await browser.mailTabs.update(tabId, { displayedFolder: folderId });
    } else {
      await browser.mailTabs.create({ displayedFolder: folderId });
    }
    await rememberFolder(folderId);
    return { ok: true };
  } catch (e) {
    console.error("Quick Move: go to folder failed", e);
    notify("Could not open the folder: " + describeError(e), STATUS_NOTIFICATION);
    return { ok: false, error: describeError(e) };
  }
}

/* ------------------------------------------------------------------ */
/* Undo                                                                 */
/* ------------------------------------------------------------------ */

async function findInFolder(folderId, headerMessageId) {
  if (!folderId || !headerMessageId) {
    return [];
  }
  return collectMessages(
    await browser.messages.query({ folderId, headerMessageId })
  );
}

async function undoEntry(entry) {
  let restored = 0;
  const problems = [];

  for (const item of entry.items) {
    try {
      const copies = await findInFolder(entry.destFolderId, item.h);

      if (entry.mode === "copy") {
        if (copies.length) {
          await browser.messages.delete(copies.map(m => m.id), { deletePermanently: false });
          restored++;
        } else {
          problems.push(`"${item.subject}": the copy was not found in the destination (not synced yet, or already removed)`);
        }
        continue;
      }

      // Moves.
      if (!item.cross) {
        if (copies.length) {
          await transferIds("move", copies.map(m => m.id), item.srcFolderId);
          restored++;
        } else {
          problems.push(`"${item.subject}": not found in the destination (not synced yet, or already moved back)`);
        }
        continue;
      }

      // Cross-account move: put it back in the source folder, then remove the
      // copy from the destination.
      if (!item.kept) {
        const back = await findInFolder(item.srcFolderId, item.h);
        if (back.length === 0) {
          if (copies.length === 0) {
            problems.push(`"${item.subject}": not found in the destination (not synced yet, or already removed)`);
            continue;
          }
          const file = await browser.messages.getRaw(copies[0].id, { data_format: "File" });
          try {
            await importWithFallbacks(file, item.srcFolderId, copies[0]);
          } catch (e) {
            if (!/already contains|Message-ID/i.test(String(e.message))) {
              throw e;
            }
          }
        }
      }
      if (copies.length) {
        await browser.messages.delete(copies.map(m => m.id), { deletePermanently: false });
      }
      restored++;
    } catch (e) {
      console.error("Quick Move: undo failed for", item.subject, e);
      problems.push(`"${item.subject}": ${describeError(e)}`);
    }
  }

  await patchHistory(entry.id, {
    undone: problems.length === 0,
    undoProblems: problems,
  });
  return { restored, problems };
}

async function undoById(id) {
  const history = await getHistory();
  const entry = history.find(e => e.id === id);
  if (!entry) {
    return { ok: false, text: "That entry is no longer in the history." };
  }
  if (entry.undone) {
    return { ok: false, text: "Already undone." };
  }
  if (!entry.items?.length) {
    return { ok: false, text: "Nothing to undo for that entry." };
  }
  notify(`Undoing: ${entry.items.length} message${entry.items.length === 1 ? "" : "s"}…`, STATUS_NOTIFICATION);
  const { restored, problems } = await undoEntry(entry);
  const verb = entry.mode === "copy" ? "Removed the copies of" : "Moved back";
  const text =
    `${verb} ${restored} of ${entry.items.length} message${entry.items.length === 1 ? "" : "s"}.` +
    (problems.length ? `\n${problems.length} problem${problems.length === 1 ? "" : "s"}: ${problems[0]}` : "");
  notify(text, STATUS_NOTIFICATION);
  return { ok: problems.length === 0, text, problems };
}

async function undoLast() {
  const history = await getHistory();
  const entry = history.find(
    e => !e.undone && e.items?.length && (e.status === "done" || e.status === "partial")
  );
  if (!entry) {
    await notify("Nothing to undo.", STATUS_NOTIFICATION);
    return { ok: false, text: "Nothing to undo." };
  }
  return undoById(entry.id);
}

/* ------------------------------------------------------------------ */
/* Wiring                                                               */
/* ------------------------------------------------------------------ */

// Called when a folder was picked (overlay or popup window). Takes the job
// and acknowledges at once; the work continues here.
function takeAndRun(folderId, folderLabel, accountId, createPath, accountType) {
  if (!pending) {
    return { ok: false, error: "Nothing to do." };
  }
  const job = pending;
  pending = null;
  if (job.mode === "goto") {
    return doGoto(job, folderId, createPath);
  }
  runJob(job, folderId, folderLabel, accountId, createPath, accountType).catch(e => {
    console.error("Quick Move job failed", e);
    notify("Quick Move failed: " + describeError(e), STATUS_NOTIFICATION);
  });
  return { ok: true };
}

// A key press that fails must say so on screen: without this a broken picker looks like "M does nothing".
function reportError(e) {
  console.error("Quick Move:", e);
  notify("Quick Move could not open: " + describeError(e), STATUS_NOTIFICATION);
}

// Listeners are added by start() and removed by stop(), so the module can be switched off and on.
const listeners = [];
const listen = (event, fn) => {
  event.addListener(fn);
  listeners.push(() => event.removeListener(fn));
};

const COMMAND_MODES = {
  "quick-move": "move",
  "quick-copy": "copy",
  "quick-goto": "goto",
};

async function start() {
  listen(browser.quickMove.onPick, (folderId, folderLabel, accountId, createPath, accountType) => {
    Promise.resolve(
      takeAndRun(folderId, folderLabel, accountId, createPath || "", accountType || "")
    ).catch(console.error);
  });
  listen(browser.quickMove.onCancel, () => {
    pending = null;
  });
  listen(browser.quickMove.onKey, (windowId, threadMode, action) => {
    console.info(`Quick Move: key event reached the background page (${action}, thread ${threadMode}, window ${windowId})`);
    if (action === "undo") {
      undoLast().catch(reportError);
      return;
    }
    openPicker(windowId, threadMode, action).catch(reportError);
  });
  listen(browser.commands.onCommand, async command => {
    if (command === "quick-undo") {
      undoLast().catch(reportError);
      return;
    }
    const mode = COMMAND_MODES[command];
    if (mode) {
      const win = await browser.windows.getLastFocused();
      openPicker(win.id, true, mode).catch(reportError);
    }
  });
  listen(browser.runtime.onMessage, message => {
    switch (message?.type) {
      case "getContext":
        return Promise.resolve(pending);
      case "move":
        return Promise.resolve(takeAndRun(message.folderId, message.folderLabel, message.accountId));
      case "getHistory":
        return getHistory();
      case "undo":
        return undoById(message.id);
      case "undoLast":
        return undoLast();
      default:
        return undefined;
    }
  });
  listen(browser.windows.onRemoved, id => {
    if (id === pickerWindowId) {
      pickerWindowId = null;
      pending = null;
    }
  });
}

async function stop() {
  while (listeners.length) {
    listeners.pop()();
  }
  pending = null;
}

return { start, stop };
})();
