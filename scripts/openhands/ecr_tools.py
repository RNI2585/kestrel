"""OpenHands tools for one Android tester run.

They expose the same surface the Claude Code allowlist in
scripts/android/run_agent.sh grants: adb, the two screen/type helpers, sleep,
ls and mkdir, reads of the brief files, and writes under the persona's results
folder. A screenshot comes back as an image in the tool result, so the agent
can see the screen without a separate Read call.
"""
from __future__ import annotations

import os
import shlex
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Literal

from pydantic import Field

from openhands.sdk import Action, ImageContent, Observation, TextContent, ToolDefinition
from openhands.sdk.tool import ToolExecutor

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scope import (  # noqa: E402
    MAX_OUTPUT,
    ROOT,
    TIMEOUT,
    check_command,
    resolve_path,
    screenshot_data_url,
)


class DeviceAction(Action):
    command: str = Field(
        description=(
            "One shell command. Allowed: `adb ...`, "
            "`python3 scripts/android/screen.py <dir> <NN>`, "
            '`python3 scripts/android/type.py "text"`, `sleep N`, `ls ...`, `mkdir ...`.'
        )
    )


class DeviceObservation(Observation):
    output: str = ""
    image: str | None = None

    @property
    def to_llm_content(self) -> Sequence[TextContent | ImageContent]:
        parts: list[TextContent | ImageContent] = [
            TextContent(text=self.output or "(no output)")
        ]
        if self.image:
            parts.append(ImageContent(image_urls=[self.image]))
        return parts


class DeviceExecutor(ToolExecutor[DeviceAction, DeviceObservation]):
    def __call__(self, action: DeviceAction, conversation=None) -> DeviceObservation:  # noqa: ARG002
        try:
            argv = shlex.split(action.command)
        except ValueError as exc:
            return DeviceObservation(output=f"error: {exc}")
        refusal = check_command(argv)
        if refusal:
            return DeviceObservation(output=f"error: {refusal}")

        env = dict(os.environ)
        env["PATH"] = f"{ROOT / 'scripts/android/shim'}:{env.get('PATH', '')}"
        try:
            result = subprocess.run(
                argv,
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                timeout=TIMEOUT,
            )
        except subprocess.TimeoutExpired:
            return DeviceObservation(output=f"error: timed out after {TIMEOUT}s")
        except OSError as exc:
            return DeviceObservation(output=f"error: {exc}")

        output = result.stdout or ""
        if result.stderr.strip():
            output = f"{output}\n{result.stderr}" if output else result.stderr
        output = output.strip() or "(no output)"
        if len(output) > MAX_OUTPUT:
            output = output[:MAX_OUTPUT] + "\n... (truncated)"
        return DeviceObservation(output=output, image=screenshot_data_url(argv))


class FilesAction(Action):
    op: Literal["read", "write", "list"] = Field(
        description="read a brief file or a result, write under the results folder, or list a folder"
    )
    path: str = Field(
        description="Path relative to the repo root, e.g. results/<persona>/report.md"
    )
    content: str | None = Field(
        default=None, description="Text to write (required for op=write)"
    )


class FilesObservation(Observation):
    output: str = ""

    @property
    def to_llm_content(self) -> Sequence[TextContent | ImageContent]:
        return [TextContent(text=self.output or "(no output)")]


class FilesExecutor(ToolExecutor[FilesAction, FilesObservation]):
    def __call__(self, action: FilesAction, conversation=None) -> FilesObservation:  # noqa: ARG002
        try:
            target = resolve_path(action.path, write=action.op == "write")
        except ValueError as exc:
            return FilesObservation(output=f"error: {exc}")

        if action.op == "write":
            if action.content is None:
                return FilesObservation(output="error: content is required for write")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(action.content, encoding="utf-8")
            return FilesObservation(output=f"wrote {target.relative_to(ROOT)}")

        if action.op == "list":
            if not target.is_dir():
                return FilesObservation(output=f"error: not a folder: {action.path}")
            names = sorted(p.name + ("/" if p.is_dir() else "") for p in target.iterdir())
            return FilesObservation(output="\n".join(names) or "(empty)")

        if not target.is_file():
            return FilesObservation(output=f"error: no such file: {action.path}")
        text = target.read_text(encoding="utf-8", errors="replace")
        if len(text) > MAX_OUTPUT:
            text = text[:MAX_OUTPUT] + "\n... (truncated)"
        return FilesObservation(output=text)


_DEVICE_DESCRIPTION = """Run one shell command on the Android emulator.
Allowed commands: `adb ...` (tap, swipe, keyevent, install, logcat...),
`python3 scripts/android/screen.py <dir> <NN>` (saves <dir>/<NN>.png and lists
the visible elements; the screenshot is returned to you as an image),
`python3 scripts/android/type.py "text"`, `sleep N`, `ls`, `mkdir`.
Nothing else runs."""

_FILES_DESCRIPTION = """Read the brief files and write the final report.
- op=read: AGENT_BRIEF.md, personas.json, bug_report.md, briefs/** and results/**
- op=write: only under the persona's results folder
- op=list: list a folder you may read"""


class DeviceTool(ToolDefinition[DeviceAction, DeviceObservation]):
    @classmethod
    def create(cls, conv_state, **params) -> Sequence[ToolDefinition]:  # noqa: ARG003
        return [
            cls(
                description=_DEVICE_DESCRIPTION,
                action_type=DeviceAction,
                observation_type=DeviceObservation,
                executor=DeviceExecutor(),
            )
        ]


class FilesTool(ToolDefinition[FilesAction, FilesObservation]):
    @classmethod
    def create(cls, conv_state, **params) -> Sequence[ToolDefinition]:  # noqa: ARG003
        return [
            cls(
                description=_FILES_DESCRIPTION,
                action_type=FilesAction,
                observation_type=FilesObservation,
                executor=FilesExecutor(),
            )
        ]
