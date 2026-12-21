"use strict";

const input = document.getElementById("key");
const status = document.getElementById("status");

function show(text, bad = false) {
  status.textContent = text;
  status.classList.toggle("bad", bad);
}

messenger.storage.local.get({ key: "l" }).then(({ key }) => {
  input.value = key.toUpperCase();
});

input.addEventListener("input", async () => {
  const letter = input.value.trim().toLowerCase();
  if (!/^[a-z]$/.test(letter)) {
    show("Use one letter, A to Z.", true);
    return;
  }
  await messenger.storage.local.set({ key: letter });
  show(`Saved: ${letter.toUpperCase()} copies a Markdown link, Shift+${letter.toUpperCase()} just the link.`);
});
