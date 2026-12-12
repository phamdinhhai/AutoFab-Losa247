#!/usr/bin/env bash
set -euo pipefail

# These CI jobs install Ubuntu packages only. Keep the GitHub runner's mixed
# or Ubuntu source files intact and quarantine only the standalone feeds.
for entry in /etc/apt/sources.list.d/*; do
  case "$entry" in
    *.list|*.sources) ;;
    *) continue ;;
  esac
  if [ -f "$entry" ] && grep -q 'packages\.microsoft\.com' "$entry" && ! grep -Eq '(archive|security)\.ubuntu\.com' "$entry"; then
    sudo mv "$entry" "${RUNNER_TEMP:?}/$(basename "$entry").disabled"
  fi
done
