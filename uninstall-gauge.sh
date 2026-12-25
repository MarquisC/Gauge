#!/usr/bin/env bash
set -euo pipefail

main() {
  if [[ "$(uname -s)" != Darwin ]]; then echo 'Use the Gauge Windows uninstaller on Windows.' >&2; return 1; fi
  local target="${GAUGE_INSTALL_DIR:-$HOME/Applications/Gauge Desktop.app}"
  if [[ ! -e "$target" ]]; then echo 'Gauge Desktop is already uninstalled.'; return 0; fi
  local marker="$target/Contents/Resources/app/gauge-install.json"
  if [[ "$target" != /* || "$target" != *.app || -L "$target" || ! -f "$marker" ]] ||
    ! grep -Eq '"product"[[:space:]]*:[[:space:]]*"com\.transductive\.gauge\.desktop"' "$marker"; then
    echo 'No recognized Gauge Desktop installation was found.' >&2; return 1
  fi
  local executable="$target/Contents/MacOS/Gauge Desktop"
  find_gauge_pids() {
    /bin/ps -axo pid=,command= | while IFS= read -r line; do
      if [[ "$line" =~ ^[[:space:]]*([0-9]+)[[:space:]]+(.*)$ ]]; then
        local pid="${BASH_REMATCH[1]}" command_line="${BASH_REMATCH[2]}"
        if [[ "$command_line" == "$executable" || "$command_line" == "$executable "* ]]; then printf '%s\n' "$pid"; fi
      fi
    done
  }
  local pids pid attempt
  pids="$(find_gauge_pids)"
  if [[ -n "$pids" ]]; then
    while IFS= read -r pid; do kill -TERM "$pid" 2>/dev/null || true; done <<< "$pids"
    for attempt in $(seq 1 100); do
      [[ -n "$(find_gauge_pids)" ]] || break
      sleep 0.1
    done
  fi
  if [[ -n "$(find_gauge_pids)" ]]; then echo 'Close Gauge Desktop and retry.' >&2; return 1; fi
  rm -rf -- "$target"
  echo 'Gauge Desktop uninstalled. Your desktop preferences are retained.'
}

main "$@"
