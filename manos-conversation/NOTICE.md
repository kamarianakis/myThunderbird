# Notice

Manos Conversation is derived from **NovaBird-Conversation 0.15.4.2**, part of
[NovaBird](https://github.com/Novabird-Addons/NovaBird) (MIT licence, see `LICENSE`).

Changes made here:

- New name and add-on id (`manos-conversation@local`), so it can sit next to NovaBird without clashing.
- Removed the optional hooks into other NovaBird add-ons: the **NovaBird-DB** index lookup (and its
  "maximum messages" setting) and the **NovaBird-Extension** AI summary button. The add-on now sends
  no messages to other add-ons.
- Conversation lookup is Gloda, then Thunderbird's own search.
- Messages are identified by Thunderbird's numeric message ids only (the DB index keys are gone).
- Only the English locale is kept; "Betterbird" wording changed to "Thunderbird".
- Added `build.py` and a node test suite.

Code comments are still mostly German, as upstream.
