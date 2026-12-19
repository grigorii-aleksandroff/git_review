"""Build a local ZIP from reviewed paths only. No network or Git operations."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--release", action="store_true", help="require license metadata")
args = parser.parse_args()
files = """
orca-plugin.json assets/agent-review.png assets/agent-review.svg src/worker.ts index.html panel.js diff.html diff.js i18n.js
README.md README.ru.md CHANGELOG.md CONTRIBUTING.md docs/RELEASE.md
docs/images/cover.png scripts/cover.html scripts/cover.sh
docs/images/review.png docs/images/notes.png docs/images/review-ru.png docs/images/notes-ru.png
tests/workspace.test.mjs scripts/preview.mjs scripts/package.py
""".split()
manifest = json.loads((root / "orca-plugin.json").read_text(encoding="utf-8"))
version = manifest["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    parser.error("Expected a numeric major.minor.patch version")
if (root / "LICENSE").is_file():
    files.append("LICENSE")
if not manifest.get("license") or "LICENSE" not in files:
    if args.release:
        parser.error("Release blocked pending LICENSE and manifest license")
    print("Local preview only. License pending.")
payload = {}
for name in sorted(files):
    path = root / name
    if path.resolve() != path or not path.is_file():
        parser.error(f"Missing file or symbolic link: {name}")
    payload[name] = path.read_bytes()
    if not payload[name].strip():
        parser.error(f"Empty file: {name}")
out = root / "dist"
if out.is_symlink():
    parser.error("Refusing symlinked output directory")
out.mkdir(exist_ok=True)
target = out / f"agent_review-{version}.zip"
if target.is_symlink():
    parser.error("Refusing symlinked archive")
with ZipFile(target, "w") as archive:
    for name, content in payload.items():
        entry = ZipInfo(name)
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, content, compress_type=ZIP_DEFLATED)
print(hashlib.sha256(target.read_bytes()).hexdigest(), target)
