/* Manos Event - experiment API.
 *
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was
 * not distributed with this file, You can obtain one at http://mozilla.org/MPL/2.0/. openDialog() and
 * getSelectedText() follow calendarExtract.extractFromEmail() in Thunderbird's calendar-extract.js (MPL 2.0).
 *
 * WebExtensions cannot bind a bare letter key, and Thunderbird has no calendar API for them, so this privileged
 * part listens for the key in the mail windows, reads the selection in the message pane, lists the calendars and
 * opens Betterbird's own New Event / New Task window with an event prepared from the email. The key hook and the
 * note at the bottom of the window follow Manos Copy Link's.
 */
"use strict";

var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
const { ExtensionError } = ExtensionUtils;

const WINDOW_TYPES = new Set(["mail:3pane", "mail:messageWindow"]);
const TAB_MODES = new Set(["mail3PaneTab", "mailMessageTab"]);
const TEXT_ELEMENTS = new Set(["input", "textarea", "select", "search-textbox"]);
const NS = "http://www.w3.org/1999/xhtml";
const TOAST_ID = "manosEventToast";
const STYLE_ID = "manosEventStyle";
const TOAST_CSS = `
#${TOAST_ID}{position:fixed;inset-inline:0;inset-block-end:28px;margin-inline:auto;inline-size:max-content;max-inline-size:80vw;
z-index:2147483001;box-sizing:border-box;padding:8px 14px;border-radius:10px;font:13px/1.35 system-ui,-apple-system,sans-serif;
background:#1d1f27;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.3);opacity:0;transition:opacity .15s;pointer-events:none;
white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#${TOAST_ID}.on{opacity:1}
`;

let triggerKey = "e";

/*
 * Plain text for Google. Betterbird's event window saves the description as plain text plus an HTML copy
 * (DESCRIPTION;ALTREP="data:text/html,…") whenever the description counts as edited, and Google keeps that HTML,
 * full of Betterbird's own markup (<a class="moz-txt-link-freetext">, <br>, …); Fantastical then shows nothing.
 * So when an event made by this add-on is added to a Google calendar with an HTML copy, it is saved once more
 * with the plain text only. The events are recognized by the link to their email in the description.
 */
const pendingPlain = new Map(); // link to the email -> until when (ms)
let calendarObserver = null;

function isGoogleCalendar(calendar) {
  try {
    return calendar?.type === "gdata" || /(^|\.)(google|googleusercontent)\.com$/i.test(calendar?.uri?.host || "");
  } catch (e) {
    return false;
  }
}

function watchForPlainText(marker) {
  if (!marker) {
    return;
  }
  pendingPlain.set(marker, Date.now() + 6 * 3600 * 1000);
  if (calendarObserver) {
    return;
  }
  const { cal } = calendarModules();
  calendarObserver = {
    QueryInterface: ChromeUtils.generateQI(["calIObserver"]),
    onStartBatch() {},
    onEndBatch() {},
    onLoad() {},
    onModifyItem() {},
    onDeleteItem() {},
    onError() {},
    onPropertyChanged() {},
    onPropertyDeleting() {},
    onAddItem(item) {
      try {
        const now = Date.now();
        for (const [key, until] of pendingPlain) {
          if (until < now) {
            pendingPlain.delete(key);
          }
        }
        const text = item.descriptionText || "";
        const marker = [...pendingPlain.keys()].find(key => text.includes(key));
        if (!marker) {
          return;
        }
        pendingPlain.delete(marker);
        if (!item.getPropertyParameter("DESCRIPTION", "ALTREP") || !isGoogleCalendar(item.calendar)) {
          return;
        }
        const plain = item.clone();
        plain.descriptionText = text; // the plain copy; this setter drops the HTML one
        Promise.resolve(item.calendar.modifyItem(plain, item)).catch(e =>
          console.error("Manos Event: could not save the description as plain text", e)
        );
      } catch (e) {
        console.error("Manos Event: calendar observer failed", e);
      }
    },
  };
  cal.manager.addCalendarObserver(calendarObserver);
}

function stopWatching() {
  if (calendarObserver) {
    try {
      calendarModules().cal.manager.removeCalendarObserver(calendarObserver);
    } catch (e) {}
    calendarObserver = null;
  }
  pendingPlain.clear();
}

