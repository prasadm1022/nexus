#!/usr/bin/env sh
# Connects a coding agent to Nexus (adds the `nexus` MCP server to the agent's user config).
# The dashboard's Setup tab does the same with one click; this is for terminals.
#
#   ./connect-agent.sh                list the agents found and whether each is connected
#   ./connect-agent.sh <agent>        show the change for <agent>, then apply it after a yes
#   ./connect-agent.sh <agent> --yes  apply without asking
#   ./connect-agent.sh <agent> --disconnect
set -eu
REPO=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
BUNDLE="$REPO/dist/nexus.mjs"
[ -f "$BUNDLE" ] || { echo "Nexus is not built yet; run ./begin-setup.sh first." >&2; exit 1; }
export NODE_NO_WARNINGS=1

if [ $# -eq 0 ]; then exec node "$BUNDLE" agents list; fi
AGENT=$1; shift
ACTION=connect; YES=""
for arg in "$@"; do
  case "$arg" in
    --disconnect) ACTION=disconnect ;;
    --yes | -y) YES=--yes ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done
if [ -n "$YES" ]; then exec node "$BUNDLE" agents "$ACTION" "$AGENT" --yes; fi
node "$BUNDLE" agents "$ACTION" "$AGENT"
printf 'Write this change? [y/N] '
read -r answer || exit 1
case "$answer" in y | Y | yes | YES) exec node "$BUNDLE" agents "$ACTION" "$AGENT" --yes ;; *) echo "Nothing written." ;; esac
