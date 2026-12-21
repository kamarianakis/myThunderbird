# Changelog

## 1.2.0

* The keys are swapped: <kbd>L</kbd> now copies the Markdown link `[Subject](mid://…)` and
  <kbd>Shift</kbd>+<kbd>L</kbd> just the link. The right-click menu lists them in that order.

## 1.1.0

* Dots in the link are written as `%2E` (`…%40example%2Ecom`), so apps do not take the end of the link for a web
  address. The Betterbird Link Helper decodes them; links copied with 1.0.0 keep working.

## 1.0.0

* <kbd>L</kbd> copies `mid://<encoded Message-ID>` for the email on screen or the selected emails;
  <kbd>Shift</kbd>+<kbd>L</kbd> copies `[Subject](mid://…)`. Also in the message list's right-click menu.
* The letter is set in the options.