function calendarModules() {
  const { cal } = ChromeUtils.importESModule("resource:///modules/calendar/calUtils.sys.mjs");
  const { CalEvent } = ChromeUtils.importESModule("resource:///modules/CalEvent.sys.mjs");
  const { CalTodo } = ChromeUtils.importESModule("resource:///modules/CalTodo.sys.mjs");
  return { cal, CalEvent, CalTodo };
}

function isEditable(target) {
  try {
    if (!target || target.nodeType !== 1) {
      return false;
    }
    return TEXT_ELEMENTS.has(target.localName) || !!target.isContentEditable;
  } catch (e) {
    return false;
  }
}

function showToast(win, text) {
  const doc = win.document;
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElementNS(NS, "style");
    style.id = STYLE_ID;
    style.textContent = TOAST_CSS;
    doc.documentElement.append(style);
  }
  let box = doc.getElementById(TOAST_ID);
  if (!box) {
    box = doc.createElementNS(NS, "div");
    box.id = TOAST_ID;
    box.setAttribute("role", "status");
    doc.documentElement.append(box);
  }
  box.textContent = text;
  win.clearTimeout(box.manosTimer);
  win.requestAnimationFrame(() => box.classList.add("on"));
  box.manosTimer = win.setTimeout(() => box.classList.remove("on"), 3500);
}

function removeToasts() {
  for (const type of WINDOW_TYPES) {
    for (const win of Services.wm.getEnumerator(type)) {
      try {
        win.document.getElementById(TOAST_ID)?.remove();
        win.document.getElementById(STYLE_ID)?.remove();
      } catch (e) {}
    }
  }
}

/** The selected text in the message shown in a window (as Betterbird's own Convert To → Event reads it). */
function selectedText(win) {
  const tabmail = win.document.getElementById("tabmail");
  let browser = null;
  try {
    browser =
      tabmail?.currentTabInfo?.chromeBrowser?.contentWindow?.messagePane?.visibleMessagePaneBrowser?.() ||
      tabmail?.currentAboutMessage?.getMessagePaneBrowser?.() ||
      win.document.getElementById("messageBrowser")?.contentWindow?.getMessagePaneBrowser?.();
  } catch (e) {
    return "";
  }
  let sel = null;
  try {
    sel = browser?.contentWindow?.getSelection();
    if (sel && sel.type !== "Range") {
      // A thread view that shows messages in an iframe.
      sel = browser.contentDocument.querySelector("iframe")?.contentDocument?.getSelection() || sel;
    }
  } catch (e) {}
  return sel && sel.type === "Range" ? sel.toString() : "";
}

/** Betterbird's own date guess (English patterns), used when dates.js finds nothing. */
function builtInGuess(title, text, date, selection, isEvent) {
  try {
    if (Services.prefs.getBoolPref("calendar.extract.service.enabled", false)) {
      const { CalExtractParserService } = ChromeUtils.importESModule(
        "resource:///modules/calendar/extract/CalExtractParserService.sys.mjs"
      );
      const result = new CalExtractParserService().extract(selection || text, { now: date });
      if (result) {
        return { start: result.startTime, end: result.endTime };
      }
    }
    const { Extractor } = ChromeUtils.importESModule("resource:///modules/calendar/calExtract.sys.mjs");
    const extractor = new Extractor(
      Services.locale.requestedLocale,
      Services.prefs.getIntPref("calendar.view.daystarthour", 6),
      false
    );
    const collected = selection ? extractor.extract("", selection, date, null) : extractor.extract(title, text, date, null);
    if (collected.length <= 1) {
      return null; // only the email's own date
    }
    const start = extractor.guessStart(!isEvent);
    return { start, end: extractor.guessEnd(start, !isEvent) };
  } catch (e) {
    console.error("Manos Event: Betterbird's date detection failed", e);
    return null;
  }
}

/**
 * dates.js hands over times written with a time zone ("15:00 UK time") in UTC, marked utc: true. This turns them
 * into Betterbird's default time zone, so the window shows and saves them as the user's own time.
 */
function fromUtc(cal, f) {
  if (!f || !f.utc || f.hour == null) {
    return f;
  }
  const dt = cal.createDateTime();
  dt.resetTo(f.year, f.month - 1, f.day, f.hour, f.minute ?? 0, 0, cal.dtz.UTC);
  const local = dt.getInTimezone(cal.dtz.defaultTimezone);
  return { year: local.year, month: local.month + 1, day: local.day, hour: local.hour, minute: local.minute };
}

