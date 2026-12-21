"use strict";

const DEFAULTS = { key: "e", calendarId: "", description: "link", location: "link", dateOrder: "dmy" };
const $ = id => document.getElementById(id);
const status = $("status");

function show(text, bad = false) {
  status.textContent = text;
  status.classList.toggle("bad", bad);
}

async function load() {
  const opts = await messenger.storage.local.get(DEFAULTS);
  try {
    for (const c of await messenger.manosEvent.listCalendars()) {
      $("calendarId").append(new Option(c.name, c.id));
    }
  } catch (e) {
    show(`Could not list the calendars: ${e.message || e}`, true);
  }
  if (opts.calendarId && ![...$("calendarId").options].some(o => o.value === opts.calendarId)) {
    $("calendarId").append(new Option("(a calendar that is gone)", opts.calendarId));
  }
  $("key").value = opts.key.toUpperCase();
  $("calendarId").value = opts.calendarId;
  $("dateOrder").value = opts.dateOrder;
  $("description").value = opts.description;
  $("location").value = opts.location;
}

$("key").addEventListener("input", async () => {
  const letter = $("key").value.trim().toLowerCase();
  if (!/^[a-z]$/.test(letter)) {
    show("Use one letter, A to Z.", true);
    return;
  }
  await messenger.storage.local.set({ key: letter });
  show(`Saved: ${letter.toUpperCase()} makes an event, Shift+${letter.toUpperCase()} a task.`);
});

for (const id of ["calendarId", "dateOrder", "description", "location"]) {
  $(id).addEventListener("change", async () => {
    await messenger.storage.local.set({ [id]: $(id).value });
    show("Saved.");
  });
}

load();
