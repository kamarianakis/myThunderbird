"use strict";

const field = document.getElementById("shortcut");
const reset = document.getElementById("reset");
const status = document.getElementById("status");
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "OS", "CapsLock"]);

let current = ManosShortcut.DEFAULT;

function show(text, kind = "") {
  status.textContent = text;
  status.className = kind;
}

function display() {
  field.value = ManosShortcut.format(current);
}

async function save(shortcut) {
  current = shortcut;
  display();
  await messenger.storage.local.set({ shortcut });
  const name = ManosShortcut.format(shortcut);
  const other = ManosShortcut.conflict(shortcut);
  if (other) {
    show(`Saved: ${name}. It is also the key of ${other}, so both would run.`, "warn");
  } else {
    show(`Saved: ${name} opens Things' Quick Entry.`);
  }
}

messenger.storage.local.get({ shortcut: ManosShortcut.DEFAULT }).then(({ shortcut }) => {
  current = ManosShortcut.normalize(shortcut) || ManosShortcut.DEFAULT;
  display();
});

field.addEventListener("focus", () => {
  field.value = "Press the shortcut…";
});

field.addEventListener("blur", display);

field.addEventListener("keydown", async event => {
  // Tab and Shift+Tab still move on; Escape keeps the shortcut as it is.
  if (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (event.key === "Escape") {
    field.blur();
    return;
  }
  if (MODIFIERS.has(event.key)) {
    return;
  }
  const shortcut = ManosShortcut.fromEvent(event);
  if (!shortcut) {
    show("Use a letter A to Z, on its own or with Control, Option, Shift or Command.", "bad");
    return;
  }
  await save(shortcut);
  field.blur();
});

reset.addEventListener("click", () => save(ManosShortcut.DEFAULT));
