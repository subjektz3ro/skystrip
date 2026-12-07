# SPDX-License-Identifier: GPL-2.0-or-later
"""Bit packing preserves the authored catalog, including missing entries and row reuse."""

import base64
import struct

import pytest

from catalog_bits import pack, unpack
from sync_assets import compact_table


def test_known_bit_stream() -> None:
    assert pack([1, 7, 2], 3) == base64.b64encode(bytes([0b00111101, 0])).decode()
    assert unpack("PQA=", 3, 3) == [1, 7, 2]


@pytest.mark.parametrize("width", range(1, 17))
def test_bit_boundaries_and_final_padding(width: int) -> None:
    values = [(i * 13) % (1 << width) for i in range(83)] + [(1 << width) - 1]
    assert unpack(pack(values, width), width, len(values)) == values


@pytest.mark.parametrize("values,width", [([2], 1), ([-1], 3), ([0], 0), ([0], 17)])
def test_invalid_values_are_refused(values: list[int], width: int) -> None:
    with pytest.raises(ValueError):
        pack(values, width)


@pytest.mark.parametrize(
    "encoded,width,count",
    [
        ("!", 2, 1),
        ("AA==", 16, 1),
        ("AA==", 1, 0),
        ("AQ==", 1, 1),
        ("", 0, 0),
        ("", 17, 0),
        ("", 1, -1),
    ],
)
def test_malformed_tables_are_refused(encoded: str, width: int, count: int) -> None:
    with pytest.raises(ValueError):
        unpack(encoded, width, count)


def words(*values: int) -> str:
    return base64.b64encode(struct.pack(">" + "H" * len(values), *values)).decode()


def test_import_keeps_missing_ids_and_uses_only_the_bits_needed() -> None:
    table = compact_table({"d": [4], "v": words(0, 63, 64, 65535)})
    assert table["b"] == 7
    assert unpack(table["v"], table["b"], 4) == [0, 63, 64, 127]


def test_import_does_not_confuse_a_maximum_id_with_missing() -> None:
    table = compact_table({"d": [2], "v": words(32767, 65535)})
    assert table["b"] == 16
    assert unpack(table["v"], 16, 2) == [32767, 65535]
    assert compact_table({"d": [1], "v": words(65535)})["b"] == 1


def test_shared_rows_keep_their_selection_order_and_width() -> None:
    table = compact_table(
        {"d": [3, 2], "s": 2, "r": [words(100, 65535), words(101, 0)], "q": words(1, 0, 1)}
    )
    assert table["w"] == 1
    assert unpack(table["q"], 1, 3) == [1, 0, 1]
    assert [unpack(row, table["b"], 2) for row in table["r"]] == [[100, 127], [101, 0]]


def test_block_tables_pass_through_unchanged() -> None:
    assert compact_table({"d": [7, 8], "o": 18944}) == {"d": [7, 8], "o": 18944}
