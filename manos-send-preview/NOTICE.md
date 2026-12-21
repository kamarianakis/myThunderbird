# Notice

Manos Send & Preview is derived from two parts of [NovaBird](https://github.com/Novabird-Addons/NovaBird)
(MIT licence, see `LICENSE`):

- **Delayed send with undo** from *NovaBird-Send* 1.0.4 (`novabird-send/`).
- **Attachment preview on hover** from the `attachPreview` experiment of *NovaBird-Extension* 1.12.6
  (`novabird-extension/`).

Source commit: `4e0f5d6` (2026-11-15).

Changes made here:

- One add-on for both features: new name and id (`manos-sendpreview@local`), so it can sit next to NovaBird
  without clashing. Element ids, the `GenericSendMessage` wrapper marker and the log prefixes were renamed
  too. Do not run it together with NovaBird-Send or NovaBird-Extension's preview: both would hook the same
  places.
- One options page for both (sending, overlay, time bar, colours, attachment preview). Two new settings:
  `previewEnabled` and `previewDelay`; the background script hands them to the experiment.
- Attachment preview: removed the hook for the right-hand "attachments" strip of NovaBird's calendar pane
  (it needs another NovaBird component). The four small helpers that used to live in that other experiment
  (`hdrAttachments`, `currentHdr`, `conversationHdrs`, `senderName`) are ported into the preview experiment,
  so the chips of Manos Conversation still resolve to their attachment. The sender shown on a card is
  compared without its `<address>`.
- Only the English locale is kept; "Betterbird" wording changed to "Thunderbird".
- Added `build.py` and a node test suite (send logic on a stubbed `messenger`, the preview experiment on
  stubbed Gecko globals, package checks).

Code comments are still mostly German, as upstream.
