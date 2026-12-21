#!/usr/bin/env python3
"""Build Manos Copy Link: check syntax, run the tests, and zip src/ into dist/manos-copy-link-<version>.xpi."""
import json, subprocess, sys, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
DIST = ROOT / "dist"


def main() -> int:
    manifest = json.loads((SRC / "manifest.json").read_text())
    version = manifest["version"]
    for js in sorted(SRC.rglob("*.js")):
        r = subprocess.run(["node", "--check", str(js)], capture_output=True, text=True)
        if r.returncode:
            print(f"syntax error in {js.relative_to(ROOT)}:\n{r.stderr}")
            return 1
    if "--skip-tests" not in sys.argv:
        r = subprocess.run(["node", "--test", "tests"], cwd=ROOT)
        if r.returncode:
            print("tests failed: not packaging")
            return 1
    DIST.mkdir(exist_ok=True)
    out = DIST / f"manos-copy-link-{version}.xpi"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(SRC.rglob("*")):
            if f.is_file() and f.name != ".DS_Store":
                z.write(f, f.relative_to(SRC).as_posix())
    print(f"built {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
