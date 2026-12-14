# Run the Android testers on OpenHands

Experimental. The default runner is Claude Code; this one replaces it with an
[OpenHands SDK](https://docs.openhands.dev/sdk) agent on the same emulator, with
the same build, persona settings, screenshots, traces and encrypted results.

Set the workflow input `agent_runner` to `openhands`:

```bash
gh workflow run agent-testers.yml -f agent_runner=openhands -f android_personas=anna
```

## What you need

An API key in one of these repository secrets:

- `ANTHROPIC_API_KEY`, or
- `LLM_API_KEY` together with `llm_base_url`

A Claude subscription token from `claude setup-token` does **not** work here:
the OpenHands SDK talks to the model API, not to Claude Code.

`model` maps to `sonnet`, `opus` or `haiku` (Anthropic model ids). Set
`OH_MODEL` in the environment for any other LiteLLM model string, or use
`llm_base_url` for an OpenAI/Anthropic-compatible endpoint.

## What the agent can do

Two tools replace Claude Code's allowlist:

| Tool | Surface |
|---|---|
| `device` | `adb ...`, `python3 scripts/android/screen.py <dir> <NN>`, `python3 scripts/android/type.py "text"`, `sleep`, `ls`, `mkdir` |
| `files` | read `AGENT_BRIEF.md`, `briefs/**`, `personas.json`, `bug_report.md` and `results/**`; write only under `results/<persona>/` |

`screen.py` returns the PNG as an image in the tool result, so the agent sees the
screen without a separate Read call. The `adb` shim, `actions.tsv` action log,
traces, replays, goal checks and `scripts/collect.sh` are unchanged.

## What is not covered yet

- **Android only.** With `agent_runner=openhands`, the plan job sets the iOS and
  web personas to `none` and adds a warning annotation.
- **`map` modes need the Claude runner.** `map=robot`, `robot+agent`,
  `robot+haiku` and `changes` exit with an error; `replay_traces` and
  `replay_path` still work because they do not call an agent.

## How it fits

`scripts/android/run_agent.sh` keeps its checks, installs and settings, then
dispatches:

```bash
if [ "${AGENT_RUNNER:-claude}" = openhands ]; then
  python3 scripts/openhands/run_agent.py ... > results/agent-output.json 2> results/agent-errors.txt
else
  claude -p ... > results/agent-output.json 2> results/agent-errors.txt
fi
```

`run_agent.py` writes the same `{"type":"result","subtype":"success",...}` shape
that `scripts/agent_status.py` and `scripts/ecr_trace.py` read, so status lines,
cost, turn counts and traces keep working.

## Test the rules locally

```bash
python3 -m unittest tests.test_openhands_scope -v
```

The tests cover the command allowlist, the results-folder scope and screenshot
detection. They do not need the SDK, a phone or a model.
