"""Make the Chrome Web Store zip of the extension.

The zip gets only the files that the extension loads. Everything else in the repository stays
in git but is not shipped, for example the PyTorch checkpoint (.pt), the browser check and the
dataset scripts.

Run from the repository root:  python3 scripts/package_extension.py
The zip is written to dist/phish-i-<version>.zip.
"""
import fnmatch
import json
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


def main():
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
