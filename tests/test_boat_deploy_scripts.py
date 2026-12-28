"""Offline checks for Jetson boat deploy / update / rollback scripts."""

from __future__ import annotations

import os
import re
import shutil
import stat
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = (
    REPO_ROOT / "scripts" / "deploy-jetson.sh",
    REPO_ROOT / "scripts" / "update-boat.sh",
    REPO_ROOT / "scripts" / "rollback-boat.sh",
    REPO_ROOT / "scripts" / "lib" / "boat-common.sh",
)
MAC_RE = re.compile(r"\b(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\b")
PLACEHOLDER_MAC = "AA:BB:CC:DD:EE:FF"


def _run(
    args: list[str],
    *,
    cwd: Path | None = None,
    env: dict[str, str] | None = None,
    check: bool = False,
) -> subprocess.CompletedProcess[str]:
    merged = os.environ.copy()
    if env:
        merged.update(env)
    return subprocess.run(
        args,
        cwd=cwd or REPO_ROOT,
        env=merged,
        text=True,
        capture_output=True,
        check=check,
    )


def _git(repo: Path, *args: str) -> None:
    subprocess.run(
        ["git", "-C", str(repo), *args],
        check=True,
        capture_output=True,
        text=True,
    )


@pytest.fixture()
def boat_repo(tmp_path: Path) -> Path:
    """Minimal git checkout the scripts can dry-run against."""
    repo = tmp_path / "fishing-mate"
    (repo / "scripts" / "lib").mkdir(parents=True)
    shutil.copy2(REPO_ROOT / ".gitignore", repo / ".gitignore")
    shutil.copy2(REPO_ROOT / "docker-compose.yml", repo / "docker-compose.yml")
    shutil.copy2(REPO_ROOT / "config.example.yaml", repo / "config.example.yaml")
    unit_src = REPO_ROOT / "systemd" / "fishing-mate-litime.service.in"
    if unit_src.exists():
        (repo / "systemd").mkdir(parents=True, exist_ok=True)
        shutil.copy2(unit_src, repo / "systemd" / "fishing-mate-litime.service.in")
    for src in SCRIPTS:
        dest = repo / src.relative_to(REPO_ROOT)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
        dest.chmod(dest.stat().st_mode | stat.S_IEXEC)
    _git(repo, "init")
    _git(repo, "config", "user.email", "dev@example.com")
    _git(repo, "config", "user.name", "Fishing Mate Tests")
    _git(repo, "add", ".")
    _git(repo, "commit", "-m", "fixture")
    return repo


@pytest.mark.parametrize("script", SCRIPTS, ids=lambda p: p.name)
def test_bash_syntax(script: Path) -> None:
    result = _run(["bash", "-n", str(script)])
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize(
    "script",
    [
        REPO_ROOT / "scripts" / "deploy-jetson.sh",
        REPO_ROOT / "scripts" / "update-boat.sh",
        REPO_ROOT / "scripts" / "rollback-boat.sh",
    ],
    ids=lambda p: p.name,
)
def test_help_exits_zero_and_prints_usage(script: Path) -> None:
    result = _run(["bash", str(script), "--help"])
    assert result.returncode == 0, result.stderr
    assert "Usage:" in result.stdout
    assert "--dry-run" in result.stdout
    assert "--help" in result.stdout


def test_unknown_argument_fails() -> None:
    result = _run(["bash", str(REPO_ROOT / "scripts" / "deploy-jetson.sh"), "--nope"])
    assert result.returncode != 0
    assert "unknown argument" in result.stderr


