"""Make the Chrome Web Store zip of the extension.

The zip gets only the files that the extension loads. Everything else in the repository stays
in git but is not shipped, for example the PyTorch checkpoint (.pt), the browser check and the
dataset scripts.

Run from the repository root:  python3 scripts/package_extension.py
The zip is written to dist/phish-i-<version>.zip.
"""
import fnmatch
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE = "classifier/releases/tiny-hashed-links-v1"

## An allow-list, not a block-list: a new research file can never reach users by mistake.
## When a teammate adds code that the extension loads (for example domains/ or trackers/), add it here.
INCLUDE = [
    "manifest.json",
    "LICENSE",
    "src/*",
    f"{RELEASE}/assets/*",
    f"{RELEASE}/vendor/*",
    f"{RELEASE}/classifier.mjs",
    f"{RELEASE}/evidence.mjs",
    f"{RELEASE}/features.mjs",
    f"{RELEASE}/runtime.mjs",
    f"{RELEASE}/worker.mjs",
    "domains/background.js",
    "domains/backend/*",
    "domains/data/*",
    "trackers/background.js",
    "trackers/rules/*",
    "trackers/data/*",
    "extension/ui/banner/banner.css",
]
## These must never be in the zip, even if a pattern above matches them by mistake.
NEVER = ["*.pt", "*.py", "*/.DS_Store", ".DS_Store"]


def tracked_files():
    ## Only files in git, so local experiments, node_modules and secrets are never packed.
    output = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True).stdout
    return sorted(name for name in output.decode().split("\0") if name)


def selected(path):
    if any(fnmatch.fnmatch(path, pattern) for pattern in NEVER):
        return False
    return any(fnmatch.fnmatch(path, pattern) for pattern in INCLUDE)


## The dev-only score override in src/config.js must never ship. Fail closed: package only when the
## file has exactly one assignment to DEV_SCORE_OVERRIDE and it is exactly this line.
DEV_OVERRIDE_LINE = "export const DEV_SCORE_OVERRIDE = null;"


def check_dev_override():
    config = ROOT / "src" / "config.js"
    lines = config.read_text().splitlines() if config.exists() else []
    assignments = [line.strip() for line in lines if re.search(r"\bDEV_SCORE_OVERRIDE\s*=", line)]
    if assignments != [DEV_OVERRIDE_LINE]:
        found = "; ".join(assignments) or "no DEV_SCORE_OVERRIDE line"
        sys.exit(f"DEV_SCORE_OVERRIDE must be null before packaging. Expected exactly one line "
                 f"'{DEV_OVERRIDE_LINE}' in src/config.js, found: {found}")


## The website check ships turned on: DOMAIN_DETECTION_READY must be exactly this line (true).
## Fail closed, as above. Change this line together with src/config.js.
DOMAIN_READY_LINE = "export const DOMAIN_DETECTION_READY = true;"


def check_domain_ready():
    config = ROOT / "src" / "config.js"
    lines = config.read_text().splitlines() if config.exists() else []
    assignments = [line.strip() for line in lines if re.search(r"\bDOMAIN_DETECTION_READY\s*=", line)]
    if assignments != [DOMAIN_READY_LINE]:
        found = "; ".join(assignments) or "no DOMAIN_DETECTION_READY line"
        sys.exit(f"DOMAIN_DETECTION_READY must be true for this release. Expected exactly one line "
                 f"'{DOMAIN_READY_LINE}' in src/config.js, found: {found}")


def main():
    check_dev_override()
    check_domain_ready()
    files = [path for path in tracked_files() if selected(path)]
    for required in ("manifest.json", f"{RELEASE}/assets/manifest.json", f"{RELEASE}/vendor/onnxruntime-web/ort-wasm-simd-threaded.wasm"):
        if required not in files:
            sys.exit(f"Missing required file: {required}. Commit it before you package.")
    version = json.loads((ROOT / "manifest.json").read_text())["version"]
    target = ROOT / "dist" / f"phish-i-{version}.zip"
    target.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in files:
            if path == "manifest.json":
                ## The store refuses a manifest with "key" and gives the item its own ID.
                ## The key stays in git, so unpacked test builds keep the ID of the OAuth client.
                manifest = json.loads((ROOT / path).read_text())
                manifest.pop("key", None)
                archive.writestr(path, json.dumps(manifest, indent=2) + "\n")
            else:
                archive.write(ROOT / path, path)
    size = sum((ROOT / path).stat().st_size for path in files)
    print(f"{target.relative_to(ROOT)}: {len(files)} files, {size / 1e6:.1f} MB before compression, {target.stat().st_size / 1e6:.1f} MB zip")


if __name__ == "__main__":
    main()
