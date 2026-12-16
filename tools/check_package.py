# SPDX-License-Identifier: GPL-2.0-or-later
"""Verify the built app archive before it goes to a bar or to the BUSY apps catalog.

`busy-cli build` writes `dist/<app id>.tgz`. This reads that archive, the file
that is actually installed, rather than the build's inputs, and checks that:

- it stays inside the catalog's size limits;
- every animation bank named in `tools/asset-manifest.json`, and every interface
  animation named in `tools/ui-assets.json`, is present, unaltered, and reachable
  under the firmware's path limit;
- every bank section the app can ask for at run time really is packaged;
- the launcher icons are the ones in `src/appmeta` and have the right format.

Run it with `npm run check:package`. On success it prints one line of JSON
describing the archive; on failure it exits with a message saying what to fix.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import struct
import subprocess
import sys
import tarfile
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, NoReturn, NotRequired, TypedDict

from PIL import Image

from catalog_bits import unpack

APP = Path(__file__).resolve().parents[1]

# BUSY apps catalog: the uploaded package, the unpacked app and the source
# folder may each be at most 100 MiB.
MAX_APP_BYTES = 104_857_600
# BUSY apps catalog: an unpacked app may hold at most 10,000 entries.
MAX_PACKAGE_ENTRIES = 10_000
# BUSY apps catalog: each script may be at most 256,000 bytes.
MAX_SCRIPT_BYTES = 256_000
# A script past this is close enough to the limit for the check to say so.
SCRIPT_WARNING_BYTES = 250_000
# Largest launcher icon file this check accepts (64 KiB); a real one is far smaller.
MAX_ICON_BYTES = 65_536

# Firmware: an asset path longer than 64 characters is accepted but draws a
# broken-asset glyph (docs/DESIGN.md, "Animations are packaged, not drawn").
MAX_ASSET_PATH_CHARS = 64
# Catalog layout: a bank holds at most 64 named sections after its default one.
SECTIONS_PER_BANK = 64
# Catalog layout: at most 128 banks to a directory, so firmware lookups stay bounded.
BANKS_PER_DIRECTORY = 128

# `.anim` container, little-endian: a 34-byte header whose frame width and
# height are the bytes at 9 and 10 and whose section count is the 32-bit
# integer at byte 26, then one record per section made of 12 bytes of frame
# offsets followed by the section's NUL-terminated ASCII name.
ANIM_HEADER_BYTES = 34
ANIM_WIDTH_OFFSET = 9
ANIM_HEIGHT_OFFSET = 10
ANIM_SECTION_COUNT_OFFSET = 26
ANIM_SECTION_RECORD_BYTES = 12

# Sections the skyline scene can select from each detail bank
# (`skylineLayers` in shared/scene/scenery.ts).
# Lit windows: 4 occupancy levels x 3 seeds x 3 colour schemes.
CITY_WINDOW_SECTIONS = 36
# Traffic: 3 densities x 3 seeds x day or night.
CITY_TRAFFIC_SECTIONS = 18

BANK_DIRECTORIES = ("appmeta/scenes/", "appmeta/details/", "appmeta/ui/")
# Interface animations live apart from the scene catalog, so that importing a
# new catalog never replaces them, and are listed in their own file.
UI_DIRECTORY = "appmeta/ui/"
UI_LISTING = "tools/ui-assets.json"
ENTRY_SCRIPT = "scripts/main.js"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
# Byte 24 of a PNG is the bit depth field of its IHDR chunk.
PNG_BIT_DEPTH_OFFSET = 24
# Launcher icons and the pixel size the catalog requires of each.
ICON_SIZES = {
    "appmeta/icon_front_8x8.png": (8, 8),
    "appmeta/icon_back_11x11.png": (11, 11),
}
REAR_ICON = "appmeta/icon_back_11x11.png"
# The rear icon must be drawn in this one grey (#888888).
REAR_ICON_GREY = (136, 136, 136)

# A bank's path inside the app and the name of one of its sections.
Section = tuple[str, str]


class Manifest(TypedDict):
    """The fields of `src/appmeta/manifest.json` that the tools read."""

    id: str
    version: str


class PackageJson(TypedDict):
    """The field of `package.json` that the check reads."""

    version: str


class BankRecord(TypedDict):
    """One animation bank in `tools/asset-manifest.json`."""

    path: str
    sha256: str
    bytes: int


class Catalog(TypedDict):
    """The fields of `tools/asset-manifest.json` that the check reads."""

    revision: str
    prefix: str
    bankSize: int
    assets: list[BankRecord]
    details: list[BankRecord]


class UiAsset(TypedDict):
    """One entry of `shared/data/ui-assets.json`: an interface animation the app plays."""

    path: str
    section: str
    sections: NotRequired[list[str]]
    width: int
    height: int


class UiAssets(TypedDict):
    """`tools/ui-assets.json`: the interface animations outside the scene catalog."""

    assets: list[BankRecord]


class CatalogVersion(TypedDict):
    """`shared/data/catalog-version.json`."""

    revision: str
    prefix: str
    bankSize: int


class DetailSection(TypedDict):
    """One entry of `shared/data/detail-banks.json`: a section of a detail bank."""

    path: str
    section: str


class SkylineRoads(TypedDict):
    """`shared/data/skyline-roads.json`."""

    dimensions: list[int]
    roadBanks: list[str]
    road: list[int]


class LookupTable(TypedDict, total=False):
    """One table of `shared/data/catalog-index.json`: "v", "r", or a block's "o"."""

    d: list[int]
    b: int
    w: int
    s: int
    q: str
    r: list[str]
    v: str
    o: int


