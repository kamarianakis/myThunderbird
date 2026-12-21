#!/usr/bin/env python3
"""Build the Betterbird edition of Spark 2 Extras: same add-on, without the light/dark toolbar button.
Alt+L still switches light/dark (a named command instead of the button's shortcut).

Reads extensions/spark2-extras (not changed) and writes dist/betterbird/spark2-extras-<version>-betterbird.xpi.
The id stays the same and the version gets a ".<REVISION>", so it installs as an update over the normal one
and over older Betterbird builds. Raise REVISION when this script changes what it builds.
"""
import json, pathlib, zipfile

REVISION = 2  # 1: no button, no Alt+L; 2: no button, Alt+L kept

here = pathlib.Path(__file__).resolve().parent
src = here / "extensions" / "spark2-extras"
manifest = json.loads((src / "manifest.json").read_text())
del manifest["browser_action"]
shortcut = manifest["commands"].pop("_execute_browser_action")  # belongs to the button
manifest["commands"]["toggle-light-dark"] = shortcut
manifest["version"] += f".{REVISION}"
manifest["name"] += " (Betterbird)"
manifest["description"] = ("Tag popup on T, full messages in threads, and clicking an account opens its Inbox. "
                           "Betterbird edition: no light/dark button, Alt+L switches light/dark.")

lines = (src / "background.js").read_text().splitlines(keepends=True)
button = [l for l in lines if "browserAction" in l]
assert len(button) == 1, "background.js changed: expected exactly one browserAction line"
kept = [l if l is not button[0] else
        'browser.commands.onCommand.addListener(name => name == "toggle-light-dark" && browser.themeSwitch.toggle());\n'
        for l in lines]

out = here / "dist" / "betterbird" / f"spark2-extras-{manifest['version']}-betterbird.xpi"
out.parent.mkdir(parents=True, exist_ok=True)
replaced = {"manifest.json": json.dumps(manifest, indent=2, ensure_ascii=False), "background.js": "".join(kept)}
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(p for p in src.rglob("*") if p.is_file() and p.name != ".DS_Store"):
        name = f.relative_to(src).as_posix()
        if name != "icon.svg":  # only the button used it
            z.writestr(name, replaced.get(name) or f.read_bytes())
print("built", out.relative_to(here))