/** Puts a guessed start/end on the item, as calendarExtract.extractFromEmail() does. Returns whether all-day. */
function applyGuess(cal, item, isEvent, start, end, mailDate) {
  start = start || {};
  end = end || {};
  if (isEvent) {
    const allDay = start.hour == null || start.minute == null;
    if (start.year != null) {
      item.startDate.year = start.year;
    }
    if (start.month != null) {
      item.startDate.month = start.month - 1;
    }
    if (start.day != null) {
      item.startDate.day = start.day;
    }
    if (start.hour != null) {
      item.startDate.hour = start.hour;
    }
    if (start.minute != null) {
      item.startDate.minute = start.minute;
    }
    item.endDate = item.startDate.clone();
    item.endDate.minute += Services.prefs.getIntPref("calendar.event.defaultlength", 60);
    if (end.year != null) {
      item.endDate.year = end.year;
    }
    if (end.month != null) {
      item.endDate.month = end.month - 1;
    }
    if (end.day != null) {
      item.endDate.day = end.day;
      if (allDay) {
        item.endDate.day++;
      }
    }
    if (end.hour != null) {
      item.endDate.hour = end.hour;
    }
    if (end.minute != null) {
      item.endDate.minute = end.minute;
    }
    return allDay;
  }
  // A task: due when the found date says (its start, or Betterbird's end guess), started when the email came.
  const due = start.year != null ? start : end;
  const dtz = cal.dtz.defaultTimezone;
  cal.item.setItemProperty(item, "entryDate", cal.dtz.jsDateToDateTime(mailDate, dtz));
  if (due && due.year != null) {
    const d = new Date(due.year, (due.month ?? 1) - 1, due.day ?? 1, due.hour ?? 0, due.minute ?? 0);
    cal.item.setItemProperty(item, "dueDate", cal.dtz.jsDateToDateTime(d, dtz));
  }
  return false;
}

