# Manos Copy Link

Press <kbd>L</kbd> on an email in Betterbird (or Thunderbird) to copy a link to it. Paste the link into Obsidian,
Things or Notes; clicking it later opens that email again.

| Key | Copies | For |
|-----|--------|-----|
| <kbd>L</kbd> | `[Subject](mid://…)` | Obsidian and other Markdown apps |
| <kbd>Shift</kbd>+<kbd>L</kbd> | `mid://AB1PR01MB…%40AB1PR01MB1234%2Eeurprd01%2Eprod%2Eoutlook%2Ecom` | Things, Notes, anything |

It links to the email on screen, or, when several are selected, to each of them (one per line). A short note at the
bottom of the window confirms the copy. Both commands are also in the message list's right-click menu. The letter
can be changed in the add-on's options (Add-ons and Themes → Manos Copy Link → Preferences).

**Clicking the links needs the [Betterbird Link Helper](../mid-link-helper/)**, a tiny Mac app that sends `mid:`
links to Betterbird. Without it macOS does not know which app opens them.

## Why not Betterbird's own "Copy Message Link"

That gives `mid:<Message-ID>`, and a Message-ID looks like `something@host`. Things (and other apps that turn text
into links) see an email address there and link only that part, as a `mailto:` link. This add-on writes
`mid://`, encodes the `@` as `%40` and every dot as `%2E` (so the end, `outlook.com`, does not look like a web
address either), and the whole text is one link. The link still names the email by its
Message-ID, so it keeps working after the email is archived or moved to another folder or account.

## Install

Needs Thunderbird or Betterbird **128 or newer** and `xpinstall.signatures.required = false` in the Config Editor
(the build is unsigned; your other Manos add-ons need the same).

```bash
python3 build.py          # checks syntax, runs the tests, writes dist/manos-copy-link-<version>.xpi
```

Add-ons and Themes → gear → *Install Add-on From File…* → `dist/manos-copy-link-<version>.xpi`.

## How it works

* `src/link.js`: the two link formats (also used by the tests).
* `src/background.js`: finds the email(s) and copies the links; the right-click menu.
* `src/experiments/copyLink/`: a WebExtension cannot bind a bare letter key, so this privileged part listens for the
  key in the mail windows (not while typing in a text field), writes the clipboard and shows the note. Its key hook
  follows Quick Move's in `manos-masteraddon`. It uses the physical key, so <kbd>L</kbd> also works with a Greek
  keyboard layout.
* `tests/`: `node --test tests` (link formats, the background page against a stand-in `messenger`, package checks).
