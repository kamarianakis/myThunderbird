"use strict";

const listEl = document.getElementById("list");
const noteEl = document.getElementById("note");

function ago(time) {
  const s = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return new Date(time).toLocaleDateString();
}

function render(history) {
  listEl.textContent = "";
  if (history.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Nothing yet. Moves and copies you make with M and C appear here.";
    listEl.appendChild(empty);
    return;
  }
  for (const entry of history) {
    const box = document.createElement("div");
    box.className = "entry";

    const top = document.createElement("div");
    top.className = "top";
    const what = document.createElement("span");
    what.className = "what";
    const n = entry.total ?? entry.items.length;
    what.textContent = `${entry.mode === "copy" ? "Copied" : "Moved"} ${n} message${n === 1 ? "" : "s"}`;
    const badge = document.createElement("span");
    const state = entry.undone ? "undone" : entry.status;
    badge.className = "badge " + state;
    badge.textContent = state;
    what.appendChild(badge);
    const when = document.createElement("span");
    when.className = "when";
    when.textContent = ago(entry.time);
    top.append(what, when);

    const dest = document.createElement("div");
    dest.className = "dest";
    dest.textContent = "to " + entry.destLabel;

    box.append(top, dest);
    if (entry.items && entry.items[0]) {
      const subject = document.createElement("div");
      subject.className = "subject";
      subject.textContent = entry.items[0].subject + (entry.items.length > 1 ? ` (+${entry.items.length - 1})` : "");
      box.appendChild(subject);
    }
    const problems = [...(entry.problems || []), ...(entry.undoProblems || [])];
    if (problems.length) {
      const p = document.createElement("div");
      p.className = "problems";
      p.textContent = problems.slice(0, 4).join("\n");
      box.appendChild(p);
    }
    if (!entry.undone && entry.items && entry.items.length && entry.status !== "running") {
      const actions = document.createElement("div");
      actions.className = "actions";
      const undo = document.createElement("button");
      undo.textContent = "Undo";
      undo.addEventListener("click", () => doUndo(entry.id, undo));
      actions.appendChild(undo);
      box.appendChild(actions);
    }
    listEl.appendChild(box);
  }
}

async function refresh() {
  render(await browser.runtime.sendMessage({ type: "getHistory" }));
}

async function doUndo(id, button) {
  button.disabled = true;
  noteEl.textContent = "Undoing…";
  const result = await browser.runtime.sendMessage({ type: "undo", id });
  noteEl.textContent = result?.text || "";
  await refresh();
}

document.getElementById("undoLast").addEventListener("click", async () => {
  noteEl.textContent = "Undoing…";
  const result = await browser.runtime.sendMessage({ type: "undoLast" });
  noteEl.textContent = result?.text || "";
  await refresh();
});

browser.storage.onChanged.addListener(refresh);
refresh();
