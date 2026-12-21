# Manos Event

Press <kbd>E</kbd> on an email in Betterbird (or Thunderbird) to open a new calendar event filled in from it.
<kbd>Shift</kbd>+<kbd>E</kbd> does the same for a task. The window is Betterbird's own New Event window, so you pick
any of your calendars (Google included), check the details and save.

What the new event gets:

| Field | From |
|-------|------|
| Title | the email's subject |
| Start and end | the date and time written in the email (see below) |
| Calendar | the one set in the options, or the one selected in Betterbird's calendar list |
| Location | `Subject — mid://…`: the subject and the link to the email on one line, shown right in the event by Fantastical and Google Calendar (can be turned off) |
| Description | see below |
| Reminder | your default from Betterbird's calendar settings |

The description is, by default, only the subject and, on its own line, the link to the email:

```
Wednesday meeting
mid://1b2c3d4e-…%40example%2Ecom
```

Clicking the link opens the email in Betterbird, from Google Calendar and other apps on the Mac (with the
[Betterbird Link Helper](../mid-link-helper/)). It is kept short on purpose: Fantastical 2 shows no notes at all
when they are long. It is not Markdown (`[Subject](mid://…)`, as <kbd>L</kbd> in
[Manos Copy Link](../manos-copy-link/) copies for Obsidian): calendar apps show that as plain characters, while
they make a link that stands on its own clickable.

The options offer a full description instead, in plain text:

```
Open the email: mid://1b2c3d4e-…%40example%2Ecom
From: Arthur Example (arthur@example.ac.uk)
Sent: Mon, 21 Dec 2026, 19:04
As written in the email: 13th January at 3pm (UK time)

Message:
Dear all, …
```

* *As written in the email* is the text the date was found in; the event itself is in your own time zone.
* *Message* is the email's text without quoted replies and without a signature after a `-- ` line: no HTML or
  styling, links kept as `text (address)`, Outlook Safe Links unwrapped to the real address.

In both, `<` and `>` become `‹` and `›`, because Google reads descriptions as HTML.

**Google calendars get plain text only.** Betterbird's event window saves an edited description as plain text
plus an HTML copy, and Google keeps the HTML, with Betterbird's markup, which Fantastical then does not show.
When such an event from this add-on arrives in a Google calendar, the add-on saves it once more with the plain
text only (it finds its events by the link to the email, for six hours after opening the window).

Both commands are also in the message list's right-click menu. **Select part of the email first** (the line with
the date, say) and only that text is searched.

## Dates it understands

Betterbird's built-in *Convert To → Event* only knows English date words. This add-on reads:

* Greek and English month names, with or without accents, in any case, also abbreviated:
  `Τρίτη 29 Δεκεμβρίου 2026`, `24η Δεκ.`, `5 Μαΐου`, `December 30, 2026`, `5 Jan`
* European numeric dates: `24/12/2026`, `24.12.2026`, `24-12-26`, `24/12`. A date that could be read either way
  (`05/01`) is day first unless the options say month first; `12/24` is always 24 December.
* ISO dates (`2027-01-10`), day ranges (`15-16 Ιανουαρίου` gives a two-day event), `σήμερα`, `αύριο`,
  `μεθαύριο`, `today`, `tomorrow`, and a weekday alone (`Παρασκευή` = the next Friday)
* Times next to the date: `10:00`, `10.30`, `3pm`, `5 μ.μ.`, `στις 10`, and ranges `10:00-12:00`,
  `από 10:00 έως 12:00`, which set the end. Without a time the event is all-day.
* A time zone right after the time (same line): `UK time`, `ώρα Ελλάδος`, `ώρα Κύπρου`, `CET`/`CEST`, `EET`,
  `BST`, `EST`/`ET`, `PST`/`PT` and other abbreviations in capitals, `GMT+2`, `UTC−5`, `(UTC+02:00)`, `GMT`/`UTC`,
  `Central European Standard Time`, an IANA name like `Europe/London`, or a city as Zoom writes it
  (`03:00 PM Athens`). The time is converted to your own time zone, and the description keeps what the email
  said (`Time in the email: 15:00 CET (Europe/Berlin)`). Named zones follow daylight saving time, so
  `15:00 CET` in July is Central European summer time, as people mean it; `GMT+2` is always UTC+2.

A date without a year is the nearest one around when the email was sent, preferring the future. When the email
names several dates, the first one that is not in the past wins. Quoted replies (`> …`, *On … wrote:*,
*Στις … έγραψε:*, Outlook's *From: … Sent: …*) are ignored; in a forwarded email (`Fwd:`, `ΠΡΘ:`) the forwarded
text is read. If nothing is found, Betterbird's own detection gets a try, and if that finds nothing either the
window opens with the usual default time and a note says so.

## Options

Add-ons and Themes → Manos Event → Preferences: the key (default <kbd>E</kbd>), the calendar, how to read dates
like 05/01, the description (subject and link, the default, or the full one with the email's text), and whether
the Location gets the subject and link.

## Install

Needs Thunderbird or Betterbird **128 or newer** and `xpinstall.signatures.required = false` in the Config Editor
(the build is unsigned; your other Manos add-ons need the same).

```bash
python3 build.py          # checks syntax, runs the tests, writes dist/manos-event-<version>.xpi
```

Add-ons and Themes → gear → *Install Add-on From File…* → `dist/manos-event-<version>.xpi`.

## How it works

* `src/dates.js`: finds the date and time (Greek and European formats); the tests cover it in detail.
* `src/background.js`: finds the email, reads its text, asks `dates.js`, and composes the description.
* `src/text.js`: the email's text without HTML: tags, styles and scripts removed, links kept as `text (address)`,
  Outlook Safe Links and Google redirects unwrapped. Used for the description and for the date search.
* `src/link.js`: the `mid://` link format (the same as in Manos Copy Link).
* `src/experiments/manosEvent/`: WebExtensions have no key binding for a bare letter and no calendar API, so this
  privileged part listens for the key, reads the selection, lists the calendars and opens Betterbird's event
  window. `openDialog()` follows Betterbird's own `calendarExtract.extractFromEmail()` (MPL 2.0), and that file
  is under the MPL 2.0. One difference: Betterbird puts `mid:<Message-ID>` in the event's URL (Link) field, which
  Google's CalDAV server refuses with error 500 (Google does not take a URL set by the client), so the event
  could not be saved in a Google calendar. This add-on leaves that field empty; the link is in the description.
* `tests/`: `node --test tests` (the date finder, the background page against a stand-in `messenger`, package
  checks). The privileged part is not covered by the tests: try it in Betterbird after installing.
