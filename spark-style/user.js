// Spark-style look for Thunderbird (see chrome/userChrome.css)

// Needed so Thunderbird loads chrome/userChrome.css.
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);

// Vertical layout: folders | message list | message (like Spark / Airmail).
// 0 = classic, 1 = wide, 2 = vertical. Delete this line to choose by hand again.
user_pref("mail.pane_config.dynamic", 2);

// Card-style message list (0 = cards, 1 = table) with sender + date, then subject.
user_pref("mail.threadpane.listview", 0);
user_pref("mail.threadpane.cardsview.rowcount", 2);

// Roomier rows, like Spark (0 = compact, 1 = normal, 2 = relaxed).
user_pref("mail.uidensity", 2);

// Hide the tab strip while only one tab is open (Spark has no tabs).
user_pref("mail.tabs.autoHide", true);

// Mac Mail-like fonts: sans-serif Helvetica Neue instead of the old serif default.
user_pref("font.default.x-western", "sans-serif");
user_pref("font.name.sans-serif.x-western", "Helvetica Neue");
user_pref("font.default.el", "sans-serif");
user_pref("font.name.sans-serif.el", "Helvetica Neue");
user_pref("font.size.variable.x-western", 17);
user_pref("font.size.variable.el", 17);
// New messages are written in Helvetica (the font Mac Mail and Spark use).
user_pref("msgcompose.font_face", "Helvetica, Arial, sans-serif");
user_pref("msgcompose.font_size", "3");

// Normal message header (sender, subject, To). The raw headers (Received, X-Mozilla-Status ...)
// are behind the "Details" link that Spark 2 Extras adds; forwards stay clean.
user_pref("mail.show_headers", 1);