def test_deploy_dry_run_does_not_create_local_config(boat_repo: Path) -> None:
    result = _run(
        ["bash", str(boat_repo / "scripts" / "deploy-jetson.sh"), "--dry-run"],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "dry-run" in result.stdout
    assert "docker compose --profile boat up -d --build" in result.stdout
    assert "fishing-mate-litime.service" in result.stdout
    assert not (boat_repo / "local-config").exists()


def test_deploy_dry_run_does_not_overwrite_existing_local_config(boat_repo: Path) -> None:
    config_dir = boat_repo / "local-config"
    config_dir.mkdir()
    config_file = config_dir / "config.yaml"
    config_file.write_text("mode: mock\nmac: null\n# keep-me\n", encoding="utf-8")
    result = _run(
        ["bash", str(boat_repo / "scripts" / "deploy-jetson.sh"), "--dry-run"],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "already present" in result.stdout
    assert config_file.read_text(encoding="utf-8") == "mode: mock\nmac: null\n# keep-me\n"
    assert not (config_dir / "boat-rollback-state").exists()


def test_update_dry_run_succeeds_on_clean_tree(boat_repo: Path) -> None:
    result = _run(
        ["bash", str(boat_repo / "scripts" / "update-boat.sh"), "--dry-run"],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "git pull --ff-only origin main" in result.stdout
    assert "manual-only" in result.stdout
    assert not (boat_repo / "local-config").exists()


def test_update_refuses_dirty_tree_unless_overridden(boat_repo: Path) -> None:
    dirty = boat_repo / "dirty.txt"
    dirty.write_text("uncommitted\n", encoding="utf-8")
    refused = _run(
        ["bash", str(boat_repo / "scripts" / "update-boat.sh"), "--dry-run"],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert refused.returncode != 0
    assert "uncommitted changes" in refused.stderr

    allowed = _run(
        [
            "bash",
            str(boat_repo / "scripts" / "update-boat.sh"),
            "--dry-run",
            "--allow-dirty",
        ],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert allowed.returncode == 0, allowed.stdout + allowed.stderr
    assert "continuing because --allow-dirty was set" in allowed.stderr


def test_rollback_dry_run_requires_saved_or_explicit_rev(boat_repo: Path) -> None:
    missing = _run(
        ["bash", str(boat_repo / "scripts" / "rollback-boat.sh"), "--dry-run"],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert missing.returncode != 0
    assert "no rollback SHA" in missing.stderr

    sha = subprocess.run(
        ["git", "-C", str(boat_repo), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    explicit = _run(
        ["bash", str(boat_repo / "scripts" / "rollback-boat.sh"), "--dry-run", sha],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert explicit.returncode == 0, explicit.stdout + explicit.stderr
    assert sha in explicit.stdout
    assert "git checkout --detach" in explicit.stdout


def test_rollback_dry_run_reads_saved_state(boat_repo: Path) -> None:
    sha = subprocess.run(
        ["git", "-C", str(boat_repo), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    state_dir = boat_repo / "local-config"
    state_dir.mkdir()
    (state_dir / "boat-rollback-state").write_text(
        f"last_known_good={sha}\nrollback_to={sha}\n",
        encoding="utf-8",
    )
    result = _run(
        ["bash", str(boat_repo / "scripts" / "rollback-boat.sh"), "--dry-run"],
        cwd=boat_repo,
        env={"FISHING_MATE_ROOT": str(boat_repo)},
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "using saved rollback SHA" in result.stdout
    # Dry-run must not rewrite the saved state file.
    assert (state_dir / "boat-rollback-state").read_text(encoding="utf-8") == (
        f"last_known_good={sha}\nrollback_to={sha}\n"
    )


def test_boat_compose_services_restart_unless_stopped() -> None:
    text = (REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    for service in ("daemon-boat:", "signalk-boat:", "web-boat:"):
        assert service in text
    boat_section = text.split("daemon-boat:", 1)[1]
    assert boat_section.count("restart: unless-stopped") >= 3
    assert "nginx.boat.conf" in text


def test_scripts_and_docs_use_placeholder_mac_only() -> None:
    paths = [
        *SCRIPTS,
        REPO_ROOT / "docs" / "jetson-deployment.md",
        REPO_ROOT / "docs" / "DECISIONS.md",
        REPO_ROOT / "docs" / "litime-battery-ble.md",
        REPO_ROOT / "README.md",
        REPO_ROOT / "config.example.yaml",
        REPO_ROOT / "systemd" / "fishing-mate-litime.service.in",
    ]
    for path in paths:
        text = path.read_text(encoding="utf-8")
        for match in MAC_RE.findall(text):
            assert match.upper() == PLACEHOLDER_MAC, f"{path} contains non-placeholder MAC {match}"
