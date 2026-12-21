# myThunderbird

Thunderbird extensions and a theme I wrote for my own workflow.

| Project | What it does |
|-----------|--------------|
| [quick-move](quick-move/) | Postbox-style keyboard mover: press `M`, type part of a folder name from any account, press Enter. Also copy (`C`), go to folder (`G`), undo (`Z`), new nested folders, and history. |
| [spark-style](spark-style/) | Spark Classic / Mac Mail look for Thunderbird 160: navy sidebar, unified mailbox, tabs in the top strip, conversation cards for threads, <kbd>T</kbd> tag popup, light/dark toggle, Unread Only button. Stylesheets plus add-ons, with an install script. |
| [manos-masteraddon](manos-masteraddon/) | One modular add-on with a settings page (one tab per module, live apply): light/dark toggle, <kbd>T</kbd> tag popup, Quick Move (<kbd>M</kbd>), Inbox on account click, full thread view, header Details link. Replaces `spark-style`'s `spark2-extras` and the standalone `quick-move`. Build with `python3 build.py`; has tests. |
| [manos-theme](manos-theme/) | The Spark 2 colours and stylesheet as one theme (light and dark) for Thunderbird ESR. |
| [manos-conversation](manos-conversation/) | Thread view for the message pane (cards, newest pinned on top). Standalone, derived from NovaBird-Conversation (MIT) without the NovaBird-DB and AI hooks. Build with `python3 build.py`; has tests. |
| [manos-send-preview](manos-send-preview/) | Delayed send with an undo overlay and queue, plus a hover preview for PDF and image attachments (also on Manos Conversation's chips). Standalone, derived from NovaBird-Send and NovaBird-Extension (MIT). Build with `python3 build.py`; has tests. |
| [manos-copy-link](manos-copy-link/) | <kbd>L</kbd> copies `[Subject](mid://…)` for Markdown apps; <kbd>Shift</kbd>+<kbd>L</kbd> copies just the link to the selected email (`mid://…`), which Things and other apps treat as one link. Build with `python3 build.py`; has tests. |
| [manos-event](manos-event/) | <kbd>E</kbd> opens Betterbird's New Event window filled in from the email (Greek and European dates and times found, link back to the email); <kbd>Shift</kbd>+<kbd>E</kbd> a task. Build with `python3 build.py`; has tests. |
| [manos-things](manos-things/) | <kbd>Shift</kbd>+<kbd>T</kbd> opens Things' Quick Entry with the email's subject as the title and `[Subject](mid://…)` in the notes, left open so you can add a deadline before saving. The shortcut is set in the add-on's preferences. Build with `python3 build.py`; has tests. |
| [mid-link-helper](mid-link-helper/) | A tiny macOS app that makes *Copy Message Link* links (`mid:`) open the email in Betterbird when clicked in Things, Obsidian, Notes and other apps. Install with `./install.sh`. |