class Summary(TypedDict):
    """What the check prints about an archive that passed."""

    packageBytes: int
    uncompressedBytes: int
    members: int
    assetCount: int
    maxAssetsPerDirectory: int
    scriptBytes: int
    sourceAppBytes: int
    sha256: str
    version: str


@dataclass
class ArchiveContents:
    """What was found while reading the archive."""

    entries: int = 0
    unpacked_bytes: int = 0
    banks: set[str] = field(default_factory=set)
    sections: set[Section] = field(default_factory=set)
    # Each bank's frame width and height, as its header declares them.
    sizes: dict[str, tuple[int, int]] = field(default_factory=dict)
    scripts: dict[str, int] = field(default_factory=dict)
    icons: set[str] = field(default_factory=set)


def fail(message: str) -> NoReturn:
    """Stop the check with a message for whoever has to fix the package."""
    raise SystemExit(f"Package check failed: {message}")


def require(condition: bool, message: str) -> None:
    """Fail with `message` unless `condition` holds."""
    if not condition:
        fail(message)


def read_json(path: Path) -> Any:
    """Load one of the repository's JSON files; the caller says what shape it has."""
    return json.loads(path.read_text())


def section_name(slot: int) -> str:
    """Name of the section in a bank's given slot: two lowercase hex digits."""
    return f"{slot:02x}"


def check_catalog_version(version: CatalogVersion, catalog: Catalog) -> None:
    """Check that the bundled catalog version describes the catalog in the manifest."""
    require(
        version["revision"] == catalog["revision"] and version["prefix"] == catalog["prefix"],
        "shared/data/catalog-version.json and asset-manifest.json describe different catalogs. "
        "Import the catalog again with tools/sync_assets.py so both come from one build.",
    )
    require(
        version["bankSize"] == catalog["bankSize"] == SECTIONS_PER_BANK,
        f"The catalog must be built with {SECTIONS_PER_BANK} sections to a bank; "
        f"catalog-version.json says {version['bankSize']} and asset-manifest.json says "
        f"{catalog['bankSize']}.",
    )


def expected_banks(catalog: Catalog, ui: UiAssets) -> dict[str, str]:
    """Map each bank the two listings name to the SHA-256 its contents must have."""
    rows = [*catalog["assets"], *catalog["details"], *ui["assets"]]
    return {row["path"]: row["sha256"] for row in rows}


