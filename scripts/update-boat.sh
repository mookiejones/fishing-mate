#!/usr/bin/env bash
# Manual home/dock update for the Fishing Mate boat profile.
# Never auto-run this on the water. Never overwrites local-config/ secrets.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/boat-common.sh
source "$SCRIPT_DIR/lib/boat-common.sh"

DRY_RUN=0
ALLOW_DIRTY=0

usage() {
  cat <<'EOF'
Usage: scripts/update-boat.sh [--dry-run] [--allow-dirty] [--help]

Safe manual update for the Jetson boat stack. Run only at home or the dock.
There is no automatic on-water update path.

Steps:
  1. Refuse a dirty working tree unless --allow-dirty is set
  2. Save the current commit SHA to gitignored local-config/boat-rollback-state
  3. Fast-forward pull origin/main
  4. Rebuild and restart: docker compose --profile boat up -d --build
  5. Verify daemon, web, and Signal K health
  6. Leave every existing local-config/ file in place

Options:
  --dry-run      Print planned actions. Do not pull, write state, or restart.
  --allow-dirty  Continue even if the working tree has uncommitted changes.
  --help         Show this help.

Rollback: scripts/rollback-boat.sh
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
    --allow-dirty)
      ALLOW_DIRTY=1
      shift
      ;;
    *)
      boat_die "unknown argument: $1 (try --help)"
      ;;
  esac
done

boat_init_paths "$SCRIPT_DIR"
boat_require_repo
boat_print_banner "update-boat"
boat_log "this script is manual-only. Do not cron it, and do not run it while underway."

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "mode: dry-run (no pull, no rebuild, no local-config writes except planned messages)"
fi

boat_refuse_dirty "$ALLOW_DIRTY"
boat_check_prereqs "$DRY_RUN"
boat_ensure_local_config "$DRY_RUN"

current_sha="$(boat_current_sha)"
previous_good="$(boat_read_state_value last_known_good || true)"
if [[ -z "$previous_good" ]]; then
  previous_good="$current_sha"
fi
boat_log "saving rollback SHA: $current_sha"
boat_write_state "$DRY_RUN" "$previous_good" "$current_sha" "update-boat"

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "dry-run: would run: git fetch origin main && git checkout main && git pull --ff-only origin main"
else
  boat_log "fetching origin/main"
  git -C "$ROOT" fetch origin main
  git -C "$ROOT" checkout main
  git -C "$ROOT" pull --ff-only origin main
  boat_log "now at $(boat_current_sha) ($(boat_short_sha))"
fi

# local-config/ is gitignored; pull/checkout must never replace boat secrets.
if [[ "$DRY_RUN" != "1" && ! -d "$LOCAL_CONFIG_DIR" ]]; then
  boat_die "local-config/ disappeared during update; restore it from backup before continuing"
fi

boat_compose_up "$DRY_RUN"
boat_restart_litime_unit "$DRY_RUN"
boat_verify_health "$DRY_RUN"

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "dry-run: would record the post-update commit as last-known-good"
  boat_log "dry-run complete: repository, Docker, and local-config/ were not changed"
else
  new_sha="$(boat_current_sha)"
  boat_write_state 0 "$new_sha" "$current_sha" "update-boat"
  boat_log "update complete. Rollback with: scripts/rollback-boat.sh"
fi
