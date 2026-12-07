# SPDX-License-Identifier: GPL-2.0-or-later
"""Tests of the package check, the project's release gate.

Each test takes the valid synthetic app from `support.py`, breaks one thing
and checks that the gate stops with a message naming it.
"""

from __future__ import annotations

import hashlib
import json
import struct
import tarfile

import pytest
from support import (
    APP_ID,
    BACK_ICON,
    FRONT_ICON,
    MANIFEST,
    PREFIX,
    ROAD_BANK,
    SCENE_BANK,
    SCENE_SECTIONS,
    SCRIPT,
    TRAFFIC_BANK,
    UI_CUE,
    UI_SECTION,
    UI_SIZE,
    VERSION,
    WINDOWS_BANK,
    TinyApp,
    anim_bank,
    icon,
    link_member,
    lookup,
)

import check_package
from check_package import ANIM_SECTION_COUNT_OFFSET, bank_sections

DETAILS = "shared/data/detail-banks.json"
ROADS = "shared/data/skyline-roads.json"
INDEX = "shared/data/catalog-index.json"
CATALOG_VERSION = "shared/data/catalog-version.json"
CATALOG = "tools/asset-manifest.json"


def failure(app: TinyApp) -> str:
    """Pack the app, run the check and return the message it stops with."""
    with pytest.raises(SystemExit) as stopped:
        app.check()
    message = str(stopped.value)
    assert message.startswith("Package check failed: ")
    return message


def replace_icon(app: TinyApp, name: str, blob: bytes) -> None:
    """Use `blob` as a launcher icon in both the source folder and the archive."""
    (app.root / "src" / name).write_bytes(blob)
    app.files[name] = blob


def bank_with_section_count(count: int) -> bytes:
    """A valid bank whose header has been edited to claim `count` sections."""
    blob = bytearray(anim_bank(4))
    struct.pack_into("<I", blob, ANIM_SECTION_COUNT_OFFSET, count)
    return bytes(blob)


# The archive that passes


def test_valid_package_passes_with_its_summary(app: TinyApp) -> None:
    summary = app.check()

    assert summary == {
        "packageBytes": app.package.stat().st_size,
        "uncompressedBytes": sum(len(blob) for blob in app.files.values()),
        # Every file, and the app folder's own entry.
        "members": len(app.files) + 1,
        # The four catalog banks and the interface animation.
        "assetCount": 5,
        # The three detail banks share a directory.
        "maxAssetsPerDirectory": 3,
        "scriptBytes": len(app.files[SCRIPT]),
        "sourceAppBytes": app.source_bytes(),
        "sha256": hashlib.sha256(app.package.read_bytes()).hexdigest(),
        "version": VERSION,
    }


def test_source_size_leaves_out_files_git_ignores(app: TinyApp) -> None:
    before = app.check()["sourceAppBytes"]
    (app.root / "dist" / "scratch.bin").write_bytes(bytes(5000))
    (app.root / "notes.txt").write_bytes(bytes(70))

    assert app.check()["sourceAppBytes"] == before + 70


