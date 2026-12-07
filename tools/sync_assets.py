# SPDX-License-Identifier: GPL-2.0-or-later
"""Import the animation catalog produced by the art pipeline.

The pipeline is not part of this repository (see README, "Generated
files"); it writes its output into its own app folder. This copies the banks and
their lookup data from there into this repository, under the names the app
uses, so a catalog rebuild is one command:

    python tools/sync_assets.py /path/to/the/pipeline/app/folder

A separately composed interface bank is imported, including all its named
sections and its hash, with `python tools/sync_assets.py --ui /path/to/name.anim`.

The lookup data is bundled into the app's script, which has a size limit, so
anything the app never reads is left out of it here.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
import shutil
import struct
from pathlib import Path
from typing import Any

from catalog_bits import pack
from check_package import ANIM_HEIGHT_OFFSET, ANIM_WIDTH_OFFSET, bank_sections

APP = Path(__file__).resolve().parents[1]

# Directories of packaged animation banks, replaced wholesale.
BANKS = ("src/appmeta/scenes", "src/appmeta/details")

# Data files, as (name in the pipeline's app folder, name here).
DATA = (
    ("asset-manifest.json", "tools/asset-manifest.json"),
    ("shared/native-index.json", "shared/data/catalog-index.json"),
    ("shared/native-catalog-version.json", "shared/data/catalog-version.json"),
    ("shared/native-compact-spec.json", "shared/data/catalog-spec.json"),
    ("shared/native-details.json", "shared/data/detail-banks.json"),
    ("shared/native-city.json", "shared/data/skyline-roads.json"),
)

# Two pipeline files each hold two unrelated things; they are split on import,
# as (name in the pipeline's app folder, {name here: the keys it takes}).
# A file given no keys takes whatever the others leave.
SPLIT = (
    (
        "shared/native-art.json",
        {
            "shared/data/holiday-windows.json": ("christmas", "halloween"),
            "shared/data/clock-digits.json": ("digits",),
        },
    ),
    (
        "shared/sky/alert-art.json",
        {
            "shared/data/panel-font.json": ("font", "glyphGap", "defaultGlyphWidth", "normalize"),
            "shared/data/alert-card.json": (),
        },
    ),
)

# Keys that record how the pipeline built a file; the app never reads them.
BUILD_RECORDS = ("sources",)

# What the app reads from the catalog's parameters; the rest describe the build.
SPEC_KEYS = (
    "elevations",
    "clouds",
    "arcSteps",
    "moonPhases",
    "snowThresholds",
    "fogDensities",
    "seeds",
    "lunarPhases",
)

# Lookup tables the pipeline publishes that this app has no use for.
UNUSED_TABLES = ("c", "l", "windows")


def read_json(path: Path) -> Any:
    """Load a JSON file; the caller says what shape it has."""
    return json.loads(path.read_text())


def write_json(path: Path, data: object) -> None:
    """Write a JSON file with no spare whitespace, as it is bundled into the script."""
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")


def compact_table(table: dict[str, Any]) -> dict[str, Any]:
    """Preserve every source asset id while storing only the bits its table needs.

    A block (`o`, the first asset id of a run in index order) is already as small
    as it gets: the app finds an entry by calculation.
    """
    if "o" in table:
        return {"d": table["d"], "o": table["o"]}

    def words(encoded: str) -> list[int]:
        return [
            value for (value,) in struct.iter_unpack(">H", base64.b64decode(encoded, validate=True))
        ]

    rows = [words(row) for row in table.get("r", [table.get("v", "")])]
    width = max(
        1, (max((v for row in rows for v in row if v != 65535), default=0) + 1).bit_length()
    )
    packed = [
        pack([(1 << width) - 1 if value == 65535 else value for value in row], width)
        for row in rows
    ]
    result = {"d": table["d"], "b": width}
    if "q" in table:
        row_width = max(1, (len(rows) - 1).bit_length())
        result.update(q=pack(words(table["q"]), row_width), w=row_width, s=table["s"], r=packed)
    else:
        result["v"] = packed[0]
    return result


def slim(app: Path) -> None:
    """Move build records out of the files bundled into the script."""
    # Each detail bank's hash and size go to the manifest, where the package
    # check reads them, instead of travelling inside the app.
    details_path = app / "shared/data/detail-banks.json"
    details: dict[str, dict[str, object]] = read_json(details_path)
    hashes = [
        {"path": row["path"], "sha256": row.pop("sha256"), "bytes": row.pop("bytes")}
        for row in details.values()
    ]
    write_json(details_path, details)

    manifest_path = app / "tools/asset-manifest.json"
    manifest: dict[str, object] = read_json(manifest_path)
    manifest["details"] = hashes
    write_json(manifest_path, manifest)

    spec_path = app / "shared/data/catalog-spec.json"
    spec: dict[str, object] = read_json(spec_path)
    write_json(spec_path, {key: spec[key] for key in SPEC_KEYS})

    index_path = app / "shared/data/catalog-index.json"
    index: dict[str, dict[str, Any]] = read_json(index_path)
    write_json(
        index_path,
        {name: compact_table(table) for name, table in index.items() if name not in UNUSED_TABLES},
    )


def split(data: dict[str, object], parts: dict[str, tuple[str, ...]], app: Path) -> None:
    """Write one pipeline file as several, each with the keys named for it."""
    named = {key for keys in parts.values() for key in keys}
    for name, keys in parts.items():
        chosen = keys or tuple(key for key in data if key not in named and key not in BUILD_RECORDS)
        write_json(app / name, {key: data[key] for key in chosen})


def import_catalog(source: Path, app: Path) -> int:
    """Copy the catalog from the pipeline's app folder and return the number of banks."""
    missing = [name for name, _ in DATA + SPLIT if not (source / name).is_file()]
    missing += [name for name in BANKS if not (source / name).is_dir()]
    if missing:
        raise SystemExit("Not a pipeline app folder; missing: " + ", ".join(missing))

    for name in BANKS:
        target = app / name
        if target.exists():
            shutil.rmtree(target)
        shutil.copytree(source / name, target, ignore=shutil.ignore_patterns(".DS_Store"))
    for origin, name in DATA:
        shutil.copyfile(source / origin, app / name)
    for origin, parts in SPLIT:
        split(read_json(source / origin), parts, app)
    slim(app)

    return sum(1 for name in BANKS for _ in (app / name).rglob("*.anim"))


