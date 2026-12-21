# Manos Things

Press <kbd>Shift</kbd>+<kbd>T</kbd> on an email in Betterbird (or Thunderbird) and Things' **Quick Entry** opens,
filled in from the email:

| Field | Gets |
|-------|------|
| Title | the subject, without `Re:`, `Fwd:`, `ΑΠ:`, `ΣΧΕΤ:` and similar |
| Notes | `[Subject](mid://…)`, the same link <kbd>L</kbd> (Manos Copy Link) copies |

Nothing is saved yet: Quick Entry waits, so you can add a deadline (<kbd>⌘</kbd><kbd>⇧</kbd><kbd>D</kbd>), a When
date (<kbd>⌘</kbd><kbd>S</kbd>), tags or a list, then save it, or press <kbd>Esc</kbd> to drop it. In Things the
notes show the subject as a link; clicking it opens the email in Betterbird.

It uses the email on screen, or, when several are selected, puts all their links into one to-do titled with the
first subject. The command is also in the message list's right-click menu (*Add to Things…*).

**Clicking the link needs the [Betterbird Link Helper](../mid-link-helper/)**, a tiny Mac app that sends `mid:`
links to Betterbird.

## Shortcut

Add-ons and Themes → Manos Things → Preferences: click the box and press the shortcut you want, a letter on its own
or with any of Control, Option, Shift and Command. It applies at once. The page warns when another Manos add-on uses
the same keys (<kbd>L</kbd>, <kbd>E</kbd>, <kbd>T</kbd>, <kbd>M</kbd> and their Shift forms, <kbd>A</kbd>), since
both would run. The shortcut does nothing while you type in a text field.

## How Things is called

Things has a URL scheme. This add-on opens

```
things:///add?title=<subject>&notes=<link>&show-quick-entry=true
```

`show-quick-entry=true` makes Things show Quick Entry with the fields filled in instead of saving the to-do. No
authorization token is needed (Things asks for one only to change existing to-dos).

The link is opened with `open -g`, which hands it to Things without bringing Things to the front. Quick Entry then
floats over Betterbird and takes the keyboard, while Betterbird stays the active app: after Save or <kbd>Esc</kbd>
you are back in Betterbird, not in Things' main window. (If `open -g` fails, the add-on falls back to opening the
link the usual way, which brings Things forward.) You can try it from Terminal:

```bash
open -g "things:///add?title=Test%20from%20Betterbird&notes=Hello&show-quick-entry=true"
```

## Install

Needs Thunderbird or Betterbird **128 or newer**, Things 3 on the Mac, and `xpinstall.signatures.required = false`
in the Config Editor (the build is unsigned; your other Manos add-ons need the same).

```bash
python3 build.py          # checks syntax, runs the tests, writes dist/manos-things-<version>.xpi
```

Add-ons and Themes → gear → *Install Add-on From File…* → `dist/manos-things-<version>.xpi`.

## How it works

* `src/things.js`: the to-do for the emails (title, notes) and the `things:` link.
* `src/shortcut.js`: the shortcut: checking, naming (`Control+Option+Shift+Command+T`), reading it from a key press,
  and the keys the other add-ons use. Shared by the background page and the options page.
* `src/link.js`: the `mid://` link formats, a copy of Manos Copy Link's (a test checks they match).
* `src/background.js`: finds the email(s) and opens Things; the right-click menu.
* `src/experiments/manosThings/`: a WebExtension can neither bind a key without a modifier nor open another app's
  link, so this privileged part listens for the shortcut in the mail windows, hands the `things:` link to macOS
  with `open -g` (only `things:` links), and shows short notes. Its key hook is Manos Copy Link's and uses the physical key,
  so it also works with a Greek keyboard layout.
* `tests/`: `node --test tests` (the to-do and link, the shortcut, the background page against a stand-in
  `messenger`, package checks).
