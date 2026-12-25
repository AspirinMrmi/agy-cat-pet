#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "1/4 Validating JSON configs..."
python3 - "$REPO_DIR" <<'PY'
import json, pathlib, sys
root = pathlib.Path(sys.argv[1])
for rel in [
    "adapters/antigravity/plugin.json",
    "adapters/antigravity/hooks.json",
    "adapters/claude-code/hooks-snippet.json",
]:
    json.loads((root / rel).read_text(encoding="utf-8"))
print("    All JSON files valid.")
PY

echo "2/4 Testing unified multi-agent adapter (Antigravity, Claude Code, Codex)..."
python3 - "$REPO_DIR" <<'PY'
import json, pathlib, subprocess, sys, tempfile
root = pathlib.Path(sys.argv[1])
sys.path.insert(0, str(root / "adapters/common"))
import pet_bridge as pb

cases = [
    # Antigravity
    ("antigravity", {"hookEventName": "SessionStart"}, "stretch"),
    ("antigravity", {"hookEventName": "PreInvocation", "invocationNum": 0}, "loading"),
    ("antigravity", {"hookEventName": "PreToolUse", "toolCall": {"name": "read_file"}}, "walk"),
    ("antigravity", {"hookEventName": "PreToolUse", "toolCall": {"name": "edit_file"}}, "pawLeft"),
    ("antigravity", {"hookEventName": "PreToolUse", "toolCall": {"name": "run_command"}}, "pawRight"),
    ("antigravity", {"hookEventName": "PreToolUse", "toolCall": {"name": "invoke_subagent"}}, "pawBoth"),
    ("antigravity", {"hookEventName": "PostToolUse", "toolCall": {"name": "edit_file"}}, "purr360"),
    ("antigravity", {"hookEventName": "PostToolUse", "toolCall": {"name": "run_command"}, "error": "boom"}, "spinFall"),
    ("antigravity", {"hookEventName": "PostInvocation", "invocationNum": 2}, "roll"),
    ("antigravity", {"hookEventName": "Stop", "terminationReason": "NO_TOOL_CALL"}, "meow"),
    ("antigravity", {"hookEventName": "Stop", "terminationReason": "ERROR"}, "spinFall"),
    # Claude Code
    ("claude-code", {"hook_event_name": "SessionStart"}, "stretch"),
    ("claude-code", {"hook_event_name": "UserPromptSubmit"}, "loading"),
    ("claude-code", {"hook_event_name": "PreToolUse", "tool_name": "Read"}, "walk"),
    ("claude-code", {"hook_event_name": "PreToolUse", "tool_name": "Edit"}, "pawLeft"),
    ("claude-code", {"hook_event_name": "PreToolUse", "tool_name": "Bash"}, "pawRight"),
    ("claude-code", {"hook_event_name": "PreToolUse", "tool_name": "Task"}, "pawBoth"),
    ("claude-code", {"hook_event_name": "PostToolUse", "tool_name": "Edit"}, "purr360"),
    ("claude-code", {"hook_event_name": "PostToolUseFailure", "tool_name": "Bash"}, "spinFall"),
    ("claude-code", {"hook_event_name": "Notification"}, "roll"),
    ("claude-code", {"hook_event_name": "Stop"}, "meow"),
    # Codex CLI
    ("codex", {"type": "agent-turn-complete", "thread-id": "t1"}, "meow"),
    ("codex", {"type": "approval-requested"}, "pawBoth"),
    ("codex", {"type": "error", "error": "failed"}, "spinFall"),
]
for adapter, payload, expected in cases:
    out = pb.map_payload(payload, adapter=adapter)
    assert out and out["action"] == expected, f"{adapter} {payload} -> expected {expected}, got {out}"

# Verify CLI execution for both stdin (Antigravity Stop) and argv (Codex notify)
with tempfile.TemporaryDirectory() as td:
    ev_path = str(pathlib.Path(td) / "event.json")
    bridge = str(root / "adapters/common/pet_bridge.py")

    r1 = subprocess.run(
        ["python3", bridge, "--adapter", "antigravity", "--event-path", ev_path],
        input=json.dumps({"hookEventName": "Stop", "terminationReason": "NO_TOOL_CALL"}),
        text=True, capture_output=True, check=True,
    )
    assert json.loads(r1.stdout) == {"decision": "stop"}
    assert json.loads(pathlib.Path(ev_path).read_text())["action"] == "meow"

    r2 = subprocess.run(
        ["python3", bridge, "--adapter", "codex", "--event-path", ev_path, json.dumps({"type": "agent-turn-complete"})],
        text=True, capture_output=True, check=True,
    )
    assert json.loads(r2.stdout) == {}
    ev2 = json.loads(pathlib.Path(ev_path).read_text())
    assert ev2["source"] == "codex" and ev2["action"] == "meow"

print(f"    All {len(cases)} adapter mappings + CLI contracts passed.")
PY

echo "3/4 Testing clean-room JS engine (7 species x 16 animations + SDF contour rendering)..."
node - "$REPO_DIR" <<'JS'
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = process.argv[2];
const sb = {
  window: null,
  globalThis: null,
  performance: { now: () => 1000 },
  Math, Object, Array, Map, Set, Number, String, Boolean,
  Float32Array, Int8Array, Int32Array, isFinite, NaN, Infinity,
};
sb.window = sb;
sb.globalThis = sb;

for (const file of ["species.js", "sdf-renderer.js", "animations.js", "controller.js", "sfx.js"]) {
  const code = fs.readFileSync(path.join(root, "web/engine", file), "utf8");
  vm.runInNewContext(code, sb, { filename: file });
}

// Syntax-check inline script in web/index.html
const html = fs.readFileSync(path.join(root, "web/index.html"), "utf8");
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);

// Mock 2D Canvas context to verify full SDF + Marching Squares draw pipeline
const mockCtx = {
  save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
  beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
  bezierCurveTo() {}, arc() {}, ellipse() {}, fill() {}, stroke() {}, clip() {},
  strokeText() {}, fillText() {}, measureText: () => ({ width: 42 }),
};

const species = sb.PetSpecies.ids;
const clips = sb.PetAnimations.names;
if (species.length !== 7) throw new Error("Expected 7 species, got " + species.length);
if (clips.length < 15) throw new Error("Expected >=15 clips, got " + clips.length);

const ctrl = sb.PetController.create({ width: 380, height: 190, x: 168, y: 146, scale: 0.88 });
for (const sp of species) {
  ctrl.setCoat(sp);
  for (const clip of clips) {
    ctrl.trigger(clip);
    const frame = ctrl.update(0.05, 1100);
    sb.PetRenderer.draw(mockCtx, frame.pose, { coat: sp, x: frame.x, y: frame.y, scale: frame.scale });
  }
}
console.log(`    Verified ${species.length} species x ${clips.length} clips through SDF + Marching Squares.`);
JS

echo "4/4 Compiling native macOS host (host/main.swift)..."
mkdir -p "$REPO_DIR/build"
swiftc -O "$REPO_DIR/host/main.swift" -framework AppKit -framework WebKit -o "$REPO_DIR/build/agy-cat-pet-test"
rm -f "$REPO_DIR/build/agy-cat-pet-test"
rmdir "$REPO_DIR/build" 2>/dev/null || true
echo "    Swift build passed cleanly."
echo "ALL TESTS PASSED!"
