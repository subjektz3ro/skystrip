# SPDX-License-Identifier: GPL-2.0-or-later
"""Lossless, independently addressable entries for the on-device catalog."""

from __future__ import annotations

import base64


def pack(values: list[int], width: int) -> str:
    """Pack unsigned values most significant bit first, padding only the final byte."""
    if not 1 <= width <= 16 or any(value < 0 or value >= 1 << width for value in values):
        raise ValueError("Invalid catalog value or bit width")
    output = bytearray()
    pending = bits = 0
    for value in values:
        pending = (pending << width) | value
        bits += width
        while bits >= 8:
            bits -= 8
            output.append((pending >> bits) & 255)
        pending &= (1 << bits) - 1
    if bits:
        output.append(pending << (8 - bits))
    return base64.b64encode(output).decode("ascii")


def unpack(encoded: str, width: int, count: int) -> list[int]:
    """Read a complete table, rejecting truncated data and nonzero padding."""
    if not 1 <= width <= 16 or count < 0:
        raise ValueError("Invalid catalog count or bit width")
    raw = base64.b64decode(encoded, validate=True)
    if len(raw) != (count * width + 7) // 8:
        raise ValueError("Catalog table has the wrong length")
    padding = len(raw) * 8 - count * width
    if padding and raw[-1] & ((1 << padding) - 1):
        raise ValueError("Nonzero catalog padding")
    number = int.from_bytes(raw, "big")
    mask = (1 << width) - 1
    return [(number >> (padding + (count - i - 1) * width)) & mask for i in range(count)]
