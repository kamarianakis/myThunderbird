/* Title, description and preferences of this add-on (read by the background page and the options page). */
const SPARK = {
  "title": "Spark Light / Dark",
  "description": "Switch Thunderbird between light and dark with a keyboard shortcut (Alt+L), by enabling the other of two theme add-ons. The macOS appearance is not touched.",
  "fields": [
    {
      "key": "enabled",
      "type": "checkbox",
      "label": "Enable the shortcut",
      "default": true,
      "help": "Off: the shortcut does nothing."
    },
    {
      "key": "shortcut",
      "type": "text",
      "label": "Shortcut",
      "default": "Alt+L",
      "maxLength": 40,
      "pattern": "^(?:(?:Ctrl|Alt|Command|MacCtrl|Shift)\\+){1,3}(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Comma|Period|Home|End|PageUp|PageDown|Space|Insert|Delete|Up|Down|Left|Right)$",
      "help": "For example Alt+L, Ctrl+Shift+D, Command+Shift+L. Needs a modifier (Alt, Ctrl, Command, MacCtrl) and a key."
    },
    {
      "key": "lightId",
      "type": "themeId",
      "label": "Light theme (add-on ID)",
      "default": "spark2-light@local",
      "maxLength": 100,
      "help": "The theme enabled when the window is dark."
    },
    {
      "key": "darkId",
      "type": "themeId",
      "label": "Dark theme (add-on ID)",
      "default": "spark2-dark@local",
      "maxLength": 100,
      "help": "The theme enabled when the window is light."
    }
  ]
};
