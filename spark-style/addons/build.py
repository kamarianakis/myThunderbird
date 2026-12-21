#!/usr/bin/env python3
"""Build every add-on in this folder into ../dist/addons/<id>-<version>.xpi (an xpi is a zip).

Each add-on folder holds its own manifest.json, config.js (title, description, preferences),
background.js and experiment/. shared/ (preferences store, background helper, options page) is
copied into every package, so the add-ons stay independent of each other.

usage: python3 build.py [name ...]     (no names = all)
"""
import json, pathlib, subprocess, sys, zipfile

here = pathlib.Path(__file__).resolve().parent
out = here.parent / "dist" / "addons"
SHARED = ["prefs.js", "run.js", "options.html", "options.css", "options.js"]


def build(d):
    manifest = json.loads((d / "manifest.json").read_text())
    for js in [*d.rglob("*.js"), *(here / "shared").glob("*.js")]:
        subprocess.run(["node", "--check", str(js)], check=True)
    for j in d.rglob("*.json"):
        json.loads(j.read_text())
    gid = manifest["browser_specific_settings"]["gecko"]["id"]
    target = out / f"{gid}-{manifest['version']}.xpi"
    out.mkdir(parents=True, exist_ok=True)
    target.unlink(missing_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(p for p in d.rglob("*") if p.is_file() and p.name != ".DS_Store"):
            z.write(f, f.relative_to(d).as_posix())
        for name in SHARED:
            z.write(here / "shared" / name, name)
    print("built", target.relative_to(here.parent))


if __name__ == "__main__":
    want = sys.argv[1:]
    dirs = sorted(p for p in here.iterdir() if (p / "manifest.json").exists())
    for d in dirs:
        if not want or d.name in want:
            build(d)
