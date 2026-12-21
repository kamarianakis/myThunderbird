/* Title, description and preferences of this add-on (read by the background page and the options page). */
const SPARK = {
  "title": "Spark Tags",
  "description": "Press T on a message or thread: a small box where you type a tag, pick from the existing ones or create a new one (Parent/Child makes a nested tag), and press Enter. Tags already on the selection show as chips with an X.",
  "fields": [
    {
      "key": "enabled",
      "type": "checkbox",
      "label": "Enable the tag popup",
      "default": true
    },
    {
      "key": "key",
      "type": "text",
      "label": "Key that opens the popup",
      "default": "t",
      "maxLength": 1,
      "pattern": "^[A-Za-z0-9]$",
      "help": "One letter or digit, pressed on its own (no Ctrl, Alt or Command) while a message or thread is selected."
    },
    {
      "key": "maxSuggestions",
      "type": "number",
      "label": "Suggestions shown",
      "default": 8,
      "min": 1,
      "max": 30,
      "help": "How many existing tags the list shows at most."
    },
    {
      "key": "allowCreate",
      "type": "checkbox",
      "label": "Allow creating new tags",
      "default": true,
      "help": "Off: you can only pick tags that already exist."
    }
  ]
};
