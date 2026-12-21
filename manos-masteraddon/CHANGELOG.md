# Changelog

## 2.0.6

* Tags: the popup opens on <kbd>T</kbd> (or the key set in the settings) on its own, no longer on
  <kbd>Shift</kbd>+<kbd>T</kbd>. Caps Lock still works.

## 2.0.5

* Quick Move: the key-hook diagnostics are kept in memory and shown under *Settings → Manos → Quick Move → Diagnostics* (the
  file in the profile was never written and the experiment's console does not reach the process log).

## 2.0.4

* Quick Move's diagnostic lines are also appended to `<profile>/manos-debug.log` (an experiment's console does not always reach the
  process log).

## 2.0.3

* Quick Move's key hook and the module host log a short line (console.info) when a module starts, when the hook is
  registered, and why a key was ignored (text field, window type, tab mode, no window object) or that it fired. For
  diagnosing "M does nothing"; harmless otherwise.

## 2.0.2

* A module that fails to start now shows a notification (it used to be visible only in the General tab and the console).
* Quick Move: a failure while opening the picker shows a notification.

## 2.0.0

* **Renamed** to *Manos Master Add-on* (folder `manos-masteraddon`, package `manos-masteraddon-<version>.xpi`). The add-on
  id stays `manos@local`, so installing it over 1.x keeps the settings.
* **Quick Move is now a module** (merged from the standalone add-on, 1.6.0). Its folder list no longer fails as a whole when
  Thunderbird cannot convert one folder (it was empty with "An unexpected error occurred" when NovaBird's virtual folders
  existed); unreadable folders are skipped and named in a notification. History and tools are in the module's tab; the
  history button is on the message header.
* **Modules can have a background part** (`modules/<id>/background.js`) and declare what they need in the manifest
  (permissions, commands, experiment APIs, actions, minimum version); `build.py` generates `manifest.json` from
  `manifest.base.json` and the `module.json` files. The modules panel can show a page of the module's own.
* Minimum Thunderbird version is now 140 (Quick Move's).
* The Settings pages keep a neutral light sidebar; together with the theme no longer setting sidebar colours (Manos Light and
  Dark 1.1) this fixes the unreadable sidebars in Settings and the Add-ons Manager.
* The *Install themes* button also updates older installed Manos themes.

## 1.0.3

* Light / Dark: the two themes now ship inside the add-on. *Light / Dark → Install the Manos Light and Dark themes* installs them
  in one click and keeps your current theme active. Without them Alt+L had nothing to switch to and failed silently; a failed
  switch now shows a notification.
* *General → Keep Settings stock* (was "Settings always light"): Settings, Account Settings and the Add-ons Manager also keep the
  system font and size (`font: message-box`), so neither the theme nor `mail.uifontsize` / `font.*` change them. Colours stay light.
  The page is no longer limited to about:preferences; the Manos link and category stay Settings-only.

## 1.0.2

* Settings can be kept in the light look permanently (*General → Settings always light*, on by default): the Settings page and
  the Manos page are pinned to the light scheme and NovaBird's Settings colours come from the Manos Light palette, whatever
  the theme is. Switch it off to make Settings follow the theme.
* Settings entry: NovaBird computes its Settings colours once when the page loads, so flipping light/dark with Settings
  open left a half-light, half-dark page (light panel, faint icons, dark labels on dark cards). The page is now reloaded,
  on the same section, when its colours no longer match the theme.

## 1.0.1

* Light / Dark: removed the "appearance setting" mode. Thunderbird only *writes* `browser.theme.toolbar-theme` and
  `content-theme`; a theme's dark variant follows the macOS appearance and cannot be forced, so that mode did
  nothing. The button swaps `Manos Light` / `Manos Dark` (built from the same source as the `Manos` theme), and the
  settings show whether each theme ID is installed.
* Settings page: light/dark is now detected from the colour the page actually sits on and follows theme changes.
  Before, it could stay dark inside a light Settings page.
* Settings entry: NovaBird's Settings navigation was unreadable (dark text on the dark sidebar colour) with a theme that
  has a dark sidebar and a light toolbar; the entry now uses the theme's sidebar text colour when the contrast is poor.

## 1.0.0

First release. Replaces `spark2-extras` 1.10 and the standalone `manos-tags` 1.0.

* Modular: `core` + one folder per feature under `src/modules/`.
* Settings page with one tab per module, live apply, export / import / reset.
* Optional *Settings → Manos* entry (also added to NovaBird's navigation when present).
* Tags: trigger key, number of suggestions and "allow creating tags" are settings.
* Layout: update interval is a setting.
* Not carried over: `expandThreadSummary` (never started by the old add-on).