def test_command_prints_the_summary_as_one_line_of_json(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(check_package, "APP", app.root)
    monkeypatch.setattr("sys.argv", ["check_package.py"])

    check_package.main()

    printed = capsys.readouterr().out
    assert printed.count("\n") == 1
    assert json.loads(printed) == app.check()


def test_command_checks_the_archive_named_with_package_option(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    elsewhere = app.root.parent / "copy.tgz"
    app.package.rename(elsewhere)
    monkeypatch.setattr(check_package, "APP", app.root)
    monkeypatch.setattr("sys.argv", ["check_package.py", "--package", str(elsewhere)])

    check_package.main()

    assert json.loads(capsys.readouterr().out)["packageBytes"] == elsewhere.stat().st_size


def test_bank_sections_reads_the_names_in_order() -> None:
    assert bank_sections("a.anim", anim_bank(3)) == ["default", "00", "01", "02"]


# Size limits


def test_missing_archive_fails(app: TinyApp) -> None:
    app.package.unlink()

    with pytest.raises(SystemExit, match="does not exist. Build it"):
        check_package.check_package(app.root)


def test_package_over_size_limit_fails(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(check_package, "MAX_APP_BYTES", app.pack().stat().st_size - 1)

    assert "the catalog accepts uploads of up to" in failure(app)


def test_unpacked_size_over_limit_fails(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> None:
    unpacked = sum(len(blob) for blob in app.files.values())
    # The archive compresses well, so a limit just under the unpacked size admits the upload.
    assert app.pack().stat().st_size < unpacked - 1
    monkeypatch.setattr(check_package, "MAX_APP_BYTES", unpacked - 1)

    assert f"The app unpacks to {unpacked:,} bytes" in failure(app)


def test_source_folder_over_size_limit_fails(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> None:
    (app.root / "recording.bin").write_bytes(bytes(200_000))
    monkeypatch.setattr(check_package, "MAX_APP_BYTES", 100_000)

    assert "The source folder is" in failure(app)


def test_too_many_entries_fails(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(check_package, "MAX_PACKAGE_ENTRIES", len(app.files))

    assert f"The archive has {len(app.files) + 1} entries" in failure(app)


# Scripts


def test_oversized_script_fails(app: TinyApp) -> None:
    app.files[SCRIPT] = b"x" * 256_001

    assert "scripts/main.js is 256,001 bytes; the catalog allows 256,000" in failure(app)


def test_script_at_the_size_limit_passes(app: TinyApp) -> None:
    app.files[SCRIPT] = b"x" * 256_000

    assert app.check()["scriptBytes"] == 256_000


def test_command_warns_when_the_script_nears_the_size_limit(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    app.files[SCRIPT] = b"x" * 250_001
    app.pack()
    monkeypatch.setattr(check_package, "APP", app.root)
    monkeypatch.setattr("sys.argv", ["check_package.py"])

    check_package.main()

    assert "main.js is 250,001 bytes, 5,999 under the catalog limit" in capsys.readouterr().err


def test_command_is_quiet_about_a_script_with_room_to_spare(
    app: TinyApp, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    app.files[SCRIPT] = b"x" * 250_000
    app.pack()
    monkeypatch.setattr(check_package, "APP", app.root)
    monkeypatch.setattr("sys.argv", ["check_package.py"])

    check_package.main()

    assert capsys.readouterr().err == ""


def test_second_script_fails(app: TinyApp) -> None:
    app.files["scripts/extra.js"] = b"// a second module\n"

    message = failure(app)

    assert "must contain exactly one script" in message
    assert "scripts/extra.js, scripts/main.js" in message


def test_no_script_fails(app: TinyApp) -> None:
    del app.files[SCRIPT]

    assert "must contain exactly one script, scripts/main.js; found none" in failure(app)


# Animation banks


def test_missing_bank_fails(app: TinyApp) -> None:
    del app.files[ROAD_BANK]

    message = failure(app)

    assert (
        "1 animation banks listed in tools/asset-manifest.json or tools/ui-assets.json" in message
    )
    assert ROAD_BANK in message


def test_unlisted_bank_fails(app: TinyApp) -> None:
    app.files["appmeta/scenes/stray.anim"] = anim_bank(1)

    assert "stray.anim is packaged but asset-manifest.json does not list it" in failure(app)


def test_bank_with_changed_bytes_fails(app: TinyApp) -> None:
    app.files[SCENE_BANK] = anim_bank(5)

    assert f"{SCENE_BANK} does not match its SHA-256" in failure(app)


def test_bank_packaged_twice_fails(app: TinyApp) -> None:
    app.add_stray(f"{APP_ID}/{SCENE_BANK}", app.files[SCENE_BANK])

    assert "appears in the archive more than once" in failure(app)


# The interface animation, outside the scene catalog


def test_a_listed_ui_asset_with_its_section_passes(app: TinyApp) -> None:
    assert UI_CUE in app.files
    assert app.check()["assetCount"] == 5


def test_a_missing_ui_asset_fails(app: TinyApp) -> None:
    del app.files[UI_CUE]

    assert UI_CUE in failure(app)


def test_a_ui_asset_with_other_bytes_fails(app: TinyApp) -> None:
    app.files[UI_CUE] = anim_bank([UI_SECTION, "spare"])

    assert f"{UI_CUE} does not match its SHA-256 in tools/ui-assets.json" in failure(app)


def test_a_ui_asset_without_the_section_the_app_plays_fails(app: TinyApp) -> None:
    app.set_ui_asset(anim_bank(["other"], UI_SIZE))

    message = failure(app)

    assert repr(UI_SECTION) in message or f"section {UI_SECTION} " in message
    assert UI_CUE in message


def test_a_ui_asset_of_another_size_than_the_app_draws_fails(app: TinyApp) -> None:
    app.set_ui_asset(anim_bank([UI_SECTION], (30, 8)))

    message = failure(app)

    assert "30x8" in message
    assert "31x8" in message


def test_an_unlisted_file_under_appmeta_ui_fails(app: TinyApp) -> None:
    app.add_stray(f"{APP_ID}/appmeta/ui/extra.anim", anim_bank([UI_SECTION]))

    assert "appmeta/ui/extra.anim is packaged but tools/ui-assets.json does not list it" in failure(
        app
    )


def test_truncated_bank_header_fails(app: TinyApp) -> None:
    app.set_bank(SCENE_BANK, anim_bank(4)[:20])

    assert f"{SCENE_BANK} is not a readable .anim bank" in failure(app)


def test_bank_with_unterminated_section_name_fails(app: TinyApp) -> None:
    app.set_bank(SCENE_BANK, anim_bank(4)[:-1])

    assert f"{SCENE_BANK} is not a readable .anim bank" in failure(app)


def test_bank_claiming_more_sections_than_it_holds_fails(app: TinyApp) -> None:
    app.set_bank(SCENE_BANK, bank_with_section_count(9))

    assert f"{SCENE_BANK} is not a readable .anim bank" in failure(app)


def test_bank_with_only_a_default_section_fails(app: TinyApp) -> None:
    app.set_bank(SCENE_BANK, bank_with_section_count(1))

    assert f"{SCENE_BANK} has 1 sections" in failure(app)


def test_bank_with_too_many_sections_fails(app: TinyApp) -> None:
    app.set_bank(SCENE_BANK, bank_with_section_count(66))

    assert f"{SCENE_BANK} has 66 sections" in failure(app)


def test_over_long_bank_path_fails(app: TinyApp) -> None:
    path = PREFIX + "00/" + "a" * 40 + ".anim"
    assert len(path) > 64
    app.set_bank(path, anim_bank(1))

    message = failure(app)

    assert f"is {len(path)} characters long" in message
    assert "path is over 64" in message


def test_bank_path_at_the_length_limit_passes(app: TinyApp) -> None:
    path = (PREFIX + "00/").ljust(64 - len(".anim"), "a") + ".anim"
    assert len(path) == 64
    app.set_bank(path, anim_bank(1))

    # The four catalog banks, this one and the interface animation.
    assert app.check()["assetCount"] == 6


def test_too_many_banks_in_one_directory_fails(app: TinyApp) -> None:
    app.list_banks({f"{PREFIX}00/{number:03x}.anim": b"" for number in range(129)})

    assert "A directory holds 129 animation banks; the limit is 128" in failure(app)


# What the app can ask for at run time


def test_lookup_table_selecting_unpackaged_section_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, sky={"d": [2], "v": lookup(0, 5)})

    message = failure(app)

    assert f"Lookup table 'sky' selects section 05 of {SCENE_BANK}" in message
    assert "which is not in the archive" in message


def test_lookup_table_row_selecting_unpackaged_bank_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, forest={"d": [1, 1], "s": 1, "r": [lookup(64)], "q": lookup(0)})

    assert f"Lookup table 'forest' selects section 00 of {PREFIX}00/001.anim" in failure(app)


def test_lookup_table_that_is_not_base64_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, sky={"d": [1], "v": "not base64!"})

    assert "Lookup table 'sky' in catalog-index.json is malformed" in failure(app)


def test_lookup_table_with_half_an_id_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, sky={"d": [1], "v": lookup(0)[:2] + "=="})

    assert "Lookup table 'sky' in catalog-index.json is malformed" in failure(app)


def test_detail_animation_pointing_at_unpackaged_section_fails(app: TinyApp) -> None:
    details = json.loads(app.data(DETAILS).read_text())
    details["cityRoad0"]["section"] = "07"
    app.data(DETAILS).write_text(json.dumps(details))

    assert f"Detail animation 'cityRoad0' points at section 07 of {ROAD_BANK}" in failure(app)


def test_road_list_not_matching_its_dimensions_fails(app: TinyApp) -> None:
    app.edit_json(ROADS, road=[0])

    assert "lists 1 roads, but its dimensions [1, 2, 1] call for 2" in failure(app)


def test_road_in_unnamed_road_bank_fails(app: TinyApp) -> None:
    app.edit_json(ROADS, road=[0, 64])

    assert "Skyline road 64 is in road bank 1" in failure(app)


def test_road_needing_unpackaged_section_fails(app: TinyApp) -> None:
    app.edit_json(ROADS, road=[0, 2])

    assert f"Skyline road 2 needs section 02 of {ROAD_BANK}" in failure(app)


def test_window_bank_short_of_sections_fails(app: TinyApp) -> None:
    app.set_bank(WINDOWS_BANK, anim_bank(35))

    message = failure(app)

    assert "Detail bank 'cityWindows'" in message
    assert "needs 36 sections, but section 23 is not in the archive" in message


def test_traffic_bank_short_of_sections_fails(app: TinyApp) -> None:
    app.set_bank(TRAFFIC_BANK, anim_bank(17))

    message = failure(app)

    assert "Detail bank 'cityTraffic'" in message
    assert "needs 18 sections, but section 11 is not in the archive" in message


# Archive layout


def test_symlink_in_archive_fails(app: TinyApp) -> None:
    app.extra.append((link_member(f"{APP_ID}/scripts/alias.js", "main.js"), None))

    assert "scripts/alias.js is a link" in failure(app)


def test_hard_link_in_archive_fails(app: TinyApp) -> None:
    link = link_member(f"{APP_ID}/scripts/copy.js", f"{APP_ID}/{SCRIPT}", tarfile.LNKTYPE)
    app.extra.append((link, None))

    assert "scripts/copy.js is a link" in failure(app)


def test_member_outside_app_folder_fails(app: TinyApp) -> None:
    app.add_stray("elsewhere/readme.txt")

    assert f"elsewhere/readme.txt is outside the app folder {APP_ID}/" in failure(app)


def test_member_climbing_out_of_app_folder_fails(app: TinyApp) -> None:
    app.add_stray("../escaped.txt")

    assert "../escaped.txt is outside the app folder" in failure(app)


def test_member_climbing_out_from_inside_the_app_folder_fails(app: TinyApp) -> None:
    app.add_stray(f"{APP_ID}/../escaped.txt")

    assert f"{APP_ID}/../escaped.txt is outside the app folder" in failure(app)


def test_packaged_settings_page_fails(app: TinyApp) -> None:
    app.files["appmeta/settings.json"] = b"{}"

    assert "The archive contains appmeta/settings.json" in failure(app)


def test_settings_page_in_source_fails(app: TinyApp) -> None:
    (app.root / "src/appmeta/settings.json").write_text("{}")

    assert "src/appmeta/settings.json exists" in failure(app)


# Launcher icons


def test_icon_differing_from_source_fails(app: TinyApp) -> None:
    app.files[FRONT_ICON] = icon(8, 8, ink=(0, 90, 255, 255))

    assert f"{FRONT_ICON} in the archive differs from src/{FRONT_ICON}" in failure(app)


def test_missing_icon_fails(app: TinyApp) -> None:
    del app.files[BACK_ICON]

    assert f"Launcher icons missing from the archive: {BACK_ICON}" in failure(app)


def test_icon_of_wrong_pixel_size_fails(app: TinyApp) -> None:
    replace_icon(app, FRONT_ICON, icon(9, 9))

    assert f"{FRONT_ICON} is 9x9 pixels; it must be 8x8" in failure(app)


def test_icon_without_transparent_background_fails(app: TinyApp) -> None:
    replace_icon(app, FRONT_ICON, icon(8, 8, background=(0, 0, 0, 255)))

    assert f"{FRONT_ICON} needs a transparent background" in failure(app)


def test_rear_icon_in_another_colour_fails(app: TinyApp) -> None:
    replace_icon(app, BACK_ICON, icon(11, 11, ink=(255, 0, 0, 255)))

    assert f"{BACK_ICON} must be drawn in a single grey, #888888" in failure(app)


def test_icon_that_is_not_a_png_fails(app: TinyApp) -> None:
    replace_icon(app, FRONT_ICON, b"GIF89a" + bytes(40))

    assert f"{FRONT_ICON} must be a PNG with 8 bits per channel" in failure(app)


def test_oversized_icon_file_fails(app: TinyApp, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(check_package, "MAX_ICON_BYTES", len(app.files[FRONT_ICON]) - 1)

    assert "a launcher icon may be at most" in failure(app)


# Manifest, versions and catalog revision


def test_packaged_manifest_differing_from_source_fails(app: TinyApp) -> None:
    manifest = json.loads(app.files[MANIFEST])
    app.files[MANIFEST] = json.dumps({**manifest, "name": "Someone else"}).encode()

    assert "The packaged manifest differs from src/appmeta/manifest.json" in failure(app)


def test_package_json_version_differing_from_manifest_fails(app: TinyApp) -> None:
    app.edit_json("package.json", version="9.9.9")

    message = failure(app)

    assert f"package.json is version 9.9.9 and src/appmeta/manifest.json is {VERSION}" in message
    assert "Set both to the release's version" in message


def test_catalog_revision_mismatch_fails(app: TinyApp) -> None:
    app.edit_json(CATALOG_VERSION, revision="ffff0000")

    assert "describe different catalogs" in failure(app)


def test_catalog_prefix_mismatch_fails(app: TinyApp) -> None:
    app.edit_json(CATALOG_VERSION, prefix="appmeta/scenes/sffff0000/")

    assert "describe different catalogs" in failure(app)


def test_catalog_built_with_another_bank_size_fails(app: TinyApp) -> None:
    app.edit_json(CATALOG_VERSION, bankSize=32)
    app.edit_json(CATALOG, bankSize=32)

    assert "must be built with 64 sections to a bank" in failure(app)


def test_every_selectable_ui_section_is_checked(app: TinyApp) -> None:
    from support import read_json, write_json

    path = app.data("shared/data/ui-assets.json")
    ui = read_json(path)
    cue = ui["cue"]
    assert isinstance(cue, dict)
    cue["sections"] = [UI_SECTION, "night"]
    write_json(path, ui)
    assert "section night" in failure(app)
    app.set_ui_asset(anim_bank([UI_SECTION, "night"], UI_SIZE))
    assert app.check()["assetCount"] == 5


def test_packed_lookup_row_out_of_range_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, forest={"d": [1], "b": 1, "s": 1, "r": ["AA=="], "q": "gA==", "w": 1})
    assert "Row id out of range" in failure(app)


def test_packed_lookup_missing_marker_is_not_an_asset(app: TinyApp) -> None:
    app.edit_json(INDEX, sky={"d": [1], "b": 1, "v": "gA=="})
    app.check()


def test_packed_lookup_nonzero_padding_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, sky={"d": [1], "b": 1, "v": "AQ=="})
    assert "Nonzero catalog padding" in failure(app)


def test_packed_lookup_invalid_row_size_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, forest={"d": [1], "b": 1, "s": 2, "r": ["AA=="], "q": "AA==", "w": 1})
    assert "Invalid row size" in failure(app)


def test_tree_growth_bank_sections_are_all_checked(app: TinyApp) -> None:
    path = "appmeta/details/trees.anim"
    app.set_bank(path, anim_bank(64))
    for bank in range(6):
        app.edit_json(DETAILS, **{"tree" + str(bank): {"path": path, "section": "00"}})
    app.check()
    short = "appmeta/details/short.anim"
    app.set_bank(short, anim_bank(3))
    app.edit_json(DETAILS, tree5={"path": short, "section": "00"})
    assert "needs 4 sections, but section 03" in failure(app)


def test_tree_growth_missing_bank_fails(app: TinyApp) -> None:
    path = "appmeta/details/trees.anim"
    app.set_bank(path, anim_bank(64))
    app.edit_json(DETAILS, tree0={"path": path, "section": "00"})
    assert "Missing detail bank 'tree1'" in failure(app)


# Light layers are blocks found by calculation: every id in the block must exist.


def test_block_table_inside_the_packaged_sections_passes(app: TinyApp) -> None:
    app.edit_json(INDEX, lcg={"d": [2, 2], "o": 0})

    app.check()


def test_block_table_running_past_the_packaged_sections_fails(app: TinyApp) -> None:
    app.edit_json(INDEX, lcg={"d": [2, 40], "o": 0})

    assert f"Lookup table 'lcg' selects section {SCENE_SECTIONS:02x} of {SCENE_BANK}" in failure(
        app
    )


def test_block_table_with_a_negative_offset_is_malformed(app: TinyApp) -> None:
    app.edit_json(INDEX, lcg={"d": [1], "o": -1})

    assert "Lookup table 'lcg' in catalog-index.json is malformed" in failure(app)