def listing(name: str) -> str:
    """The file that lists the bank `name`."""
    return UI_LISTING if name.startswith(UI_DIRECTORY) else "asset-manifest.json"


def largest_directory(paths: dict[str, str]) -> int:
    """Return the largest number of banks in one directory, checking it is allowed."""
    largest = max(Counter(str(Path(path).parent) for path in paths).values())
    require(
        largest <= BANKS_PER_DIRECTORY,
        f"A directory holds {largest} animation banks; the limit is {BANKS_PER_DIRECTORY}. "
        "Rebuild the catalog so banks are spread over more directories.",
    )
    return largest


def bank_sections(name: str, blob: bytes) -> list[str]:
    """Read the section names from a `.anim` bank's header."""
    try:
        (count,) = struct.unpack_from("<I", blob, ANIM_SECTION_COUNT_OFFSET)
        require(
            2 <= count <= SECTIONS_PER_BANK + 1,
            f"{name} has {count} sections; a bank needs its default section and between 1 "
            f"and {SECTIONS_PER_BANK} named ones.",
        )
        names = []
        cursor = ANIM_HEADER_BYTES
        for _ in range(count):
            cursor += ANIM_SECTION_RECORD_BYTES
            end = blob.index(b"\0", cursor)
            names.append(blob[cursor:end].decode("ascii"))
            cursor = end + 1
    except (struct.error, ValueError) as error:
        fail(f"{name} is not a readable .anim bank: {error}.")
    return names


def check_bank(name: str, blob: bytes, expected: dict[str, str], found: ArchiveContents) -> None:
    """Check one packaged animation bank and record its sections."""
    require(
        len(name) <= MAX_ASSET_PATH_CHARS,
        f"{name} is {len(name)} characters long; the firmware cannot draw an animation whose "
        f"path is over {MAX_ASSET_PATH_CHARS}.",
    )
    require(
        name in expected,
        f"{name} is packaged but {listing(name)} does not list it. Remove the stray file, "
        "or list it: import the catalog again with tools/sync_assets.py, or add the "
        "interface animation to tools/ui-assets.json.",
    )
    require(name not in found.banks, f"{name} appears in the archive more than once.")
    require(
        hashlib.sha256(blob).hexdigest() == expected[name],
        f"{name} does not match its SHA-256 in {listing(name)}; the bank was changed or "
        "damaged after it was listed.",
    )
    found.sections.update((name, section) for section in bank_sections(name, blob))
    # The header was long enough to name its sections, so it holds the size too.
    found.sizes[name] = (blob[ANIM_WIDTH_OFFSET], blob[ANIM_HEIGHT_OFFSET])
    found.banks.add(name)


def check_icon(name: str, blob: bytes, app: Path, found: ArchiveContents) -> None:
    """Check one packaged launcher icon against its source and the catalog's rules."""
    require(name not in found.icons, f"{name} appears in the archive more than once.")
    require(
        len(blob) <= MAX_ICON_BYTES,
        f"{name} is {len(blob)} bytes; a launcher icon may be at most {MAX_ICON_BYTES}.",
    )
    require(
        blob == (app / "src" / name).read_bytes(),
        f"{name} in the archive differs from src/{name}. Rebuild with `npm run build`.",
    )
    require(
        blob[: len(PNG_SIGNATURE)] == PNG_SIGNATURE and blob[PNG_BIT_DEPTH_OFFSET] == 8,
        f"{name} must be a PNG with 8 bits per channel.",
    )
    width, height = ICON_SIZES[name]
    with Image.open(io.BytesIO(blob)) as icon:
        require(
            icon.size == (width, height),
            f"{name} is {icon.size[0]}x{icon.size[1]} pixels; it must be {width}x{height}.",
        )
        rgba = icon.convert("RGBA")
        require(
            rgba.getchannel("A").getextrema() == (0, 255),
            f"{name} needs a transparent background: it must have both fully transparent and "
            "fully opaque pixels.",
        )
        if name == REAR_ICON:
            colours = rgba.getcolors(width * height) or []
            visible = {pixel[:3] for _, pixel in colours if isinstance(pixel, tuple) and pixel[3]}
            require(
                visible == {REAR_ICON_GREY},
                f"{name} must be drawn in a single grey, #888888.",
            )
    found.icons.add(name)


