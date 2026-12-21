/* Background helper: keep a feature running with the current preferences.
 * api = the add-on's experiment namespace with start(opts) and stop(). A change in the
 * options page restarts just this feature (no Thunderbird restart). */
async function SparkRun(api) {
  let busy = Promise.resolve();
  const apply = prefs => {
    // One at a time, in order, so quick successive changes cannot overlap.
    busy = busy.then(async () => {
      try {
        if (prefs.enabled) {
          await api.start(prefs);
        } else {
          await api.stop();
        }
      } catch (e) {
        console.error(SPARK.title + ": could not apply the preferences", e);
      }
    });
    return busy;
  };
  SparkPrefs.onChange(apply);
  await apply(await SparkPrefs.load());
}
