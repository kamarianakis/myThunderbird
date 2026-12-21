# Changelog

## 1.7.0

* The event's Location gets the subject and the link to the email, `Subject — mid://…`, which Fantastical and
  Google Calendar show right in the event. A new "Location" option turns it off.

## 1.6.0

* Dots in the link to the email are written as `%2E` (`…%40example%2Ecom`), as in Manos Copy Link 1.1.0, so
  apps do not take the end of the link for a web address.

## 1.5.0

* The short description is the subject and, on the next line, the link to the email, instead of Markdown
  `[Subject](mid://…)`: calendar apps showed the Markdown as plain characters, with nothing to click.

## 1.4.0

* The description is now only the subject as a link to the email, `[Subject](mid://…)`, as Shift+L in Manos Copy
  Link copies it: Fantastical 2 showed no notes at all when they were long. The long description (sender, date,
  where the date was found, the email's text) is an option ("Description" in the preferences), replacing the
  "add the email's text" checkbox.

## 1.3.0

* Google calendars get the description as plain text only. Betterbird's event window had saved it with an HTML
  copy full of its own markup, which Google kept and Fantastical did not show; such an event from this add-on is
  now saved once more without the HTML copy.
* New description layout: "Open the email", "From: Name (address)", "Sent: Mon, 21 Dec 2026, 19:04",
  "As written in the email: …" (now for every date found, with parentheses closed: "3pm (UK time)"), then
  "Message:" and the text. No signature after a "-- " line; < and > become ‹ and ›.

## 1.2.0

* The description is plain text: HTML tags, styles and scripts are removed (also from "plain text" parts that are
  really HTML), links stay as "text (address)", Outlook Safe Links and Google redirect links are unwrapped to the
  real address. Gmail's one-line-per-`<div>` emails keep their line breaks.
* Betterbird's own HTML-to-text conversion is no longer used (it dropped the links).

## 1.1.0

* Time zones written after a time (UK time, ώρα Ελλάδος, CET, EST, GMT+2, UTC−5, (UTC+02:00), Europe/London,
  Zoom's "03:00 PM Athens", …) are read, and the time is converted to your own time zone. The description gets a
  "Time in the email" line with the original.
* Times followed by "Europe/…" were taken for prices in euro and ignored.

## 1.0.1

* Saving in a Google calendar failed with "MODIFICATION_FAILED, Server replied with 500": the event no longer gets
  a URL (Link) property, which Google's CalDAV server does not accept from clients. The link to the email stays in
  the description.
* Control characters from the email's text are taken out of the description.

## 1.0.0

* <kbd>E</kbd> opens Betterbird's New Event window for the email on screen, <kbd>Shift</kbd>+<kbd>E</kbd> a New Task
  window; also in the message list's right-click menu.
* Finds Greek and European dates and times (month names, numeric dates, ranges, αύριο/σήμερα, weekdays); falls
  back to Betterbird's own detection; selected text limits the search; quoted replies are ignored.
* The event links back to the email (`mid:` in the URL field, `mid://` in the description); 1.0.1 drops the
  URL field.
* Options: key, calendar, how to read 05/01, email text in the description.