var manosEvent = class extends ExtensionCommon.ExtensionAPI {
  onShutdown(isAppShutdown) {
    stopWatching();
    if (!isAppShutdown) {
      removeToasts();
    }
  }

  getAPI(context) {
    const extension = context.extension;
    const windowOf = windowId => {
      try {
        return extension.windowManager.get(windowId, context).window;
      } catch (e) {
        return null;
      }
    };

    return {
      manosEvent: {
        async setKey(key) {
          const letter = String(key || "")
            .trim()
            .toLowerCase();
          if (!/^[a-z]$/.test(letter)) {
            throw new ExtensionError(`Not a single letter a to z: "${key}"`);
          }
          triggerKey = letter;
        },

        async getSelectedText(windowId) {
          const win = windowOf(windowId);
          return win ? selectedText(win) : "";
        },

        async listCalendars() {
          const { cal } = calendarModules();
          return cal.manager
            .getCalendars()
            .filter(c => !c.readOnly && !c.getProperty("disabled"))
            .map(c => ({ id: c.id, name: c.name }))
            .sort((a, b) => a.name.localeCompare(b.name));
        },

        async openDialog(windowId, details) {
          const { cal, CalEvent, CalTodo } = calendarModules();
          const msgHdr = extension.messageManager.get(details.messageId);
          if (!msgHdr) {
            throw new ExtensionError(`No email with id ${details.messageId}`);
          }
          let win = windowOf(windowId);
          if (typeof win?.createEventWithDialog !== "function") {
            win = Services.wm.getMostRecentWindow("mail:3pane");
          }
          if (typeof win?.createEventWithDialog !== "function") {
            throw new ExtensionError("The calendar is not available in this window");
          }
          const isEvent = details.isEvent !== false;
          const mailDate = new Date(msgHdr.date / 1000);

          let calendarMissing = false;
          let calendar = null;
          if (details.calendarId) {
            calendar = cal.manager.getCalendarById(details.calendarId);
            if (!calendar || calendar.readOnly || calendar.getProperty("disabled")) {
              calendar = null;
              calendarMissing = true;
            }
          }

          const item = isEvent ? new CalEvent() : new CalTodo();
          item.title = msgHdr.mime2DecodedSubject;
          item.calendar = calendar || win.getSelectedCalendar();
          item.descriptionText = details.description || "";
          if (details.location) {
            item.setProperty("LOCATION", details.location);
          }
          // No URL property (Betterbird's own Convert To → Event sets mid:<id> there): Google's CalDAV server does
          // not take a URL set by the client and answers 500, so the event could not be saved in a Google
          // calendar. The link to the email is in the description instead.
          cal.dtz.setDefaultStartEndHour(item);
          cal.alarms.setDefaultValues(item);

          let source = "found";
          let guess = details.guess && details.guess.start ? details.guess : null;
          if (guess) {
            guess = { start: fromUtc(cal, guess.start), end: fromUtc(cal, guess.end) };
          } else {
            guess = builtInGuess(item.title, details.text || "", mailDate, details.selection || "", isEvent);
            source = guess ? "built-in" : "none";
          }
          const allDay = guess ? applyGuess(cal, item, isEvent, guess.start, guess.end, mailDate) : false;
          watchForPlainText(details.marker);
          win.createEventWithDialog(null, null, null, null, item, allDay && isEvent);
          return { source, calendarMissing };
        },

        async toast(windowId, text) {
          const win = windowOf(windowId);
          if (win) {
            showToast(win, String(text));
          }
        },

        onKey: new ExtensionCommon.EventManager({
          context,
          name: "manosEvent.onKey",
          register(fire) {
            const hooked = new WeakSet();
            const refs = [];
            const handledEvents = new WeakSet();

            const handler = event => {
              try {
                if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing || handledEvents.has(event)) {
                  return;
                }
                // event.code is the physical key, so E also works with a Greek keyboard layout.
                const key = (event.key || "").toLowerCase();
                if (event.code !== `Key${triggerKey.toUpperCase()}` && key !== triggerKey) {
                  return;
                }
                if (isEditable(event.composedTarget || event.target)) {
                  return;
                }
                const win = event.currentTarget;
                const top = win.browsingContext.topChromeWindow;
                const type = top.document.documentElement.getAttribute("windowtype");
                if (!WINDOW_TYPES.has(type)) {
                  return;
                }
                if (type === "mail:3pane") {
                  const mode = top.document.getElementById("tabmail")?.currentTabInfo?.mode?.name;
                  if (!TAB_MODES.has(mode)) {
                    return;
                  }
                }
                handledEvents.add(event);
                event.preventDefault();
                event.stopPropagation();
                if (event.repeat) {
                  return;
                }
                const wrapper = extension.windowManager.getWrapper(top);
                if (wrapper) {
                  fire.async(wrapper.id, !!event.shiftKey);
                }
              } catch (e) {
                console.error("Manos Event: key handler failed", e);
              }
            };

            const hook = win => {
              try {
                if (!win || hooked.has(win)) {
                  return;
                }
                win.addEventListener("keydown", handler, true);
                hooked.add(win);
                refs.push(new WeakRef(win));
              } catch (e) {
                // Window not hookable (dead, remote, ...).
              }
            };

            // Hook a window and every non-remote frame inside it: about:3pane and about:message live inside
            // browser elements, and key events do not cross document boundaries.
            const hookTree = (win, depth = 0) => {
              hook(win);
              if (depth > 3) {
                return;
              }
              let frames;
              try {
                frames = win.document.querySelectorAll("browser, iframe");
              } catch (e) {
                return;
              }
              for (const frame of frames) {
                try {
                  if (frame.contentWindow) {
                    hookTree(frame.contentWindow, depth + 1);
                  }
                } catch (e) {
                  // Remote browser, ignore.
                }
              }
            };

            const observer = {
              observe(subject) {
                hook(subject);
              },
            };
            Services.obs.addObserver(observer, "chrome-document-global-created");
            for (const type of WINDOW_TYPES) {
              for (const win of Services.wm.getEnumerator(type)) {
                hookTree(win);
              }
            }

            return () => {
              try {
                Services.obs.removeObserver(observer, "chrome-document-global-created");
              } catch (e) {}
              for (const ref of refs) {
                try {
                  ref.deref()?.removeEventListener("keydown", handler, true);
                } catch (e) {}
              }
            };
          },
        }).api(),
      },
    };
  }
};
