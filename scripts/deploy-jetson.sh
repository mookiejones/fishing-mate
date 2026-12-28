#!/usr/bin/env bash
# First-time Jetson Orin Nano (P3766) setup helper for the Fishing Mate boat profile.
# Idempotent. Never overwrites existing local-config/. Never sends motor commands.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/boat-common.sh
source "$SCRIPT_DIR/lib/boat-common.sh"

DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: scripts/deploy-jetson.sh [--dry-run] [--help]

First-time Jetson Orin Nano 8GB (P3766) setup helper.

Checks Docker / docker compose, optionally reports can0, creates gitignored
local-config/ from config.example.yaml only when missing, records the current
commit as last-known-good, and brings up:

  docker compose --profile boat up -d --build

Also installs the read-only LiTime battery monitor systemd unit
(fishing-mate-litime.service) when the template is present.

Boat Compose services use restart: unless-stopped so the stack returns when
the starboard 12V switch is turned on.

Options:
  --dry-run   Print planned actions. Do not write files, pull, or start containers.
  --help      Show this help.

Run this at home on Wi-Fi or Ethernet after cloning the repo. Do not use it as
an on-water updater. See docs/jetson-deployment.md.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --help|-h)
      usage
      exit 0
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    *)
      boat_die "unknown argument: $1 (try --help)"
      ;;
  esac
done

boat_init_paths "$SCRIPT_DIR"
boat_require_repo
boat_print_banner "deploy-jetson"

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "mode: dry-run (no files written, no containers started)"
fi

arch="$(uname -m)"
if [[ "$arch" != "aarch64" && "$arch" != "arm64" ]]; then
  boat_warn "this host is $arch; the live boat profile is intended for Jetson Orin Nano (aarch64)"
fi

boat_check_prereqs "$DRY_RUN"
boat_check_can0
boat_ensure_local_config "$DRY_RUN"

sha="$(boat_current_sha)"
boat_log "current commit: $sha ($(boat_short_sha))"
boat_write_state "$DRY_RUN" "$sha" "$sha" "deploy-jetson"

boat_compose_up "$DRY_RUN"
boat_install_litime_unit "$DRY_RUN"
boat_verify_health "$DRY_RUN"

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "dry-run complete: no Jetson, Docker, or local-config changes were made"
else
  boat_log "deploy complete. Helm: http://<jetson-ip>/   daemon: http://<jetson-ip>:8000/api/health"
  boat_log "edit gitignored local-config/config.yaml for the motor MAC (placeholder AA:BB:CC:DD:EE:FF in docs only)"
fi
