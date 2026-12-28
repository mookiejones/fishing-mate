#!/usr/bin/env bash
# Shared helpers for Jetson boat deploy / update / rollback.
# Sourced by scripts/deploy-jetson.sh, update-boat.sh, and rollback-boat.sh.
# Never sends motor commands. Never writes secrets into the git tree.

# Expected to be sourced with `set -euo pipefail` already active.

BOAT_PROFILE="boat"
BOAT_STATE_FILENAME="boat-rollback-state"
BOAT_CONFIG_FILENAME="config.yaml"
BOAT_HEALTH_TIMEOUT_S="${BOAT_HEALTH_TIMEOUT_S:-90}"
BOAT_DAEMON_HEALTH_URL="${BOAT_DAEMON_HEALTH_URL:-http://127.0.0.1:8000/api/health}"
BOAT_WEB_HEALTH_URL="${BOAT_WEB_HEALTH_URL:-http://127.0.0.1/}"
BOAT_SIGNALK_HEALTH_URL="${BOAT_SIGNALK_HEALTH_URL:-http://127.0.0.1:3000/}"
BOAT_LITIME_UNIT_NAME="fishing-mate-litime.service"
BOAT_LITIME_UNIT_TEMPLATE="systemd/fishing-mate-litime.service.in"

boat_log() {
  printf '%s\n' "$*"
}

boat_warn() {
  printf 'warning: %s\n' "$*" >&2
}

boat_die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

boat_init_paths() {
  local script_dir="$1"
  if [[ -n "${FISHING_MATE_ROOT:-}" ]]; then
    ROOT="$(cd "$FISHING_MATE_ROOT" && pwd)"
  else
    ROOT="$(cd "$script_dir/.." && pwd)"
  fi
  COMPOSE_FILE="$ROOT/docker-compose.yml"
  CONFIG_EXAMPLE="$ROOT/config.example.yaml"
  LOCAL_CONFIG_DIR="$ROOT/local-config"
  LOCAL_CONFIG_FILE="$LOCAL_CONFIG_DIR/$BOAT_CONFIG_FILENAME"
  STATE_FILE="$LOCAL_CONFIG_DIR/$BOAT_STATE_FILENAME"
}

boat_require_repo() {
  [[ -f "$COMPOSE_FILE" ]] || boat_die "docker-compose.yml not found at $COMPOSE_FILE"
  [[ -f "$CONFIG_EXAMPLE" ]] || boat_die "config.example.yaml not found at $CONFIG_EXAMPLE"
  git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1 \
    || boat_die "not a git repository: $ROOT"
}

boat_have_cmd() {
  command -v "$1" >/dev/null 2>&1
}

boat_compose() {
  docker compose -f "$COMPOSE_FILE" --profile "$BOAT_PROFILE" "$@"
}

boat_current_sha() {
  git -C "$ROOT" rev-parse HEAD
}

boat_short_sha() {
  git -C "$ROOT" rev-parse --short HEAD
}

boat_resolve_rev() {
  local rev="$1"
  git -C "$ROOT" rev-parse --verify "${rev}^{commit}" 2>/dev/null \
    || boat_die "unknown commit or tag: $rev"
}

boat_worktree_dirty() {
  # local-config/ is gitignored on a real checkout. Ignore it here too so a
  # missing .gitignore cannot treat boat secrets / rollback state as dirt.
  [[ -n "$(git -C "$ROOT" status --porcelain -- . ':(exclude)local-config' ':(exclude)local-config/**')" ]]
}

boat_refuse_dirty() {
  local allow_dirty="$1"
  if boat_worktree_dirty; then
    if [[ "$allow_dirty" == "1" ]]; then
      boat_warn "working tree has uncommitted changes; continuing because --allow-dirty was set"
      git -C "$ROOT" status --short >&2 || true
    else
      git -C "$ROOT" status --short >&2 || true
      boat_die "working tree has uncommitted changes; commit/stash them or pass --allow-dirty"
    fi
  fi
}