def read_archive(
    package: Path, manifest: Manifest, expected: dict[str, str], app: Path
) -> ArchiveContents:
    """Read every entry of the archive, checking each file as it goes by."""
    found = ArchiveContents()
    root = manifest["id"] + "/"
    with tarfile.open(package, "r:gz") as archive:
        for member in archive:
            found.entries += 1
            require(
                not member.issym() and not member.islnk(),
                f"{member.name} is a link; the archive must contain only real files.",
            )
            if not member.isfile():
                continue
            require(
                member.name.startswith(root) and ".." not in member.name.split("/"),
                f"{member.name} is outside the app folder {root}",
            )
            name = member.name[len(root) :]
            stream = archive.extractfile(member)
            if stream is None:
                fail(f"{member.name} cannot be read from the archive.")
            blob = stream.read()
            found.unpacked_bytes += len(blob)

            if name in expected or name.startswith(BANK_DIRECTORIES):
                check_bank(name, blob, expected, found)
            elif name.startswith("scripts/"):
                found.scripts[name] = len(blob)
            elif name == "appmeta/manifest.json":
                require(
                    json.loads(blob) == manifest,
                    "The packaged manifest differs from src/appmeta/manifest.json. "
                    "Rebuild with `npm run build`.",
                )
            elif name == "appmeta/settings.json":
                fail(
                    "The archive contains appmeta/settings.json. WeatherStrip is configured with "
                    "its "
                    "own on-device editor and must not add a launcher settings page; delete "
                    "src/appmeta/settings.json and rebuild."
                )
            elif name in ICON_SIZES:
                check_icon(name, blob, app, found)
    return found


def check_contents_complete(found: ArchiveContents, expected: dict[str, str], app: Path) -> None:
    """Check that nothing the app needs was left out of the archive."""
    missing_icons = sorted(set(ICON_SIZES) - found.icons)
    require(
        not missing_icons, "Launcher icons missing from the archive: " + ", ".join(missing_icons)
    )
    require(
        not (app / "src/appmeta/settings.json").exists(),
        "src/appmeta/settings.json exists. WeatherStrip is configured with its own on-device "
        "editor "
        "and must not add a launcher settings page; delete the file.",
    )
    missing_banks = sorted(set(expected) - found.banks)
    require(
        not missing_banks,
        f"{len(missing_banks)} animation banks listed in tools/asset-manifest.json or "
        f"{UI_LISTING} are missing from the archive, the first being "
        f"{''.join(missing_banks[:1])}. Rebuild with `npm run build`.",
    )


def check_detail_sections(
    details: dict[str, DetailSection], city: SkylineRoads, sections: set[Section]
) -> None:
    """Check that every detail animation the scenes refer to is packaged."""
    for name, row in details.items():
        require(
            (row["path"], row["section"]) in sections,
            f"Detail animation {name!r} points at section {row['section']} of {row['path']}, "
            "which is not in the archive.",
        )

    styles, lights, snows = city["dimensions"]
    require(
        len(city["road"]) == styles * lights * snows,
        f"shared/data/skyline-roads.json lists {len(city['road'])} roads, but its dimensions "
        f"{city['dimensions']} call for {styles * lights * snows}.",
    )
    for value in city["road"]:
        bank, slot = divmod(value, SECTIONS_PER_BANK)
        require(
            bank < len(city["roadBanks"]),
            f"Skyline road {value} is in road bank {bank}, but skyline-roads.json names only "
            f"{len(city['roadBanks'])} road banks.",
        )
        path = details[city["roadBanks"][bank]]["path"]
        require(
            (path, section_name(slot)) in sections,
            f"Skyline road {value} needs section {section_name(slot)} of {path}, "
            "which is not in the archive.",
        )

    counts = [("cityWindows", CITY_WINDOW_SECTIONS), ("cityTraffic", CITY_TRAFFIC_SECTIONS)]
    # Tree detail sections: scene × stage × light × wind × settled snow.
    # Small synthetic packages used by tooling tests may omit this feature.
    if any(name.startswith("tree") for name in details):
        counts += [("tree" + str(bank), min(64, 324 - bank * 64)) for bank in range(6)]
    for name, count in counts:
        require(name in details, f"Missing detail bank {name!r}.")
        path = details[name]["path"]
        for slot in range(count):
            require(
                (path, section_name(slot)) in sections,
                f"Detail bank {name!r} ({path}) needs {count} sections, but section "
                f"{section_name(slot)} is not in the archive.",
            )


