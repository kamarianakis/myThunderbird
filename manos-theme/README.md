# Manos theme

Spark 2 colours (light and dark) plus the Spark 2 stylesheet in one Thunderbird theme.
It uses `theme_experiment.stylesheet` (the same mechanism as the NovaBird themes), so it needs Thunderbird ESR
and an unsigned-add-on setting like the [Manos Master Add-on](../manos-masteraddon/). A theme cannot carry scripts, so the
behaviour (light/dark button, tags, …) lives in that add-on.

**Why three packages:** a theme with a dark variant switches only with the macOS appearance; nothing inside
Thunderbird can force it. The Manos add-on's Light/Dark button therefore swaps between the two single-variant
themes, `Manos Light` and `Manos Dark`. Install those two (and use `Manos` alone only if you want to follow the system).

* `src/manifest.json` — colours for the light and the dark variant, copied from `spark-style/extensions/spark2-theme` **without the `sidebar*` colours**: Thunderbird applies those to every sidebar, including Settings and the Add-ons Manager, where a navy sidebar with a light toolbar was unreadable. `theme.css` paints the mail folder pane itself, so the mail look is unchanged.
* `src/theme.css` — `spark-style/chrome/spark2.css`, moved here from `userChrome.css`.
* `python3 build.py` — writes three packages from that one source: `manos-theme` (both variants, follows the macOS
  appearance), `manos-light` and `manos-dark` (one variant each).

Known difference from the userChrome version: a theme stylesheet is an *author* sheet, which ranks below the
*user* sheet `userChrome.css` is, so some rules can lose against Thunderbird's own styles. Fix by raising the
specificity of the rules that lose (NovaBird's themes prefix selectors with `:root:root:root:root`).
`userContent.css` (message-pane styling) cannot be part of a theme and stays in `spark-style/chrome/`.
