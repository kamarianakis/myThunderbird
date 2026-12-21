# Changelog

## 1.3.0

- **Removed the Spam / Not spam button** from every card, together with its two background actions. The add-on
  can no longer mark mail as junk or move it between folders; a click there marked the message as junk, moved
  it to the account's junk folder and trained Thunderbird's junk filter. Use Thunderbird's own Junk / Not Junk
  buttons instead.
- Dropped the permissions only that button needed: `messagesUpdate`, `messagesMove`, `accountsRead`. The add-on
  keeps reading mail, deleting (to the Trash, via the Delete button) and composing replies.
- The 1.2.0 note about a "Not spam" button on junked cards no longer applies; junked thread members are still
  shown (option unchanged).

## 1.2.0

- New option **Keep a thread's own junked messages in the thread** (Settings tab, on by default). A message in
  the Junk folder used to vanish from its thread, so a thread whose other messages were all junked fell back to
  the plain single-message view. Now a junked message stays when its reply chain (References) links it to the
  thread. Messages that only share the subject stay hidden, and the Trash is always hidden. Junked cards show
  no extra button (the Spam button went away in 1.3.0).
- Thunderbird's index (Gloda) does not cover Junk folders. When it reports thread members it cannot resolve
  (junked ones, or ones never received) and the option is on, the thread is looked up by search instead, which
  does see Junk. Turn the option off to use the index answer as before.

## 1.1.0

- Sender and recipient information on every card. The "to ..." line now stays on collapsed cards (it used to be
  removed when a preview line loaded or a card was folded) and includes Cc.
- New **Details** link on each card: From, To, Cc, Bcc with full addresses, the full date, subject and folder.
  Right-click an address to copy it. **All headers** inside it lists the raw headers (replaces Spark 2 Extras'
  "Details" switch for `mail.show_headers`).
- New options (Settings tab, "Sender and recipient information"): recipient line always / only open / never,
  include Cc, names shown before "+n", sender address as tooltip / always / hidden, Details link, open the
  selected message's details at once, offer All headers.
- Background: new `headers` message; messages carry `to`, `cc`, `bcc` and `fullAuthor`.

## 1.0.1

- Softer cards: the theme colour in the card background drops from 45% to 15% by default, and there is a new
  option "Card tint (%)" on the Look tab (0 to 60; 0 is plain white or black). Applies from the next message you open.

## 1.0.0

First release, derived from NovaBird-Conversation 0.15.4.2 (see NOTICE.md).

- Own id `manos-conversation@local`, own names for the injected style, the header-hiding attribute and the thread hook.
- Removed the NovaBird-DB lookup, its "Maximum messages" option and the engine choice "NovaBird-DB only".
  A stored engine of `db` becomes `auto`.
- Removed the NovaBird-Extension AI summary button and its message handler.
- Removed the unused `getMessageId` experiment function.
- English locale only.
- `build.py` (syntax check, tests, zip) and 34 tests: grouping, settings, package consistency
  (files, strings, API names, no calls to other add-ons) and the background script against a stubbed `messenger`.
