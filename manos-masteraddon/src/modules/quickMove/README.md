# Quick Move for Thunderbird

A Postbox-style quick mover for Thunderbird. Press a key, type part of a
folder name from **any of your accounts**, press Enter, and the message (or
the whole thread) goes there. No mouse, no dragging, and it works across
accounts, even between two different IMAP servers.

## Keys

Used in the message list or in an open message, when you are not typing in a
text field.

| Key | Action |
|-----|--------|
| `M` | Move the selected message's whole thread |
| `C` | Copy the whole thread (the original stays) |
| `G` | Go to a folder (nothing is moved or copied) |
| `Z` | Undo the last Quick Move or Quick Copy, including moves between accounts |
| `Shift+M` / `Shift+C` | Same as `M` / `C`, but only the selected message(s), not the thread |
| `Alt+M` | Fallback shortcut for `M` (a normal extension command; rebind it under Add-ons Manager > Manage Extension Shortcuts) |

Inside the picker:

| Key | Action |
|-----|--------|
| type | Filter the folders of all accounts |
| `Up` / `Down` (or `Ctrl+N` / `Ctrl+P`), `Tab` | Choose a row; `Tab` completes the name |
| `Enter` or click | Do it |
| `Cmd/Ctrl+Enter` | Create the typed folder (see below) |
| `Esc` or click outside | Cancel |

`Cmd+Z` is still Thunderbird's own undo and works for same-account moves.
`Z` and the toolbar history button work for everything, including copies and
moves between accounts.

## Search

Every word you type must match the folder name, its parent path or the account
name, so `work inb` finds the Inbox of the account called Work and `prj` finds
`Projects`. A typed path such as `projects/2026` matches nested folders. Case
and accents are ignored (so Greek and other scripts work). Recently used
folders come first, and the folder you are already in is hidden.

## Creating folders

If what you type is not an existing folder, the list ends with
**Create "..."** rows, one per account. The accounts that already contain part
of your path come first, and each row says what will be new. Nested paths work:
`Projects/2026/Q1` creates whatever is missing, reusing folders that exist.
`Cmd/Ctrl+Enter` creates the folder in the first suggested account.

## Background work and history

- The picker closes the moment you press Enter. The work continues in the
  background; slow cross-account jobs show a notification, and problems are
  listed in the history.
- The toolbar button (curved arrow) opens the history: recent moves and copies,
  their problems, and an **Undo** button for each. `Z` undoes the latest one.
- Undoing a cross-account move re-imports the message into its source folder
  (unless it is already there) and sends the copy in the destination to that
  account's Trash. The original also stays in the source account's Trash until
  you empty it. Right after a move an IMAP server may need a moment before the
  message is visible to undo; if undo says "not found", wait and retry.

## Install

Needs Thunderbird 140 or newer (developed on 160). A bare letter key cannot be
bound by a normal extension, so the add-on contains a small Experiment API and
is therefore unsigned; Thunderbird must be allowed to load it.

**Quick try (until Thunderbird restarts):** Add-ons Manager > gear icon >
*Debug Add-ons* > *Load Temporary Add-on* > choose `manifest.json`.

**Permanent:** run `./build.sh` to make `quick-move.xpi`, set
`xpinstall.signatures.required` to `false` in Settings > General > Config
Editor, then Add-ons Manager > gear icon > *Install Add-on From File...*.

## How it works

- `experiment/` is the privileged part. It listens for the keys in the mail
  windows (ignoring text fields and modifier keys), draws the in-window picker,
  and expands messages to their threads.
- `background.js` builds the folder list, runs moves and copies, keeps the
  history and does undo. Same-account moves use `messages.move(..., {isUserAction: true})`,
  so they are on Thunderbird's own undo stack. Moves **between accounts** are
  done by hand, one message at a time: download the raw message, import it into
  the destination, then move the original to its account's Trash. Each step
  reports its own error, and whatever can be moved is moved.
- `picker/match.js` is the folder matcher (pure JavaScript, unit tested).
  `picker/picker.html` is a popup-window fallback used if the in-window picker
  cannot be shown.
- `history/` is the toolbar popup, `options/` the preferences page.

Tests: `deno test --allow-read test/`.

## Troubleshooting

**Office 365 / Exchange: deleting or "remove the original" fails.** Exchange
calls its trash folder `Deleted Items`. If Thunderbird has a stray folder named
`Trash` subscribed on that account (the server then answers
`NO [TRYCREATE] The destination mailbox could not be found.` to every delete),
create a real folder named `Trash` in Outlook on the web so deletes work, then
open this add-on's Preferences, choose the account, and use *Unsubscribe from a
stray folder* for `Trash`. Restart Thunderbird afterwards, and only then
delete the extra `Trash` folder online.

**Office 365 sign-in can take a couple of minutes after Thunderbird starts.**
Wait until new mail arrives before moving anything to or from those accounts.

## Known limits

- A thread is expanded within the folder you are in (Thunderbird threads are
  per folder), so replies sitting in Sent are not moved with it.
- Moves between accounts are slower, because every message is downloaded and
  uploaded again, and `Cmd+Z` does not cover them (use `Z` or the history).
- Between accounts the read and flagged state is carried over. Tags are kept
  where the destination server accepts them and dropped where it does not.
