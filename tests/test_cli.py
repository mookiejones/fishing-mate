"""CLI mock / read-only smoke tests."""

from __future__ import annotations

from io import StringIO

from fishing_mate.ipilot.cli import run_cli
from fishing_mate.ipilot.transport import SimulatedMotor


def test_mock_once_prints_status() -> None:
    stdout = StringIO()
    rc = run_cli(["--mock", "--once"], stdin=StringIO(""), stdout=stdout, motor=SimulatedMotor())
    assert rc == 0
    text = stdout.getvalue()
    assert "Session ready" in text
    assert "prop=OFF" in text
    assert "hdg=177" in text


def test_mock_read_only_blocks_control() -> None:
    stdout = StringIO()
    stdin = StringIO("prop\nquit\n")
    rc = run_cli(
        ["--mock", "--read-only"],
        stdin=stdin,
        stdout=stdout,
        motor=SimulatedMotor(),
    )
    assert rc == 0
    text = stdout.getvalue()
    assert "read-only" in text.lower()
    assert "control commands are blocked" in text