def check_ui_assets(ui: dict[str, UiAsset], found: ArchiveContents) -> None:
    """Check that every interface animation the app plays is packaged, with its section,
    at the size the app draws it."""
    for name, row in ui.items():
        for section in [row["section"], *row.get("sections", [])]:
            require(
                (row["path"], section) in found.sections,
                f"Interface animation {name!r} plays section {section} of {row['path']}, "
                "which is not in the archive.",
            )
        width, height = found.sizes[row["path"]]
        require(
            (width, height) == (row["width"], row["height"]),
            f"Interface animation {name!r} is {width}x{height} pixels; the app draws it at "
            f"{row['width']}x{row['height']}, as shared/data/ui-assets.json says.",
        )


def check_script(scripts: dict[str, int]) -> int:
    """Check the bundled script and return its size in bytes."""
    require(
        set(scripts) == {ENTRY_SCRIPT},
        f"The archive must contain exactly one script, {ENTRY_SCRIPT}; found "
        f"{', '.join(sorted(scripts)) or 'none'}.",
    )
    size = scripts[ENTRY_SCRIPT]
    require(
        size <= MAX_SCRIPT_BYTES,
        f"{ENTRY_SCRIPT} is {size:,} bytes; the catalog allows {MAX_SCRIPT_BYTES:,}. Trim the "
        "code or the data it bundles from shared/data.",
    )
    return size


def check_unpacked_size(found: ArchiveContents) -> None:
    """Check the unpacked app against the catalog's size and entry limits."""
    require(
        found.unpacked_bytes <= MAX_APP_BYTES,
        f"The app unpacks to {found.unpacked_bytes:,} bytes; the catalog allows {MAX_APP_BYTES:,}.",
    )
    require(
        found.entries <= MAX_PACKAGE_ENTRIES,
        f"The archive has {found.entries:,} entries; the catalog allows {MAX_PACKAGE_ENTRIES:,}.",
    )


def check_lookup_tables(index: dict[str, LookupTable], prefix: str, sections: set[Section]) -> None:
    """Validate packed table shape and every asset and row id, including unused variants."""
    for table_name, table in index.items():
        try:
            width = table.get("b", 16)
            count = math.prod(table["d"])
            if "o" in table:
                if not isinstance(table["o"], int) or table["o"] < 0:
                    raise ValueError("Invalid block offset")
                width = 16
                rows = [list(range(table["o"], table["o"] + count))]
            elif "q" in table:
                size = table["s"]
                if size <= 0 or count % size:
                    raise ValueError("Invalid row size")
                row_ids = unpack(table["q"], table.get("w", 16), count // size)
                if any(row >= len(table["r"]) for row in row_ids):
                    raise ValueError("Row id out of range")
                rows = [unpack(row, width, size) for row in table["r"]]
            else:
                rows = [unpack(table["v"], width, count)]
        except (ValueError, KeyError) as error:
            fail(f"Lookup table {table_name!r} in catalog-index.json is malformed: {error}.")
        for values in rows:
            for value in values:
                if value == (1 << width) - 1:
                    continue
                bank, slot = divmod(value, SECTIONS_PER_BANK)
                path = f"{prefix}{bank // BANKS_PER_DIRECTORY:02x}/{bank:03x}.anim"
                require(
                    (path, section_name(slot)) in sections,
                    f"Lookup table {table_name!r} selects section {section_name(slot)} of "
                    f"{path}, which is not in the archive. The lookup data and the banks come "
                    "from different catalog builds; import again with tools/sync_assets.py.",
                )


def source_app_bytes(app: Path) -> int:
    """Return the size of the source folder, checking it against the catalog's limit.

    The folder is measured as Git sees it: tracked files plus new ones that are
    not ignored, so `node_modules` and `dist` do not count.
    """
    listing = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "."], cwd=app
    )
    paths = (app / name.decode() for name in listing.split(b"\0") if name)
    total = sum(path.stat().st_size for path in paths if path.is_file())
    require(
        total <= MAX_APP_BYTES,
        f"The source folder is {total:,} bytes; the catalog allows {MAX_APP_BYTES:,}.",
    )
    return total


