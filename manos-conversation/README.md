# Manos Conversation

Shows the messages of a thread as cards in Thunderbird's message pane: newest pinned on top, older ones
below, unread ones open. A standalone version of NovaBird's Conversation add-on, with nothing else of
NovaBird needed. Derived from NovaBird-Conversation 0.15.4.2 (MIT), see [NOTICE.md](NOTICE.md).

## What it does

- Replaces the standard header and the attachment bar in the reading pane with a conversation view
  (three looks: Soft, Clear, Thread).
- Finds the thread by Gloda (Thunderbird's own index), then by a search with `References` grouping.
  For mails without a reply chain it can group by subject (off / subject / smart).
  Messages of the thread that sit in Junk stay in it when the reply chain links them (option, on by default);
  the Trash is always left out.
- Reply, Reply all, Forward, Edit as new, Delete, open or save attachments, remote-content
  blocking per message or sender, collapsed quotes, copy address.
- Sender and recipient information on each card (To, Cc, a Details panel with full addresses, date and all headers), all switchable.
- Settings: add-on options page (Add-ons Manager, Manos Conversation, Options).

## What differs from NovaBird-Conversation

- No NovaBird-DB lookup and no AI summary button; the add-on talks to no other add-on.
- Own id (`manos-conversation@local`): it can be installed beside NovaBird, but do not enable both,
  they would hook the same places.
- English only.

## Install

```bash
python3 build.py        # checks, runs the tests, writes dist/manos-conversation-1.0.0.xpi
```

Thunderbird: Add-ons Manager, gear, Install Add-on From File, pick the `.xpi`. It is unsigned, so
`xpinstall.signatures.required` must be `false` (Thunderbird ESR or Developer/Beta builds honour it).

## Known limits

- Upstream was written and tested on Betterbird and Thunderbird ESR 153 (manifest minimum is 128). It reaches into Thunderbird internals
  (message pane, thread tree, Gloda); if one is missing, the options page lists which feature is off.
- Not tested at runtime on Thunderbird 161 or the monthly release. The tests run the background
  script against a stub, not inside Thunderbird.
- Only one of "Manos Conversation" and "Thunderbird Conversations" should be active (the add-on
  offers to turn the other off, never does it on its own).
- With Spark's `spark2-extras` thread-summary cards active, both draw a thread view; turn one off.
- Code comments are mostly German, as upstream.

## Tests

`node --test tests` (also run by `build.py`).
