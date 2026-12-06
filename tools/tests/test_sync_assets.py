# SPDX-License-Identifier: GPL-2.0-or-later
"""Tests of the catalog import, run only against temporary directories."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from support import read_json, write_json

from sync_assets import SPEC_KEYS, import_catalog, slim, split

BANK = b"a bank's bytes"

ART = {
    "christmas": [1, 2],
    "halloween": [3],
    "digits": ["0", "1"],
    "sources": {"renderer": "art.py"},
}
ALERT_ART = {
    "font": {"A": [1]},
    "glyphGap": 1,
    "defaultGlyphWidth": 3,
    "normalize": {"é": "e"},
    "icon": [9, 9],
    "frame": [7],
    "sources": {"renderer": "alerts.py"},
}
ART_PARTS = {
    "shared/data/holiday-windows.json": ("christmas", "halloween"),
    "shared/data/clock-digits.json": ("digits",),
}
ALERT_PARTS = {
    "shared/data/panel-font.json": ("font", "glyphGap", "defaultGlyphWidth", "normalize"),
    "shared/data/alert-card.json": (),
}
DETAILS = {
    "cityWindows": {
        "path": "appmeta/details/w.anim",
        "section": "00",
        "sha256": "aa",
        "bytes": 10,
    },
    "cityTraffic": {
        "path": "appmeta/details/t.anim",
        "section": "00",
        "sha256": "bb",
        "bytes": 20,
    },
}
SPEC = {**{key: [key] for key in SPEC_KEYS}, "renderer": "v9", "builtAt": "2026-01-01"}
INDEX = {
    "sky": {"d": [1], "v": "AAA="},
    "c": {"v": "AAE="},
    "l": {"v": "AAI="},
    "windows": {"v": "AAM="},
}
CATALOG = {"revision": "0123abcd", "assets": [{"path": "appmeta/scenes/s/00/000.anim"}]}


def empty_app(root: Path) -> Path:
    """An app folder with the directories an import writes into."""
    (root / "shared/data").mkdir(parents=True)
    (root / "tools").mkdir()
    return root


def app_with_imported_data(root: Path) -> Path:
    """An app folder holding the four files `slim()` rewrites, as the pipeline wrote them."""
    write_json(root / "shared/data/detail-banks.json", DETAILS)
    write_json(root / "tools/asset-manifest.json", CATALOG)
    write_json(root / "shared/data/catalog-spec.json", SPEC)
    write_json(root / "shared/data/catalog-index.json", INDEX)
    return root


def pipeline_folder(root: Path) -> Path:
    """A folder laid out like the art pipeline's app folder."""
    write_json(root / "asset-manifest.json", CATALOG)
    write_json(root / "shared/native-index.json", INDEX)
    write_json(root / "shared/native-catalog-version.json", {"revision": "0123abcd"})
    write_json(root / "shared/native-compact-spec.json", SPEC)
    write_json(root / "shared/native-details.json", DETAILS)
    write_json(root / "shared/native-city.json", {"road": [0]})
    write_json(root / "shared/native-art.json", ART)
    write_json(root / "shared/sky/alert-art.json", ALERT_ART)
    for name in ("src/appmeta/scenes/s/00/000.anim", "src/appmeta/scenes/s/00/001.anim"):
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(BANK)
    (root / "src/appmeta/details").mkdir()
    (root / "src/appmeta/details/w.anim").write_bytes(BANK)
    (root / "src/appmeta/details/.DS_Store").write_bytes(b"finder")
    return root


# split()


def test_split_writes_each_named_key_to_its_file(tmp_path: Path) -> None:
    app = empty_app(tmp_path)

    split(dict(ART), ART_PARTS, app)

    assert read_json(app / "shared/data/holiday-windows.json") == {
        "christmas": [1, 2],
        "halloween": [3],
    }
    assert read_json(app / "shared/data/clock-digits.json") == {"digits": ["0", "1"]}


def test_split_writes_the_remaining_keys_to_the_catch_all(tmp_path: Path) -> None:
    app = empty_app(tmp_path)

    split(dict(ALERT_ART), ALERT_PARTS, app)

    assert read_json(app / "shared/data/alert-card.json") == {"icon": [9, 9], "frame": [7]}


def test_split_leaves_build_records_out_of_every_file(tmp_path: Path) -> None:
    app = empty_app(tmp_path)

    split(dict(ALERT_ART), ALERT_PARTS, app)
    split(dict(ART), ART_PARTS, app)

    written = sorted(path.name for path in (app / "shared/data").iterdir())
    assert written == [
        "alert-card.json",
        "clock-digits.json",
        "holiday-windows.json",
        "panel-font.json",
    ]
    for name in written:
        assert "sources" not in read_json(app / "shared/data" / name)


