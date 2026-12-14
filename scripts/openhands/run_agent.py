"""Runs one persona with an OpenHands agent on an Android emulator.

Drop-in replacement for the `claude -p` call in scripts/android/run_agent.sh.
The result goes to stdout in the shape Claude Code's `--output-format json`
prints, so scripts/agent_status.py and scripts/ecr_trace.py keep working;
logs go to stderr.

Environment (all optional except a model key):
  ANTHROPIC_API_KEY or LLM_API_KEY   model key
  LLM_BASE_URL                       OpenAI/Anthropic-compatible endpoint
  MODEL                              sonnet, opus, haiku or a full model id
  OH_MODEL                           overrides MODEL with a LiteLLM model string
  OH_MAX_TURNS                       iteration budget (default 400)
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
os.environ.setdefault("OPENHANDS_SUPPRESS_BANNER", "1")

from pydantic import SecretStr  # noqa: E402

from openhands.sdk import (  # noqa: E402
    LLM,
    Agent,
    Conversation,
    Tool,
)
from openhands.sdk.event import ActionEvent, MessageEvent  # noqa: E402
from openhands.sdk.tool import register_tool  # noqa: E402

from ecr_tools import DeviceTool, FilesTool, ROOT  # noqa: E402

MODEL_ALIASES = {
    "sonnet": "anthropic/claude-sonnet-4-5",
    "opus": "anthropic/claude-opus-4-1",
    "haiku": "anthropic/claude-haiku-4-5",
}

SYSTEM_PROMPT = """You are a QA tester driving a real Android phone. You have two tools:

- `device`: one shell command at a time (adb, the screen/type helpers, sleep, ls, mkdir)
- `files`: read the brief files, write under your results folder

Follow the brief in the user message. Take a screenshot after every action and look
at it before the next action. Never reinstall the app or clear its data. Never write
outside your results folder. The `files` tool is the Write tool the brief mentions.
Finish by writing report.md and findings.json."""


def resolve_model(raw: str | None) -> str:
    raw = (raw or "sonnet").strip()
    alias = MODEL_ALIASES.get(raw.lower())
    if alias:
        return alias
    return raw if "/" in raw else f"anthropic/{raw}"


def message_text(message) -> str:
    parts = []
    for block in getattr(message, "content", None) or []:
        text = getattr(block, "text", None)
        if text:
            parts.append(text)
    return "\n".join(parts).strip()


def read_text(path: str) -> str:
    p = Path(path)
    if not p.is_absolute():
        p = ROOT / p
    return p.read_text(encoding="utf-8", errors="replace")


def persona_entry(persona_id: str) -> dict | None:
    try:
        entries = json.loads((ROOT / "personas.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return next((p for p in entries if p.get("id") == persona_id), None)


def build_prompt(brief_path: str, persona: str, app_id: str, settings: str) -> str:
    entry = persona_entry(persona)
    persona_block = (
        json.dumps(entry, ensure_ascii=False, indent=2) if entry else "(not in personas.json)"
    )
    return f"""{read_text(brief_path)}

---
PERSONA: {persona}
PLATFORM: android
APP_ID: {app_id}
SETTINGS: {settings}
YOUR PERSONA (from personas.json):
{persona_block}

Your results folder is results/{persona}/. Use the `device` tool to see the screen
and act; a screenshot comes back as an image in the tool result. Use the `files`
tool to write results/{persona}/report.md and results/{persona}/findings.json.
"""


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--brief", default=os.environ.get("BRIEF", "AGENT_BRIEF.md"))
    parser.add_argument("--persona", default=os.environ.get("PERSONA", "persona"))
    parser.add_argument("--app-id", default=os.environ.get("APP_ID", ""))
    parser.add_argument("--settings", default=os.environ.get("SETTINGS", ""))
    parser.add_argument(
        "--max-iterations",
        dest="max_turns",
        type=int,
        default=int(os.environ.get("OH_MAX_TURNS", "400")),
    )
    return parser.parse_args(argv)


def emit(
    *,
    subtype: str,
    is_error: bool,
    result: str,
    turns: int = 0,
    cost: float = 0.0,
    model: str | None = None,
    tokens: int | None = None,
) -> None:
    payload = {
        "type": "result",
        "subtype": subtype,
        "is_error": is_error,
        "num_turns": turns,
        "total_cost_usd": cost,
        "result": result,
    }
    if model and tokens:
        payload["modelUsage"] = {model: {"outputTokens": int(tokens)}}
    json.dump(payload, sys.stdout)
    sys.stdout.write("\n")


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(stream=sys.stderr, level=os.environ.get("OH_LOG_LEVEL", "INFO"))
    args = parse_args(argv)

    api_key = os.getenv("LLM_API_KEY") or os.getenv("ANTHROPIC_API_KEY")
    if not api_key:
        message = (
            "OpenHands runner needs ANTHROPIC_API_KEY or LLM_API_KEY "
            "(a Claude subscription token from `claude setup-token` does not work here)"
        )
        print(message, file=sys.stderr)
        emit(subtype="error", is_error=True, result=message)
        return 2

    model = resolve_model(os.getenv("OH_MODEL") or os.getenv("MODEL"))
    llm = LLM(
        usage_id="tester",
        model=model,
        base_url=os.getenv("LLM_BASE_URL") or None,
        api_key=SecretStr(api_key),
    )

    register_tool(DeviceTool.name, DeviceTool)
    register_tool(FilesTool.name, FilesTool)

    agent = Agent(
        llm=llm,
        tools=[Tool(name=DeviceTool.name), Tool(name=FilesTool.name)],
        system_prompt=SYSTEM_PROMPT,
    )

    events: list = []
    conversation = Conversation(
        agent=agent,
        workspace=str(ROOT),
        callbacks=[events.append],
        max_iteration_per_run=args.max_turns,
        stuck_detection=False,
        visualizer=None,
    )

    turns = 0
    final_text = ""
    error: str | None = None
    try:
        conversation.send_message(
            build_prompt(args.brief, args.persona, args.app_id, args.settings)
        )
        conversation.run()
    except Exception as exc:  # noqa: BLE001 - reported in the result, not raised
        error = f"{type(exc).__name__}: {exc}"

    for event in events:
        if isinstance(event, ActionEvent):
            turns += 1
        elif isinstance(event, MessageEvent) and event.source == "agent":
            text = message_text(event.llm_message)
            if text:
                final_text = text

    cost = 0.0
    tokens = None
    try:
        metrics = llm.metrics
        if metrics is not None:
            cost = float(metrics.accumulated_cost or 0.0)
            usage = getattr(metrics, "accumulated_token_usage", None)
            tokens = getattr(usage, "output_tokens", None)
    except Exception:  # noqa: BLE001 - metrics are best effort
        pass

    emit(
        subtype="error" if error else "success",
        is_error=bool(error),
        result=error or final_text,
        turns=turns,
        cost=cost,
        model=model,
        tokens=tokens,
    )
    return 1 if error else 0


if __name__ == "__main__":
    raise SystemExit(main())
