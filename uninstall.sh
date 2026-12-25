#!/usr/bin/env bash
set -euo pipefail

echo "==> Stopping agy-cat-pet..."
pkill -x agy-cat-pet 2>/dev/null || true

rm -f "$HOME/Library/LaunchAgents/com.agy-cat-pet.agent.plist"
rm -rf "$HOME/.local/share/agy-cat-pet"
rm -rf "$HOME/.gemini/config/plugins/cat-pet"
rm -rf "$HOME/.cache/agy-cat-pet"

echo "Removed agy-cat-pet runtime, Antigravity plugin, LaunchAgent, and cache."
echo "Note: If you enabled --claude-code or --codex, remove the pet_bridge.py entries from ~/.claude/settings.json or ~/.codex/config.toml."