def import_ui(source: Path, app: Path) -> None:
    """Import an authored interface bank without touching the scene catalog."""
    if source.suffix != ".anim" or not re.fullmatch(r"[a-z][a-z0-9-]{0,31}", source.stem):
        raise SystemExit("An interface bank needs a short lower-case name ending in .anim.")
    blob = source.read_bytes()
    if not blob.startswith(b"bicycle1"):
        raise SystemExit("An interface bank must use the bicycle1 format.")
    sections = bank_sections(source.name, blob)[1:]
    width, height = blob[ANIM_WIDTH_OFFSET], blob[ANIM_HEIGHT_OFFSET]
    if not width or not height:
        raise SystemExit("An interface bank must have nonzero dimensions.")
    path = f"appmeta/ui/{source.name}"
    data_path = app / "shared/data/ui-assets.json"
    listing_path = app / "tools/ui-assets.json"
    ui = read_json(data_path)
    listing = read_json(listing_path)
    ui[source.stem] = {
        "path": path,
        "section": sections[0],
        "sections": sections,
        "width": width,
        "height": height,
    }
    listing["assets"] = [row for row in listing["assets"] if row["path"] != path] + [
        {"path": path, "sha256": hashlib.sha256(blob).hexdigest(), "bytes": len(blob)}
    ]
    target = app / "src" / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(blob)
    write_json(data_path, ui)
    listing_path.write_text(json.dumps(listing, indent=2) + "\n")


def main() -> None:
    """Import the catalog named on the command line into this repository."""
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument(
        "source", type=Path, help="the pipeline's app folder, or an interface .anim bank"
    )
    parser.add_argument("--ui", action="store_true", help="import one interface .anim bank instead")
    args = parser.parse_args()
    source = args.source.resolve()
    if args.ui:
        import_ui(source, APP)
        print(f"Imported {source.name} and its section/hash records. Run `npm run check` next.")
        return

    banks = import_catalog(source, APP)
    files = len(DATA) + sum(len(parts) for _, parts in SPLIT)
    print(f"Imported {banks} animation banks and {files} data files. Run `npm run check` next.")


if __name__ == "__main__":
    main()