def check_package(app: Path, package: Path | None = None) -> Summary:
    """Run every check and return the summary of the archive.

    `package` defaults to the archive `busy-cli build` writes under `dist/`.
    """
    manifest: Manifest = read_json(app / "src/appmeta/manifest.json")
    package_json: PackageJson = read_json(app / "package.json")
    if package_json["version"] != manifest["version"]:
        fail(
            f"package.json is version {package_json['version']} and src/appmeta/manifest.json is "
            f"{manifest['version']}. Set both to the release's version."
        )
    catalog: Catalog = read_json(app / "tools/asset-manifest.json")
    details: dict[str, DetailSection] = read_json(app / "shared/data/detail-banks.json")
    ui_listing: UiAssets = read_json(app / UI_LISTING)
    ui: dict[str, UiAsset] = read_json(app / "shared/data/ui-assets.json")
    version: CatalogVersion = read_json(app / "shared/data/catalog-version.json")
    city: SkylineRoads = read_json(app / "shared/data/skyline-roads.json")
    index: dict[str, LookupTable] = read_json(app / "shared/data/catalog-index.json")
    if package is None:
        package = app / "dist" / (manifest["id"] + ".tgz")

    check_catalog_version(version, catalog)
    require(package.is_file(), f"{package} does not exist. Build it with `npm run build`.")
    package_bytes = package.stat().st_size
    require(
        package_bytes <= MAX_APP_BYTES,
        f"The archive is {package_bytes:,} bytes; the catalog accepts uploads of up to "
        f"{MAX_APP_BYTES:,}.",
    )
    expected = expected_banks(catalog, ui_listing)
    max_assets_per_directory = largest_directory(expected)

    found = read_archive(package, manifest, expected, app)
    check_contents_complete(found, expected, app)
    check_detail_sections(details, city, found.sections)
    check_ui_assets(ui, found)
    script_bytes = check_script(found.scripts)
    check_unpacked_size(found)
    check_lookup_tables(index, version["prefix"], found.sections)
    source_bytes = source_app_bytes(app)

    return {
        "packageBytes": package_bytes,
        "uncompressedBytes": found.unpacked_bytes,
        "members": found.entries,
        "assetCount": len(found.banks),
        "maxAssetsPerDirectory": max_assets_per_directory,
        "scriptBytes": script_bytes,
        "sourceAppBytes": source_bytes,
        "sha256": hashlib.sha256(package.read_bytes()).hexdigest(),
        "version": manifest["version"],
    }


def main() -> None:
    """Check the archive and print its summary as one line of JSON."""
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument(
        "--package",
        type=Path,
        help="archive to check instead of the one under dist/",
    )
    args = parser.parse_args()
    summary = check_package(APP, args.package)
    print(json.dumps(summary))
    script_bytes = summary["scriptBytes"]
    if script_bytes > SCRIPT_WARNING_BYTES:
        print(
            f"warning: {ENTRY_SCRIPT} is {script_bytes:,} bytes, "
            f"{MAX_SCRIPT_BYTES - script_bytes:,} under the catalog limit.",
            file=sys.stderr,
        )


if __name__ == "__main__":
    main()
