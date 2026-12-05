# SPDX-License-Identifier: GPL-2.0-or-later
"""Fixtures shared by the tools' tests."""

from __future__ import annotations

from pathlib import Path

import pytest
from support import TinyApp, build_tiny_app


@pytest.fixture
def app(tmp_path: Path) -> TinyApp:
    """A valid synthetic app in a temporary directory, with its archive packed."""
    return build_tiny_app(tmp_path / "app")