def test_split_fails_when_a_named_key_is_absent(tmp_path: Path) -> None:
    app = empty_app(tmp_path)

    with pytest.raises(KeyError, match="digits"):
        split({"christmas": [], "halloween": []}, ART_PARTS, app)


def test_split_writes_json_without_spare_whitespace(tmp_path: Path) -> None:
    app = empty_app(tmp_path)

    split(dict(ART), ART_PARTS, app)

    assert (app / "shared/data/clock-digits.json").read_text() == '{"digits":["0","1"]}\n'


# slim()


def test_slim_moves_detail_bank_hashes_into_the_manifest(tmp_path: Path) -> None:
    app = app_with_imported_data(tmp_path)

    slim(app)

    assert read_json(app / "tools/asset-manifest.json")["details"] == [
        {"path": "appmeta/details/w.anim", "sha256": "aa", "bytes": 10},
        {"path": "appmeta/details/t.anim", "sha256": "bb", "bytes": 20},
    ]
    assert read_json(app / "shared/data/detail-banks.json") == {
        "cityWindows": {"path": "appmeta/details/w.anim", "section": "00"},
        "cityTraffic": {"path": "appmeta/details/t.anim", "section": "00"},
    }


def test_slim_keeps_the_rest_of_the_manifest(tmp_path: Path) -> None:
    app = app_with_imported_data(tmp_path)

    slim(app)

    manifest = read_json(app / "tools/asset-manifest.json")
    assert manifest["revision"] == CATALOG["revision"]
    assert manifest["assets"] == CATALOG["assets"]


def test_slim_strips_spec_keys_the_app_does_not_read(tmp_path: Path) -> None:
    app = app_with_imported_data(tmp_path)

    slim(app)

    assert read_json(app / "shared/data/catalog-spec.json") == {key: [key] for key in SPEC_KEYS}


def test_slim_strips_lookup_tables_the_app_does_not_use(tmp_path: Path) -> None:
    app = app_with_imported_data(tmp_path)

    slim(app)

    assert read_json(app / "shared/data/catalog-index.json") == {
        "sky": {"d": [1], "b": 1, "v": "AA=="}
    }


# import_catalog()


