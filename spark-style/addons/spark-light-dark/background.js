// Keyboard shortcut -> toggle. The shortcut itself comes from the preferences.
let prefs = SparkPrefs.defaults();
async function apply(p) {
  prefs = p;
  try {
    await browser.commands.update({ name: "toggle-light-dark", shortcut: p.enabled ? p.shortcut : "" });
  } catch (e) {
    console.warn(SPARK.title + ": shortcut not changed", e);
  }
}
SparkPrefs.onChange(apply);
SparkPrefs.load().then(apply);
browser.commands.onCommand.addListener(name => {
  if (name == "toggle-light-dark" && prefs.enabled) {
    browser.sparkLightDark.toggle(prefs.lightId, prefs.darkId).catch(e => console.error(SPARK.title, e));
  }
});
