#!/usr/bin/env python3
"""Unified AI coding agent lifecycle bridge for AGY Cat Pet.

Supports:
  - Antigravity (hooks.json stdin camelCase JSON)
  - Claude Code (settings.json hooks stdin snake_case JSON)
  - OpenAI Codex CLI (config.toml `notify = [...]` final argv JSON or stdin JSON)

Atomically writes ~/.cache/agy-cat-pet/event.json and always fails open so it
never slows down or blocks the host agent loop.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from typing import Any

EVENT_PATH = os.path.expanduser("~/.cache/agy-cat-pet/event.json")

WRITE_TOOLS = {
    "edit",
    "edit_file",
    "write",
    "write_file",
    "write_to_file",
    "multiedit",
    "notebookedit",
    "replace_file_content",
    "multi_replace_file_content",
    "apply_patch",
}
COMMAND_TOOLS = {
    "bash",
    "shell",
    "run_command",
    "manage_task",
    "send_command_input",
    "schedule",
    "exec_command",
}
MULTI_TOOLS = {
    "task",
    "agent",
    "invoke_subagent",
    "run_workflow",
    "call_mcp_tool",
    "swarm",
    "send_message",
    "define_subagent",
    "manage_subagents",
    "ask_question",
    "websearch",
    "webfetch",
}
READ_TOOLS = {
    "read",
    "read_file",
    "view_file",
    "view_file_outline",
    "view_code_item",
    "glob",
    "grep",
    "grep_search",
    "find_by_name",
    "list_dir",
    "ls",
    "search_web",
    "list_resources",
    "read_resource",
    "search_marketplace",
}
ERROR_REASONS = {
    "ERROR",
    "MAX_INVOCATIONS",
    "MAX_FORCED_INVOCATIONS",
    "MAX_TOKEN_BUDGET_EXCEEDED",
    "USER_CANCELED",
}


def classify_tool_action(tool_name: str) -> tuple[str, str]:
    t = tool_name.lower().strip()
    if not t:
        return "pawLeft", "Tool"
    if t in WRITE_TOOLS or "edit" in t or "write" in t or "patch" in t:
        return "pawLeft", f"Edit ({tool_name})"
    if t in COMMAND_TOOLS or "bash" in t or "shell" in t or "command" in t:
        return "pawRight", f"Run ({tool_name})"
    if t in MULTI_TOOLS or t.startswith(("mcp__", "browser", "subagent")):
        return "pawBoth", f"Agent ({tool_name})"
    if t in READ_TOOLS or "read" in t or "grep" in t or "glob" in t or "search" in t:
        return "walk", f"Read ({tool_name})"
    return "pawLeft", tool_name


def map_antigravity(payload: dict[str, Any]) -> dict[str, Any] | None:
    event = str(payload.get("hookEventName") or "")
    tool_call = payload.get("toolCall") if isinstance(payload.get("toolCall"), dict) else {}
    tool_name = str(tool_call.get("name") or "")
    err = str(payload.get("error") or "").strip()
    reason = str(payload.get("terminationReason") or "").upper()
    inv_num = int(payload.get("invocationNum") or 0)

    if event == "SessionStart":
        return _pack("antigravity", event, "stretch", "", "New session", False)
    if event == "PreInvocation":
        return _pack("antigravity", event, "loading", "", "Thinking", False)
    if event == "PreToolUse":
        action, label = classify_tool_action(tool_name)
        return _pack("antigravity", event, action, tool_name, label, False)
    if event == "PostToolUse":
        if err:
            return _pack("antigravity", event, "spinFall", tool_name, f"Error: {tool_name or 'tool'}", True)
        act, _ = classify_tool_action(tool_name)
        if act in {"pawLeft", "pawRight", "pawBoth"}:
            return _pack("antigravity", event, "purr360", tool_name, f"Done ({tool_name})", False)
        return None
    if event == "PostInvocation":
        if inv_num >= 2:
            return _pack("antigravity", event, "roll", "", f"Step {inv_num + 1}", False)
        return None
    if event == "Stop":
        if err or reason in ERROR_REASONS:
            return _pack("antigravity", event, "spinFall", "", f"Stopped ({reason or 'error'})", True)
        return _pack("antigravity", event, "meow", "", "Finished!", False)
    return None


def map_claude_code(payload: dict[str, Any]) -> dict[str, Any] | None:
    event = str(payload.get("hook_event_name") or "")
    tool_name = str(payload.get("tool_name") or "")
    err = str(payload.get("error") or "").strip()
    tool_resp = payload.get("tool_response")
    if not err and isinstance(tool_resp, dict) and tool_resp.get("is_error"):
        err = "tool error"

    if event == "SessionStart":
        return _pack("claude-code", event, "stretch", "", "Claude Ready", False)
    if event == "UserPromptSubmit":
        return _pack("claude-code", event, "loading", "", "Thinking", False)
    if event == "PreToolUse":
        action, label = classify_tool_action(tool_name)
        return _pack("claude-code", event, action, tool_name, label, False)
    if event == "PostToolUseFailure":
        return _pack("claude-code", event, "spinFall", tool_name, f"Error: {tool_name or 'tool'}", True)
    if event == "PostToolUse":
        if err:
            return _pack("claude-code", event, "spinFall", tool_name, f"Error: {tool_name or 'tool'}", True)
        act, _ = classify_tool_action(tool_name)
        if act in {"pawLeft", "pawRight", "pawBoth"}:
            return _pack("claude-code", event, "purr360", tool_name, f"Done ({tool_name})", False)
        return None
    if event == "Notification":
        return _pack("claude-code", event, "roll", "", "Needs attention", False)
    if event in {"Stop", "SubagentStop"}:
        if err:
            return _pack("claude-code", event, "spinFall", "", "Stopped (error)", True)
        return _pack("claude-code", event, "meow", "", "Finished!", False)
    return None


def map_codex(payload: dict[str, Any]) -> dict[str, Any] | None:
    ev_type = str(payload.get("type") or payload.get("event") or "").lower()
    tool_name = str(payload.get("tool_name") or payload.get("tool") or "")
    err = str(payload.get("error") or "").strip()

    if err or "error" in ev_type or "fail" in ev_type:
        return _pack("codex", ev_type or "error", "spinFall", tool_name, "Codex Error", True)
    if ev_type in {"agent-turn-complete", "turn-complete", "complete", "stop"}:
        return _pack("codex", ev_type, "meow", "", "Codex Done!", False)
    if ev_type in {"approval-requested", "needs-approval"}:
        return _pack("codex", ev_type, "pawBoth", tool_name, "Approval needed", False)
    if ev_type in {"session-start", "start"}:
        return _pack("codex", ev_type, "stretch", "", "Codex Start", False)
    if ev_type in {"thinking", "turn-start", "agent-turn-start"}:
        return _pack("codex", ev_type, "loading", "", "Codex Thinking", False)
    if tool_name or "tool" in ev_type:
        action, label = classify_tool_action(tool_name)
        return _pack("codex", ev_type or "tool", action, tool_name, label, False)
    if ev_type:
        return _pack("codex", ev_type, "purr360", "", f"Codex: {ev_type}", False)
    return None


def map_payload(payload: dict[str, Any], adapter: str = "auto") -> dict[str, Any] | None:
    if not isinstance(payload, dict):
        return None
    if adapter == "antigravity" or (adapter == "auto" and "hookEventName" in payload):
        return map_antigravity(payload)
    if adapter == "claude-code" or (adapter == "auto" and "hook_event_name" in payload):
        return map_claude_code(payload)
    if adapter == "codex" or (adapter == "auto" and ("type" in payload or "thread-id" in payload)):
        return map_codex(payload)
    if "action" in payload:
        return _pack(
            str(payload.get("source") or "manual"),
            str(payload.get("event") or "Manual"),
            str(payload["action"]),
            str(payload.get("tool") or ""),
            str(payload.get("label") or ""),
            bool(payload.get("error", False)),
            coat=payload.get("coat"),
        )
    return None


def _pack(
    source: str,
    event: str,
    action: str,
    tool: str,
    label: str,
    is_error: bool,
    coat: str | None = None,
) -> dict[str, Any]:
    now_ms = int(time.time() * 1000)
    out: dict[str, Any] = {
        "seq": now_ms,
        "source": source,
        "event": event,
        "action": action,
        "tool": tool.lower(),
        "label": label[:48],
        "error": is_error,
        "ts": now_ms,
    }
    if coat:
        out["coat"] = str(coat)
    return out


def atomic_write_json(path: str, data: dict[str, Any]) -> None:
    directory = os.path.dirname(path)
    os.makedirs(directory, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=".ev-", suffix=".json", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False)
        os.replace(tmp_path, path)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def main() -> None:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--adapter", default="auto", choices=["auto", "antigravity", "claude-code", "codex"])
    parser.add_argument("--event-path", default=EVENT_PATH)
    args, rest = parser.parse_known_args()

    payload: dict[str, Any] = {}
    try:
        raw = ""
        # Codex passes the JSON notification as the final CLI argument.
        if rest and rest[-1].strip().startswith("{"):
            raw = rest[-1]
        elif not sys.stdin.isatty():
            raw = sys.stdin.read()
        if raw.strip():
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                payload = parsed

        mapped = map_payload(payload, adapter=args.adapter)
        if mapped is not None:
            atomic_write_json(args.event_path, mapped)
    except Exception:
        pass

    # Antigravity Stop hook expects {"decision": "stop"}; other hooks accept {}.
    if payload.get("hookEventName") == "Stop":
        sys.stdout.write(json.dumps({"decision": "stop"}))
    else:
        sys.stdout.write("{}")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
