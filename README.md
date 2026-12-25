# AGY Cat Pet

[中文文档](./README.zh-CN.md)

<p align="center">
  <img src="./assets/demo.gif" alt="AGY Cat Pet Demo" width="680" />
</p>

A lightweight, 100% open-source macOS floating desktop pet that docks right above your AI coding assistant's chat composer and reacts in real time to **Antigravity**, **Claude Code**, and **OpenAI Codex CLI**.

Built from scratch with zero image sprites and zero external audio dependencies:
- **Procedural 3D + 2D SDF Renderer**: 3D articulated skeleton projected at 22° elevation, smoothly fused in a 2D Signed Distance Field (`smin`), contoured with Marching Squares for a crisp white sticker border, depth-aware inner rim lines, and spherical 3D eyes.
- **7 Original Procedural Species**: Black Cat, Orange Striped Cat, Brown Dog, Pug, Dachshund, Golden Hamster, and Grey Rabbit — each with custom anatomy, markings, comic callouts (`MEOW!`, `WOOF!`, `ARF!`, `RUFF!`, `SQUEAK!`, `THUMP!`), and synthesized WebAudio voices.
- **All 11 Interactive Actions**: Walk/Run, Left Paw, Right Paw, Both Paws, Stretch & Play with 3D Golden Yarn, Thinking Spinner, Barrel Roll, Vocal Callout, Gentle Shake (Purr / Wag / Face-Wash / Happy Jump), Hard Shake (Dizzy Stars), and 3-Stage Auto Sleep (`sit -> lieDown -> sleep Zzz`).
- **True Click-Through Native macOS Overlay**: Borderless floating `NSPanel` (`AppKit` + `WKWebView`) that works over full-screen Spaces, passes mouse clicks cleanly through transparent pixels, and tracks your active coding app.

## Quick Install (macOS)

Requires macOS 13+ with Xcode Command Line Tools (`swiftc`) and `python3`.

```bash
git clone https://github.com/AspirinMrmi/agy-cat-pet.git
cd agy-cat-pet

# Antigravity (default)
./install.sh

# Or install hooks for Antigravity + Claude Code + Codex CLI together
./install.sh --all
```

Because `install.sh` compiles `host/main.swift` locally with `swiftc`, macOS Gatekeeper won't block it with an unsigned-app warning.

## Agent Event Mapping

All three agents share the unified [adapters/common/pet_bridge.py](./adapters/common/pet_bridge.py) bridge writing `~/.cache/agy-cat-pet/event.json`:

| Action | Antigravity | Claude Code | Codex CLI | Direct Mouse Interaction |
| :--- | :--- | :--- | :--- | :--- |
| **Load** (`loading`) | `PreInvocation` | `UserPromptSubmit` | `turn-start` | Menu bar trigger |
| **Move** (`walk`) | `PreToolUse` (read/search) | `PreToolUse` (Read/Glob/Grep) | tool read/search | Automatic patrol |
| **Left click** (`pawLeft`) | `PreToolUse` (edit/write) | `PreToolUse` (Edit/Write) | tool write/patch | Left click pet |
| **Right click** (`pawRight`) | `PreToolUse` (run_command) | `PreToolUse` (Bash) | tool shell/command | Right click pet |
| **Middle click** (`pawBoth`) | `PreToolUse` (subagent/MCP) | `PreToolUse` (Task/MCP) | `approval-requested` | Middle click pet |
| **Drag yarn** (`stretch`) | `SessionStart` | `SessionStart` | `session-start` | Drag the golden yarn ball |
| **Scroll** (`roll`) | `PostInvocation` (multi-step) | `Notification` | — | Scroll wheel over pet |
| **Volume** (`meow`) | `Stop` (normal) | `Stop` / `SubagentStop` | `agent-turn-complete` | Double-click pet |
| **Shake gently** (`purr360`) | `PostToolUse` (success) | `PostToolUse` (success) | other events | Rub cursor gently over pet |
| **Shake hard** (`spinFall`) | `PostToolUse` / `Stop` error | `PostToolUseFailure` | error events | Shake cursor rapidly over pet |
| **Rest** (`sleep`) | Idle timeout | Idle timeout | Idle timeout | Idle or menu bar trigger |

## Controls & Repositioning

- **Drag the pet** (hold & move > 8px) to position it anywhere above your chat box; its offset is saved relative to your active window in `~/.cache/agy-cat-pet/config.json`.
- **Menu bar cat icon**:
  - **Pet (All 7)**: Switch species live (persisted).
  - **Trigger Action (All 11)**: Preview any animation immediately.
  - **Dock & Visibility**: Choose *Follow Antigravity Only*, *Follow Antigravity / Terminal / IDE* (for Claude Code & Codex CLI), or *Always Visible*.
  - **Sound Effects**, **Lock Position**, **Launch at Login**, **Reset Position**, **Quit**.

## Adding Your Own Species

Open [web/engine/species.js](./web/engine/species.js) and add a new entry under `SPECIES` with body proportions, ear/tail style, colors, and comic callout word. Optional custom animation overrides live in [web/engine/animations.js](./web/engine/animations.js).

## Development & Tests

```bash
./tests/run_tests.sh
```

## Uninstall

```bash
./uninstall.sh
```

## Inspiration & License

Inspired by the classic *oneko* desktop mascot and the playful procedural pet interactions demonstrated by `@bitan_builds`. Every line of code, renderer geometry, animation curve, and synthesized WebAudio sound in this repository is written from scratch under the [MIT License](./LICENSE).
