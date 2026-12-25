#!/usr/bin/env bash
set -euo pipefail

main() {
  if [[ "$(uname -s)" != Darwin ]]; then
    echo 'This installer is for macOS. Windows users should use install-gauge.ps1.' >&2
    return 1
  fi

  local node_version=24.24.0 node_arch node_hash
  case "$(uname -m)" in
    arm64) node_arch=arm64; node_hash=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    x86_64) node_arch=x64; node_hash=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    *) echo 'Gauge supports Intel and Apple Silicon Macs.' >&2; return 1 ;;
  esac

  temp_base="${TMPDIR:-/tmp}"
  temp_base="${temp_base%/}"
  work="$(mktemp -d "$temp_base/Gauge-bootstrap.XXXXXXXX")"
  trap 'case "$work" in "$temp_base"/Gauge-bootstrap.*) rm -rf -- "$work" ;; esac' EXIT
  echo 'Downloading Gauge source (macOS experimental)...'
  local revision="${GAUGE_SOURCE_REVISION:-}"
  if [[ -z "$revision" ]]; then
    revision="$(curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 -H 'Accept: application/vnd.github.sha' -H 'User-Agent: Gauge-Desktop' -H 'Cache-Control: no-cache' "https://api.github.com/repos/MarquisC/Gauge/commits/main?check=$(date +%s)")"
  fi
  if [[ ! "$revision" =~ ^[a-fA-F0-9]{40}$ ]]; then echo 'Invalid Gauge source revision.' >&2; return 1; fi
  revision="$(printf '%s' "$revision" | tr '[:upper:]' '[:lower:]')"
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 \
    "https://codeload.github.com/MarquisC/Gauge/tar.gz/$revision" -o "$work/gauge.tar.gz"
  mkdir "$work/source"
  tar -xzf "$work/gauge.tar.gz" -C "$work/source" --strip-components=1
  test -f "$work/source/package-lock.json"

  local node_path='' node_folder=''
  if command -v node >/dev/null 2>&1; then
    node_path="$(node -p 'process.execPath' 2>/dev/null || true)"
    if [[ -x "$node_path" ]] && "$node_path" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=12?0:1)' 2>/dev/null; then
      node_folder="$(dirname "$node_path")"
      [[ -x "$node_folder/npm" ]] || node_folder=''
    fi
  fi
  if [[ -z "$node_folder" ]]; then
    echo "Preparing isolated Node.js $node_version..."
    local node_file="node-v$node_version-darwin-$node_arch.tar.gz"
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 \
      "https://nodejs.org/dist/v$node_version/$node_file" -o "$work/$node_file"
    local actual_hash
    actual_hash="$(shasum -a 256 "$work/$node_file" | awk '{print $1}')"
    if [[ "$actual_hash" != "$node_hash" ]]; then echo 'Node.js archive checksum mismatch.' >&2; return 1; fi
    tar -xzf "$work/$node_file" -C "$work"
    node_folder="$work/node-v$node_version-darwin-$node_arch/bin"
  fi

  export PATH="$node_folder:$PATH"
  export GAUGE_REPOSITORY_URL='https://github.com/MarquisC/Gauge'
  export GAUGE_SOURCE_REVISION="$revision"
  cd "$work/source"
  echo 'Installing locked build dependencies...'
  "$node_folder/npm" ci --no-audit --no-fund
  local installer_args=()
  if [[ -n "${GAUGE_INSTALL_DIR:-}" ]]; then installer_args+=(--install-dir "$GAUGE_INSTALL_DIR"); fi
  if [[ "${GAUGE_NO_LAUNCH:-}" == 1 ]]; then installer_args+=(--no-launch); fi
  if [[ "${GAUGE_NO_REGISTRATION:-}" == 1 ]]; then installer_args+=(--no-registration); fi
  "$node_folder/npm" run desktop:install -- ${installer_args[@]+"${installer_args[@]}"}
}

main "$@"
