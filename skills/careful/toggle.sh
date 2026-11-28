#!/bin/sh
# Show or toggle the shared careful-guard. State: ~/.agents/state/careful-enabled
STATE="$HOME/.agents/state/careful-enabled"
case "${1:-status}" in
  on)
    mkdir -p "$(dirname "$STATE")" && echo on > "$STATE"
    echo "careful-guard: on" ;;
  off)
    mkdir -p "$(dirname "$STATE")" && echo off > "$STATE"
    echo "careful-guard: off (remember to turn it back on)" ;;
  status)
    if [ "$(cat "$STATE" 2>/dev/null)" = "off" ]; then echo "careful-guard: off"; else echo "careful-guard: on"; fi ;;
  *)
    echo "usage: toggle.sh [on|off|status]" >&2; exit 1 ;;
esac
