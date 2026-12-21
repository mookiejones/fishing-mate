"""Run the Fishing Mate daemon: ``python3 -m fishing_mate.daemon``."""

from __future__ import annotations

import argparse
import os

import uvicorn

from fishing_mate.daemon.app import create_app
from fishing_mate.daemon.config import load_config
from fishing_mate.daemon.runtime import Runtime


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="fishing-mate-daemon",
        description="Fishing Mate FastAPI daemon (passive boot, mock by default).",
    )
    parser.add_argument("--host", default=os.environ.get("FISHING_MATE_HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("FISHING_MATE_PORT", "8000")))
    parser.add_argument("--mock", action="store_true", help="Force in-memory motor + sim physics")
    parser.add_argument("--config", help="Path to local config.yaml")
    parser.add_argument(
        "--no-signalk",
        action="store_true",
        help="Disable Signal K publish/subscribe (offline debug)",
    )
    parser.add_argument("--reload", action="store_true", help="Uvicorn reload (dev only)")
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    config = load_config() if not args.config else load_config(__import__("pathlib").Path(args.config))
    mock = True if args.mock or config.mock else False
    runtime = Runtime(
        config=config,
        mock=mock,
        enable_signalk=not args.no_signalk,
    )
    app = create_app(runtime)
    # Runtime is started here so VS Code debug sessions can break during boot.
    runtime.start()
    uvicorn.run(app, host=args.host, port=args.port, reload=False, log_level="info")


if __name__ == "__main__":
    main()