boat_check_prereqs() {
  local dry_run="$1"
  local missing=0

  boat_have_cmd git || { boat_warn "git is not installed"; missing=1; }
  boat_have_cmd curl || { boat_warn "curl is not installed (needed for health checks)"; missing=1; }

  if boat_have_cmd docker; then
    if docker compose version >/dev/null 2>&1; then
      boat_log "docker compose: $(docker compose version --short 2>/dev/null || docker compose version)"
    else
      boat_warn "docker compose plugin is not available"
      missing=1
    fi
    if docker info >/dev/null 2>&1; then
      boat_log "docker engine: reachable"
    else
      boat_warn "docker engine is not reachable (is the daemon running, and is this user in the docker group?)"
      missing=1
    fi
  else
    boat_warn "docker is not installed"
    missing=1
  fi

  if [[ "$dry_run" == "1" ]]; then
    if [[ "$missing" == "1" ]]; then
      boat_warn "dry-run: missing live prerequisites would block a real deploy on the Jetson"
    fi
    return 0
  fi

  [[ "$missing" == "0" ]] || boat_die "install Docker Engine + the Compose plugin, git, and curl before deploying"
}

boat_check_can0() {
  # Optional: NMEA 2000 / SocketCAN may not be wired on first boot.
  if [[ -d /sys/class/net/can0 ]] || { boat_have_cmd ip && ip link show can0 >/dev/null 2>&1; }; then
    local state="unknown"
    if boat_have_cmd ip; then
      state="$(ip -details link show can0 2>/dev/null | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
    fi
    boat_log "can0: present (${state:-status unavailable})"
    if boat_have_cmd ip && ! ip link show can0 | grep -q "state UP"; then
      boat_warn "can0 exists but is not UP; NMEA 2000 needs: sudo ip link set can0 up type can bitrate 250000"
    fi
  else
    boat_warn "can0 not found (optional). Bring up mttcan at 250 kbit/s after the CAN transceiver is wired."
  fi
}

boat_ensure_local_config() {
  local dry_run="$1"

  if [[ -e "$LOCAL_CONFIG_DIR" && ! -d "$LOCAL_CONFIG_DIR" ]]; then
    boat_die "$LOCAL_CONFIG_DIR exists but is not a directory"
  fi

  if [[ -d "$LOCAL_CONFIG_DIR" ]]; then
    boat_log "local-config/: already present (left unchanged)"
  else
    if [[ "$dry_run" == "1" ]]; then
      boat_log "dry-run: would create $LOCAL_CONFIG_DIR from example templates"
    else
      mkdir -p "$LOCAL_CONFIG_DIR"
      boat_log "created $LOCAL_CONFIG_DIR"
    fi
  fi

  if [[ -f "$LOCAL_CONFIG_FILE" ]]; then
    boat_log "local-config/config.yaml: already present (not overwritten)"
  else
    if [[ "$dry_run" == "1" ]]; then
      boat_log "dry-run: would copy config.example.yaml -> local-config/config.yaml"
    else
      mkdir -p "$LOCAL_CONFIG_DIR"
      cp "$CONFIG_EXAMPLE" "$LOCAL_CONFIG_FILE"
      boat_log "copied config.example.yaml -> local-config/config.yaml (placeholders only)"
    fi
  fi
}

boat_write_state() {
  local dry_run="$1"
  local last_known_good="$2"
  local rollback_to="$3"
  local source="$4"
  local recorded_at
  recorded_at="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would write $STATE_FILE (last_known_good=$last_known_good rollback_to=$rollback_to source=$source)"
    return 0
  fi

  mkdir -p "$LOCAL_CONFIG_DIR"
  local tmp
  tmp="$(mktemp "$LOCAL_CONFIG_DIR/.boat-rollback-state.XXXXXX")"
  cat >"$tmp" <<EOF
# Fishing Mate boat deploy state. Gitignored with local-config/.
# Do not commit this file. It never stores Bluetooth MACs or credentials.
last_known_good=$last_known_good
rollback_to=$rollback_to
recorded_at=$recorded_at
source=$source
EOF
  mv "$tmp" "$STATE_FILE"
  boat_log "recorded deploy state in local-config/$BOAT_STATE_FILENAME"
}

