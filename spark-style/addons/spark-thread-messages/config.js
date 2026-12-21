/* Title, description and preferences of this add-on (read by the background page and the options page). */
const SPARK = {
  "title": "Spark Thread Messages",
  "description": "Clicking a thread shows every message as a card (newest first): a header with sender, subject, recipients and date, and the real message below it (HTML, images, links) in one scrolling column.",
  "fields": [
    {
      "key": "enabled",
      "type": "checkbox",
      "label": "Show full messages in threads",
      "default": true,
      "help": "Off: Thunderbird's own thread summary."
    },
    {
      "key": "maxMessages",
      "type": "number",
      "label": "Most messages shown",
      "default": 40,
      "min": 1,
      "max": 200,
      "help": "Longer threads show only the newest ones."
    },
    {
      "key": "eagerLoad",
      "type": "number",
      "label": "Messages loaded at once",
      "default": 3,
      "min": 1,
      "max": 20,
      "help": "The first cards load immediately, the rest when you scroll near them."
    },
    {
      "key": "collapseQuotes",
      "type": "checkbox",
      "label": "Fold quoted earlier messages",
      "default": true,
      "help": "Hides the quoted reply (the indented block with a line on the left) behind a See More button."
    }
  ]
};