def test_import_refuses_a_folder_that_is_not_a_pipeline_app_folder(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")
    (tmp_path / "elsewhere").mkdir()

    with pytest.raises(SystemExit) as refused:
        import_catalog(tmp_path / "elsewhere", app)

    message = str(refused.value)
    assert message.startswith("Not a pipeline app folder; missing: ")
    assert "asset-manifest.json" in message
    assert "src/appmeta/scenes" in message


def test_import_names_the_one_thing_a_pipeline_folder_lacks(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")
    source = pipeline_folder(tmp_path / "pipeline")
    (source / "shared/native-city.json").unlink()

    with pytest.raises(SystemExit) as refused:
        import_catalog(source, app)

    assert str(refused.value) == "Not a pipeline app folder; missing: shared/native-city.json"


def test_refused_import_leaves_the_app_untouched(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")
    kept = app / "src/appmeta/scenes/old/000.anim"
    kept.parent.mkdir(parents=True)
    kept.write_bytes(BANK)
    source = pipeline_folder(tmp_path / "pipeline")
    (source / "shared/sky/alert-art.json").unlink()

    with pytest.raises(SystemExit):
        import_catalog(source, app)

    assert kept.read_bytes() == BANK
    assert list((app / "shared/data").iterdir()) == []


def test_import_returns_the_number_of_banks_copied(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")

    assert import_catalog(pipeline_folder(tmp_path / "pipeline"), app) == 3
    assert (app / "src/appmeta/scenes/s/00/001.anim").read_bytes() == BANK
    assert (app / "src/appmeta/details/w.anim").read_bytes() == BANK


def test_import_replaces_the_banks_already_in_the_app(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")
    stale = app / "src/appmeta/scenes/old/000.anim"
    stale.parent.mkdir(parents=True)
    stale.write_bytes(BANK)

    import_catalog(pipeline_folder(tmp_path / "pipeline"), app)

    assert not stale.exists()


def test_a_catalog_import_leaves_the_ui_assets_alone(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")
    cue = app / "src/appmeta/ui/cue.anim"
    cue.parent.mkdir(parents=True)
    cue.write_bytes(BANK)
    write_json(app / "shared/data/ui-assets.json", {"cue": {"path": "appmeta/ui/cue.anim"}})
    write_json(app / "tools/ui-assets.json", {"assets": []})

    import_catalog(pipeline_folder(tmp_path / "pipeline"), app)

    assert cue.read_bytes() == BANK
    assert read_json(app / "shared/data/ui-assets.json") == {"cue": {"path": "appmeta/ui/cue.anim"}}
    assert read_json(app / "tools/ui-assets.json") == {"assets": []}


def test_import_does_not_copy_finder_files(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")

    import_catalog(pipeline_folder(tmp_path / "pipeline"), app)

    assert not (app / "src/appmeta/details/.DS_Store").exists()


def test_import_writes_the_data_files_under_the_names_the_app_uses(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")

    import_catalog(pipeline_folder(tmp_path / "pipeline"), app)

    assert sorted(path.name for path in (app / "shared/data").iterdir()) == [
        "alert-card.json",
        "catalog-index.json",
        "catalog-spec.json",
        "catalog-version.json",
        "clock-digits.json",
        "detail-banks.json",
        "holiday-windows.json",
        "panel-font.json",
        "skyline-roads.json",
    ]
    assert json.loads((app / "shared/data/skyline-roads.json").read_text()) == {"road": [0]}


def test_import_slims_the_data_it_copied(tmp_path: Path) -> None:
    app = empty_app(tmp_path / "app")

    import_catalog(pipeline_folder(tmp_path / "pipeline"), app)

    assert "renderer" not in read_json(app / "shared/data/catalog-spec.json")
    assert "windows" not in read_json(app / "shared/data/catalog-index.json")
    assert len(json.loads((app / "tools/asset-manifest.json").read_text())["details"]) == 2


def test_import_ui_keeps_catalog_and_other_interface_banks(tmp_path: Path) -> None:
    import hashlib

    from support import anim_bank

    from sync_assets import import_ui

    app = empty_app(tmp_path / "app")
    write_json(app / "shared/data/ui-assets.json", {"cue": {"path": "appmeta/ui/cue.anim"}})
    write_json(app / "tools/ui-assets.json", {"assets": [{"path": "appmeta/ui/cue.anim"}]})
    source = tmp_path / "tutorial.anim"
    blob = anim_bank([str(i) for i in range(10)], (72, 16))
    source.write_bytes(blob)
    untouched = app / "src/appmeta/scenes/old.anim"
    untouched.parent.mkdir(parents=True)
    untouched.write_bytes(BANK)

    import_ui(source, app)
    import_ui(source, app)  # Reimport updates records without duplicates.

    assert (app / "src/appmeta/ui/tutorial.anim").read_bytes() == blob
    assert untouched.read_bytes() == BANK
    data = read_json(app / "shared/data/ui-assets.json")
    assert data["cue"] == {"path": "appmeta/ui/cue.anim"}
    assert data["tutorial"] == {
        "path": "appmeta/ui/tutorial.anim",
        "section": "0",
        "sections": [str(i) for i in range(10)],
        "width": 72,
        "height": 16,
    }
    assert read_json(app / "tools/ui-assets.json")["assets"] == [
        {"path": "appmeta/ui/cue.anim"},
        {
            "path": "appmeta/ui/tutorial.anim",
            "sha256": hashlib.sha256(blob).hexdigest(),
            "bytes": len(blob),
        },
    ]


@pytest.mark.parametrize("name", ["Bad.anim", "tutorial.png", "a" * 33 + ".anim"])
def test_import_ui_rejects_unsafe_names_before_writing(tmp_path: Path, name: str) -> None:
    from sync_assets import import_ui

    with pytest.raises(SystemExit, match="short lower-case"):
        import_ui(tmp_path / name, tmp_path / "app")
    assert not (tmp_path / "app").exists()


@pytest.mark.parametrize("blob", [b"bicycle0", b"bicycle1"])
def test_import_ui_rejects_invalid_banks_before_writing(tmp_path: Path, blob: bytes) -> None:
    from sync_assets import import_ui

    source = tmp_path / "tutorial.anim"
    source.write_bytes(blob)
    with pytest.raises(SystemExit):
        import_ui(source, tmp_path / "app")
    assert not (tmp_path / "app").exists()


def test_import_ui_rejects_empty_dimensions(tmp_path: Path) -> None:
    from support import anim_bank

    from sync_assets import import_ui

    source = tmp_path / "tutorial.anim"
    source.write_bytes(anim_bank(["0"], (0, 16)))
    with pytest.raises(SystemExit, match="nonzero dimensions"):
        import_ui(source, tmp_path / "app")