boat_read_state_value() {
  local key="$1"
  [[ -f "$STATE_FILE" ]] || return 1
  local line
  line="$(grep -E "^${key}=" "$STATE_FILE" | tail -n 1 || true)"
  [[ -n "$line" ]] || return 1
  printf '%s\n' "${line#*=}"
}

boat_compose_up() {
  local dry_run="$1"
  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would run: docker compose --profile boat up -d --build"
    return 0
  fi
  boat_log "bringing up Docker Compose profile '$BOAT_PROFILE' (restart: unless-stopped)"
  boat_compose up -d --build
}

boat_litime_python() {
  if [[ -x "$ROOT/.venv/bin/python" ]]; then
    printf '%s\n' "$ROOT/.venv/bin/python"
  else
    printf '%s\n' "python3"
  fi
}

boat_ensure_litime_venv() {
  local dry_run="$1"
  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would create $ROOT/.venv and pip install -e \".[daemon,ble]\" for the LiTime monitor"
    return 0
  fi
  if ! boat_have_cmd python3; then
    boat_warn "python3 not found; skipping LiTime host venv (systemd unit will not start)"
    return 0
  fi
  if [[ ! -x "$ROOT/.venv/bin/python" ]]; then
    boat_log "creating host venv at $ROOT/.venv for the LiTime monitor"
    python3 -m venv "$ROOT/.venv"
  fi
  boat_log "installing fishing-mate[daemon,ble] into $ROOT/.venv"
  (cd "$ROOT" && "$ROOT/.venv/bin/pip" install -q -e ".[daemon,ble]")
}

boat_render_litime_unit() {
  local dest="$1"
  local template="$ROOT/$BOAT_LITIME_UNIT_TEMPLATE"
  [[ -f "$template" ]] || return 1
  local python user
  python="$(boat_litime_python)"
  user="${SUDO_USER:-$USER}"
  sed \
    -e "s|@ROOT@|$ROOT|g" \
    -e "s|@USER@|$user|g" \
    -e "s|@PYTHON@|$python|g" \
    "$template" >"$dest"
}

boat_install_litime_unit() {
  local dry_run="$1"
  local template="$ROOT/$BOAT_LITIME_UNIT_TEMPLATE"
  if [[ ! -f "$template" ]]; then
    boat_warn "LiTime systemd template missing at $template; skipping battery monitor install"
    return 0
  fi
  boat_ensure_litime_venv "$dry_run"
  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would install systemd unit $BOAT_LITIME_UNIT_NAME and enable --now"
    boat_log "dry-run: LiTime monitor is read-only and never sends i-Pilot commands"
    return 0
  fi
  if ! boat_have_cmd systemctl; then
    boat_warn "systemctl not found; LiTime monitor unit was not installed"
    return 0
  fi
  local rendered
  rendered="$(mktemp)"
  boat_render_litime_unit "$rendered"
  local installed=0
  if [[ "$(id -u)" == "0" ]]; then
    cp "$rendered" "/etc/systemd/system/$BOAT_LITIME_UNIT_NAME"
    systemctl daemon-reload
    systemctl enable --now "$BOAT_LITIME_UNIT_NAME"
    installed=1
  elif boat_have_cmd sudo; then
    if sudo -n true >/dev/null 2>&1; then
      sudo cp "$rendered" "/etc/systemd/system/$BOAT_LITIME_UNIT_NAME"
      sudo systemctl daemon-reload
      sudo systemctl enable --now "$BOAT_LITIME_UNIT_NAME"
      installed=1
    elif sudo cp "$rendered" "/etc/systemd/system/$BOAT_LITIME_UNIT_NAME" \
      && sudo systemctl daemon-reload \
      && sudo systemctl enable --now "$BOAT_LITIME_UNIT_NAME"; then
      installed=1
    fi
  fi
  rm -f "$rendered"
  if [[ "$installed" != "1" ]]; then
    boat_die "failed to install and enable $BOAT_LITIME_UNIT_NAME (need root or sudo)"
  fi
  boat_log "enabled systemd unit $BOAT_LITIME_UNIT_NAME (live discovery, no CLI step)"
}

