"""CLI scan/read smoke tests in mock mode. No radio, no raw dumps."""

from __future__ import annotations

from io import StringIO
from pathlib import Path

from fishing_mate.litime.cli import run_cli


def test_mock_scan_prints_name_and_placeholder_mac(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    stdout = StringIO()
    rc = run_cli(["scan", "--mock", "--config", str(config)], stdout=stdout)
    assert rc == 0
    text = stdout.getvalue()
    assert "L-36050BNN100-B02817" in text
    assert "AA:BB:CC:DD:EE:FF" in text
    assert "password=off" in text


def test_mock_read_prints_decoded_fields_and_frame_length(tmp_path: Path) -> None:
    config = tmp_path / "config.yaml"
    stdout = StringIO()
    rc = run_cli(["read", "--mock", "--config", str(config)], stdout=stdout)
    assert rc == 0
    text = stdout.getvalue()
    assert "frame_len=105" in text
    assert "variant=v1" in text
    assert "voltage=40.200 V" in text
    assert "soc=99%" in text
    assert "cells (12 live)" in text
    # CLI prints decoded fields, not a raw hex dump of the frame.
    assert "00000401" not in text.replace(" ", "")
