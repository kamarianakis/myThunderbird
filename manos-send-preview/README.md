# Manos Send & Preview

Two things from NovaBird, in one small add-on, without the rest of NovaBird:

1. **Delayed send with undo.** After *Send*, the compose window disappears and a countdown (default 10 s,
   3-60 s) runs at the bottom of the main window.
   - **Undo** brings the window back unchanged (attachments, quote, signature).
   - **Send now** skips the wait.
   - Several messages queue up one after another.
   - Quitting with messages waiting saves them as drafts; a send in progress is waited for.
   - On an error (send failure, no connection, a hang of 20 s) the compose window comes back, with a notice
     (switchable). *Send later* and offline mode are left alone.
2. **Attachment preview.** Rest the mouse on a PDF or image attachment and a scrollable preview (pdf.js)
   opens next to it. It works in the attachment list of a message (reading pane, message tab, 3-pane tab),
   in the collapsed single-attachment line, and on the attachment chips of
   [Manos Conversation](../manos-conversation/). *Open* in the preview opens the attachment in its own tab;
   Esc or moving away closes it. Only mail and local file urls are ever loaded, never web addresses, and no
   SVG. Nothing is downloaded or changed.

Settings: Add-ons Manager, Manos Send & Preview, Options. Delay, notices, overlay size and position, time
bar, colours (theme or custom, with a readability check) and a live preview of the overlay; preview on/off
and its delay (0-3000 ms).

Derived from NovaBird-Send and NovaBird-Extension (MIT), see [NOTICE.md](NOTICE.md).

## Install

```bash
python3 build.py        # syntax check, runs the tests, writes dist/manos-send-preview-1.0.0.xpi
```

Then Thunderbird, Add-ons Manager, gear menu, *Install Add-on From File*. It uses experiment APIs
(`undoOverlay`, `attachPreview`), so it needs a Thunderbird that allows unsigned add-ons with experiments
(`xpinstall.signatures.required` off), like the other add-ons in this repository.

## Do not run together with

- NovaBird-Send, or NovaBird-Extension with its preview enabled: they hook the same compose and message
  windows. Switch the preview off in NovaBird-Extension, or disable those add-ons.
- Other "delay send" add-ons (for example Send Later or *Delay Send*): two wrappers around the send command.

## Not tested in a live Thunderbird yet

The logic is covered by tests on stubs; the overlay and the hover window were not driven in a real window.
Check once after installing: send a test mail to yourself and press Undo; hover a PDF in a received mail.
