# SPDX-License-Identifier: GPL-2.0-or-later
"""A tiny synthetic app and archive for the tools' tests.

The real archive is about 90 MB unpacked and exists only after a build. The
tests instead build an app folder of a few kilobytes with the same layout: a
manifest, two launcher icons, one scene bank, three detail banks, the lookup
data that points into them, and the `.tgz` that `busy-cli build` would write.
A test changes one thing about it and checks what the tool says.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import struct
import subprocess
import tarfile
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

from check_package import (
    ANIM_HEADER_BYTES,
    ANIM_HEIGHT_OFFSET,
    ANIM_SECTION_COUNT_OFFSET,
    ANIM_SECTION_RECORD_BYTES,
    ANIM_WIDTH_OFFSET,
    CITY_TRAFFIC_SECTIONS,
    CITY_WINDOW_SECTIONS,
    BankRecord,
    Summary,
    check_package,
)

APP_ID = "com.example.tiny"
VERSION = "1.2.3"
REVISION = "0123abcd"
PREFIX = "appmeta/scenes/s0123abcd/"

SCENE_BANK = PREFIX + "00/000.anim"
WINDOWS_BANK = "appmeta/details/windows.anim"
TRAFFIC_BANK = "appmeta/details/traffic.anim"
ROAD_BANK = "appmeta/details/road0.anim"

FRONT_ICON = "appmeta/icon_front_8x8.png"
BACK_ICON = "appmeta/icon_back_11x11.png"
MANIFEST = "appmeta/manifest.json"
SCRIPT = "scripts/main.js"

# The interface animation the app plays outside the scene catalog, and its section.
UI_CUE = "appmeta/ui/cue.anim"
UI_SECTION = "loop"
# The size the app draws the interface animation at, in pixels.
UI_SIZE = (31, 8)

# Number of named sections in the synthetic scene bank: "00" to "03".
SCENE_SECTIONS = 4
# Number of named sections in the synthetic road bank: "00" and "01".
ROAD_SECTIONS = 2

GREY = (136, 136, 136, 255)
CLEAR = (0, 0, 0, 0)

Colour = tuple[int, int, int, int]


def anim_bank(named_sections: int | Sequence[str], size: tuple[int, int] = (0, 0)) -> bytes:
    """Build a minimal `.anim` bank: a default section and the named ones.

    A number of sections is named by slot, "00" upward, as the catalog's are.
    `size` is the frame width and height the header declares.
    """
    if isinstance(named_sections, int):
        named_sections = [f"{slot:02x}" for slot in range(named_sections)]
    names = ["default", *named_sections]
    header = bytearray(ANIM_HEADER_BYTES)
    header[:9] = b"bicycle1\0"
    header[ANIM_WIDTH_OFFSET], header[ANIM_HEIGHT_OFFSET] = size
    struct.pack_into("<I", header, ANIM_SECTION_COUNT_OFFSET, len(names))
    records = b"".join(bytes(ANIM_SECTION_RECORD_BYTES) + name.encode() + b"\0" for name in names)
    return bytes(header) + records


def icon(width: int, height: int, ink: Colour = GREY, background: Colour = CLEAR) -> bytes:
    """Draw a PNG icon: a background with one diagonal line of `ink`."""
    image = Image.new("RGBA", (width, height), background)
    for step in range(min(width, height)):
        image.putpixel((step, step), ink)
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def lookup(*asset_ids: int) -> str:
    """Encode asset ids the way a lookup table stores them."""
    return base64.b64encode(struct.pack(f">{len(asset_ids)}H", *asset_ids)).decode()


def link_member(name: str, target: str, kind: bytes = tarfile.SYMTYPE) -> tarfile.TarInfo:
    """Describe an archive member that is a link to `target`."""
    member = tarfile.TarInfo(name)
    member.type = kind
    member.linkname = target
    return member


def read_json(path: Path) -> dict[str, object]:
    """Load a JSON file that holds an object."""
    data: dict[str, object] = json.loads(path.read_text())
    return data


def write_json(path: Path, data: object) -> None:
    """Write a JSON file, making its directory if needed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))


