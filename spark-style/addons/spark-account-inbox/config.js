/* Title, description and preferences of this add-on (read by the background page and the options page). */
const SPARK = {
  "title": "Spark Account Inbox",
  "description": "Clicking an account in the folder pane opens its Inbox instead of the Account Central page.",
  "fields": [
    {
      "key": "enabled",
      "type": "checkbox",
      "label": "Open the Inbox when an account is clicked",
      "default": true
    },
    {
      "key": "excluded",
      "type": "accounts",
      "label": "Accounts it applies to",
      "default": [],
      "help": "Untick an account to keep Thunderbird's own account page for it."
    }
  ]
};
