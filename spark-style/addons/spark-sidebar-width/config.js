/* Title, description and preferences of this add-on (read by the background page and the options page). */
const SPARK = {
  "title": "Spark Sidebar Width",
  "description": "Publishes the real width of the left column (icon rail + folder pane) as the CSS variable --sp-sidebar-w, so the Spark stylesheet can line up the navy bar and the tabs with it. Needed by spark2.css; useless without it.",
  "fields": [
    {
      "key": "enabled",
      "type": "checkbox",
      "label": "Keep --sp-sidebar-w up to date",
      "default": true,
      "help": "Off: the navy bar and the tab strip stop following the folder pane when you resize it."
    },
    {
      "key": "intervalMs",
      "type": "number",
      "label": "Check every (milliseconds)",
      "default": 300,
      "min": 100,
      "max": 5000,
      "help": "Lower follows a drag of the divider more smoothly; higher uses less CPU."
    }
  ]
};
