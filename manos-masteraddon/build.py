#!/usr/bin/env python3
"""Build the Manos Master Add-on: regenerate modules/index.json and manifest.json, run the tests, write
dist/manos-masteraddon-<version>.xpi.

    python3 build.py            # tests + package
    python3 build.py --no-test  # package only
"""
import hashlib, json, os, shutil, subprocess, sys, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")

def regenerate_index():
    mods = []
    for d in sorted(os.listdir(os.path.join(SRC, "modules"))):
        mj = os.path.join(SRC, "modules", d, "module.json")
        if os.path.isfile(mj):
            mods.append((json.load(open(mj))["order"], d))
    ids = [d for _, d in sorted(mods)]
    path = os.path.join(SRC, "modules", "index.json")
    new = json.dumps(ids, indent=2) + "\n"
    if not os.path.exists(path) or open(path).read() != new:
        open(path, "w").write(new)
        print("modules/index.json updated:", ids)
    return ids

def generate_manifest(ids):
    """src/manifest.json = src/manifest.base.json + what every module declares in module.json ("manifest" fragment,
    "backgroundScripts", "minVersion"). To add a module nothing else has to be edited."""
    base = json.load(open(os.path.join(SRC, "manifest.base.json")))
    m = json.loads(json.dumps(base))
    scripts = [s for s in base["background"]["scripts"] if s != "background.js"]
    permissions = list(base.get("permissions", []))
    min_version = int(base["browser_specific_settings"]["gecko"]["strict_min_version"].split(".")[0])
    for mid in ids:
        meta = json.load(open(os.path.join(SRC, "modules", mid, "module.json")))
        frag = meta.get("manifest", {})
        for perm in frag.get("permissions", []):
            if perm not in permissions:
                permissions.append(perm)
        for section in ("commands", "experiment_apis"):
            for name, spec in frag.get(section, {}).items():
                target = m.setdefault(section, {})
                if name in target:
                    sys.exit(f"module {mid}: {section}.{name} is already declared")
                target[name] = spec
        for key in ("message_display_action", "compose_action"):
            if key in frag:
                if key in m:
                    sys.exit(f"module {mid}: {key} is already declared")
                m[key] = frag[key]
        scripts += [s for s in meta.get("backgroundScripts", []) if s not in scripts]
        min_version = max(min_version, int(meta.get("minVersion", 0)))
    m["permissions"] = permissions
    m["background"] = {"scripts": scripts + ["background.js"]}
    m["browser_specific_settings"]["gecko"]["strict_min_version"] = f"{min_version}.0"
    path = os.path.join(SRC, "manifest.json")
    new = json.dumps(m, indent=2) + "\n"
    if not os.path.exists(path) or open(path).read() != new:
        open(path, "w").write(new)
        print("manifest.json generated")

def bundle_themes():
    """Copy manos-light / manos-dark from ../manos-theme into src/themes/ (the Light/Dark module installs them from there)."""
    theme_dir = os.path.join(os.path.dirname(ROOT), "manos-theme")
    dest = os.path.join(SRC, "themes")
    builder = os.path.join(theme_dir, "build.py")
    if os.path.exists(builder):
        subprocess.run([sys.executable, builder], cwd=theme_dir, check=True, stdout=subprocess.DEVNULL)
        version = json.load(open(os.path.join(theme_dir, "src", "manifest.json")))["version"]
        os.makedirs(dest, exist_ok=True)
        for variant in ("light", "dark"):
            shutil.copyfile(os.path.join(theme_dir, f"manos-{variant}-{version}.xpi"), os.path.join(dest, f"manos-{variant}.xpi"))
    for variant in ("light", "dark"):
        if not os.path.exists(os.path.join(dest, f"manos-{variant}.xpi")):
            sys.exit(f"src/themes/manos-{variant}.xpi is missing and ../manos-theme/build.py was not found")
    print("themes bundled: manos-light.xpi, manos-dark.xpi")

def main():
    ids = regenerate_index()
    generate_manifest(ids)
    bundle_themes()
    if "--no-test" not in sys.argv:
        r = subprocess.run(["node", "--test", os.path.join(ROOT, "tests")], cwd=ROOT)
        if r.returncode:
            sys.exit("tests failed - not packaging")
    version = json.load(open(os.path.join(SRC, "manifest.json")))["version"]
    out = os.path.join(ROOT, "dist"); os.makedirs(out, exist_ok=True)
    xpi = os.path.join(out, f"manos-masteraddon-{version}.xpi")
    with zipfile.ZipFile(xpi, "w", zipfile.ZIP_DEFLATED) as z:
        for base, dirs, files in os.walk(SRC):
            dirs.sort()
            for f in sorted(files):
                if f == ".DS_Store":
                    continue
                p = os.path.join(base, f)
                z.write(p, os.path.relpath(p, SRC))
    print(f"built {xpi}  ({os.path.getsize(xpi)} bytes, {len(ids)} modules)")
    print("sha256", hashlib.sha256(open(xpi, "rb").read()).hexdigest())

if __name__ == "__main__":
    main()
