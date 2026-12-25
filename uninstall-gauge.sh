#!/usr/bin/env bash
set -euo pipefail

uninstall_bundle() {
  local target="$1"
  local marker="$target/Contents/Resources/app/gauge-install.json"
  if [[ "$target" != /* || "$target" != *.app || -L "$target" || ! -f "$marker" ]] ||
    ! grep -Eq '"product"[[:space:]]*:[[:space:]]*"com\.transductive\.gauge\.desktop"' "$marker"; then
    echo 'No recognized Gauge installation was found.' >&2; return 1
  fi
  local executable="$target/Contents/MacOS/Gauge" legacy_executable="$target/Contents/MacOS/Gauge Desktop"
  find_gauge_pids() {
    /bin/ps -axo pid=,command= | while IFS= read -r line; do
      if [[ "$line" =~ ^[[:space:]]*([0-9]+)[[:space:]]+(.*)$ ]]; then
        local pid="${BASH_REMATCH[1]}" command_line="${BASH_REMATCH[2]}"
        if [[ "$command_line" == "$executable" || "$command_line" == "$executable "* ||
              "$command_line" == "$legacy_executable" || "$command_line" == "$legacy_executable "* ]]; then printf '%s\n' "$pid"; fi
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
  if [[ -n "$(find_gauge_pids)" ]]; then echo 'Close Gauge and retry.' >&2; return 1; fi
  rm -rf -- "$target"
}

main() {
  if [[ "$(uname -s)" != Darwin ]]; then echo 'Use the Gauge Windows uninstaller on Windows.' >&2; return 1; fi
  local targets=("$HOME/Applications/Gauge.app" "$HOME/Applications/Gauge Desktop.app")
  if [[ -n "${GAUGE_INSTALL_DIR:-}" ]]; then targets=("$GAUGE_INSTALL_DIR"); fi
  local target found=0
  for target in "${targets[@]}"; do
    if [[ -e "$target" ]]; then uninstall_bundle "$target"; found=1; fi
  done
  if [[ "$found" == 1 ]]; then echo 'Gauge uninstalled. Your desktop preferences are retained.'
  else echo 'Gauge is already uninstalled.'; fi
}

main "$@"
