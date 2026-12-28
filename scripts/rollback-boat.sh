#!/usr/bin/env bash
# One-command rollback of the Fishing Mate boat profile to a known-good commit.
# Rebuilds and restarts --profile boat. Never sends motor commands.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/boat-common.sh
source "$SCRIPT_DIR/lib/boat-common.sh"

DRY_RUN=0
ALLOW_DIRTY=0
TARGET_REV=""

usage() {
  cat <<'EOF'
Usage: scripts/rollback-boat.sh [--dry-run] [--allow-dirty] [--help] [commit-or-tag]

Restore the boat stack to the previously saved known-good commit, or to an
explicit commit/tag. Rebuilds and restarts docker compose --profile boat and
verifies container health. local-config/ is left in place.

If no commit is given, the script reads rollback_to from gitignored
local-config/boat-rollback-state (written by deploy-jetson.sh / update-boat.sh).

Options:
  --dry-run      Print planned actions. Do not checkout, rebuild, or write state.
  --allow-dirty  Continue even if the working tree has uncommitted changes.
  --help         Show this help.

Run at home or the dock. Do not roll back while underway unless the stack is
already unsafe and the physical remote / kill switch are in hand.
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
    --)
      shift
      break
      ;;
    -*)
      boat_die "unknown argument: $1 (try --help)"
      ;;
    *)
      if [[ -n "$TARGET_REV" ]]; then
        boat_die "unexpected extra argument: $1"
      fi
      TARGET_REV="$1"
      shift
      ;;
  esac
done

boat_init_paths "$SCRIPT_DIR"
boat_require_repo
boat_print_banner "rollback-boat"

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "mode: dry-run (no checkout, no rebuild, no local-config writes)"
fi

boat_refuse_dirty "$ALLOW_DIRTY"
boat_check_prereqs "$DRY_RUN"

if [[ -z "$TARGET_REV" ]]; then
  TARGET_REV="$(boat_read_state_value rollback_to || true)"
  if [[ -z "$TARGET_REV" ]]; then
    if [[ "$DRY_RUN" == "1" ]]; then
      boat_die "no rollback SHA saved in local-config/$BOAT_STATE_FILENAME and none passed on the command line"
    fi
    boat_die "no rollback SHA saved in local-config/$BOAT_STATE_FILENAME; pass a commit or tag"
  fi
  boat_log "using saved rollback SHA: $TARGET_REV"
else
  boat_log "using explicit rollback target: $TARGET_REV"
fi

target_sha="$(boat_resolve_rev "$TARGET_REV")"
current_sha="$(boat_current_sha)"
boat_log "current commit: $current_sha"
boat_log "rollback target: $target_sha"

if [[ "$current_sha" == "$target_sha" ]]; then
  boat_log "already at $target_sha; will still rebuild/restart the boat profile"
fi

# Remember the pre-rollback commit so a second rollback can return if needed.
previous_good="$(boat_read_state_value last_known_good || true)"
if [[ -z "$previous_good" ]]; then
  previous_good="$target_sha"
fi

if [[ "$DRY_RUN" == "1" ]]; then
  boat_log "dry-run: would run: git checkout --detach $target_sha"
else
  git -C "$ROOT" checkout --detach "$target_sha"
  boat_log "checked out $(boat_short_sha) (detached HEAD)"
fi

boat_compose_up "$DRY_RUN"
boat_restart_litime_unit "$DRY_RUN"
boat_verify_health "$DRY_RUN"

if [[ "$DRY_RUN" == "1" ]]; then
  boat_write_state 1 "$previous_good" "$current_sha" "rollback-boat"
  boat_log "dry-run complete: repository, Docker, and local-config/ were not changed"
else
  boat_write_state 0 "$target_sha" "$current_sha" "rollback-boat"
  boat_log "rollback complete at $target_sha"
  boat_log "to resume tracking main later: git checkout main && scripts/update-boat.sh"
fi
