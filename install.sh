#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHARE_DIR="$HOME/.local/share/agy-cat-pet"
AGY_PLUGIN_DIR="$HOME/.gemini/config/plugins/cat-pet"

INSTALL_AGY=1
INSTALL_CLAUDE=0
INSTALL_CODEX=0
AUTO_LAUNCH=1

for arg in "$@"; do
  case "$arg" in
    --no-antigravity) INSTALL_AGY=0 ;;
    --claude-code)    INSTALL_CLAUDE=1 ;;
    --codex)          INSTALL_CODEX=1 ;;
    --all)            INSTALL_AGY=1; INSTALL_CLAUDE=1; INSTALL_CODEX=1 ;;
    --no-launch)      AUTO_LAUNCH=0 ;;
    -h|--help)
      cat <<'EOF'
Usage: ./install.sh [options]
  --all             Install Antigravity plugin + Claude Code hooks + Codex notify
  --claude-code     Merge hooks into ~/.claude/settings.json
  --codex           Configure notify in ~/.codex/config.toml (if unset)
  --no-antigravity  Skip installing the Antigravity plugin
  --no-launch       Build & install without launching the overlay
EOF
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: agy-cat-pet currently supports macOS (AppKit/WebKit)." >&2
  exit 1
fi
command -v swiftc >/dev/null || { echo "Error: swiftc not found. Run: xcode-select --install" >&2; exit 1; }
command -v python3 >/dev/null || { echo "Error: python3 not found." >&2; exit 1; }

echo "==> Building native macOS overlay (host/main.swift)..."
mkdir -p "$SHARE_DIR/bin"
swiftc -O "$REPO_DIR/host/main.swift" -framework AppKit -framework WebKit -o "$SHARE_DIR/bin/agy-cat-pet"

rm -rf "$SHARE_DIR/web"
cp -R "$REPO_DIR/web" "$SHARE_DIR/web"
cp "$REPO_DIR/adapters/common/pet_bridge.py" "$SHARE_DIR/pet_bridge.py"
chmod +x "$SHARE_DIR/pet_bridge.py"
echo "    Installed shared runtime -> $SHARE_DIR"

if [[ "$INSTALL_AGY" -eq 1 ]]; then
  echo "==> Installing Antigravity plugin -> $AGY_PLUGIN_DIR"
  mkdir -p "$AGY_PLUGIN_DIR/bin" "$AGY_PLUGIN_DIR/hooks" "$AGY_PLUGIN_DIR/assets" "$AGY_PLUGIN_DIR/skills/cat-pet"
  cp "$SHARE_DIR/bin/agy-cat-pet" "$AGY_PLUGIN_DIR/bin/agy-cat-pet"
  rm -rf "$AGY_PLUGIN_DIR/web"
  cp -R "$REPO_DIR/web" "$AGY_PLUGIN_DIR/web"
  cp "$REPO_DIR/adapters/common/pet_bridge.py" "$AGY_PLUGIN_DIR/hooks/pet_bridge.py"
  chmod +x "$AGY_PLUGIN_DIR/hooks/pet_bridge.py"
  cp "$REPO_DIR/adapters/antigravity/plugin.json" "$AGY_PLUGIN_DIR/plugin.json"
  cp "$REPO_DIR/adapters/antigravity/hooks.json" "$AGY_PLUGIN_DIR/hooks.json"
  cp "$REPO_DIR/adapters/antigravity/assets/logo.svg" "$AGY_PLUGIN_DIR/assets/logo.svg"
  cp "$REPO_DIR/adapters/antigravity/skills/cat-pet/SKILL.md" "$AGY_PLUGIN_DIR/skills/cat-pet/SKILL.md"
fi

if [[ "$INSTALL_CLAUDE" -eq 1 ]]; then
  echo "==> Merging Claude Code hooks -> ~/.claude/settings.json"
  python3 - "$SHARE_DIR/pet_bridge.py" <<'PY'
import json, pathlib, shutil, sys

bridge = sys.argv[1]
cfg_path = pathlib.Path.home() / ".claude/settings.json"
cfg_path.parent.mkdir(parents=True, exist_ok=True)
data = {}
if cfg_path.exists():
    shutil.copy2(cfg_path, cfg_path.with_suffix(".json.bak"))
    data = json.loads(cfg_path.read_text(encoding="utf-8") or "{}")

hooks = data.setdefault("hooks", {})
cmd = f"python3 {bridge} --adapter claude-code"

def ensure_hook(event: str, with_matcher: bool):
    entries = hooks.setdefault(event, [])
    for e in entries:
        for h in e.get("hooks", []):
            if "pet_bridge.py" in str(h.get("command", "")):
                h["command"] = cmd
                return
    entry = {"hooks": [{"type": "command", "command": cmd}]}
    if with_matcher:
        entry["matcher"] = "*"
    entries.append(entry)

for ev, matched in [
    ("SessionStart", False),
    ("UserPromptSubmit", False),
    ("PreToolUse", True),
    ("PostToolUse", True),
    ("PostToolUseFailure", True),
    ("Notification", False),
    ("Stop", False),
]:
    ensure_hook(ev, matched)

cfg_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
print("    Updated", cfg_path)
PY
fi

if [[ "$INSTALL_CODEX" -eq 1 ]]; then
  echo "==> Checking OpenAI Codex CLI config -> ~/.codex/config.toml"
  CODEX_CFG="$HOME/.codex/config.toml"
  mkdir -p "$(dirname "$CODEX_CFG")"
  NOTIFY_LINE="notify = [\"python3\", \"$SHARE_DIR/pet_bridge.py\", \"--adapter\", \"codex\"]"
  if [[ -f "$CODEX_CFG" ]] && grep -q '^[[:space:]]*notify[[:space:]]*=' "$CODEX_CFG"; then
    echo "    Notice: ~/.codex/config.toml already has a 'notify =' entry; leaving it untouched."
    echo "    To enable Cat Pet for Codex, set:"
    echo "      $NOTIFY_LINE"
  else
    printf "\n# AGY Cat Pet notifications\n%s\n" "$NOTIFY_LINE" >> "$CODEX_CFG"
    echo "    Added notify hook -> $CODEX_CFG"
  fi
fi

if [[ "$AUTO_LAUNCH" -eq 1 ]]; then
  echo "==> Launching agy-cat-pet..."
  pkill -x agy-cat-pet 2>/dev/null || true
  sleep 0.2
  nohup "$SHARE_DIR/bin/agy-cat-pet" </dev/null >/tmp/agy-cat-pet.log 2>&1 &
  echo "    Running! Look for the cat icon in your macOS menu bar."
fi
