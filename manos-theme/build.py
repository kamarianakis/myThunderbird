#!/usr/bin/env python3
"""Build the Manos themes from one source (src/manifest.json + src/theme.css):

  manos-theme-<v>.xpi   both variants; Thunderbird picks light or dark from the macOS appearance
  manos-light-<v>.xpi   light only  \\ the two the Manos add-on's Light/Dark button swaps between
  manos-dark-<v>.xpi    dark only   /   (a theme with both variants cannot be forced from inside Thunderbird)
"""
import copy, json, os, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
base = json.load(open(os.path.join(SRC, "manifest.json")))
css = open(os.path.join(SRC, "theme.css")).read()
v = base["version"]

def single(variant):
    m = copy.deepcopy(base)
    name = "Light" if variant == "light" else "Dark"
    m["name"] = f"Manos {name}"
    m["description"] = f"Manos look, {variant} only. The Manos add-on's Light/Dark button swaps between Manos Light and Manos Dark."
    m["browser_specific_settings"]["gecko"]["id"] = f"manos-{variant}@local"
    if variant == "dark":
        m["theme"] = m["dark_theme"]
    del m["dark_theme"]
    return m

def write(name, manifest):
    out = os.path.join(ROOT, f"{name}-{v}.xpi")
    if os.path.exists(out):
        os.remove(out)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2) + "\n")
        z.writestr("theme.css", css)
    print("built", os.path.basename(out), os.path.getsize(out), "bytes")

write("manos-theme", base)
write("manos-light", single("light"))
write("manos-dark", single("dark"))
