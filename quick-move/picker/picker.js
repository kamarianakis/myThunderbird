"use strict";

const MAX_SHOWN = 60;

const queryEl = document.getElementById("query");
const listEl = document.getElementById("results");
const summaryEl = document.getElementById("summary");
const statusEl = document.getElementById("status");
const hintEl = document.getElementById("hint");
let hintTimer = null;

let entries = [];
let recent = [];
let results = [];
let selected = 0;
let busy = false;
let failed = false;
let mode = "move";
let sourceAccountId = null;

function crossAccount(entry) {
  return mode !== "goto" && sourceAccountId && entry.accountId !== sourceAccountId;
}

browser.runtime.onMessage.addListener(message => {
  if (message && message.type === "progress") {
    statusEl.className = "";
    statusEl.textContent = message.text;
  }
});

function flatten(folders, account, out, parentIsVirtual = false) {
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
    flatten(f.subFolders, account, out);
  }
}

async function loadFolders(hiddenIds) {
  const out = [];
  const accounts = await browser.accounts.list();
  for (const account of accounts) {
    const root = account.rootFolder;
    if (!root) {
      continue;
    }
    const subs = await browser.folders.getSubFolders(root.id, true);
    flatten(subs, account, out);
  }
  return out.filter(e => !hiddenIds.has(e.id));
}

function renderName(entry, marks) {
  const frag = document.createDocumentFragment();
  let run = "";
  let runMarked = false;
  const flush = () => {
    if (!run) {
      return;
    }
    if (runMarked) {
      const m = document.createElement("mark");
      m.textContent = run;
      frag.appendChild(m);
    } else {
      frag.appendChild(document.createTextNode(run));
    }
    run = "";
  };
  for (let i = 0; i < entry.name.length; i++) {
    const isMarked = marks.has(i);
    if (isMarked !== runMarked) {
      flush();
      runMarked = isMarked;
    }
    run += entry.name[i];
  }
  flush();
  return frag;
}

function render() {
  listEl.textContent = "";
  if (results.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No matching folder";
    listEl.appendChild(li);
    return;
  }
  results.slice(0, MAX_SHOWN).forEach((r, i) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    if (i === selected) {
      li.className = "selected";
    }

    const text = document.createElement("div");
    text.className = "text";
    const name = document.createElement("div");
    name.className = "name";
    name.appendChild(renderName(r.entry, r.marks));
    const path = document.createElement("div");
    path.className = "path";
    path.textContent = r.entry.path;
    text.append(name, path);

    const account = document.createElement("span");
    account.className = "account";
    account.textContent = r.entry.account;

    li.append(text, account);
    li.addEventListener("mousemove", () => {
      if (selected !== i) {
        select(i, false);
      }
    });
    li.addEventListener("click", () => {
      selected = i;
      commit();
    });
    listEl.appendChild(li);
  });
}

function select(index, scroll = true) {
  const shown = Math.min(results.length, MAX_SHOWN);
  if (shown === 0) {
    return;
  }
  selected = (index + shown) % shown;
  [...listEl.children].forEach((li, i) =>
    li.classList.toggle("selected", i === selected)
  );
  if (scroll) {
    listEl.children[selected]?.scrollIntoView({ block: "nearest" });
  }
}

function update() {
  results = QuickMoveMatch.search(entries, queryEl.value, recent);
  selected = 0;
  statusEl.textContent = "";
  render();
}

async function commit() {
  const r = results[selected];
  if (!r || busy) {
    return;
  }
  busy = true;
  queryEl.disabled = true;
  const reply = await browser.runtime.sendMessage({
    type: "move",
    folderId: r.entry.id,
    folderLabel: `${r.entry.account} › ${r.entry.path}`,
    accountId: r.entry.accountId,
  });
  if (reply && reply.ok) {
    // The work continues in the background; results arrive as a notification
    // and in the history (toolbar button).
    window.close();
    return;
  }
  failed = true;
  statusEl.className = "error";
  statusEl.textContent = (reply && reply.error) || "Failed";
}

queryEl.addEventListener("input", update);
document.addEventListener("keydown", event => {
  const ctrl = event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey) ||
      (ctrl && (event.key === "n" || event.key === "j"))) {
    event.preventDefault();
    select(selected + 1);
  } else if (event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey) ||
             (ctrl && (event.key === "p" || event.key === "k"))) {
    event.preventDefault();
    select(selected - 1);
  } else if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    commit();
  } else if (event.key === "Escape") {
    event.preventDefault();
    window.close();
  }
});

// Close when the user clicks away, like a Spotlight-style picker.
let armed = document.hasFocus();
window.addEventListener("focus", () => { armed = true; });
window.addEventListener("blur", () => {
  if (armed && !busy && !failed) {
    setTimeout(() => {
      if (!document.hasFocus() && !busy && !failed) {
        window.close();
      }
    }, 250);
  }
});

(async () => {
  const context = await browser.runtime.sendMessage({ type: "getContext" });
  if (!context) {
    window.close();
    return;
  }
  mode = context.mode || "move";
  const n = `${context.count} message${context.count === 1 ? "" : "s"}`;
  const verb = mode === "copy" ? "Copy" : "Move";
  if (mode === "goto") {
    summaryEl.textContent = "Go to folder";
    document.title = "Go to folder";
    queryEl.placeholder = "Type a folder name to open it…";
  } else {
    const what = context.threadMode ? `${verb} thread (${n})` : `${verb} ${n}`;
    summaryEl.textContent = `${what}: ${context.subject}`;
    document.title = `${verb} to folder`;
  }
  document.getElementById("enterHint").textContent =
    mode === "goto" ? "open folder" : mode === "copy" ? "copy" : "move";
  sourceAccountId = context.sourceAccountId || null;

  const stored = await browser.storage.local.get("recent");
  recent = stored.recent || [];
  entries = await loadFolders(new Set((mode !== "goto" && context.sourceFolderIds.length === 1) ? context.sourceFolderIds : []));
  update();
  queryEl.focus();
})().catch(e => {
  statusEl.textContent = String(e.message || e);
});