@dataclass
class TinyApp:
    """A synthetic app folder and the contents of the archive built from it.

    `files` maps each file's path inside the app to its bytes; `extra` holds
    archive members written exactly as given, for links, strays and duplicates.
    Call `pack()` after changing either, or `check()` to pack and run the check.
    """

    root: Path
    files: dict[str, bytes] = field(default_factory=dict)
    extra: list[tuple[tarfile.TarInfo, bytes | None]] = field(default_factory=list)

    @property
    def package(self) -> Path:
        """Where `busy-cli build` would write the archive."""
        return self.root / "dist" / f"{APP_ID}.tgz"

    def data(self, name: str) -> Path:
        """Path of one of the app's source data files."""
        return self.root / name

    def edit_json(self, name: str, **changes: object) -> None:
        """Replace top-level keys of one of the app's source JSON files."""
        path = self.data(name)
        write_json(path, {**read_json(path), **changes})

    def list_banks(self, banks: dict[str, bytes]) -> None:
        """Rewrite the asset manifest to list exactly `banks`, with their real hashes."""
        rows: list[BankRecord] = [
            {"path": path, "sha256": hashlib.sha256(blob).hexdigest(), "bytes": len(blob)}
            for path, blob in banks.items()
        ]
        self.edit_json(
            "tools/asset-manifest.json",
            assets=[row for row in rows if row["path"].startswith("appmeta/scenes/")],
            details=[row for row in rows if not row["path"].startswith("appmeta/scenes/")],
        )

    def set_bank(self, path: str, blob: bytes) -> None:
        """Package `blob` as the bank at `path` and record its hash in the manifest."""
        self.files[path] = blob
        self.list_banks(
            {
                name: data
                for name, data in self.files.items()
                if name.endswith(".anim") and not name.startswith("appmeta/ui/")
            }
        )

    def set_ui_asset(self, blob: bytes) -> None:
        """Package `blob` as the interface animation and record its hash in tools/ui-assets.json."""
        self.files[UI_CUE] = blob
        record = {"path": UI_CUE, "sha256": hashlib.sha256(blob).hexdigest(), "bytes": len(blob)}
        write_json(self.data("tools/ui-assets.json"), {"assets": [record]})

    def add_stray(self, name: str, blob: bytes = b"stray") -> None:
        """Add an archive member with the full name `name`, outside the usual layout."""
        member = tarfile.TarInfo(name)
        member.size = len(blob)
        self.extra.append((member, blob))

    def pack(self) -> Path:
        """Write the archive and return its path.

        The gzip header's timestamp is fixed, so packing the same files again
        gives the same bytes: a test may compare hashes across packs.
        """
        self.package.parent.mkdir(parents=True, exist_ok=True)
        with (
            gzip.GzipFile(self.package, "wb", mtime=0) as compressed,
            tarfile.open(fileobj=compressed, mode="w") as archive,
        ):
            folder = tarfile.TarInfo(APP_ID)
            folder.type = tarfile.DIRTYPE
            archive.addfile(folder)
            for name, blob in self.files.items():
                member = tarfile.TarInfo(f"{APP_ID}/{name}")
                member.size = len(blob)
                archive.addfile(member, io.BytesIO(blob))
            for member, content in self.extra:
                archive.addfile(member, None if content is None else io.BytesIO(content))
        return self.package

    def check(self) -> Summary:
        """Pack the archive and run the package check on it."""
        self.pack()
        return check_package(self.root)

    def source_bytes(self) -> int:
        """Size of the source folder, leaving out what Git ignores or keeps for itself."""
        return sum(
            path.stat().st_size
            for path in self.root.rglob("*")
            if path.is_file() and not {".git", "dist"} & set(path.relative_to(self.root).parts)
        )


def build_tiny_app(root: Path) -> TinyApp:
    """Create a valid synthetic app under `root`, with its archive already packed."""
    banks = {
        SCENE_BANK: anim_bank(SCENE_SECTIONS),
        WINDOWS_BANK: anim_bank(CITY_WINDOW_SECTIONS),
        TRAFFIC_BANK: anim_bank(CITY_TRAFFIC_SECTIONS),
        ROAD_BANK: anim_bank(ROAD_SECTIONS),
    }
    manifest = {"format_version": 1, "id": APP_ID, "name": "Tiny", "version": VERSION}
    icons = {FRONT_ICON: icon(8, 8, ink=(255, 200, 0, 255)), BACK_ICON: icon(11, 11)}

    write_json(root / "package.json", {"name": "tiny", "version": VERSION})
    write_json(root / "src" / MANIFEST, manifest)
    for name, blob in icons.items():
        (root / "src" / name).write_bytes(blob)
    write_json(
        root / "tools/asset-manifest.json",
        {"revision": REVISION, "prefix": PREFIX, "bankSize": 64, "assets": [], "details": []},
    )
    write_json(
        root / "shared/data/catalog-version.json",
        {"revision": REVISION, "prefix": PREFIX, "bankSize": 64},
    )
    write_json(
        root / "shared/data/detail-banks.json",
        {
            "cityWindows": {"path": WINDOWS_BANK, "section": "00"},
            "cityTraffic": {"path": TRAFFIC_BANK, "section": "00"},
            "cityRoad0": {"path": ROAD_BANK, "section": "00"},
        },
    )
    write_json(
        root / "shared/data/ui-assets.json",
        {
            "cue": {
                "path": UI_CUE,
                "section": UI_SECTION,
                "width": UI_SIZE[0],
                "height": UI_SIZE[1],
            }
        },
    )
    write_json(
        root / "shared/data/skyline-roads.json",
        {"dimensions": [1, 2, 1], "roadBanks": ["cityRoad0"], "road": [0, 1]},
    )
    write_json(
        root / "shared/data/catalog-index.json",
        {
            # One string of ids, with a "no animation" entry in the middle.
            "sky": {"d": [3], "v": lookup(0, 0xFFFF, 1)},
            # Rows of ids, selected by valid row numbers (not animation ids).
            "forest": {"d": [2, 1], "s": 1, "r": [lookup(2), lookup(3)], "q": lookup(1, 0)},
        },
    )
    # Git decides what counts as source, so the folder has to be a repository.
    (root / ".gitignore").write_text("dist/\n")
    subprocess.run(["git", "init", "--quiet", str(root)], check=True)

    app = TinyApp(root)
    app.files = {
        MANIFEST: json.dumps(manifest, indent=2).encode(),
        **icons,
        SCRIPT: b"// the bundled app\n" * 100,
        **banks,
    }
    app.list_banks(banks)
    app.set_ui_asset(anim_bank([UI_SECTION], UI_SIZE))
    app.pack()
    return app
