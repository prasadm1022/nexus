#!/usr/bin/env sh
# Sets up Nexus from this checkout: checks Node and git, installs dependencies, builds, puts a
# `nexus` command on your PATH, then opens the dashboard. Safe to run again: finished steps are skipped.
#
#   ./begin-setup.sh              set up and open the dashboard
#   ./begin-setup.sh --no-open    set up, print the dashboard link instead of opening it
#   ./begin-setup.sh --uninstall  remove the `nexus` command (your data stays)
#   ./begin-setup.sh --yes        answer yes to install offers
set -eu

REPO=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
BIN_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
SHIM="$BIN_DIR/nexus"
BUNDLE="$REPO/dist/nexus.mjs"
MIN_NODE=24.11.0
MIN_GIT=2.38.0
NO_OPEN=0
UNINSTALL=0
YES=0
LOG=""

for arg in "$@"; do
  case "$arg" in
    --no-open) NO_OPEN=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --yes | -y) YES=1 ;;
    -h | --help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() {
  printf '%-10s %s\n' "$1" "$2"
  LOG="$LOG$(date -u +%Y-%m-%dT%H:%M:%SZ) $1 $2
"
}

confirm() {
  [ "$YES" = 1 ] && return 0
  printf '%s [y/N] ' "$1"
  read -r answer || return 1
  case "$answer" in y | Y | yes | YES) return 0 ;; *) return 1 ;; esac
}

# version_ge A B: true when A >= B (dotted numbers)
version_ge() {
  [ "$(printf '%s\n%s\n' "$2" "$1" | sort -t. -k1,1n -k2,2n -k3,3n | head -n1)" = "$2" ]
}

node_version() { command -v node >/dev/null 2>&1 && node --version 2>/dev/null | sed 's/^v//' || true; }
git_version() { command -v git >/dev/null 2>&1 && git --version 2>/dev/null | sed 's/^git version \([0-9.]*\).*/\1/' || true; }

offer_install() { # $1 = what, $2 = brew formula, $3 = apt package, $4 = dnf package
  if command -v brew >/dev/null 2>&1; then
    confirm "Install $1 with Homebrew?" && brew install "$2" && return 0
  elif command -v apt-get >/dev/null 2>&1; then
    confirm "Install $1 with apt (needs sudo)?" && sudo apt-get update && sudo apt-get install -y "$3" && return 0
  elif command -v dnf >/dev/null 2>&1; then
    confirm "Install $1 with dnf (needs sudo)?" && sudo dnf install -y "$4" && return 0
  fi
  return 1
}

# ---------- uninstall ----------
if [ "$UNINSTALL" = 1 ]; then
  if [ -f "$SHIM" ]; then rm -f "$SHIM"; step shim "removed $SHIM"; else step shim "not installed"; fi
  echo "Your data (the vault and the company) is untouched."
  exit 0
fi

# ---------- 1. Node and git ----------
NODE_V=$(node_version)
if [ -z "$NODE_V" ] || ! version_ge "$NODE_V" "$MIN_NODE"; then
  step node "${NODE_V:-no Node} found; Nexus needs $MIN_NODE or newer"
  offer_install "Node.js" node nodejs nodejs || true
  NODE_V=$(node_version)
  if [ -z "$NODE_V" ] || ! version_ge "$NODE_V" "$MIN_NODE"; then
    echo "Install Node.js 24.11 or newer (https://nodejs.org or your version manager), then run this again."
    exit 1
  fi
fi
step node "Node $NODE_V"

GIT_V=$(git_version)
if [ -z "$GIT_V" ] || ! version_ge "$GIT_V" "$MIN_GIT"; then
  step git "${GIT_V:-no git} found; Nexus needs $MIN_GIT or newer"
  offer_install "git" git git git || true
  GIT_V=$(git_version)
  if [ -z "$GIT_V" ] || ! version_ge "$GIT_V" "$MIN_GIT"; then
    echo "Install git 2.38 or newer, then run this again."
    exit 1
  fi
fi
step git "git $GIT_V"

cd "$REPO"

# ---------- 2. dependencies and build ----------
hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}
LOCK_HASH=$(hash_file package-lock.json)
STAMP=node_modules/.nexus-setup
if [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$LOCK_HASH" ]; then
  step install "dependencies already match package-lock.json"
else
  step install "npm ci (no install scripts run)"
  npm ci --ignore-scripts --no-audit --no-fund
  printf '%s\n' "$LOCK_HASH" >"$STAMP"
fi

REV="$(git rev-parse HEAD 2>/dev/null || true)|$(git status --porcelain 2>/dev/null || true)"
BUILD_STAMP=dist/.nexus-build
if [ -f "$BUNDLE" ] && [ -f "$BUILD_STAMP" ] && [ "$(cat "$BUILD_STAMP")" = "$REV" ]; then
  step build "already built from this checkout"
else
  step build "npm run build (the command and the dashboard)"
  npm run build
  printf '%s' "$REV" >"$BUILD_STAMP"
fi

# ---------- 3. the `nexus` command ----------
mkdir -p "$BIN_DIR"
SHIM_TEXT="#!/usr/bin/env sh
exec node \"$BUNDLE\" \"\$@\""
if [ -f "$SHIM" ] && [ "$(cat "$SHIM")" = "$SHIM_TEXT" ]; then
  step shim "nexus is at $SHIM"
else
  printf '%s\n' "$SHIM_TEXT" >"$SHIM"
  chmod 755 "$SHIM"
  step shim "installed $SHIM"
fi
case ":$PATH:" in
  *":$BIN_DIR:"*) step path "already on your PATH" ;;
  *) step path "add this line to your shell profile: export PATH=\"$BIN_DIR:\$PATH\"" ;;
esac

# ---------- 4. doctor ----------
export NODE_NO_WARNINGS=1
node "$BUNDLE" doctor || true
DATA_HOME=$(node "$BUNDLE" home show --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).result.home))')
step doctor "data folder: $DATA_HOME"

# ---------- 5. the company and the dashboard ----------
if [ ! -f "$DATA_HOME/config.json" ]; then
  step init "creating your vault: choose a passphrase, and keep the recovery key it prints"
  node "$BUNDLE" init
else
  step init "already set up"
fi

if node "$BUNDLE" vault status >/dev/null 2>&1; then
  step vault "vaultd is already running"
else
  step vault "starting vaultd (it asks for your passphrase)"
  node "$BUNDLE" vault start
fi

mkdir -p "$DATA_HOME/logs"
printf '%s' "$LOG" >>"$DATA_HOME/logs/setup.log"

step dashboard "opening the dashboard; connect your coding agents under Setup. Ctrl-C stops it."
if [ "$NO_OPEN" = 1 ]; then exec node "$BUNDLE" dashboard --no-open; else exec node "$BUNDLE" dashboard; fi
