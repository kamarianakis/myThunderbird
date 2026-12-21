# spark-style

Makes Thunderbird 160 (macOS) look and behave like Spark Classic / Mac Mail, with one unified mailbox. It is a stylesheet plus a few small extensions. Nothing here touches your mail.

## What you get

**Look (`chrome/`)**
- Navy sidebar and icon rail, light top bar and message list, blue accent. Light and dark follow the Thunderbird appearance setting.
- Vertical layout (folders, list, message), card-style message list, Helvetica Neue fonts.
- Top row is a slim strip. The toolbar buttons sit in a small strip at the bottom left. Search is hidden until you press <kbd>Cmd</kbd>+<kbd>K</kbd>.
- Tabs show in the top strip, on its light part. With one tab open the tab bar is hidden.
- Accounts under the unified Inbox are plain rows with a colour dot.

**Conversation view** (Spark 2 Extras). Click a thread and every message is shown as a card, newest first, instead of Thunderbird's thread summary.
- Long recipient lists are cut to two lines with a "Show all" button.
- "See More" folds only the indented quoted text, including Apple Mail's two-block replies.
- Cards load lazily and stay hidden until sized, so opening a long thread is smooth.

**Tags** (Spark 2 Extras). Press <kbd>T</kbd> on a message or thread:
- Type to filter your existing tags, <kbd>↑</kbd>/<kbd>↓</kbd> to move, <kbd>Tab</kbd> completes, <kbd>Enter</kbd> adds or creates, <kbd>Esc</kbd> closes.
- Added tags show as chips with an ✕ to remove them.
- Nested tags: type `Parent/Child`. New tags get a colour automatically.
- Not done yet: chips in the message header and cards, and a nested tree in the left Tags section.

**Message header** (Spark 2 Extras). The header shows the normal short view. A small **Details** link at the right of the subject switches to all raw headers (Received, X-Mozilla-Status, ...) and back. Forwards stay clean as long as Details is off.

**Other**
- Light/dark toolbar button (<kbd>Alt</kbd>+<kbd>L</kbd>).
- Clicking an account opens its Inbox.
- Unread Only: toolbar button (<kbd>Alt</kbd>+<kbd>U</kbd>) that shows only unread messages in the folder.

## Contents

| Path | What it is |
|------|------------|
| `chrome/spark2.css` | The look. `userChrome.css` loads it with one `@import`. |
| `chrome/airmail2.css` | An alternative Airmail-like look. Swap the commented `@import` in `userChrome.css` to use it. |
| `chrome/userContent.css` | Text smoothing and fonts inside messages and the compose editor. |
| `user.js` | Preferences: enable the stylesheets, vertical layout, cards, fonts, normal message headers, hide the tab bar for one tab. |
| `extensions/spark2-extras/` | Experiment add-on: conversation view, tag popup, Details link, light/dark button, Inbox on account click, sidebar width tracking. |
| `extensions/spark2-theme/`, `spark2-light/`, `spark2-dark/` | Colour themes: follows the system, always light, always dark. |
| `extensions/unread-only/` | The Unread Only button. |
| `build.sh` | Builds each extension into `dist/<id>.xpi`. |
| `install.sh` | Builds, then copies everything into a profile. |
| `build-betterbird.py` | Builds the Betterbird edition of Spark 2 Extras (no light/dark button; <kbd>Alt</kbd>+<kbd>L</kbd> still switches) into `dist/betterbird/`. |
| `addons/` | Spark 2 Extras split into five independent add-ons, each with its own preferences page (see below). `python3 addons/build.py` builds them into `dist/addons/`. |

## Separate add-ons with preferences (`addons/`)

`spark2-extras` is one add-on that does everything. `addons/` has the same features as five add-ons you can install, turn off or remove one by one. Each has a preferences page (Add-ons and Themes, the add-on, *Preferences*) that saves every change at once and applies it without restarting; *Reset to defaults* is at the bottom.

| Add-on | What it does | Preferences |
|--------|--------------|-------------|
| `spark-light-dark` | <kbd>Alt</kbd>+<kbd>L</kbd> switches between the two Spark 2 themes (no toolbar button). | on/off, the shortcut, the two theme IDs (shows whether each is installed) |
| `spark-tags` | <kbd>T</kbd> tag popup with autocomplete, nested tags and ✕ chips. | on/off, the key, how many suggestions, allow creating tags |
| `spark-account-inbox` | Clicking an account opens its Inbox. | on/off, which accounts it applies to |
| `spark-thread-messages` | Clicking a thread shows every message as a card. | on/off, most messages shown, messages loaded at once, fold quoted text |
| `spark-sidebar-width` | Publishes `--sp-sidebar-w`, which `spark2.css` uses to line up the navy bar and the tabs. Keep it with the stylesheet. | on/off, check interval |

New features go in a new folder in `addons/` (copy a small one such as `spark-account-inbox`). `addons/shared/` (preferences store, background helper, options page) is copied into every package by `build.py`, so the add-ons do not depend on each other.

Install by hand: Add-ons and Themes, gear, *Install Add-on From File*, one `.xpi` from `dist/addons/` at a time. **Remove `Spark 2 Extras` first** (or disable it): it contains the same features, so everything would run twice. The two theme add-ons (`spark2-light`, `spark2-dark`) stay.

## Install

Quit Thunderbird first. Find your profile folder in Thunderbird under Help > Troubleshooting Information > Profile Folder.

```bash
./install.sh "/Users/you/Library/Thunderbird/Profiles/xxxx.default-release"
```

This backs up existing `chrome/*.css` files as `.bak`, copies the stylesheets and the `.xpi` files, and only writes `user.js` if the profile has none. Start Thunderbird and enable the extensions and one Spark 2 theme under Tools > Add-ons and Themes.

To change one thing, edit the file here, run `./install.sh ...` again and restart Thunderbird.

## Notes

- Developed against Thunderbird 160 on macOS. The CSS relies on Thunderbird's internal element ids, so a major update can break parts of it.
- `spark2-extras` is an Experiment add-on (it runs privileged code in the Thunderbird window). Only install add-ons whose code you have read.
- Tags are stored on the messages in Thunderbird. For IMAP accounts Thunderbird tries to sync them to the server as keywords, and whether that works depends on the server.
- Mail signatures are not included. Mac Mail's `.mailsignature` files can be reused as HTML files and set per identity in Account Settings.
- The startup delay (a blank window for a few seconds) is Thunderbird itself, not these add-ons or the CSS.