boat_disable_litime_unit() {
  local dry_run="$1"
  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would stop/disable $BOAT_LITIME_UNIT_NAME if the rolled-back tree has no unit template"
    return 0
  fi
  if ! boat_have_cmd systemctl; then
    return 0
  fi
  if [[ "$(id -u)" == "0" ]]; then
    systemctl disable --now "$BOAT_LITIME_UNIT_NAME" >/dev/null 2>&1 || true
  elif boat_have_cmd sudo; then
    sudo systemctl disable --now "$BOAT_LITIME_UNIT_NAME" >/dev/null 2>&1 || true
  fi
  boat_log "stopped $BOAT_LITIME_UNIT_NAME because this checkout has no LiTime unit template"
}

boat_restart_litime_unit() {
  local dry_run="$1"
  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would reinstall/restart systemd unit $BOAT_LITIME_UNIT_NAME"
    return 0
  fi
  if [[ ! -f "$ROOT/$BOAT_LITIME_UNIT_TEMPLATE" ]]; then
    boat_disable_litime_unit 0
    return 0
  fi
  boat_install_litime_unit 0
  if boat_have_cmd systemctl; then
    if boat_have_cmd sudo && sudo -n true >/dev/null 2>&1; then
      sudo systemctl restart "$BOAT_LITIME_UNIT_NAME" || boat_warn "could not restart $BOAT_LITIME_UNIT_NAME"
    elif [[ "$(id -u)" == "0" ]]; then
      systemctl restart "$BOAT_LITIME_UNIT_NAME" || boat_warn "could not restart $BOAT_LITIME_UNIT_NAME"
    fi
  fi
}

boat_wait_http() {
  local url="$1"
  local name="$2"
  local timeout_s="$3"
  local start now
  start="$(date +%s)"
  while true; do
    if curl -fsS --max-time 3 "$url" >/dev/null 2>&1; then
      boat_log "health: $name ok ($url)"
      return 0
    fi
    now="$(date +%s)"
    if (( now - start >= timeout_s )); then
      boat_die "health: $name did not become ready at $url within ${timeout_s}s"
    fi
    sleep 2
  done
}

boat_verify_health() {
  local dry_run="$1"
  if [[ "$dry_run" == "1" ]]; then
    boat_log "dry-run: would verify daemon $BOAT_DAEMON_HEALTH_URL, web $BOAT_WEB_HEALTH_URL, Signal K $BOAT_SIGNALK_HEALTH_URL"
    return 0
  fi

  boat_have_cmd curl || boat_die "curl is required for health verification"
  boat_log "compose status:"
  boat_compose ps

  boat_wait_http "$BOAT_DAEMON_HEALTH_URL" "daemon" "$BOAT_HEALTH_TIMEOUT_S"
  boat_wait_http "$BOAT_WEB_HEALTH_URL" "web" "$BOAT_HEALTH_TIMEOUT_S"
  boat_wait_http "$BOAT_SIGNALK_HEALTH_URL" "signalk" "$BOAT_HEALTH_TIMEOUT_S"
}

boat_print_banner() {
  local title="$1"
  boat_log "=== $title ==="
  boat_log "repo: $ROOT"
  boat_log "profile: --profile $BOAT_PROFILE"
  boat_log "safety: run updates only at home or the dock. Never auto-update on the water."
  boat_log "safety: software is never the only motor cutoff; keep the physical remote and kill switch in hand."
}
