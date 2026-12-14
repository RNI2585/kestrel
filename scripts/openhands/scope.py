"""Command and path rules for the OpenHands Android runner.

Kept free of SDK imports so the unit tests run without installing openhands-sdk.
"""
from __future__ import annotations

import base64
import os
from pathlib import Path

ROOT = Path(os.environ.get("ECR_WORKSPACE") or os.getcwd()).resolve()
RESULTS = Path(os.environ.get("ECR_RESULTS_DIR") or (ROOT / "results")).resolve()

MAX_OUTPUT = 20000
TIMEOUT = 120

ALLOWED_HEADS = {"adb", "sleep", "ls", "mkdir"}
ALLOWED_PY = {"scripts/android/screen.py", "scripts/android/type.py"}
READABLE_FILES = {"AGENT_BRIEF.md", "personas.json", "bug_report.md"}
READABLE_DIRS = {"briefs"}


def check_command(argv: list[str]) -> str | None:
    """Return why a command is refused, or None when it is allowed."""
    if not argv:
        return "empty command"
    head = argv[0]
    if head == "adb":
        # pull/push write on the host, outside the results folder
        sub = argv[1] if len(argv) > 1 else ""
        if sub in {"-s", "-d", "-e"} and len(argv) > 3:
            sub = argv[3]
        if sub in {"pull", "push"}:
            return "adb pull/push is not allowed: it writes outside the results folder"
        return None
    if head in ALLOWED_HEADS:
        return None
    if head == "python3" and len(argv) >= 2 and argv[1] in ALLOWED_PY:
        return None
    return (
        f"command not allowed: {head}. Use adb, "
        "python3 scripts/android/screen.py, python3 scripts/android/type.py, "
        "sleep, ls or mkdir."
    )


def resolve_path(path: str, *, write: bool) -> Path:
    """Resolve an agent path against the workspace and enforce the read/write scope."""
    raw = Path(path)
    if raw.is_absolute():
        target = raw.resolve()
    elif raw.parts and raw.parts[0] == "results":
        target = (ROOT / raw).resolve()
    elif write:
        target = (RESULTS / raw).resolve()
    else:
        target = (ROOT / raw).resolve()

    if target == RESULTS or RESULTS in target.parents:
        return target
    if not write and target.is_relative_to(ROOT):
        rel = target.relative_to(ROOT)
        if str(rel) in READABLE_FILES or (rel.parts and rel.parts[0] in READABLE_DIRS):
            return target
    scope = RESULTS.relative_to(ROOT) if RESULTS.is_relative_to(ROOT) else RESULTS
    raise ValueError(f"path outside the allowed scope ({scope}): {path}")


def screenshot_data_url(argv: list[str]) -> str | None:
    """The PNG a screen.py call just wrote, as a data URL."""
    if len(argv) < 4 or argv[0] != "python3" or argv[1] != "scripts/android/screen.py":
        return None
    folder = Path(argv[2])
    if not folder.is_absolute():
        folder = ROOT / folder
    png = folder / f"{argv[3]}.png"
    if not png.is_file():
        return None
    return "data:image/png;base64," + base64.b64encode(png.read_bytes()).decode("ascii")
